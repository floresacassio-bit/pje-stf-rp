import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { tituloAto } from '../src/titulos.js';
import { montaPartes, SQL_RESERVA, enviaParte } from '../src/publica.js';

test('título: frase normal, com siglas e nomes próprios no lugar', () => {
  assert.equal(tituloAto('INFORMAÇÕES PRESTADAS PELA ALERJ'), 'Informações prestadas pela ALERJ');
  assert.equal(tituloAto('informações prestadas pela alerj'), 'Informações prestadas pela ALERJ');
  assert.equal(tituloAto('INFORMAÇÕES PRESTADAS PELO GOVERNADOR DO ESTADO DO RIO DE JANEIRO'), 'Informações prestadas pelo governador do Estado do Rio de Janeiro');
  assert.equal(tituloAto('MANIFESTAÇÃO DA AGU E DA PGR'), 'Manifestação da AGU e da PGR');
  assert.equal(tituloAto('HABILITAÇÃO DO ADVOGADO-GERAL DA UNIÃO'), 'Habilitação do Advogado-Geral da União');
  assert.equal(tituloAto('JUNTADA DE PETIÇÃO — ADPF 1'), 'Juntada de petição — ADPF 1');
  assert.equal(tituloAto('DESPACHO'), 'Despacho');
  assert.equal(tituloAto('Trânsito em julgado'), 'Trânsito em julgado');
  assert.equal(tituloAto('Partido da pt e do prado'), 'Partido da PT e do prado');   // só palavra inteira: "prado" não vira PR
  assert.equal(tituloAto(null), '');
});

// banco de mentira: responde pelas consultas que montaPartes faz
const bd = ({ anexos = [], arquivos = {} }) => ({
  prepare: sql => ({ bind: (...a) => ({
    first: async () => /FROM documentos/.test(sql) ? null : /FROM arquivos/.test(sql) ? arquivos[a[0]] || null : null,
    all: async () => ({ results: /FROM anexos/.test(sql) ? anexos : [] }),
  }) }),
});
const ato = (o = {}) => ({ tipo: 'movimento', classe: 'ADPF', numero: 1, assunto: 'Direito Constitucional', titulo: 'INFORMAÇÕES PRESTADAS PELA ALERJ', descricao: '', conteudo: '<p>Texto da manifestação.</p>', andamento_id: 7, ...o });
const arq = (n, tam = 600e3) => ({ id: n, nome: `a${n}.pdf`, mime: 'application/pdf', tamanho: tam, completo: 1 });

test('anexos saem em mensagem própria, DEPOIS do texto, na ordem da movimentação', async () => {
  const db = bd({ anexos: [{ titulo: 'Informações da ALERJ', url: 'arquivo:1' }, { titulo: 'Anexo 1 — Certidão', url: 'arquivo:2' }], arquivos: { 1: arq(1), 2: arq(2) } });
  const p = await montaPartes(db, ato(), '');
  assert.equal(p.length, 2);
  assert.ok(!p[0].arquivos && p[0].corpo.embeds[0].title.includes('Informações prestadas pela ALERJ'));
  assert.deepEqual(p[1].arquivos.map(f => f.nome), ['Informações da ALERJ.pdf', 'Anexo 1 — Certidão.pdf']);
  assert.equal(p[1].corpo.content, '📎 **Anexos — Informações prestadas pela ALERJ**\n• Informações da ALERJ.pdf\n• Anexo 1 — Certidão.pdf');
  assert.ok(!p[0].corpo.embeds[0].fields);
});
test('texto em várias mensagens: os anexos vêm depois da última', async () => {
  const longo = Array.from({ length: 6 }, (_, i) => `<p>${'palavra '.repeat(300)}${i}</p>`).join('');
  const db = bd({ anexos: [{ titulo: 'Doc', url: 'arquivo:1' }], arquivos: { 1: arq(1) } });
  const p = await montaPartes(db, ato({ conteudo: longo }), '');
  assert.ok(p.length >= 3);
  assert.ok(p.slice(0, -1).every(x => !x.arquivos));
  assert.equal(p.at(-1).arquivos.length, 1);
});
test('mais de 10 arquivos: o excedente segue logo depois, identificado pelo nome do ato', async () => {
  const anexos = [], arquivos = {};
  for (let i = 1; i <= 12; i++) { anexos.push({ titulo: `Anexo ${i}`, url: `arquivo:${i}` }); arquivos[i] = arq(i, 100e3); }
  const p = await montaPartes(bd({ anexos, arquivos }), ato(), '');
  assert.equal(p.length, 3);
  assert.equal(p[1].arquivos.length, 10);
  assert.deepEqual(p[2].arquivos.map(f => f.nome), ['Anexo 11.pdf', 'Anexo 12.pdf']);
  assert.match(p[1].corpo.content, /Informações prestadas pela ALERJ\*\* \(1\/2\)/);
  assert.match(p[2].corpo.content, /Informações prestadas pela ALERJ\*\* \(2\/2\)/);
});
test('grupos de até 9 MB; arquivo grande demais vira aviso no texto', async () => {
  const anexos = [1, 2, 3].map(i => ({ titulo: `G${i}`, url: `arquivo:${i}` })), arquivos = { 1: arq(1, 5e6), 2: arq(2, 5e6), 3: arq(3, 20e6) };
  const p = await montaPartes(bd({ anexos, arquivos }), ato(), 'https://x');
  assert.equal(p.length, 3);
  assert.deepEqual(p[1].arquivos.map(f => f.nome), ['G1.pdf']);
  assert.deepEqual(p[2].arquivos.map(f => f.nome), ['G2.pdf']);
  assert.match(p[0].corpo.embeds[0].description, /G3 — arquivo de .* MB, grande demais/);
});

test('reserva: um item só sai depois de todos os anteriores do mesmo processo', () => {
  const d = new DatabaseSync(':memory:');
  d.exec("CREATE TABLE discord_posts(id INTEGER PRIMARY KEY, processo_id INTEGER, estado TEXT, proximo TEXT)");
  const ins = d.prepare('INSERT INTO discord_posts VALUES(?,?,?,?)');
  [[1, 10, 'pend'], [2, 10, 'pend'], [3, 10, 'pend'], [4, 20, 'pend']].forEach(([i, p, e]) => ins.run(i, p, e, '2000-01-01'));
  const reserva = id => d.prepare(SQL_RESERVA).run('2999-01-01', id, '2026-01-01').changes;
  assert.equal(reserva(2), 0);              // o 1 ainda não saiu
  assert.equal(reserva(3), 0);
  assert.equal(reserva(4), 1);              // outro processo não espera
  assert.equal(reserva(1), 1);              // o primeiro é reservado…
  assert.equal(reserva(1), 0);              // …uma só vez
  assert.equal(reserva(2), 0);              // e enquanto o 1 está sendo enviado, o 2 espera
  d.prepare("UPDATE discord_posts SET proximo='2000-01-01' WHERE id=1").run();   // 1 deu erro e espera nova tentativa (ainda pend)
  assert.equal(reserva(2), 0);
  d.prepare("UPDATE discord_posts SET estado='ok' WHERE id=1").run();
  assert.equal(reserva(3), 0);              // 3 espera o 2
  assert.equal(reserva(2), 1);
  d.prepare("UPDATE discord_posts SET estado='falhou' WHERE id=2").run();         // falha definitiva não trava o resto
  assert.equal(reserva(3), 1);
});

test('Discord recusa os arquivos: avisa no post em vez de travar', async () => {
  const chamadas = [], f0 = globalThis.fetch;
  globalThis.fetch = async (url, init) => { chamadas.push({ corpo: init.body }); return new Response(JSON.stringify(chamadas.length === 1 ? { code: 40005, message: 'Request entity too large' } : { id: '99' }), { status: chamadas.length === 1 ? 413 : 200 }); };
  try {
    const parte = { corpo: { content: '📎 **Anexos — T**', allowed_mentions: { parse: [] } }, arquivos: [{ texto: 'abc', nome: 'a.pdf', mime: 'application/pdf', tamanho: 3 }] };
    const r = await enviaParte(null, { DISCORD_BOT_TOKEN: 'x' }, '555', parte);
    assert.equal(r.ok, true);
    assert.equal(chamadas.length, 2);
    assert.ok(chamadas[0].corpo instanceof FormData);
    assert.match(JSON.parse(chamadas[1].corpo).content, /a\.pdf — não foi possível enviar/);
  } finally { globalThis.fetch = f0; }
});
test('títulos: União e órgãos', () => {
  assert.equal(tituloAto('MANIFESTAÇÃO DA UNIÃO E DA ADVOCACIA-GERAL DA UNIÃO'), 'Manifestação da União e da Advocacia-Geral da União');
  assert.equal(tituloAto('INFORMAÇÕES PRESTADAS PELO GOVERNADOR DO ESTADO DO RIO DE JANEIRO'), 'Informações prestadas pelo governador do Estado do Rio de Janeiro');
});
