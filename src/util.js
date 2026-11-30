// Escape automático: tudo que entra em html`...` é escapado, exceto raw()
export class Raw { constructor(s) { this.s = s; } }
export const raw = s => new Raw(s);
const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(esc).join('') : v == null ? '' : String(v).replace(/[&<>"']/g, c => MAP[c]);
export const html = (s, ...v) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? esc(v[i]) : ''), ''));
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
