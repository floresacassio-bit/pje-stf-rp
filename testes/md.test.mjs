import test from 'node:test';
import assert from 'node:assert/strict';
import { mdDe } from '../src/publica.js';

test('títulos seguidos ficam cada um no seu parágrafo, sem colar', () => {
  assert.equal(mdDe('<h2>II. DOS FATOS</h2><h3>A. Do pleito da sociedade civil</h3><p>Texto do pleito.</p>'), '**II. DOS FATOS**\n\n**A. Do pleito da sociedade civil**\n\nTexto do pleito.');
  assert.equal(mdDe('<h1>Petição</h1><h2>ADPF nº 001/2004 — Petição inicial do PGR</h2><h3>EXCELENTÍSSIMA SENHORA MINISTRA</h3>'), '**Petição**\n\n**ADPF nº 001/2004 — Petição inicial do PGR**\n\n**EXCELENTÍSSIMA SENHORA MINISTRA**');
});
test('título depois de parágrafo e com negrito dentro', () => {
  assert.equal(mdDe('<p>Antes.</p><h3>IV. <b>DOS PRECEITOS</b> VIOLADOS</h3>Depois'), 'Antes.\n\n**IV. DOS PRECEITOS VIOLADOS**\n\nDepois');
});
test('título vazio some e título com quebra de linha vira uma linha só', () => {
  assert.equal(mdDe('<p>a</p><h2> </h2><h2></h2><p>b</p>'), 'a\n\nb');
  assert.equal(mdDe('<h2>Do pleito<br>da sociedade</h2>'), '**Do pleito da sociedade**');
});
test('negrito vizinho não perde o espaço entre as palavras', () => {
  assert.equal(mdDe('<b>PGR</b> <b>EXCELENTÍSSIMA</b>'), '**PGR EXCELENTÍSSIMA**');
  assert.equal(mdDe('<b>A</b><b>B</b>'), '**AB**');
});
test('o resto continua como antes: parágrafos, listas, link, cabeçalho do documento', () => {
  assert.equal(mdDe('<p>um</p><p>dois</p>'), 'um\n\ndois');
  assert.equal(mdDe('<ul><li>a</li><li>b</li></ul>'), '• a\n• b');
  assert.equal(mdDe('<p>veja <a href="https://x.com/a">aqui</a>.</p>'), 'veja [aqui](https://x.com/a).');
  assert.equal(mdDe('<div class="d-lin"><span class="d-rot">Relator</span><span class="d-val">Min. X</span></div><div class="d-lin"><span class="d-rot">Autor</span><span class="d-val">Y</span></div>'), 'Relator Min. X\nAutor Y');
  assert.equal(mdDe('<p>2 * 3 = 6 e _x_</p>'), '2 \\* 3 = 6 e \\_x\\_');
});
