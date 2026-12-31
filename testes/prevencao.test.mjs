import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { assina } from '../src/util.js';
import app from '../src/index.js';

// Banco antigo (sem a coluna "prevencao"): ela deve ser criada sozinha
const sq = new DatabaseSync(':memory:');
const mk = (sql, args = []) => ({ bind: (...a) => mk(sql, a), async first() { const r = sq.prepare(sql).get(...args); return r == null ? null : { ...r }; }, async all() { return { success: true, results: sq.prepare(sql).all(...args).map(r => ({ ...r })) }; }, async run() { const r = sq.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } });
const DB = { prepare: s => mk(s), async batch(l) { const o = []; for (const s of l) o.push(await s.run()); return o; } };
sq.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8').replace(' prevencao TEXT,', ''));
sq.exec("INSERT INTO ministros(nome,tipo,discord_id) VALUES('MINISTRA A','jogador','1'),('MINISTRO B','jogador','2')");
sq.exec("INSERT INTO processos(numero,classe,assunto,sigilo,relator_id,autuado_em) VALUES(1,'ADPF','ASSUNTO ANTIGO','publico',2,'2026-12-01T12:00:00.000Z')");
sq.exec("INSERT INTO perfis(discord_id,nome,oab,npc) VALUES('99','PGR TESTE','',1)");
sq.exec("INSERT INTO institucionais(perfil_id,funcao,criado) VALUES(1,'Procurador-Geral da República','2026-12-01')");
const env = { DB, SESSION_SECRET: 's', ADMIN_IDS: '111111111111111111,222222222222222222', SITE_URL: 'https://x' };
const tok = await assina({ id: '111111111111111111', nome: 'Adm', adm: 1, exp: Date.now() + 1e6 }, 's');
const req = (path, corpo) => app.fetch(new Request('https://x' + path, corpo ? { method: 'POST', body: new URLSearchParams(corpo), headers: { origin: 'https://x', cookie: 'sid=' + tok } } : { headers: { cookie: 'sid=' + tok } }), env, { waitUntil() {} });
const base = { classe: 'ADPF', autor: 'PGR', assunto: 'ASSUNTO NOVO', sintese: '<p>fatos</p>', requerido: 'FULANO', perfil_id: '1' };
const proc = n => sq.prepare('SELECT * FROM processos WHERE numero=?').get(n);
const tits = n => sq.prepare('SELECT titulo FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE p.numero=? ORDER BY seq').all(n).map(x => x.titulo);

test('o formulário de protocolo tem "Marcar possível prevenção"', async () => {
  assert.match(await (await req('/admin/protocolar')).text(), /name="prevencao"[^>]*>\s*Marcar possível prevenção/);
});
test('sem marcar: sorteio normal e sem aviso', async () => {
  { const r = await req("/admin/protocolar", base); if (r.status !== 303) console.log(r.status, (await r.text()).replace(/<[^>]+>/g," ").replace(/\s+/g," ").slice(380,1000)); assert.equal(r.status, 303); }
  assert.ok(proc(2).relator_id); assert.equal(proc(2).prevencao, null);
  assert.ok(tits(2).includes('DISTRIBUÍDO POR SORTEIO'));
  assert.equal(sq.prepare('SELECT COUNT(*) n FROM fila_dm').get().n, 0);
});
test('marcada a possível prevenção: não sorteia, fica pendente e avisa os administradores', async () => {
  assert.equal((await req('/admin/protocolar', { ...base, prevencao: '1', prevencao_ref: 'ADPF 01/DF' })).status, 303);
  const p = proc(3);
  assert.equal(p.relator_id, null); assert.equal(p.prevencao, 'ADPF 01/DF');
  assert.deepEqual(tits(3).filter(t => /DISTRIB/.test(t)), ['AGUARDANDO DISTRIBUIÇÃO — POSSÍVEL PREVENÇÃO']);
  const fila = sq.prepare('SELECT discord_id, tipo, estado FROM fila_dm ORDER BY discord_id').all().map(x => ({ ...x }));
  assert.deepEqual(fila, [{ discord_id: '111111111111111111', tipo: 'prevencao', estado: 'pend' }, { discord_id: '222222222222222222', tipo: 'prevencao', estado: 'pend' }]);
  const t = await (await req('/processo/3')).text();
  assert.match(t, /a distribuir/); assert.match(t, /Reconhecer prevenção/); assert.match(t, /Afastar prevenção e sortear/);
  const adm = await (await req('/admin/distribuicao')).text();
  assert.match(adm, /ADPF 03\/DF/); assert.match(adm, /ADPF 01\/DF/);
  assert.match(await (await req('/admin')).text(), /Distribuições pendentes \(1\)/);
});
test('a mensagem de aviso é montada com link para a tela de distribuição', async () => {
  const { mensagem } = await import('../src/bot.js');
  const m = mensagem({ tipo: 'prevencao', classe: 'ADPF', numero: 3, assunto: 'ASSUNTO NOVO', prev: 'ADPF 01/DF' }, 'https://x');
  assert.match(m.embeds[0].title, /prevenção/i); assert.equal(m.embeds[0].url, 'https://x/admin/distribuicao'); assert.match(m.embeds[0].description, /ADPF 03/);
});
test('reconhecer a prevenção coloca o relator do prevento', async () => {
  assert.equal((await req('/processo/3/prevencao/reconhecer', { prevento: '1' })).status, 303);
  assert.equal(proc(3).relator_id, 2);
  assert.deepEqual(tits(3).slice(-2), ['DISTRIBUÍDO POR PREVENÇÃO', 'CONCLUSOS AO(À) RELATOR(A)']);
  assert.match(sq.prepare("SELECT descricao d FROM andamentos WHERE titulo='DISTRIBUÍDO POR PREVENÇÃO'").get().d, /MINISTRO B.*prevenção ao processo ADPF 01\/DF/);
  // já distribuído: não repete
  assert.match(await (await req('/processo/3/prevencao/reconhecer', { prevento: '1' })).text(), /não está aguardando/);
  assert.equal(proc(3).relator_id, 2);
});
test('validações: prevento inexistente, o próprio processo, prevento sem relator', async () => {
  await req('/admin/protocolar', { ...base, prevencao: '1' });   // nº 4
  assert.equal(proc(4).prevencao, 'Sem processo indicado');
  assert.match(await (await req('/processo/4/prevencao/reconhecer', { prevento: '99' })).text(), /existente/);
  assert.match(await (await req('/processo/4/prevencao/reconhecer', { prevento: '4' })).text(), /si mesmo/);
  sq.exec("UPDATE processos SET relator_id=NULL WHERE numero=1");
  assert.match(await (await req('/processo/4/prevencao/reconhecer', { prevento: '1' })).text(), /ainda não tem relator/);
  assert.equal(proc(4).relator_id, null);
  sq.exec('UPDATE processos SET relator_id=2 WHERE numero=1');
});
test('afastar a prevenção sorteia um ministro e registra', async () => {
  assert.equal((await req('/processo/4/prevencao/afastar', {})).status, 303);
  assert.ok(proc(4).relator_id);
  assert.deepEqual(tits(4).slice(-3), ['PREVENÇÃO AFASTADA', 'DISTRIBUÍDO POR SORTEIO', 'CONCLUSOS AO(À) RELATOR(A)']);
  assert.match(await (await req('/processo/4/prevencao/afastar', {})).text(), /não está aguardando/);
});
test('quem não é administrador não distribui; IDs extras de aviso são validados', async () => {
  const sem = await app.fetch(new Request('https://x/processo/4/prevencao/afastar', { method: 'POST', body: new URLSearchParams({}), headers: { origin: 'https://x' } }), env, { waitUntil() {} });
  assert.ok([302, 303, 403].includes(sem.status));
  assert.match(await (await req('/admin/distribuicao/avisos', { ids: 'abc' })).text(), /só números/);
  assert.equal((await req('/admin/distribuicao/avisos', { ids: '333333333333333333' })).status, 303);
  await req('/admin/protocolar', { ...base, prevencao: '1' });
  assert.equal(sq.prepare("SELECT COUNT(*) n FROM fila_dm WHERE discord_id='333333333333333333'").get().n, 1);
});
test('a publicação no Discord trata "distribuído por prevenção" como distribuição', async () => {
  const { tipoDe } = await import('../src/publica.js');
  assert.equal(tipoDe('DISTRIBUÍDO POR PREVENÇÃO'), 'distribuicao');
  assert.equal(tipoDe('AGUARDANDO DISTRIBUIÇÃO — POSSÍVEL PREVENÇÃO'), 'movimento');
});
