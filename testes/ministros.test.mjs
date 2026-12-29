import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { assina } from '../src/util.js';
import app from '../src/index.js';

function bancoFalso() {
  const sq = new DatabaseSync(':memory:');
  const mk = (sql, args = []) => ({
    bind: (...a) => mk(sql, a),
    async first() { const r = sq.prepare(sql).get(...args); return r == null ? null : { ...r }; },
    async all() { return { success: true, results: sq.prepare(sql).all(...args).map(r => ({ ...r })) }; },
    async run() { const r = sq.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes) } }; },
  });
  sq.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  return { sq, DB: { prepare: s => mk(s), async batch(l) { const o = []; for (const s of l) o.push(await s.run()); return o; } } };
}
const admin = async () => {
  const { sq, DB } = bancoFalso(), env = { DB, SESSION_SECRET: 's', ADMIN_IDS: '1', SITE_URL: 'https://x' };
  const tok = await assina({ id: '1', nome: 'Adm', adm: 1, exp: Date.now() + 1e6 }, 's');
  const post = (corpo, path = '/admin/ministros/novo') => app.fetch(new Request('https://x' + path, { method: 'POST', body: new URLSearchParams(corpo), headers: { origin: 'https://x', cookie: 'sid=' + tok } }), env, { waitUntil() {} });
  return { sq, env, post };
};

test('cadastra ministro NPC e jogador (o recesso não bloqueia)', async () => {
  const { sq, post } = await admin();
  assert.equal((await post({ nome: 'Min. Fulano de Tal', tipo: 'npc' })).status, 303);
  assert.equal((await post({ nome: 'Beltrana', discord_id: '123456789012345678', tipo: 'jogador' })).status, 303);
  assert.deepEqual(sq.prepare('SELECT nome, tipo, discord_id FROM ministros ORDER BY id').all().map(x => ({ ...x })), [{ nome: 'FULANO DE TAL', tipo: 'npc', discord_id: null }, { nome: 'BELTRANA', tipo: 'jogador', discord_id: '123456789012345678' }]);
});
test('sem nome: aviso (400), não erro 500', async () => {
  const { post } = await admin();
  assert.equal((await post({ tipo: 'npc' })).status, 400);
  assert.equal((await post({ nome: '   ', tipo: 'npc' })).status, 400);
});
test('banco recusa o cadastro: a página diz o motivo em vez de "Internal Server Error"', async () => {
  const { sq, post } = await admin();
  sq.exec('CREATE UNIQUE INDEX ux_min_discord ON ministros(discord_id)');
  await post({ nome: 'A', discord_id: '9', tipo: 'jogador' });
  const r = await post({ nome: 'B', discord_id: '9', tipo: 'jogador' });
  assert.equal(r.status, 400);
  assert.match(await r.text(), /banco de dados recusou o cadastro.*UNIQUE/s);
});
test('erro inesperado na administração mostra o detalhe técnico', async () => {
  const { sq, post } = await admin();
  sq.exec('DROP TABLE logs');             // o log de auditoria falha depois do cadastro
  const r = await post({ nome: 'C', tipo: 'npc' }), t = await r.text();
  assert.equal(r.status, 500);
  assert.match(t, /Erro interno do servidor/);
  assert.match(t, /Detalhe técnico.*logs/s);
});
