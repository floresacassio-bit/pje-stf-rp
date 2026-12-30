import test from 'node:test';
import assert from 'node:assert/strict';
import { dataRP, fmtRP, rotuloRP, avisoRecesso } from '../public/tempo.js';

// Valores conferidos contra o bot (arauto) em todos os instantes de meia em meia hora de 01/11/2026 a 20/01/2027: o site e o bot mostram a mesma data de RP.
const t = s => Date.parse(s + '-03:00');
const rp = s => fmtRP(dataRP(t(s)));

test('antes da retomada o RP continua congelado em 20/12/2006 (pausa até 21:00 de 30/12)', () => {
  const r = dataRP(t('2026-12-30T20:59:00'));
  assert.equal(fmtRP(r), '20/12/2006');
  assert.ok(r.pausa);
  assert.match(avisoRecesso(r), /tempo do RP parado/);
});
test('retomada às 21:00 de 30/12/2026: começa em 20/12/2006 e anda a cada 30 minutos', () => {
  const r = dataRP(t('2026-12-30T21:00:00'));
  assert.equal(fmtRP(r), '20/12/2006');
  assert.ok(!r.pausa && !r.recesso);
  assert.equal(avisoRecesso(r), '');
  assert.equal(rotuloRP(r), '20/12/2006');
});
test('depois da retomada o relógio anda a cada 30 minutos, com as mesmas datas do bot', () => {
  for (const [q, d] of [['2026-12-30T21:30:00', '22/12/2006'], ['2026-12-30T23:30:00', '30/12/2006'], ['2026-12-31T00:00:00', '01/01/2007'], ['2027-01-01T13:00:00', '07/07/2007'],
    ['2027-01-04T10:00:00', '09/05/2008'], ['2027-01-08T20:00:00', '12/08/2009'], ['2027-01-09T23:30:00', '29/12/2009']])
    assert.equal(rp(q), d, q);
});
test('datas de RP depois da retomada (iguais às do bot)', () => {
  assert.equal(rp('2026-12-30T23:30:00'), '30/12/2006');
  assert.equal(rp('2026-12-31T00:00:00'), '01/01/2007');
  assert.equal(rp('2027-01-10T00:00:00'), '01/01/2010');
});
test('o que já foi publicado antes da pausa não muda', () => {
  assert.equal(rp('2026-12-01T12:59:00'), '18/08/2004');
  assert.equal(rp('2026-12-08T15:30:00'), '30/08/2006');
});
