import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { TABELAS, criaTeste, existeTeste, reescreve, prefixo } from '../src/sandbox.js';

test('toda tabela criada no código é conhecida pelo modo de teste (senão ele se recusa a abrir)', () => {
  const fontes = [...readdirSync(new URL('../src/', import.meta.url)).map(f => readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')), readFileSync(new URL('../schema.sql', import.meta.url), 'utf8')].join('\n');
  const criadas = [...fontes.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map(m => m[1]);
  assert.ok(criadas.includes('discord_posts'));
  assert.deepEqual(criadas.filter(t => !TABELAS.includes(t)), []);
});

test('modo de teste abre com as tabelas do Discord e não copia a fila de publicação', async () => {
  const sq = new DatabaseSync(':memory:');
  const mk = (sql, a = []) => ({ bind: (...x) => mk(sql, x), async first() { const r = sq.prepare(sql).get(...a); return r == null ? null : { ...r }; }, async all() { return { results: sq.prepare(sql).all(...a).map(r => ({ ...r })) }; }, async run() { sq.prepare(sql).run(...a); return { success: true }; } });
  const db = { prepare: s => mk(s), async batch(l) { for (const s of l) await s.run(); return []; } };
  sq.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const { garantePub } = await import('../src/publica.js'); await garantePub(db);
  sq.exec("INSERT INTO discord_posts(tipo,processo_id,andamento_id,criado,proximo) VALUES('ato',1,1,'x','x')");
  const pref = await criaTeste(db, '42');
  assert.equal(pref, prefixo('42'));
  assert.equal(sq.prepare(`SELECT COUNT(*) n FROM ${pref}discord_posts`).get().n, 0);
  assert.equal(sq.prepare('SELECT COUNT(*) n FROM discord_posts').get().n, 1);
  assert.match(reescreve('SELECT * FROM discord_threads WHERE processo_id=1', pref), /tt42_discord_threads/);
});

test('cópia de teste feita antes de uma tabela nova existir é considerada desatualizada (e refeita)', async () => {
  const sq = new DatabaseSync(':memory:');
  const mk = (sql, a = []) => ({ bind: (...x) => mk(sql, x), async first() { const r = sq.prepare(sql).get(...a); return r == null ? null : { ...r }; }, async all() { return { results: sq.prepare(sql).all(...a).map(r => ({ ...r })) }; }, async run() { sq.prepare(sql).run(...a); return { success: true }; } });
  const db = { prepare: s => mk(s), async batch(l) { for (const s of l) await s.run(); return []; } };
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  sq.exec(schema.split('-- Autos acautelados')[0]);   // banco de antes de "autos acautelados"
  const { garantePub } = await import('../src/publica.js'); await garantePub(db);
  assert.equal(await existeTeste(db, '7'), false);
  await criaTeste(db, '7');
  assert.equal(await existeTeste(db, '7'), true);
  sq.exec("CREATE TABLE conclusos(id INTEGER PRIMARY KEY, processo_id INTEGER)");   // uma atualização do site cria a tabela depois
  assert.equal(await existeTeste(db, '7'), false);
  await criaTeste(db, '7');   // refeita: agora tem a tabela nova
  assert.equal(await existeTeste(db, '7'), true);
  assert.equal(sq.prepare('SELECT COUNT(*) n FROM tt7_conclusos').get().n, 0);
});
