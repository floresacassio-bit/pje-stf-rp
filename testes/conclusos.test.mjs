import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { assina } from '../src/util.js';
import app from '../src/index.js';
import { mensagem } from '../src/bot.js';

const sq = new DatabaseSync(':memory:');
const mk = (sql, args = []) => ({ bind: (...a) => mk(sql, a), async first() { const r = sq.prepare(sql).get(...args); return r == null ? null : { ...r }; }, async all() { return { success: true, results: sq.prepare(sql).all(...args).map(r => ({ ...r })) }; }, async run() { const r = sq.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } });
const DB = { prepare: s => mk(s), async batch(l) { const o = []; for (const s of l) o.push(await s.run()); return o; } };
// banco ANTIGO (sem a tabela conclusos): o processo 1 já estava concluso (sem ato do relator depois); o 2 já tinha despachado; o 3 não tem conclusão
sq.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
sq.exec("INSERT INTO ministros(nome,tipo,discord_id) VALUES('MINISTRA A','jogador','201'),('MINISTRO B','jogador','202')");
sq.exec("INSERT INTO processos(numero,classe,assunto,sigilo,relator_id,autuado_em,liminar) VALUES(1,'ADPF','ASSUNTO UM','publico',1,'2026-12-01T12:00:00.000Z',1),(2,'Inq','ASSUNTO DOIS','publico',1,'2026-12-01T12:00:00.000Z',0),(3,'ADI','ASSUNTO TRES','publico',2,'2026-12-01T12:00:00.000Z',0)");
sq.exec("INSERT INTO andamentos(processo_id,seq,quando,titulo,responsavel) VALUES(1,1,'2026-12-02T12:00:00.000Z','CONCLUSOS AO(À) RELATOR(A)','SISTEMA PJe'),(2,1,'2026-12-02T12:00:00.000Z','CONCLUSOS AO(À) RELATOR(A)','SISTEMA PJe'),(2,2,'2026-12-03T12:00:00.000Z','DESPACHO','x')");
sq.exec("INSERT INTO perfis(discord_id,nome,oab,npc) VALUES('99','PGR TESTE','',1)");
sq.exec("INSERT INTO institucionais(perfil_id,funcao,criado) VALUES(1,'Procurador-Geral da República','2026-12-01')");
const env = { DB, SESSION_SECRET: 's', ADMIN_IDS: '1', SITE_URL: 'https://x' };
const cookie = async id => 'sid=' + await assina({ id, nome: 'X', adm: id === '1' ? 1 : 0, exp: Date.now() + 1e6 }, 's');
const ck = { adm: await cookie('1'), a: await cookie('201'), b: await cookie('202') };
const post = (quem, path, o = {}) => app.fetch(new Request('https://x' + path, { method: 'POST', body: new URLSearchParams(o), headers: { origin: 'https://x', cookie: ck[quem] } }), env, { waitUntil() {} });
const get = (quem, path) => app.fetch(new Request('https://x' + path, { headers: { cookie: ck[quem] } }), env, { waitUntil() {} });
const abertos = () => sq.prepare('SELECT p.numero n, c.ministro_id m, c.urgente u FROM conclusos c JOIN processos p ON p.id=c.processo_id WHERE c.baixa IS NULL ORDER BY p.numero').all().map(x => ({ ...x }));
const tits = n => sq.prepare('SELECT titulo FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE p.numero=? ORDER BY seq').all(n).map(x => x.titulo);

test('no primeiro acesso, entram na lista só os processos que já estavam conclusos e sem ato do relator depois', async () => {
  assert.equal((await get('adm', '/admin/conclusos')).status, 200);
  assert.deepEqual(abertos(), [{ n: 1, m: 1, u: 1 }]);   // liminar = urgente
});
test('a Secretaria vê todos os gabinetes; o ministro vê só o seu, com contador no menu', async () => {
  const adm = await (await get('adm', '/admin/conclusos')).text();
  assert.match(adm, /Fazer conclusos/); assert.match(adm, /ADPF 01\/DF/); assert.match(adm, /URGENTE/);
  const a = await (await get('a', '/gabinete/conclusos')).text();
  assert.match(a, /ADPF 01\/DF/); assert.match(a, /Autos conclusos \(<!--|Autos conclusos \(1\)|Autos conclusos ao gabinete/);
  assert.match(a, /<span class="nb" aria-label="1 pendentes">1<\/span>/);
  const b = await (await get('b', '/gabinete/conclusos')).text();
  assert.match(b, /Nenhum processo concluso/); assert.doesNotMatch(b, /ADPF 01/);
});
test('fazer conclusos é ato próprio da administração, com urgência e observação', async () => {
  assert.notEqual((await post('a', '/admin/conclusos/novo', { processo: '3' })).status, 303);   // ministro não pode
  const r = await post('adm', '/admin/conclusos/novo', { processo: '3', obs: 'réu preso', urgente: '1' });
  assert.equal(r.status, 303);
  assert.deepEqual(abertos().find(x => x.n === 3), { n: 3, m: 2, u: 1 });
  const a = sq.prepare("SELECT titulo, descricao, responsavel FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE p.numero=3 AND titulo LIKE 'CONCLUSO%'").get();
  assert.equal(a.descricao, 'réu preso'); assert.equal(a.responsavel, 'SISTEMA PJe');   // igual à movimentação automática: nada a mais
  assert.match(await (await post('adm', '/admin/conclusos/novo', { processo: '3' })).text(), /já estão conclusos/);
  const pg = await (await get('adm', '/processo/3')).text();
  assert.match(pg, /CONCLUSO — URGENTE/);
  const lm = pg.slice(pg.indexOf('Lançar movimentação'));
  assert.match(lm, /Dar baixa nos conclusos/);   // a opção fica no cartão de Lançar movimentação, com as demais
  assert.doesNotMatch(pg.slice(0, pg.indexOf('Lançar movimentação')), /<h2>Secretaria Judiciária<\/h2>/);
});
test('conclusos não é movimentação comum: o formulário livre recusa o título', async () => {
  const r = await post('adm', '/processo/2/movimentar', { titulo_livre: 'conclusos ao relator', descricao: 'x' });
  assert.match(await r.text(), /Fazer conclusos/);
  assert.equal(tits(2).filter(t => /CONCLUSO/.test(t)).length, 1);
});
test('a mensagem de DM dos conclusos é especial (e urgente quando for)', () => {
  const m = mensagem({ tipo: 'concluso', classe: 'ADPF', numero: 1, assunto: 'X', obs: 'réu preso', urg: 1 }, 'https://x').embeds[0];
  assert.match(m.title, /URGENTE/); assert.match(m.description, /Secretaria Judiciária/); assert.match(m.description, /réu preso/); assert.equal(m.url, 'https://x/gabinete/conclusos');
  const n = mensagem({ tipo: 'concluso', classe: 'ADPF', numero: 1, assunto: 'X', obs: null, urg: 0 }, 'https://x').embeds[0];
  assert.match(n.title, /Autos conclusos a Vossa Excelência/); assert.doesNotMatch(n.description, /urgente/i);
});
test('a Secretaria dá baixa à mão, com movimentação registrada', async () => {
  assert.equal((await post('adm', '/processo/3/conclusos/baixa')).status, 303);
  assert.equal(abertos().find(x => x.n === 3), undefined);
  assert.equal(tits(3).some(t => /BAIXA/.test(t)), false);   // a baixa não aparece nos autos
  assert.equal(sq.prepare("SELECT baixa_motivo m FROM conclusos c JOIN processos p ON p.id=c.processo_id WHERE p.numero=3 ORDER BY c.id DESC LIMIT 1").get().m, 'secretaria');
  assert.match(await (await post('adm', '/processo/3/conclusos/baixa')).text(), /não estão conclusos/);
});
test('quando o relator age, os autos saem dos conclusos (movimentação do relator)', async () => {
  assert.equal((await post('adm', '/processo/3/conclusos', { obs: '' })).status, 303);
  assert.ok(abertos().some(x => x.n === 3));
  const r = await post('b', '/processo/3/movimentar', { titulo_sel: 'DESPACHO', descricao: 'ciência' });
  assert.equal(r.status, 303);
  assert.equal(abertos().find(x => x.n === 3), undefined);
  assert.equal(tits(3).some(t => /BAIXA/.test(t)), false);   // nem a baixa automática deixa movimentação
});
test('redistribuir leva os conclusos para o novo relator e avisa de novo', async () => {
  assert.equal((await post('adm', '/processo/1/redistribuir', { ministro: '2', justificativa: 'impedimento' })).status, 303);
  assert.deepEqual(abertos().find(x => x.n === 1), { n: 1, m: 2, u: 1 });
  assert.equal(tits(1).filter(t => /^CONCLUSOS/.test(t)).length, 2);
});
test('protocolo novo já nasce concluso ao relator sorteado (liminar = urgente)', async () => {
  const r = await post('adm', '/admin/protocolar', { classe: 'ADPF', autor: 'PGR', assunto: 'NOVO', sintese: '<p>f</p>', requerido: 'FULANO', perfil_id: '1', liminar: '1' });
  assert.equal(r.status, 303);
  const n = sq.prepare("SELECT numero FROM processos WHERE assunto='NOVO'").get().numero;
  const c = abertos().find(x => x.n === n); assert.ok(c); assert.equal(c.u, 1);
});
test('a movimentação dos conclusos, sem observação, é igual à de sempre: título, sem texto, SISTEMA PJe', async () => {
  const r = await post('adm', '/admin/protocolar', { classe: 'ADPF', autor: 'PGR', assunto: 'IGUAL', sintese: '<p>f</p>', requerido: 'F', perfil_id: '1', liminar: '1' });
  assert.equal(r.status, 303);
  const a = sq.prepare("SELECT a.titulo, a.descricao, a.responsavel FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE p.assunto='IGUAL' AND a.titulo LIKE 'CONCLUSO%'").get();
  assert.deepEqual({ ...a }, { titulo: 'CONCLUSOS AO(À) RELATOR(A)', descricao: null, responsavel: 'SISTEMA PJe' });
});
test('cartão Lançar movimentação reorganizado: resumo Como/Quando, conteúdo recolhido com a explicação, campos de sempre', async () => {
  const pg = await (await get('adm', '/processo/2')).text();
  const f = pg.slice(pg.indexOf('class="cd mv"'));
  assert.match(f, /Como <b data-mv-como>SISTEMA PJe<\/b>/); assert.match(f, /Quando <b data-mv-quando>agora<\/b>/);
  assert.match(f, /Adicionar conteúdo \(texto longo\)<\/span><\/button><span class="nt"[^>]*>Texto escrito direto aqui, sem anexar arquivo\./);
  assert.equal(f.split('id="links"').length - 1, 1); assert.match(f, /data-addfile="#links"[^>]*>[^]*?Arquivo<\/button><button[^>]*data-addlink="#links"[^>]*>[^]*?Link<\/button>/);
  for (const n of ['ator', 'responsavel', 'funcao', 'data_rp', 'hora_rp', 'titulo_livre', 'descricao', 'conteudo']) assert.match(f, new RegExp('name="' + n + '"'), n);
  assert.match(f, /id="mv-cont" hidden/); assert.match(f, /id="mv-quem" class="mvbox" hidden/);
  assert.match(f, /Despacho<\/a>[^]*?Ofício<\/a>[^]*?Mandado<\/a>[^]*?Conclusos/);
});
