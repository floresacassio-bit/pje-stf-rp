// Tempo do RP ("Tabela de Tempo do RP"): régua corrida em que cada dia de jogo cobre um único ano de RP,
// cada ano ocupa 3 ou 4 dias de jogo e há uma data exata de RP a cada 30 minutos.
// O servidor pode ficar parado (pausa): os dias de pausa não contam.
// RECESSO (fim de ano): também não conta dia de jogo, mas o RP não "some": a data fica congelada no último instante
// do dia anterior ao recesso, e quando o jogo volta cada dia de jogo é o que, sem o recesso, ficaria 14 dias antes.
// Usado pelo servidor (import) e pelo navegador (relogio.js); por isso não tem dependências.

export const INICIO = '2026-11-01';              // 1º dia de jogo (01/01/2002 de RP, 00:00)
export const ANO_INICIAL = 2002;
export const PAUSAS = [['2026-11-08', '2026-11-29']]; // [primeiro, último] dia sem contagem (inclusive)
export const RECESSOS = [['2026-12-20', '2026-12-29']];   // encurtado: o RP voltou em 30/12/2026 às 21:00 (PAUSA_MANUAL.ate) // [primeiro, último] dia do recesso (inclusive); o RP fica parado
// PAUSA MANUAL (servidor parado por tempo indeterminado): a data de RP fica congelada na data calculada para `de`.
// Ao retomar, troque `ate` pelo instante em que o RP voltou (ex.: '2027-01-03T08:00:00-03:00'): o relógio continua DA data
// congelada e todo o tempo real parado é descontado (a parte que já caía em PAUSAS/RECESSOS não é descontada duas vezes).
// Sem pausa manual: PAUSA_MANUAL = null. Mesma regra do bot (arauto) — mantenha os dois iguais.
export const PAUSA_MANUAL = { de: '2026-12-09T21:00:00-03:00', ate: '2026-12-30T21:00:00-03:00' };   // retomada: 30/12/2026 às 21:00, em 20/12/2006
const EX = PAUSA_MANUAL && { de: Date.parse(PAUSA_MANUAL.de), ate: PAUSA_MANUAL.ate ? Date.parse(PAUSA_MANUAL.ate) : Infinity };
const DIAS_ANO = { 2002: 3, 2003: 3 };           // dias de jogo por ano; a partir de 2004: par = 4, ímpar = 3
export const diasDoAno = a => DIAS_ANO[a] || (a % 2 === 0 ? 4 : 3);
const bissexto = a => (a % 4 === 0 && a % 100 !== 0) || a % 400 === 0;
const MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const p2 = n => String(n).padStart(2, '0');
const dia0 = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5; // dias desde 1970 de um "aaaa-mm-dd"

// Data e hora de Brasília (UTC−3, sem horário de verão) de um instante
export const brasilia = ms => { const d = new Date(ms - 3 * 36e5); return { dia: d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()), h: d.getUTCHours(), m: d.getUTCMinutes() }; };

const PARADAS = [...PAUSAS, ...RECESSOS].sort((x, y) => (x[0] < y[0] ? -1 : 1)); // dias em que o contador de dias de jogo não anda
const diaStr = n => new Date(n * 864e5).toISOString().slice(0, 10);

// Minutos de tempo real parado pela pausa manual até o instante ms, fora dos dias que já não contavam (PARADAS)
const descontoMin = ms => {
  if (!EX || !Number.isFinite(EX.de) || !(ms > EX.de)) return 0;
  const fim = Math.min(ms, EX.ate), BRT = 3 * 36e5;
  let t = fim - EX.de;
  for (const [a, b] of PARADAS) { const o = Math.min(fim, (dia0(b) + 1) * 864e5 + BRT) - Math.max(EX.de, dia0(a) * 864e5 + BRT); if (o > 0) t -= o; }
  return Math.floor(t / 6e4);
};

// Recesso em vigor num dia ("aaaa-mm-dd"): { de, ate (último dia), retoma (1º dia de jogo depois dele) } ou null
export const recessoDoDia = dia => {
  for (const [a, b] of RECESSOS) if (dia >= a && dia <= b) return { de: a, ate: b, retoma: diaStr(dia0(b) + 1) };
  return null;
};

// Número do dia de jogo (0 = primeiro dia); null se for dia de pausa ou anterior ao início
export const diaDeJogo = dia => {
  let g = dia0(dia) - dia0(INICIO);
  if (g < 0) return null;
  for (const [a, b] of PARADAS) {
    const ia = dia0(a), ib = dia0(b), x = dia0(dia);
    if (x >= ia && x <= ib) return null;
    if (x > ib) g -= ib - ia + 1;
  }
  return g;
};

// DATA RETROATIVA: a administração pode lançar atos "no passado" digitando a própria data de RP (calculada por fora).
// Essa data é guardada como está, num instante de antes de 2026 (o RP só começou em 2026, então nenhum instante real cai aí):
// dataRP devolve os mesmos campos do calendário, sem passar pela régua de tempo.
export const LIMITE_RETRO = Date.parse('2026-01-01T00:00:00-03:00');
export const ehRetro = ms => Number.isFinite(ms) && ms < LIMITE_RETRO;

// Data de RP de um instante (ms). Devolve null durante pausas ou antes do início.
export const dataRP = ms => {
  if (!Number.isFinite(ms)) return null;
  if (ehRetro(ms)) { const { dia, h, m } = brasilia(ms); return { ano: +dia.slice(0, 4), mes: +dia.slice(5, 7), dia: +dia.slice(8, 10), h, m, real: dia, retro: true }; }
  if (EX && Number.isFinite(EX.de) && ms >= EX.de && ms < EX.ate) {   // pausa manual: congelado na data de `de`
    const c = brasilia(EX.de), base = calcula(c.dia, c.h, c.m);
    return base && { ...base, recesso: true, pausa: true, retoma: EX.ate === Infinity ? null : brasilia(EX.ate).dia };
  }
  const { dia, h, m } = brasilia(ms), rec = recessoDoDia(dia);
  if (rec) {   // recesso: a data de RP fica no último instante (23:30) do dia anterior ao recesso; h e m seguem o relógio real
    const base = calcula(diaStr(dia0(rec.de) - 1), 23, 30, descontoMin(dia0(rec.de) * 864e5 + 3 * 36e5 - 30 * 60e3));
    return base && { ...base, h, m, real: dia, recesso: true, retoma: rec.retoma };
  }
  return calcula(dia, h, m, descontoMin(ms));
};

const calcula = (dia, h, m, desc = 0) => {
  let g = diaDeJogo(dia);
  if (g === null) return null;
  if (desc) { const t = g * 1440 + h * 60 + m - desc; if (t < 0) return null; g = Math.floor(t / 1440); h = Math.floor((t % 1440) / 60); m = t % 60; }
  let ano = ANO_INICIAL, resto = g;
  while (resto >= diasDoAno(ano)) { resto -= diasDoAno(ano); ano++; }
  const n = diasDoAno(ano) * 48, k = resto * 48 + h * 2 + (m >= 30 ? 1 : 0);
  let doy = Math.floor(k * (bissexto(ano) ? 366 : 365) / n) + 1, mes = 0;
  const mm = MES.slice(); if (bissexto(ano)) mm[1] = 29;
  while (doy > mm[mes]) { doy -= mm[mes]; mes++; }
  return { ano, mes: mes + 1, dia: doy, diaDoAno: resto + 1, diasNoAno: diasDoAno(ano), h, m, real: dia };
};

export const fmtRP = r => r ? p2(r.dia) + '/' + p2(r.mes) + '/' + r.ano : '';
const dBR = d => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);
// Texto do relógio do cabeçalho: a data de RP (com "recesso" quando o tempo está parado por isso)
export const rotuloRP = r => r ? fmtRP(r) + (r.pausa ? ' · pausado' : r.recesso ? ' · recesso' : '') : 'tempo parado';
export const avisoRecesso = r => r && r.pausa ? 'Servidor em recesso — tempo do RP parado por tempo indeterminado' + (r.retoma ? ' (previsão de retorno: ' + dBR(r.retoma) + ')' : '') : r && r.recesso ? 'Recesso — tempo do RP parado até ' + dBR(r.retoma) : '';
const NOMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const extensoRP = r => r ? r.dia + (r.dia === 1 ? 'º' : '') + ' de ' + NOMES[r.mes - 1] + ' de ' + r.ano : '';
