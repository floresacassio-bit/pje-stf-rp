import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { assina, retroDe, fmtRp, fmtRpHora } from '../src/util.js';
import { dataRP } from '../public/tempo.js';
import app from '../src/index.js';

test('retroDe: valida e guarda a data de RP digitada, sem cálculo', () => {
  assert.equal(fmtRp(retroDe('15/03/2004', '10:30')), '15/03/2004');
  assert.equal(fmtRpHora(retroDe('15/03/2004', '10:30')), '15/03/2004, 10:30');
  assert.equal(fmtRpHora(retroDe('1/2/2003')), '01/02/2003, 12:00');   // sem hora: 12:00
  assert.equal(retroDe('', ''), null);
  assert.throws(() => retroDe('31/02/2004'), /não existe/);
  assert.throws(() => retroDe('2004-03-15'), /dd\/mm\/aaaa/);
  assert.throws(() => retroDe('15/03/2004', '25:00'), /Hora/);
  assert.throws(() => retroDe('15/03/2026'), /antes de 2026/);
  assert.throws(() => retroDe('15/03/1800'), /antes de 2026|Ano/);
});
test('a régua do RP continua igual para instantes reais', () => {
  assert.equal(dataRP(Date.parse('2026-12-31T12:00:00-03:00')).retro, undefined);
  assert.equal(dataRP(Date.parse('2026-12-31T12:00:00-03:00')).ano, 2007);
  assert.equal(dataRP(Date.parse('2004-03-15T10:30:00-03:00')).retro, true);
});

const sq = new DatabaseSync(':memory:');
const mk = (sql, args = []) => ({ bind: (...a) => mk(sql, a), async first() { const r = sq.prepare(sql).get(...args); return r == null ? null : { ...r }; }, async all() { return { success: true, results: sq.prepare(sql).all(...args).map(r => ({ ...r })) }; }, async run() { const r = sq.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } });
const DB = { prepare: s => mk(s), async batch(l) { const o = []; for (const s of l) o.push(await s.run()); return o; } };
sq.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
sq.exec("INSERT INTO ministros(nome,tipo,discord_id) VALUES('MINISTRA A','jogador','201')");
sq.exec("INSERT INTO processos(numero,classe,assunto,sigilo,relator_id,autuado_em) VALUES(1,'Inq','ASSUNTO UM','publico',1,'2026-12-01T12:00:00.000Z')");
sq.exec("INSERT INTO andamentos(processo_id,seq,quando,titulo,responsavel) VALUES(1,1,'2026-12-02T12:00:00.000Z','JUNTADA','SISTEMA PJe')");
const env = { DB, SESSION_SECRET: 's', ADMIN_IDS: '1', SITE_URL: 'https://x' };
const ck = { adm: 'sid=' + await assina({ id: '1', nome: 'Adm', adm: 1, exp: Date.now() + 1e6 }, 's'), a: 'sid=' + await assina({ id: '201', nome: 'Min', adm: 0, exp: Date.now() + 1e6 }, 's') };
const post = (q, path, o = {}) => app.fetch(new Request('https://x' + path, { method: 'POST', body: new URLSearchParams(o), headers: { origin: 'https://x', cookie: ck[q] } }), env, { waitUntil() {} });
const get = (q, path) => app.fetch(new Request('https://x' + path, { headers: { cookie: ck[q] } }), env, { waitUntil() {} });
const quandos = () => sq.prepare('SELECT seq, titulo, quando FROM andamentos ORDER BY seq').all().map(x => ({ ...x }));

test('a administração lança movimentação com data de RP no passado', async () => {
  const r = await post('adm', '/processo/1/movimentar', { titulo_livre: 'arquivamento', descricao: 'regularização', data_rp: '10/05/2003', hora_rp: '09:15' });
  assert.equal(r.status, 303);
  const a = quandos().find(x => x.titulo === 'ARQUIVAMENTO');
  assert.equal(fmtRpHora(a.quando), '10/05/2003, 09:15');
  const t = await (await get('adm', '/processo/1')).text();
  assert.match(t, /10\/05\/2003, 09:15/); assert.doesNotMatch(t, /lançada retroativamente/);   // intervenção do RPG: sem vestígio visível
});
test('sem data, continua valendo a data de agora; data inválida é recusada', async () => {
  await post('adm', '/processo/1/movimentar', { titulo_livre: 'agora', descricao: '' });
  assert.ok(Date.parse(quandos().find(x => x.titulo === 'AGORA').quando) > Date.parse('2026-12-01'));
  assert.match(await (await post('adm', '/processo/1/movimentar', { titulo_livre: 'x', data_rp: '31/02/2003' })).text(), /não existe/);
  assert.equal(quandos().some(x => x.titulo === 'X'), false);
});
test('só a administração lança data retroativa', async () => {
  const antes = quandos().length;
  await post('a', '/processo/1/movimentar', { titulo_sel: 'DESPACHO', data_rp: '10/05/2003' });
  const novo = quandos().slice(antes)[0];
  assert.ok(!novo || Date.parse(novo.quando) > Date.parse('2026-01-01'));   // ministro: data real, ignorando o campo
  assert.notEqual((await post('a', '/processo/1/andamento/1/data', { data_rp: '10/05/2003' })).status, 303);
});
test('alterar a data de uma movimentação existente', async () => {
  assert.equal((await post('adm', '/processo/1/andamento/1/data', { data_rp: '01/01/2002', hora_rp: '08:00' })).status, 303);
  assert.equal(fmtRpHora(quandos()[0].quando), '01/01/2002, 08:00');
  assert.equal(quandos()[0].seq, 1);   // a ordem (número) não muda
  assert.match(await (await post('adm', '/processo/1/andamento/1/data', { data_rp: '' })).text(), /Informe a data/);
});
test('retificar a data da autuação', async () => {
  assert.equal((await post('adm', '/processo/1/retificar', { classe: 'Inq', assunto: 'ASSUNTO UM', situacao: 'Em andamento', data_rp: '20/06/2002' })).status, 303);
  assert.equal(fmtRp(sq.prepare('SELECT autuado_em q FROM processos').get().q), '20/06/2002');
  assert.match(await (await get('adm', '/processo/1')).text(), /Autuado em[^<]*<span[^>]*>20\/06\/2002/);
  await post('adm', '/processo/1/retificar', { classe: 'Inq', assunto: 'ASSUNTO UM', situacao: 'Em andamento' });
  assert.equal(fmtRp(sq.prepare('SELECT autuado_em q FROM processos').get().q), '20/06/2002');   // sem o campo, não muda
});

test('ações da movimentação: só ícones na coluna; data e nome abrem em linha própria (só administração)', async () => {
  const h = await (await get('adm', '/processo/1')).text();
  assert.match(h, /class="ai" data-alterna="#ed-d-\d+"[^>]*title="Alterar data \(RP\)"/);
  assert.match(h, /class="ai" data-alterna="#ed-n-\d+"[^>]*title="Corrigir nome"/);
  assert.match(h, /class="ai ai-x" title="Excluir movimentação"/);
  assert.match(h, /<tr class="ed" id="ed-d-\d+" hidden>/);
  assert.doesNotMatch(h, /<summary>Alterar data|<summary>Corrigir nome|>Excluir<\/button>/);
  const m = await (await get('a', '/processo/1')).text();
  assert.doesNotMatch(m, /class="ai" data-alterna|<tr class="ed"|class="ais"/);
});

test('retificar dados não cria movimentação (só log da administração)', async () => {
  const antes = sq.prepare('SELECT COUNT(*) n FROM andamentos').get().n;
  assert.equal((await post('adm', '/processo/1/retificar', { classe: 'Inq', assunto: 'ASSUNTO UM', situacao: 'Em andamento' })).status, 303);
  assert.equal(sq.prepare('SELECT COUNT(*) n FROM andamentos').get().n, antes);
  assert.equal(sq.prepare("SELECT COUNT(*) n FROM andamentos WHERE titulo='DADOS RETIFICADOS'").get().n, 0);
});
