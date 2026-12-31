import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { assina } from '../src/util.js';
import { PROC, locDe } from '../src/layout.js';
import app from '../src/index.js';

// Um único banco para o arquivo todo (o módulo guarda em memória que as tabelas do Discord já foram criadas). Começa no formato ANTIGO, sem a coluna.
const ambiente = async (antigo = false) => {
  const sq = new DatabaseSync(':memory:');
  const mk = (sql, args = []) => ({ bind: (...a) => mk(sql, a), async first() { const r = sq.prepare(sql).get(...args); return r == null ? null : { ...r }; }, async all() { return { success: true, results: sq.prepare(sql).all(...args).map(r => ({ ...r })) }; }, async run() { const r = sq.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } });
  const DB = { prepare: s => mk(s), async batch(l) { const o = []; for (const s of l) o.push(await s.run()); return o; } };
  let schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  if (antigo) schema = schema.replace(" localizacao TEXT NOT NULL DEFAULT 'DF',", '');   // banco de antes desta mudança
  sq.exec(schema);
  assert.equal(antigo, !sq.prepare('PRAGMA table_info(processos)').all().some(c => c.name === 'localizacao'));
  sq.exec("INSERT INTO ministros(nome,tipo) VALUES('FULANA DE TAL','npc')");
  sq.exec("INSERT INTO processos(numero,classe,assunto,sigilo,relator_id,autuado_em) VALUES(4,'Inq','ASSUNTO X','publico',1,'2026-12-01T12:00:00.000Z')");
  const env = { DB, SESSION_SECRET: 's', ADMIN_IDS: '1', SITE_URL: 'https://x' };
  const tok = await assina({ id: '1', nome: 'Adm', adm: 1, exp: Date.now() + 1e6 }, 's');
  const req = (path, corpo) => app.fetch(new Request('https://x' + path, corpo ? { method: 'POST', body: new URLSearchParams(corpo), headers: { origin: 'https://x', cookie: 'sid=' + tok } } : { headers: { cookie: 'sid=' + tok } }), env, { waitUntil() {} });
  return { sq, req };
};

const amb = ambiente(true);
test('título do processo: classe, número e localização (padrão DF)', () => {
  assert.equal(PROC({ classe: 'Inq', numero: 4 }), 'Inq 04/DF');
  assert.equal(PROC({ classe: 'ADPF', numero: 1, localizacao: 'RJ' }), 'ADPF 01/RJ');
  assert.equal(locDe(' rj '), 'RJ'); assert.equal(locDe(''), 'DF'); assert.equal(locDe('s/p!'), 'SP'); assert.equal(locDe(undefined), 'DF');
});
test('banco de antes da mudança recebe a coluna sozinho, com DF', async () => {
  const { sq, req } = await amb;
  assert.ok(!sq.prepare('PRAGMA table_info(processos)').all().some(c => c.name === 'localizacao'));   // antes: sem a coluna
  assert.match(await (await req('/processo/4')).text(), /Inq 04\/DF/);
  assert.ok(sq.prepare('PRAGMA table_info(processos)').all().some(c => c.name === 'localizacao'));
});
test('a página do processo e a lista mostram "Inq 04/DF"', async () => {
  const { req } = await amb;
  const t = await (await req('/processo/4')).text();
  assert.match(t, /<h1[^>]*>Inq 04\/DF<\/h1>/);
  assert.match(await (await req('/admin')).text(), /Inq 04\/DF/);
});
test('retificar muda a localização; sem o campo, mantém', async () => {
  const { sq, req } = await amb;
  const r = await req('/processo/4/retificar', { classe: 'Inq', assunto: 'ASSUNTO X', localizacao: ' rj ', situacao: 'Em andamento' });
  assert.equal(r.status, 303);
  assert.equal(sq.prepare('SELECT localizacao l FROM processos').get().l, 'RJ');
  assert.match(await (await req('/processo/4')).text(), /<h1[^>]*>Inq 04\/RJ<\/h1>/);
  await req('/processo/4/retificar', { classe: 'Inq', assunto: 'ASSUNTO X', situacao: 'Em andamento' });
  assert.equal(sq.prepare('SELECT localizacao l FROM processos').get().l, 'RJ');
});

test('no cadastro (protocolo) a pessoa escolhe a localização; sem escolher, DF', async () => {
  const { sq, req } = await amb;
  sq.exec("INSERT INTO perfis(discord_id,nome,oab,npc) VALUES('99','PGR TESTE','',1)");
  sq.exec("INSERT INTO institucionais(perfil_id,funcao,criado) VALUES(1,'Procurador-Geral da República','2026-12-01')");
  const form = await (await req('/admin/protocolar')).text();
  assert.match(form, /<select name="localizacao">.*<option value="DF" selected>DF – Distrito Federal<\/option>/s);
  assert.match(form, /<option value="RJ">RJ – Rio de Janeiro<\/option>/);
  const base = { classe: 'Inq', assunto: 'ASSUNTO NOVO', sintese: '<p>fatos</p>', requerido: 'FULANO', perfil_id: '1' };
  assert.equal((await req('/admin/protocolar', { ...base, localizacao: 'SP' })).status, 303);
  assert.equal((await req('/admin/protocolar', base)).status, 303);
  assert.equal((await req('/admin/protocolar', { ...base, localizacao: 'x1!' })).status, 303);
  assert.deepEqual(sq.prepare("SELECT numero, localizacao FROM processos WHERE assunto='ASSUNTO NOVO' ORDER BY numero").all().map(x => ({ ...x })), [{ numero: 5, localizacao: 'SP' }, { numero: 6, localizacao: 'DF' }, { numero: 7, localizacao: 'X' }]);
  assert.match(await (await req('/processo/5')).text(), /<h1[^>]*>Inq 05\/SP<\/h1>/);
});
test('retificar: seletor com a localização atual marcada (inclusive valor fora da lista)', async () => {
  const { sq, req } = await amb;
  assert.match(await (await req('/processo/5')).text(), /<option value="SP" selected>SP – São Paulo<\/option>/);
  sq.exec("UPDATE processos SET localizacao='REPÚBLICA ITALIANA' WHERE numero=5");
  assert.match(await (await req('/processo/5')).text(), /<option value="REPÚBLICA ITALIANA" selected>REPÚBLICA ITALIANA<\/option>/);
});
