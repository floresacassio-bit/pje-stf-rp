// Escape automático: tudo que entra em html`...` é escapado, exceto raw()
export class Raw { constructor(s) { this.s = s; } }
export const raw = s => new Raw(s);
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(esc).join('') : v == null ? '' : String(v).replace(/[&<>"']/g, c => MAP[c]);
export const html = (s, ...v) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? esc(v[i]) : ''), ''));
import { dataRP, fmtRP, ehRetro } from '../public/tempo.js';
// Data de RP (dd/mm/aaaa) de um instante real; vazio se o tempo do RP não corria naquele dia
// Data de RP + hora real ("24/05/2004, 14:14"): só o dia segue o tempo do RP; hora e minuto são os reais.
// Se o RP não corria naquele dia (pausa), devolve a data e a hora reais.
export const fmtRpHora = iso => {
  const rp = iso ? fmtRP(dataRP(Date.parse(iso))) : '';
  if (rp && ehRetro(Date.parse(iso))) { const r = dataRP(Date.parse(iso)); return rp + ', ' + String(r.h).padStart(2, '0') + ':' + String(r.m).padStart(2, '0'); }   // retroativa: hora como digitada (sem horário de verão histórico)
  return rp ? rp + ', ' + new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }) : fmt(iso);
};
// Dia off-RP (real, dd/mm/aaaa) do mesmo instante
export const fmtDiaReal = iso => iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '';
export const fmtRp = iso => iso ? fmtRP(dataRP(Date.parse(iso))) : '';
export const fmt = iso => iso ? new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' }) : '';

// Limpeza do texto formatado: só tags simples são mantidas.
// Aceita o que vem de Google Docs/Word: remove comentários, estilos e scripts, e converte
// <span style="font-weight:700"> em <b>, etc. (usa uma pilha para fechar cada tag no lugar certo).
const OK = new Set(['b', 'strong', 'i', 'em', 'u', 'p', 'div', 'br', 'ul', 'ol', 'li', 'span']);
const VAZIAS = new Set(['img', 'hr', 'input', 'wbr', 'col', 'area', 'embed', 'source', 'track', 'meta', 'link', 'base']);
const lixo = t => t
  .replace(/<!--[\s\S]*?-->/g, '').replace(/<!--[\s\S]*$/, '')
  .replace(/&lt;!--[\s\S]*?--&gt;/g, '') // comentário que já tinha sido gravado como texto
  .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '').replace(/<\?[\s\S]*?\?>/g, '').replace(/<!doctype[^>]*>/gi, '')
  .replace(/<(style|script|head|title|xml|template)\b[\s\S]*?<\/\1\s*>/gi, '');
const estilo = (attrs, k) => { const m = new RegExp('(?:^|[\\s;"\'])' + k + '\\s*:\\s*([^;"\']+)', 'i').exec(attrs); return m ? m[1].trim().toLowerCase() : ''; };
const negrito = v => /^(bold|bolder|[6-9]00)$/.test(v);
// Tags de saída (na ordem em que abrem) para uma tag de entrada
function traduz(tag, attrs) {
  const fw = estilo(attrs, 'font-weight'), fs = estilo(attrs, 'font-style'), td = estilo(attrs, 'text-decoration(?:-line)?');
  if (tag === 'b' || tag === 'strong') return fw && !negrito(fw) ? [] : ['b'];
  if (tag === 'i' || tag === 'em') return fs === 'normal' ? [] : ['i'];
  if (tag === 'u') return ['u'];
  if (tag === 'span') return [negrito(fw) && 'b', fs === 'italic' && 'i', td.includes('underline') && 'u'].filter(Boolean);
  if (/^h[1-6]$/.test(tag)) return ['p', 'b'];
  if (tag === 'p' || tag === 'div') { const a = estilo(attrs, 'text-align'); return [/^(left|center|right|justify)$/.test(a) ? `${tag} style="text-align:${a}"` : tag]; }
  return OK.has(tag) ? [tag] : [];
}
export function limpa(s = '') {
  if (s == null) s = '';   // null/undefined viravam o texto "null" (voto só em arquivo aparecia como "null")
  const pilha = [], fecha = e => e.out.slice().reverse().map(x => `</${x.split(' ')[0]}>`).join('');
  let r = String(lixo(String(s).slice(0, 50000))).replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([<>])/g, (m, sl, tag, attrs, lone) => {
    if (lone) return lone === '<' ? '&lt;' : '&gt;';
    tag = tag.toLowerCase();
    if (tag === 'br') return sl ? '' : '<br>';
    if (sl) {
      let k = pilha.length - 1; while (k >= 0 && pilha[k].t !== tag) k--;
      if (k < 0) return '';
      let o = ''; while (pilha.length > k) o += fecha(pilha.pop());
      return o;
    }
    if (VAZIAS.has(tag) || /\/\s*$/.test(attrs)) return '';
    const out = pilha.length < 60 ? traduz(tag, attrs) : [];
    pilha.push({ t: tag, out });
    return out.map(x => `<${x}>`).join('');
  });
  while (pilha.length) r += fecha(pilha.pop());
  return r;
}

// ---------- Limpeza do texto do editor de despachos (mais rico que limpa) ----------
// Mantém: negrito, itálico, sublinhado, riscado, sobrescrito/subscrito, links http(s), listas, parágrafos com classe
// (da lista abaixo) e alguns estilos de valor numérico (alinhamento, espaçamento, recuo, tamanho, cor, realce).
// Tudo o mais é descartado; o texto é sempre preservado.
const CLS_BLOCO = new Set(['d-ct', 'd-ci', 'd-em', 'd-tt', 'd-st', 'd-pn', 'd-ml', 'd-nr', 'd-vt', 'd-at']);
const CLS_SPAN = new Set(['d-vs', 'd-nvs']);
const attrDe = (attrs, nome) => { const m = new RegExp('(?:^|[\\s"\'/])' + nome + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(attrs); return m ? (m[1] ?? m[2] ?? '') : ''; };
const classesDe = (attrs, ok) => attrDe(attrs, 'class').split(/\s+/).filter(x => ok.has(x));
const decl = attrs => Object.fromEntries(attrDe(attrs, 'style').split(';').map(x => { const i = x.indexOf(':'); return i < 0 ? null : [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim().toLowerCase()]; }).filter(x => x && x[0]));
const hex2 = n => ('0' + Math.max(0, Math.min(255, n | 0)).toString(16)).slice(-2);
export function corOk(v) {
  v = String(v || '').trim().toLowerCase(); let m;
  if ((m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(v))) return m[1].length === 3 ? '#' + [...m[1]].map(x => x + x).join('') : v;
  if ((m = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(v))) { if (m[4] !== undefined && parseFloat(m[4]) === 0) return ''; return '#' + hex2(+m[1]) + hex2(+m[2]) + hex2(+m[3]); }
  return '';
}
const numCom = (v, un, min, max) => { const m = /^(-?\d{1,3}(?:\.\d{1,3})?)(cm|pt|em|px)$/.exec(v); if (!m || !un.includes(m[2])) return ''; const n = +m[1]; return n >= min && n <= max ? m[1] + m[2] : ''; };
const estiloBloco = d => {
  const o = [];
  if (/^(left|right|center|justify)$/.test(d['text-align'] || '')) o.push('text-align:' + d['text-align']);
  const lh = /^(\d(?:\.\d{1,2})?)$/.exec(d['line-height'] || ''); if (lh && +lh[1] >= 0.8 && +lh[1] <= 3) o.push('line-height:' + lh[1]);
  for (const k of ['margin-left', 'margin-right']) { const v = numCom(d[k] || '', ['cm', 'em', 'pt', 'px'], 0, 20); if (v) o.push(k + ':' + v); }
  for (const k of ['margin-top', 'margin-bottom']) { const v = numCom(d[k] || '', ['cm', 'em', 'pt', 'px'], 0, 6); if (v) o.push(k + ':' + v); }
  const ti = numCom(d['text-indent'] || '', ['cm', 'em', 'pt', 'px'], 0, 6); if (ti) o.push('text-indent:' + ti);
  return o.length ? ` style="${o.join(';')}"` : '';
};
function traduzDoc(tag, attrs) {
  const d = decl(attrs), fw = d['font-weight'] || '', fs = d['font-style'] || '', td = (d['text-decoration'] || '') + ' ' + (d['text-decoration-line'] || '');
  if (tag === 'b' || tag === 'strong') return fw && !negrito(fw) ? [] : ['b'];
  if (tag === 'i' || tag === 'em') return fs === 'normal' ? [] : ['i'];
  if (tag === 'u') return ['u'];
  if (tag === 's' || tag === 'strike' || tag === 'del') return ['s'];
  if (tag === 'sup' || tag === 'sub') return [tag];
  if (tag === 'a') { const h = attrDe(attrs, 'href').trim(); return /^https?:\/\/[^\s"'<>`\\]{1,1500}$/i.test(h) ? [`a href="${h}" target="_blank" rel="noopener noreferrer"`] : []; }
  if (tag === 'font') { const c = corOk(attrDe(attrs, 'color')); return c ? [`span style="color:${c}"`] : []; }
  if (tag === 'span') {
    const o = [], cl = classesDe(attrs, CLS_SPAN);
    if (negrito(fw)) o.push('b'); if (fs === 'italic') o.push('i'); if (td.includes('underline')) o.push('u'); if (td.includes('line-through')) o.push('s');
    if (/super/.test(d['vertical-align'] || '')) o.push('sup'); else if (/sub/.test(d['vertical-align'] || '')) o.push('sub');
    if ((d['font-variant'] || '').includes('small-caps') || (d['font-variant-caps'] || '').includes('small-caps')) cl.push('d-vs');
    const st = [], fz = /^(\d{1,2}(?:\.\d)?)(pt|px)$/.exec(d['font-size'] || ''); if (fz && +fz[1] >= 6 && +fz[1] <= 60) st.push('font-size:' + fz[1] + fz[2]);
    const c = corOk(d.color), bg = corOk(d['background-color'] || d.background); if (c && c !== '#000000') st.push('color:' + c); if (bg && bg !== '#ffffff') st.push('background-color:' + bg);
    if (cl.length || st.length) o.push('span' + (cl.length ? ` class="${[...new Set(cl)].join(' ')}"` : '') + (st.length ? ` style="${st.join(';')}"` : ''));
    return o;
  }
  if (/^h[1-6]$/.test(tag)) return ['p class="d-tt"'];
  if (tag === 'blockquote') return ['div class="d-ci"'];
  if (tag === 'p' || tag === 'div') { const cl = classesDe(attrs, CLS_BLOCO); return [tag + (cl.length ? ` class="${cl.join(' ')}"` : '') + estiloBloco(d)]; }
  if (tag === 'li') return ['li' + estiloBloco({ 'text-align': d['text-align'] })];
  if (tag === 'ul' || tag === 'ol') return [tag];
  return [];
}
export function limpaDoc(s = '') {
  if (s == null) s = '';
  const pilha = [], fecha = e => e.out.slice().reverse().map(x => `</${x.split(' ')[0]}>`).join('');
  let r = String(lixo(String(s).slice(0, 200000))).replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([<>])/g, (m, sl, tag, attrs, lone) => {
    if (lone) return lone === '<' ? '&lt;' : '&gt;';
    tag = tag.toLowerCase();
    if (tag === 'br') return sl ? '' : '<br>';
    if (sl) {
      let k = pilha.length - 1; while (k >= 0 && pilha[k].t !== tag) k--;
      if (k < 0) return '';
      let o = ''; while (pilha.length > k) o += fecha(pilha.pop());
      return o;
    }
    if (VAZIAS.has(tag) || /\/\s*$/.test(attrs)) return '';
    const out = pilha.length < 60 ? traduzDoc(tag, attrs) : [];
    pilha.push({ t: tag, out });
    return out.map(x => `<${x}>`).join('');
  });
  while (pilha.length) r += fecha(pilha.pop());
  return r;
}
export const sorteia = a => a[crypto.getRandomValues(new Uint32Array(1))[0] % a.length];
// Sorteio ponderado: peso(x) >= 0 para cada item; peso 0 nunca sai (salvo se todos forem 0: aí é sorteio simples)
export function sorteiaPeso(a, peso) {
  if (!a.length) return null;
  const w = a.map(x => Math.max(0, Number(peso(x)) || 0)), tot = w.reduce((s, x) => s + x, 0);
  if (!(tot > 0)) return sorteia(a);
  let r = crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296 * tot;
  for (let i = 0; i < a.length; i++) { if (r < w[i]) return a[i]; r -= w[i]; }
  return a[w.map(x => x > 0).lastIndexOf(true)];
}

// Sessão assinada (HMAC), sem banco
const enc = new TextEncoder();
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const key = s => crypto.subtle.importKey('raw', enc.encode(s), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
export async function assina(obj, secret) {
  const p = b64u(enc.encode(JSON.stringify(obj)));
  return p + '.' + b64u(await crypto.subtle.sign('HMAC', await key(secret), enc.encode(p)));
}
export async function confere(tok, secret) {
  try {
    const [p, s] = tok.split('.');
    if (!(await crypto.subtle.verify('HMAC', await key(secret), unb64u(s), enc.encode(p)))) return null;
    const o = JSON.parse(new TextDecoder().decode(unb64u(p)));
    return o.exp > Date.now() ? o : null;
  } catch { return null; }
}

// ---------- Senhas dos acessos institucionais (PBKDF2, sem Discord) ----------
const ALF = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 símbolos, sem I, O, 0, 1
export const canonSenha = s => String(s || '').replace(/[\s-]/g, '').toUpperCase().slice(0, 64);
export const novoSalt = () => b64u(crypto.getRandomValues(new Uint8Array(16)));
export const hashSenha = async (senha, salt) => b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64u(salt), iterations: 100000 }, await crypto.subtle.importKey('raw', enc.encode(canonSenha(senha)), 'PBKDF2', false, ['deriveBits']), 256));
export const iguais = (a, b) => { a = String(a); b = String(b); let d = a.length ^ b.length; for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0); return d === 0; };
// 12 caracteres sorteados sem viés (224 = 7 × 32), exibidos como XXXX-XXXX-XXXX
export function senhaAleatoria() {
  const o = [];
  while (o.length < 12) { const x = crypto.getRandomValues(new Uint8Array(1))[0]; if (x < 224) o.push(ALF[x % 32]); }
  return o.join('').replace(/(.{4})(?=.)/g, '$1-');
}

// Ato retroativo: a administração digita a data de RP (dd/mm/aaaa) e, se quiser, a hora (hh:mm). Devolve o instante a guardar
// (ISO com -03:00) ou null se estiver vazia; lança Error com a mensagem para o usuário se for inválida.
export const retroDe = (data, hora) => {
  const d = String(data || '').trim(); if (!d) return null;
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(d); if (!m) throw new Error('Data de RP inválida: use dd/mm/aaaa.');
  const [dd, mm, aa] = [+m[1], +m[2], +m[3]], h = String(hora || '').trim() || '12:00', t = /^(\d{1,2}):(\d{2})$/.exec(h);
  if (!t || +t[1] > 23 || +t[2] > 59) throw new Error('Hora inválida: use hh:mm.');
  const x = new Date(Date.UTC(aa, mm - 1, dd));
  if (x.getUTCFullYear() !== aa || x.getUTCMonth() !== mm - 1 || x.getUTCDate() !== dd) throw new Error('Essa data não existe no calendário.');
  const iso = `${String(aa).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}T${String(+t[1]).padStart(2, '0')}:${t[2]}:00-03:00`;
  if (!ehRetro(Date.parse(iso))) throw new Error('A data retroativa deve ser de antes de 2026 (é a data de RP do ato).');
  if (aa < 1900) throw new Error('Ano inválido.');
  return new Date(iso).toISOString();
};
