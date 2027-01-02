import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { assina } from '../src/util.js';
import app from '../src/index.js';

const sq = new DatabaseSync(':memory:');
const mk = (sql, args = []) => ({ bind: (...a) => mk(sql, a), async first() { const r = sq.prepare(sql).get(...args); return r == null ? null : { ...r }; }, async all() { return { success: true, results: sq.prepare(sql).all(...args).map(r => ({ ...r })) }; }, async run() { const r = sq.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } });
const DB = { prepare: s => mk(s), async batch(l) { const o = []; for (const s of l) o.push(await s.run()); return o; } };
// banco antigo: sem a tabela autos_acautelados (deve nascer sozinha)
sq.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8').split('-- Autos acautelados')[0]);
sq.exec("INSERT INTO ministros(nome,tipo,discord_id) VALUES('MINISTRA A','jogador','201'),('MINISTRO B','jogador','202')");
sq.exec("INSERT INTO processos(numero,classe,assunto,sigilo,relator_id,autuado_em) VALUES(1,'ADPF','ASSUNTO UM','publico',1,'2026-12-01T12:00:00.000Z'),(2,'Inq','ASSUNTO DOIS','publico',2,'2026-12-01T12:00:00.000Z')");
sq.exec("INSERT INTO perfis(discord_id,nome,oab,npc) VALUES('300','ADVOGADO','123',0)");
// arquivo já enviado pelo administrador (PDF) e outro ainda sem uso
sq.exec("INSERT INTO arquivos(nome,mime,tamanho,dono,criado,completo) VALUES('laudo.pdf','application/pdf',3,'1','2026-12-01T00:00:00.000Z',1),('sobra.pdf','application/pdf',3,'1','2026-12-01T00:00:00.000Z',1)");
sq.exec("INSERT INTO arquivo_partes(arquivo_id,n,dados) VALUES(1,0,'QUJD'),(2,0,'QUJD')");
const env = { DB, SESSION_SECRET: 's', ADMIN_IDS: '1', SITE_URL: 'https://x' };
const cookie = async id => 'sid=' + await assina({ id, nome: 'X', adm: id === '1' ? 1 : 0, exp: Date.now() + 1e6 }, 's');
const ck = { adm: await cookie('1'), a: await cookie('201'), b: await cookie('202'), adv: await cookie('300') };
const req = (quem, path, corpo) => app.fetch(new Request('https://x' + path, corpo ? { method: 'POST', body: new URLSearchParams(corpo), headers: { origin: 'https://x', cookie: ck[quem] } } : { headers: { cookie: ck[quem] } }), env, { waitUntil() {} });
const form = (o, pares) => { const p = new URLSearchParams(o); for (const [t, u] of pares) { p.append('anexo_titulo', t); p.append('anexo_url', u); } return p; };
const post = (quem, path, body) => app.fetch(new Request('https://x' + path, { method: 'POST', body, headers: { origin: 'https://x', cookie: ck[quem] } }), env, { waitUntil() {} });

test('a administração acautela arquivo e link para o gabinete do relator', async () => {
  const r = await post('adm', '/admin/autos/novo', form({ processo: '1', descricao: 'volume 1' }, [['Laudo pericial', 'arquivo:1'], ['Pasta no Drive', 'https://drive.example.com/x']]));
  assert.equal(r.status, 303);
  const l = sq.prepare('SELECT ministro_id, processo_id, titulo, url, descricao FROM autos_acautelados ORDER BY id').all().map(x => ({ ...x }));
  assert.deepEqual(l, [{ ministro_id: 1, processo_id: 1, titulo: 'Laudo pericial', url: 'arquivo:1', descricao: 'volume 1' }, { ministro_id: 1, processo_id: 1, titulo: 'Pasta no Drive', url: 'https://drive.example.com/x', descricao: 'volume 1' }]);
});
test('gabinete escolhido à mão; processo inexistente e envio vazio são recusados', async () => {
  assert.equal((await post('adm', '/admin/autos/novo', form({ processo: '2', ministro: '1' }, [['Outro', 'https://ex.com/y']]))).status, 303);
  assert.equal(sq.prepare("SELECT ministro_id m FROM autos_acautelados WHERE titulo='Outro'").get().m, 1);
  assert.match(await (await post('adm', '/admin/autos/novo', form({ processo: '99' }, [['x', 'https://ex.com']]))).text(), /existente/);
  assert.match(await (await post('adm', '/admin/autos/novo', form({ processo: '1' }, []))).text(), /ao menos um arquivo/);
  // arquivo 2 é do administrador e está livre: aceito; o 999 não existe: ignorado
  assert.equal((await post('adm', '/admin/autos/novo', form({ processo: '1' }, [['x', 'arquivo:2'], ['y', 'arquivo:999']]))).status, 303);
  assert.deepEqual(sq.prepare("SELECT titulo FROM autos_acautelados WHERE titulo IN ('x','y')").all().map(r => r.titulo), ['x']);
});
test('o ministro vê a galeria por processo, com a capa do PDF e o link', async () => {
  const t = await (await req('a', '/gabinete/autos')).text();
  assert.match(t, /ADPF 01\/DF/); assert.match(t, /data-capa="\/arquivo\/1"/); assert.match(t, /Laudo pericial/);
  assert.equal(t.split('volume 1').length - 1, 1);   // a observação aparece uma só vez, não em cada arquivo
  assert.match(t, /<p class="gobs"><b>Observação:<\/b> volume 1<\/p>/);
  assert.match(t, /drive\.example\.com/); assert.match(t, /Inq 02\/DF/); assert.match(t, /capas\.js/); assert.match(t, /Autos acautelados/);
});
test('outro ministro não vê nada do gabinete alheio', async () => {
  const t = await (await req('b', '/gabinete/autos')).text();
  assert.match(t, /Nenhum autos acautelado/); assert.doesNotMatch(t, /Laudo pericial/);
});
test('o arquivo acautelado só abre para o gabinete dono e a administração', async () => {
  assert.equal((await req('a', '/arquivo/1')).status, 200);
  assert.equal((await req('adm', '/arquivo/1')).status, 200);
  assert.equal((await req('b', '/arquivo/1')).status, 403);
  assert.equal((await req('adv', '/arquivo/1')).status, 403);
  assert.equal((await app.fetch(new Request('https://x/arquivo/1'), env, { waitUntil() {} })).status, 403);
});
test('a limpeza de uploads antigos não apaga arquivos acautelados', async () => {
  await req('adm', '/upload/iniciar');   // dispara a limpeza (o envio em si pode falhar: só importa a limpeza)
  await post('adm', '/upload/iniciar', new URLSearchParams({ nome: 'z.pdf', tamanho: '3' }));
  assert.equal(sq.prepare('SELECT COUNT(*) n FROM arquivos WHERE id=1').get().n, 1);
});
test('a administração vê tudo e remove (apagando também o arquivo)', async () => {
  const t = await (await req('adm', '/admin/autos')).text();
  assert.match(t, /Acautelar autos no gabinete/); assert.match(t, /MIN\. MINISTRA A/);
  const id = sq.prepare("SELECT id FROM autos_acautelados WHERE titulo='Laudo pericial'").get().id;
  assert.equal((await post('adm', `/admin/autos/${id}/remover`, new URLSearchParams({}))).status, 303);
  assert.equal(sq.prepare('SELECT COUNT(*) n FROM autos_acautelados WHERE id=?').get(id).n, 0);
  assert.equal(sq.prepare('SELECT COUNT(*) n FROM arquivos WHERE id=1').get().n, 0);
  assert.equal(sq.prepare('SELECT COUNT(*) n FROM arquivo_partes WHERE arquivo_id=1').get().n, 0);
});
test('quem não é administrador não acessa o cadastro de autos', async () => {
  assert.notEqual((await req('a', '/admin/autos')).status, 200);
  assert.notEqual((await post('a', '/admin/autos/novo', form({ processo: '1' }, [['x', 'https://ex.com']]))).status, 303);
});
