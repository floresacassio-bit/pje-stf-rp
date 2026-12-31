import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { assina, sorteiaPeso } from '../src/util.js';
import { calculaPesos, cargasRecentes } from '../src/sorteio.js';
import app from '../src/index.js';

const P = { jogador: 10, npc: 1 };
const min = (id, tipo, status = 'ativo') => ({ id, tipo, status });
const cg = o => new Map(Object.entries(o).map(([k, v]) => [Number(k), v]));

test('jogador com mais processos que o mais leve perde metade do peso por processo a mais; NPC fica fixo', () => {
  const ms = [min(1, 'jogador'), min(2, 'jogador'), min(3, 'jogador'), min(4, 'npc'), min(5, 'npc')];
  const r = calculaPesos(ms, cg({ 1: 3, 2: 0, 3: 1, 4: 9, 5: 0 }), P);
  assert.equal(r.get(1).peso, 1.25);      // 10 × 0,5³
  assert.equal(r.get(2).peso, 10);        // o mais leve não perde nada
  assert.equal(r.get(3).peso, 5);         // 10 × 0,5¹
  assert.equal(r.get(4).peso, 1); assert.equal(r.get(5).peso, 1);   // NPC não muda, nem com 9 processos
});
test('empate: ninguém é penalizado; um só jogador: nada muda; fator 1 desliga', () => {
  const ms = [min(1, 'jogador'), min(2, 'jogador'), min(3, 'npc')];
  assert.deepEqual([...calculaPesos(ms, cg({ 1: 4, 2: 4 }), P).values()].map(x => x.peso), [10, 10, 1]);
  assert.equal(calculaPesos([min(1, 'jogador'), min(3, 'npc')], cg({ 1: 7 }), P).get(1).peso, 10);
  assert.equal(calculaPesos(ms, cg({ 1: 9, 2: 0 }), P, 1).get(1).peso, 10);
});
test('jogador ausente não conta como "o mais leve" e não entra no sorteio; o peso nunca zera', () => {
  const ms = [min(1, 'jogador'), min(2, 'jogador', 'ausente'), min(3, 'npc')];
  const r = calculaPesos(ms, cg({ 1: 5, 2: 0 }), P);
  assert.equal(r.has(2), false); assert.equal(r.get(1).peso, 10);
  const r2 = calculaPesos([min(1, 'jogador'), min(2, 'jogador')], cg({ 1: 50, 2: 0 }), P);
  assert.equal(r2.get(1).peso, 10 / 64);
});
test('simulação: com compensação os jogadores ficam equilibrados; sem, não', () => {
  const rodada = fator => {
    const ms = [min(1, 'jogador'), min(2, 'jogador'), min(3, 'jogador'), min(4, 'npc'), min(5, 'npc'), min(6, 'npc')];
    const c = new Map(ms.map(m => [m.id, 0]));
    let maxDif = 0;
    for (let i = 0; i < 300; i++) {
      const ef = calculaPesos(ms, c, P, fator), m = sorteiaPeso(ms, x => ef.get(x.id).peso);
      c.set(m.id, c.get(m.id) + 1);
      maxDif = Math.max(maxDif, Math.max(c.get(1), c.get(2), c.get(3)) - Math.min(c.get(1), c.get(2), c.get(3)));
    }
    return { maxDif, npc: c.get(4) + c.get(5) + c.get(6) };
  };
  const com = rodada(0.5), sem = rodada(1);
  assert.ok(com.maxDif <= 6, `com compensação: ${com.maxDif}`);
  assert.ok(sem.maxDif > 6, `sem compensação: ${sem.maxDif}`);
  assert.ok(com.npc > 0 && com.npc < 150);
});

const amb = (async () => {
  const sq = new DatabaseSync(':memory:');
  const mk = (sql, args = []) => ({ bind: (...a) => mk(sql, a), async first() { const r = sq.prepare(sql).get(...args); return r == null ? null : { ...r }; }, async all() { return { success: true, results: sq.prepare(sql).all(...args).map(r => ({ ...r })) }; }, async run() { const r = sq.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } });
  const DB = { prepare: s => mk(s), async batch(l) { const o = []; for (const s of l) o.push(await s.run()); return o; } };
  sq.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const env = { DB, SESSION_SECRET: 's', ADMIN_IDS: '1', SITE_URL: 'https://x' };
  const tok = await assina({ id: '1', nome: 'Adm', adm: 1, exp: Date.now() + 1e6 }, 's');
  const req = (path, corpo) => app.fetch(new Request('https://x' + path, corpo ? { method: 'POST', body: new URLSearchParams(corpo), headers: { origin: 'https://x', cookie: 'sid=' + tok } } : { headers: { cookie: 'sid=' + tok } }), env, { waitUntil() {} });
  return { sq, DB, req };
})();

test('carga: só conta o que foi distribuído na janela; redistribuição vale pela data da redistribuição', async () => {
  const { sq, DB } = await amb;
  sq.exec("INSERT INTO ministros(nome,tipo,discord_id) VALUES('JOGADORA UM','jogador','1'),('JOGADOR DOIS','jogador','2'),('NPC TRES','npc',NULL)");
  const dia = n => new Date(Date.now() - n * 864e5).toISOString();
  const ins = sq.prepare("INSERT INTO processos(numero,classe,assunto,relator_id,autuado_em) VALUES(?,?,?,?,?)");
  ins.run(1, 'ADPF', 'a', 1, dia(1)); ins.run(2, 'ADPF', 'b', 1, dia(3)); ins.run(3, 'VFM', 'c', 1, dia(10)); ins.run(4, 'VFM', 'd', 2, dia(30)); ins.run(5, 'DPF', 'e', 3, dia(2));
  // o 4 é antigo, mas foi redistribuído ao ministro 2 há 2 dias: conta
  sq.prepare("INSERT INTO andamentos(processo_id,seq,quando,titulo,responsavel) VALUES(4,2,?,'REDISTRIBUÍDO','SISTEMA PJe')").run(dia(2));
  const c = await cargasRecentes(DB, 7);
  assert.deepEqual([...c.entries()].sort(), [[1, 2], [2, 1], [3, 1]]);
  assert.equal((await cargasRecentes(DB, 2.5)).get(1), 1);   // janela menor
});
test('tela do sorteio mostra carga e peso atual; salva fator e janela; recusa valores ruins', async () => {
  const { req } = await amb;
  const t = await (await req('/admin/sorteio')).text();
  assert.match(t, /Processos na janela/); assert.match(t, /Peso agora/);
  assert.match(t, /JOGADORA UM/);
  assert.equal((await req('/admin/sorteio', { peso_jogador: '10', peso_npc: '1', fator: '0.4', dias: '5' })).status, 303);
  assert.match(await (await req('/admin/sorteio')).text(), /name="fator"[^>]*value="0.4"/);
  assert.equal((await req('/admin/sorteio', { peso_jogador: '10', peso_npc: '1', fator: '2', dias: '5' })).status, 400);
  assert.equal((await req('/admin/sorteio', { peso_jogador: '10', peso_npc: '1', fator: '0.5', dias: '0' })).status, 400);
});
