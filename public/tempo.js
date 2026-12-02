// Tempo do RP ("Tabela de Tempo do RP"): régua corrida em que cada dia de jogo cobre um único ano de RP,
// cada ano ocupa 3 ou 4 dias de jogo e há uma data exata de RP a cada 30 minutos.
// O servidor pode ficar parado (pausa): os dias de pausa não contam.
// Usado pelo servidor (import) e pelo navegador (relogio.js); por isso não tem dependências.

export const INICIO = '2026-11-01';              // 1º dia de jogo (01/01/2002 de RP, 00:00)
export const ANO_INICIAL = 2002;
export const PAUSAS = [['2026-11-08', '2026-11-29']]; // [primeiro, último] dia sem contagem (inclusive)
const DIAS_ANO = { 2002: 3, 2003: 3 };           // dias de jogo por ano; a partir de 2004: par = 4, ímpar = 3
export const diasDoAno = a => DIAS_ANO[a] || (a % 2 === 0 ? 4 : 3);
const bissexto = a => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
const MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const p2 = n => String(n).padStart(2, '0');
const dia0 = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5; // dias desde 1970 de um "aaaa-mm-dd"

// Data e hora de Brasília (UTC−3, sem horário de verão) de um instante
export const brasilia = ms => { const d = new Date(ms - 3 * 36e5); return { dia: d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()), h: d.getUTCHours(), m: d.getUTCMinutes() }; };

// Número do dia de jogo (0 = primeiro dia); null se for dia de pausa ou anterior ao início
export const diaDeJogo = dia => {
  let g = dia0(dia) - dia0(INICIO);
  if (g < 0) return null;
  for (const [a, b] of PAUSAS) {
    const ia = dia0(a), ib = dia0(b), x = dia0(dia);
    if (x >= ia && x <= ib) return null;
    if (x > ib) g -= ib - ia + 1;
  }
  return g;
};

// Data de RP de um instante (ms). Devolve null durante pausas ou antes do início.
export const dataRP = ms => {
  if (!Number.isFinite(ms)) return null;
  const { dia, h, m } = brasilia(ms), g = diaDeJogo(dia);
  if (g === null) return null;
  let ano = ANO_INICIAL, resto = g;
  while (resto >= diasDoAno(ano)) { resto -= diasDoAno(ano); ano++; }
  const n = diasDoAno(ano) * 48, k = resto * 48 + h * 2 + (m >= 30 ? 1 : 0);
  let doy = Math.floor(k * (bissexto(ano) ? 366 : 365) / n) + 1, mes = 0;
  const mm = MES.slice(); if (bissexto(ano)) mm[1] = 29;
  while (doy > mm[mes]) { doy -= mm[mes]; mes++; }
  return { ano, mes: mes + 1, dia: doy, diaDoAno: resto + 1, diasNoAno: diasDoAno(ano), h, m, real: dia };
};

export const fmtRP = r => r ? p2(r.dia) + '/' + p2(r.mes) + '/' + r.ano : '';
const NOMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const extensoRP = r => r ? r.dia + (r.dia === 1 ? 'º' : '') + ' de ' + NOMES[r.mes - 1] + ' de ' + r.ano : '';
