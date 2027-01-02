import { baixaStmt } from './conclusos.js';
import { html, raw, fmt, limpa, limpaDoc } from './util.js';
import { dataRP } from '../public/tempo.js';
import { ehCom, estadoComOk, docComHtml, cssComPagina } from './comdoc.js';
import { pagina, voltar, MIN, NUM, RESP, generoMin, ehPGR as ehPGRf, nomeClasse, polosDe } from './layout.js';

// ---------- Editor de despachos do(a) relator(a) ----------
// O documento segue o padrão do STF: A4, margens 4 cm (esq.) e 2 cm, Palatino 13 pt, cabeçalho em versalete com
// RELATOR / REQTE.(S) / ADV.(A/S)…, corpo justificado com recuo de 1 cm, fecho e assinatura centralizada.
// O estado do documento é um JSON simples (título, linhas do cabeçalho, corpo em HTML limpo, data, assinatura);
// o HTML final é sempre montado aqui no servidor, a partir de partes já filtradas.

export const TIPOS = ['DESPACHO', 'DECISÃO MONOCRÁTICA', 'DECISÃO LIMINAR', 'EXTINÇÃO SEM RESOLUÇÃO DO MÉRITO', 'OUTRO'];
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
// Data de hoje no RP (tabela de tempo); se o tempo do RP estiver parado, a data real
export const hojeIso = () => { const r = dataRP(Date.now()), z = n => String(n).padStart(2, '0'); return r ? `${r.ano}-${z(r.mes)}-${z(r.dia)}` : new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }); };
export const dataExtenso = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); if (!m) return ''; const d = +m[3]; return `${d === 1 ? '1º' : d} de ${MESES[+m[2] - 1] || ''} de ${m[1]}`; };

// Nomes digitados em CAIXA ALTA viram "Nome Próprio" (o versalete do cabeçalho depende das iniciais maiúsculas)
const PART = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas', 'a', 'o', 'para', 'por', 'com', 'ao', 'aos']);
const SIGLAS = new Set(['PGR', 'AGU', 'STF', 'STJ', 'TSE', 'TCU', 'CNJ', 'OAB', 'PT', 'PL', 'PSD', 'PSDB', 'PMDB', 'MDB', 'PP', 'PSB', 'PDT', 'PTB', 'PSOL', 'PCB', 'PFL', 'PPS', 'DEM', 'UNE', 'CUT', 'BC', 'CPI', 'INSS', 'PF', 'MPF', 'MPU', 'DF', 'RJ', 'SP', 'MG']);
export const tc = s => {
  s = String(s || '').trim(); if (/[a-zà-ÿ]/.test(s)) return s;
  const cap = w => w.toLowerCase().replace(/[a-zà-ÿ]/, x => x.toUpperCase());
  return s.split(/(\s+)/).map((w, i) => {
    if (/^\s*$/.test(w)) return w;
    if (SIGLAS.has(w.replace(/[^A-ZÀ-Ý]/g, ''))) return w;
    if (i > 0 && PART.has(w.toLowerCase())) return w.toLowerCase();
    return w.split('-').map(x => SIGLAS.has(x.replace(/[^A-ZÀ-Ý]/g, '')) ? x : cap(x)).join('-');
  }).join('');
};

// Rótulos do cabeçalho conforme o polo da classe (REQTE.(S), INTDO.(A/S)…)
const SIGLA_POLO = { requerente: 'Reqte.(s)', requerido: 'Reqdo.(a/s)', interessado: 'Intdo.(a/s)', autor: 'Autor(a/s)(es)', 'autor/querelante': 'Autor(a/s)(es)', 'réu': 'Réu(é)(s)', 'réu/querelado': 'Réu(é)(s)', agravante: 'Agte.(s)', agravado: 'Agdo.(a/s)', arguente: 'Argte.(s)', arguido: 'Argdo.(a/s)', comunicante: 'Comunicante(s)', suscitante: 'Suscte.(s)', suscitado: 'Suscdo.(a/s)', extraditando: 'Extdo.(a/s)', impetrante: 'Impte.(s)', 'impetrante/paciente': 'Impte.(s)', impetrado: 'Impdo.(a/s)', coator: 'Coator(a/s)(es)', investigado: 'Invest.(a/s)', proponente: 'Propte.(s)', reclamante: 'Reclte.(s)', 'reclamado/interessado/beneficiário': 'Recldo.(a/s)', recorrente: 'Recte.(s)', recorrido: 'Recdo.(a/s)' };
const siglaPolo = n => SIGLA_POLO[String(n || '').toLowerCase()] || String(n || '') + '(s)';
export const clean = (s, n) => String(s ?? '').replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- Dados do processo ----------
export async function dadosProcesso(db, p) {
  const partes = (await db.prepare('SELECT * FROM partes WHERE processo_id=? ORDER BY id').bind(p.id).all()).results;
  const adv = p.perfil_id ? await db.prepare('SELECT p.*, i.funcao FROM perfis p LEFT JOIN institucionais i ON i.perfil_id=p.id WHERE p.id=?').bind(p.perfil_id).first() : null;
  const habs = (await db.prepare('SELECT x.*, i.funcao FROM habilitacoes h JOIN perfis x ON x.id=h.perfil_id LEFT JOIN institucionais i ON i.perfil_id=x.id WHERE h.processo_id=? ORDER BY h.id').bind(p.id).all()).results;
  return { partes, adv, habs };
}
const ehPGR = x => ehPGRf(x.funcao);

// Cabeçalho padrão: relator, polo ativo, advogados, polo passivo, procuradorias (AGU…) e PGR por último
export function cabecalhoPadrao(p, d, relNome, genero) {
  const [pa, pp] = polosDe(p.classe), L = [];
  const nomes = polo => d.partes.filter(x => x.polo === polo).map(x => tc(x.nome));
  L.push({ k: genero === 'f' ? 'Relatora' : 'Relator', v: 'Min. ' + tc(relNome) });
  if (pa) for (const n of nomes('autor')) L.push({ k: siglaPolo(pa), v: n });
  const todos = [d.adv, ...d.habs].filter(Boolean);
  for (const x of todos) if (!x.funcao) L.push({ k: 'Adv.(a/s)', v: tc(x.nome) });
  if (pp) for (const n of nomes('requerido')) L.push({ k: siglaPolo(pp), v: n });
  for (const x of todos) if (x.funcao && !ehPGR(x) && x.funcao !== 'Advogado') L.push({ k: 'Proc.(a/s)(es)', v: tc(x.funcao) });
  for (const x of todos) if (x.funcao && ehPGR(x) && !d.partes.some(q => ehPGRf(q.nome))) L.push({ k: 'Proc.(a/s)(es)', v: 'Procurador-Geral da República' });
  return L;
}
export const lista = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' e ' + a[a.length - 1];

function estadoPadrao(p, d, relNome, tipo = 'DESPACHO', genero = 'm') {
  const data = hojeIso();
  const aut = d.partes.filter(x => x.polo === 'autor').map(x => tc(x.nome)), req = d.partes.filter(x => x.polo === 'requerido').map(x => tc(x.nome));
  const abre = `Trata-se de ${nomeClasse(p.classe)}${aut.length ? ' ajuizada por ' + lista(aut) : ''}${req.length ? ', em face de ' + lista(req) : ''}${p.liminar ? ', com pedido de medida liminar' : ''}.`;
  return {
    v: 1, tipo, tipoLivre: '', genero, esp: 0, data,
    dt: `${nomeClasse(p.classe)} ${NUM(p.numero)} Distrito Federal`,
    linhas: cabecalhoPadrao(p, d, relNome, genero),
    corpo: `<p class="d-ct">${tipo === 'DESPACHO' ? 'DESPACHO' : 'DECISÃO'}:</p><p class="d-pn">${esc(abre)}</p><p class="d-pn"><br></p><p>Publique-se. Intimem-se.</p>`,
    dd: `Brasília, ${dataExtenso(data)}.`,
    ass: { cargo: genero === 'f' ? 'Ministra' : 'Ministro', nome: tc(relNome), funcao: genero === 'f' ? 'Relatora' : 'Relator', nota: 'Documento assinado digitalmente' },
  };
}

// Valida e limpa o que vem do navegador. Devolve null se o formato estiver errado.
export function estadoOk(b) {
  if (!b || typeof b !== 'object') return null;
  const tipo = TIPOS.includes(b.tipo) ? b.tipo : 'DESPACHO';
  const linhas = (Array.isArray(b.linhas) ? b.linhas : []).slice(0, 80).map(l => ({ k: clean(l && l.k, 60), v: clean(l && l.v, 400) })).filter(l => l.k || l.v);
  const a = b.ass && typeof b.ass === 'object' ? b.ass : {};
  return {
    v: 1, tipo, tipoLivre: clean(b.tipoLivre, 80), genero: b.genero === 'f' ? 'f' : 'm', esp: b.esp ? 1 : 0,
    data: /^\d{4}-\d{2}-\d{2}$/.test(b.data || '') ? b.data : hojeIso(),
    dt: clean(b.dt, 300), linhas, corpo: limpaDoc(String(b.corpo || '')), dd: clean(b.dd, 200),
    ass: { cargo: clean(a.cargo, 40), nome: clean(a.nome, 120), funcao: clean(a.funcao, 60), nota: clean(a.nota, 120) },
  };
}

// HTML do documento (igual no editor, na visualização e na impressão). editavel = campos editáveis do editor.
export function docHtml(s, editavel = false) {
  const ed = (r, extra = '') => editavel ? raw(` data-r="${r}" contenteditable="plaintext-only" spellcheck="true" ${extra}`) : '';
  const ass = s.ass || {}, voto = s.tipo === 'VOTO';   // o voto não leva data nem assinatura: termina em "É como voto."
  const cab = html`<div class="d-cab" ${editavel ? raw('data-r="dh"') : ''}><p class="d-tit"${ed('dt')}>${s.dt}</p>${(s.linhas || []).map((l, i) => html`<div class="d-lin"><span class="d-rot"${ed('k' + i)}>${l.k}</span><span class="d-val"${ed('v' + i)}>${l.v}</span></div>`)}</div>`;
  const corpo = html`<div class="d-corpo"${editavel ? raw(' data-r="corpo" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Texto do documento" spellcheck="true"') : ''}>${raw(limpaDoc(s.corpo || ''))}</div>`;
  const fecho = voto ? '' : html`${s.dd || editavel ? html`<p class="d-data"${ed('dd')}>${s.dd}</p>` : ''}<div class="d-ass"><p>${editavel ? html`<span class="d-cargo"${ed('ass-cargo')}>${ass.cargo}</span>` : ass.cargo} ${editavel ? html`<b class="d-vs"${ed('ass-nome')}>${ass.nome}</b>` : html`<b class="d-vs">${ass.nome}</b>`}</p><p${editavel ? ed('ass-funcao') : ''}>${ass.funcao}</p>${ass.nota || editavel ? html`<p><i${ed('ass-nota')}>${ass.nota}</i></p>` : ''}</div>`;
  return html`<div class="doc${s.esp ? ' d-esp' : ''}${voto ? ' d-voto' : ''}">${cab}${corpo}${fecho}</div>`;
}

// ---------- Barra de ferramentas ----------
const SV = d => raw(`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`);
const bt = (act, rot, inner, ex = '') => html`<button type="button" class="tbn" data-act="${act}" title="${rot}" aria-label="${rot}" ${raw(ex)}>${inner}</button>`;
const SW_COR = ['#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cc0000', '#e69138', '#bf9000', '#38761d', '#134f5c', '#1155cc', '#351c75', '#741b47', '#a61c00', '#0b5394', '#274e13'];
const SW_REALCE = ['#ffff00', '#b6f5a0', '#a8e6ff', '#ffc9e0', '#ffd699', '#d9d9d9'];
const SIMBOLOS = ['§', '¶', 'º', 'ª', '“', '”', '‘', '’', '–', '—', '…', '°', '±', '²', '³', '½', '«', '»', '•'];
const FORMULAS = ['Publique-se.', 'Intimem-se.', 'Cumpra-se.', 'Oficie-se.', 'Certifique-se.', 'Brasília,', 'Dê-se vista à Procuradoria-Geral da República.', 'Dê-se ciência à Advocacia-Geral da União.', 'Solicitem-se informações, no prazo de 10 (dez) dias.', 'À Secretaria Judiciária, para as providências cabíveis.', 'Após, voltem-me conclusos.', 'Breve relato. Decido.'];
const pop = (id, corpo) => html`<div class="pop" data-pop="${id}" hidden>${corpo}</div>`;
const sw = (arr, act) => arr.map(c => html`<button type="button" class="sw" data-act="${act}" data-val="${c}" style="background:${c}" title="${c}" aria-label="Cor ${c}"></button>`);

export function barra(dados, o = {}) {
  const sep = raw('<span class="sp1" aria-hidden="true"></span>');
  return html`<div class="tl2" role="toolbar" aria-label="Formatação do texto">
${bt('undo', 'Desfazer (Ctrl+Z)', SV('<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'))}${bt('redo', 'Refazer (Ctrl+Y)', SV('<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>'))}${sep}
<select class="se" data-act="estilo" aria-label="Estilo do parágrafo" title="Estilo do parágrafo"><option value="">Parágrafo</option><option value="d-pn">Parágrafo numerado</option><option value="d-nr">Parágrafo sem recuo</option><option value="d-tt">Título de seção</option><option value="d-st">Subtítulo</option><option value="d-ci">Citação (recuada)</option><option value="d-em">Ementa</option><option value="d-ct">Título centralizado</option><option value="d-ml">O Senhor Ministro…</option>${o.voto ? raw('<option value="d-vt">VOTO (título centralizado)</option>') : ''}${o.com ? raw('<option value="d-at">Aviso (texto menor)</option>') : ''}</select>
<select class="se tam" data-act="tam" aria-label="Tamanho da fonte (pt)" title="Tamanho da fonte (pt)">${[9, 10, 11, 12, 13, 14, 16, 18, 20, 24].map(n => html`<option value="${n}" ${n === (o.tam || 13) ? raw('selected') : ''}>${n}</option>`)}</select>${sep}
${bt('bold', 'Negrito (Ctrl+B)', raw('<b>B</b>'))}${bt('italic', 'Itálico (Ctrl+I)', raw('<i>I</i>'))}${bt('underline', 'Sublinhado (Ctrl+U)', raw('<u>U</u>'))}${bt('strikeThrough', 'Riscado', raw('<s>S</s>'))}${bt('versalete', 'Versalete (letras maiúsculas pequenas)', raw('<span class="vsb">Aa</span>'))}${bt('superscript', 'Sobrescrito', raw('x<sup>2</sup>'))}${bt('subscript', 'Subscrito', raw('x<sub>2</sub>'))}${sep}
<span class="pw">${bt('cor', 'Cor do texto', raw('<span class="ac1">A<i class="bar" data-bar="cor"></i></span>'), 'aria-haspopup="true"')}${pop('cor', html`<div class="swg">${sw(SW_COR, 'cor-v')}</div><button type="button" class="bl" data-act="cor-v" data-val="">Automática</button>`)}</span>
<span class="pw">${bt('realce', 'Cor de realce', SV('<path d="M9 11l6 6-5 2-4 1 1-4z"/><path d="M14 6l4 4"/>'), 'aria-haspopup="true"')}${pop('realce', html`<div class="swg">${sw(SW_REALCE, 'realce-v')}</div><button type="button" class="bl" data-act="realce-v" data-val="">Sem realce</button>`)}</span>${sep}
<span class="pw">${bt('link', 'Inserir link (Ctrl+K)', SV('<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>'), 'aria-haspopup="true"')}${pop('link', html`<label>Texto<input data-f="lk-txt" autocomplete="off"></label><label>Link (https://…)<input data-f="lk-url" type="url" autocomplete="off" placeholder="https://"></label><p class="pbt"><button type="button" class="btn" data-act="lk-ok">Aplicar</button><button type="button" class="bs" data-act="lk-rm">Remover link</button></p>`)}</span>${sep}
${bt('justifyLeft', 'Alinhar à esquerda', SV('<path d="M3 5h18M3 9h11M3 13h18M3 17h11"/>'))}${bt('justifyCenter', 'Centralizar', SV('<path d="M3 5h18M7 9h10M3 13h18M7 17h10"/>'))}${bt('justifyRight', 'Alinhar à direita', SV('<path d="M3 5h18M10 9h11M3 13h18M10 17h11"/>'))}${bt('justifyFull', 'Justificar', SV('<path d="M3 5h18M3 9h18M3 13h18M3 17h18"/>'))}${sep}
${bt('insertUnorderedList', 'Lista com marcadores', SV('<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>'))}${bt('insertOrderedList', 'Lista numerada', raw('<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 6h11M10 12h11M10 18h11" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/><text x="2" y="8" font-size="7" fill="currentColor" font-family="sans-serif">1</text><text x="2" y="14" font-size="7" fill="currentColor" font-family="sans-serif">2</text><text x="2" y="20" font-size="7" fill="currentColor" font-family="sans-serif">3</text></svg>'))}${bt('outdent', 'Diminuir recuo', SV('<path d="M3 5h18M11 10h10M11 15h10M3 20h18M7 9l-4 3 4 3z"/>'))}${bt('indent', 'Aumentar recuo', SV('<path d="M3 5h18M11 10h10M11 15h10M3 20h18M3 9l4 3-4 3z"/>'))}${sep}
<span class="pw">${bt('espaco', 'Espaçamento entre linhas e parágrafos', SV('<path d="M21 6h-9M21 12h-9M21 18h-9M6 4v16M3 7l3-3 3 3M3 17l3 3 3-3"/>'), 'aria-haspopup="true"')}${pop('espaco', html`<div class="ph1">Entre linhas</div><div class="lnh">${['1', '1.15', '1.5', '2'].map(v => html`<button type="button" class="bs" data-act="lh" data-val="${v}">${v.replace('.', ',')}</button>`)}<button type="button" class="bs" data-act="lh" data-val="">Padrão</button></div><div class="ph1">Espaço antes do parágrafo</div><div class="lnh">${['0', '6', '12', '19.5'].map(v => html`<button type="button" class="bs" data-act="mt" data-val="${v}">${v === '19.5' ? '1 linha' : v + ' pt'}</button>`)}<button type="button" class="bs" data-act="mt" data-val="">Padrão</button></div><div class="ph1">Espaço depois do parágrafo</div><div class="lnh">${['0', '6', '12', '19.5'].map(v => html`<button type="button" class="bs" data-act="mb" data-val="${v}">${v === '19.5' ? '1 linha' : v + ' pt'}</button>`)}<button type="button" class="bs" data-act="mb" data-val="">Padrão</button></div><div class="ph1">Primeira linha</div><div class="lnh"><button type="button" class="bs" data-act="recuo1">Alternar recuo de 1 cm</button></div>`)}</span>
${bt('limpar', 'Limpar formatação', SV('<path d="M4 7V4h16v3M9 20h6M12 4v16"/><path d="M15 15l6 6M21 15l-6 6"/>'))}${sep}
<span class="pw">${bt('inserir', 'Inserir símbolos, fórmulas e dados do processo', raw('<span class="ins">Inserir ▾</span>'), 'aria-haspopup="true"')}${pop('inserir', html`<div class="ph1">Símbolos</div><div class="simb">${SIMBOLOS.map(x => html`<button type="button" class="bs" data-act="ins" data-val="${x}">${x}</button>`)}</div><div class="ph1">${o.rotFormulas || 'Fórmulas do despacho'}</div><div class="frm">${(o.formulas || FORMULAS).map(x => html`<button type="button" class="bl" data-act="ins" data-val="${x}">${x}</button>`)}</div><div class="ph1">Dados do processo</div><div class="frm">${dados.map(([r, v]) => html`<button type="button" class="bl" data-act="ins" data-val="${v}">${r}: <b>${v}</b></button>`)}</div>`)}</span>
</div>`;
}

// ---------- Rotas ----------
let tabDocs;
export const garanteDocs = db => tabDocs ||= db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS documentos(id INTEGER PRIMARY KEY AUTOINCREMENT, andamento_id INTEGER NOT NULL UNIQUE REFERENCES andamentos(id) ON DELETE CASCADE, processo_id INTEGER NOT NULL, tipo TEXT NOT NULL, estado TEXT NOT NULL, criado TEXT NOT NULL)'),
  db.prepare("CREATE TABLE IF NOT EXISTS rascunhos(processo_id INTEGER NOT NULL, ministro_id INTEGER NOT NULL, tipo TEXT NOT NULL DEFAULT 'despacho', dados TEXT NOT NULL, atualizado TEXT NOT NULL, PRIMARY KEY(processo_id, ministro_id, tipo))"),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_doc_p ON documentos(processo_id)'),
]).catch(e => { tabDocs = null; throw e; });
export const processosComDoc = async (db, pid) => { await garanteDocs(db); return new Set((await db.prepare('SELECT andamento_id FROM documentos WHERE processo_id=?').bind(pid).all()).results.map(x => x.andamento_id)); };

export function registraDespacho(app, d) {
  const { volta, mov, log, podeVer } = d;
  const carrega = (db, n) => db.prepare('SELECT p.*, m.nome AS relator, m.presidente AS rel_pres FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.numero=?').bind(n).first();
  const podeRedigir = (u, p) => !!u && !u.pendente && (u.admin || (u.ministro && u.ministro.id === p.relator_id));
  const negado = c => c.text('Acesso negado: só o(a) relator(a) do processo (ou a administração) redige despachos aqui.', 403);
  const classeCss = p => String(p.classe).replace(/[^A-Za-z0-9 .\-]/g, '').toUpperCase() + ' ' + NUM(p.numero);
  // Página A4 como nos despachos do STF: margens 4 cm (esq.) e 2 cm; a partir da 2ª página, “CLASSE N / DF” em versalete no alto e o número no canto inferior direito
  const cssPagina = p => html`<style>@page{size:A4;margin:3.9cm 2cm 2.5cm 4cm;@top-left{content:"${raw(classeCss(p))} / DF";font:700 10.4pt 'PJe Pagella',serif;font-variant:small-caps;vertical-align:top;padding-top:2.2cm}@bottom-right{content:counter(page);font:10.4pt 'PJe Pagella',serif;vertical-align:top;padding-top:.5cm}@top-center{content:url(/img/stf-titulo.svg);vertical-align:top;padding:.14cm 1.64cm 0 0}}@page :first{margin-top:3.5cm;@top-left{content:none}@bottom-right{content:none}}</style>`;

  app.get('/processo/:n/despacho', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10);
    const p = await carrega(db, n);
    if (!p) return pagina(c, 'Processo não encontrado', 'Processo', html`<div class="cd">Processo não encontrado.</div>`, 404);
    if (!podeRedigir(u, p)) return negado(c);
    await garanteDocs(db);
    const dp = await dadosProcesso(db, p);
    const rasc = await db.prepare("SELECT dados, atualizado FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo='despacho'").bind(p.id, p.relator_id || 0).first();
    let est = null; try { est = rasc ? estadoOk(JSON.parse(rasc.dados)) : null; } catch { est = null; }
    const padrao = estadoPadrao(p, dp, p.relator || '', 'DESPACHO', 'm');
    const s = est || padrao;
    const nomesAut = dp.partes.filter(x => x.polo === 'autor').map(x => tc(x.nome)), nomesReq = dp.partes.filter(x => x.polo === 'requerido').map(x => tc(x.nome));
    const [pa, pp] = polosDe(p.classe);
    const dados = [['Abertura “O Senhor Ministro…”', 'O Senhor Ministro ' + tc(p.relator || '') + ':'], ['Processo', `${p.classe} ${NUM(p.numero)}`], ['Classe', nomeClasse(p.classe)], ['Relator(a)', 'Min. ' + tc(p.relator || '')], ['Autuação', fmt(p.autuado_em).split(',')[0] || ''], ['Assunto', p.assunto]]
      .concat(nomesAut.length ? [[pa || 'Requerente', lista(nomesAut)]] : []).concat(nomesReq.length ? [[pp || 'Requerido', lista(nomesReq)]] : []).filter(x => x[1]);
    const ands = (await db.prepare('SELECT seq, quando, titulo, responsavel FROM andamentos WHERE processo_id=? ORDER BY seq DESC LIMIT 8').bind(p.id).all()).results;
    const titulo = `${p.classe} ${NUM(p.numero)}`;
    const estado = JSON.stringify({ s, padrao: { dt: padrao.dt, linhas: padrao.linhas }, dados: Object.fromEntries(dados.map(([k, v]) => [k, v])), salvoEm: rasc ? rasc.atualizado : null });
    const corpo = html`${cssPagina(p)}
<div class="edr" data-ed data-n="${p.numero}" data-estado="${estado}">
<div class="eb-linha eb-card no-print">
<label>Movimentação no processo<select data-f="tipo">${TIPOS.map(t => html`<option ${t === s.tipo ? raw('selected') : ''}>${t}</option>`)}</select></label>
<label data-f-wrap="tipoLivre" ${s.tipo === 'OUTRO' ? '' : raw('hidden')}>Título (outro)<input data-f="tipoLivre" value="${s.tipoLivre}" maxlength="80"></label>
<label>Ministro(a)<select data-f="genero"><option value="m" ${s.genero === 'm' ? raw('selected') : ''}>Ministro / Relator</option><option value="f" ${s.genero === 'f' ? raw('selected') : ''}>Ministra / Relatora</option></select></label>
<label>Data<input type="date" data-f="data" value="${s.data}"></label>
<label>Parágrafos<select data-f="esp"><option value="0" ${s.esp ? '' : raw('selected')}>Compactos (Fachin, Gilmar)</option><option value="1" ${s.esp ? raw('selected') : ''}>Espaçados (Dino, Mendonça)</option></select></label>
</div>
<div class="eb-fixo eb-card no-print">
${barra(dados)}
<div class="eb-acoes"><span class="eb-st" role="status" aria-live="polite" data-st>${rasc ? 'Rascunho salvo em ' + fmt(rasc.atualizado) : 'Ainda não salvo'}</span><span class="sp"></span><button type="button" class="bs" data-act="cab-reset" title="Refaz o cabeçalho com as partes e advogados atuais do processo">Atualizar cabeçalho</button><button type="button" class="bs" data-act="salvar">Salvar rascunho</button><button type="button" class="bs" data-act="imprimir">Imprimir / PDF</button><button type="button" class="btn" data-act="publicar">Publicar nos autos</button></div>
</div>
<details class="cd mm no-print"><summary>Consultar o processo (petição inicial e andamentos)</summary>
<div class="ct"><p><b>Assunto:</b> ${p.assunto}</p>${p.sintese ? html`<p><b>Síntese dos fatos</b></p><div>${raw(limpa(p.sintese))}</div>` : ''}${p.pedido ? html`<p><b>Pedido</b></p><div>${raw(limpa(p.pedido))}</div>` : ''}<p><b>Últimos andamentos</b></p><ul>${ands.map(a => html`<li>${a.seq}. ${fmt(a.quando)} – ${a.titulo} (${String(a.responsavel).split('|')[0]})</li>`)}</ul></div></details>
<div class="folha-wrap"><div class="folha" data-folha><img class="d-stf" src="/img/stf-titulo.svg" alt="Supremo Tribunal Federal" draggable="false">${docHtml(s, true)}</div></div>
<p class="nt no-print">Dicas: clique em qualquer parte do documento para editar (inclusive o cabeçalho e a assinatura). Ctrl+Z/Ctrl+Y desfazem e refazem. Ao imprimir, escolha “Salvar como PDF” e desmarque “Cabeçalhos e rodapés” do navegador. As quebras de página mostradas na tela são aproximadas.</p>
<form method="post" action="/processo/${p.numero}/despacho/descartar" class="no-print" data-confirma="Descartar o rascunho e recomeçar do modelo? O texto atual será perdido."><button class="bl">Descartar rascunho e recomeçar</button></form>
<div class="lkbox no-print">${voltar(`/processo/${p.numero}`, 'Voltar ao processo', `${p.classe} ${NUM(p.numero)}`)}</div>
</div>`;
    return pagina(c, 'Despacho – ' + titulo, 'Despacho', corpo, 200, { h1: '', crumb: html`<a href="/processo/${p.numero}">${titulo}</a> › Redigir ${s.tipo === 'OUTRO' ? 'documento' : s.tipo.toLowerCase()}`, icone: 'documento', css: ['/editor.css'], js: ['/editor.js'], wide: true });
  });

  app.post('/processo/:n/despacho/rascunho', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10);
    const p = await carrega(db, n);
    if (!p || !podeRedigir(u, p)) return c.json({ erro: 'Acesso negado.' }, 403);
    const txt = await c.req.text(); if (txt.length > 400000) return c.json({ erro: 'Documento grande demais.' }, 413);
    let est = null; try { est = estadoOk(JSON.parse(txt)); } catch { est = null; }
    if (!est) return c.json({ erro: 'Formato inválido.' }, 400);
    await garanteDocs(db);
    const quando = new Date().toISOString();
    await db.prepare("INSERT INTO rascunhos(processo_id,ministro_id,tipo,dados,atualizado) VALUES(?,?,'despacho',?,?) ON CONFLICT(processo_id,ministro_id,tipo) DO UPDATE SET dados=excluded.dados, atualizado=excluded.atualizado").bind(p.id, p.relator_id || 0, JSON.stringify(est), quando).run();
    return c.json({ ok: true, quando: fmt(quando) });
  });

  app.post('/processo/:n/despacho/descartar', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10);
    const p = await carrega(db, n);
    if (!p || !podeRedigir(u, p)) return negado(c);
    await garanteDocs(db);
    await db.prepare("DELETE FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo='despacho'").bind(p.id, p.relator_id || 0).run();
    return volta(c, `/processo/${n}/despacho`, 'Rascunho descartado.');
  });

  app.post('/processo/:n/despacho/publicar', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10);
    const p = await carrega(db, n);
    if (!p || !podeRedigir(u, p)) return c.json({ erro: 'Acesso negado.' }, 403);
    const txt = await c.req.text(); if (txt.length > 400000) return c.json({ erro: 'Documento grande demais.' }, 413);
    let est = null; try { est = estadoOk(JSON.parse(txt)); } catch { est = null; }
    if (!est) return c.json({ erro: 'Formato inválido.' }, 400);
    const titulo = est.tipo === 'OUTRO' ? est.tipoLivre.toUpperCase() : est.tipo;
    if (!titulo) return c.json({ erro: 'Informe o título da movimentação (campo “Título (outro)”).' }, 400);
    if (!String(est.corpo).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()) return c.json({ erro: 'O documento está sem texto.' }, 400);
    await garanteDocs(db);
    const relNome = p.relator || '';
    const resp = RESP(MIN(relNome), generoMin(relNome) === 'f' ? 'Relatora' : 'Relator');   // quem despacha no próprio processo é o relator
    const id = (await mov(db, p.id, titulo, null, resp, limpa(est.corpo)).run()).meta.last_row_id;
    await db.batch([
      db.prepare('INSERT INTO documentos(andamento_id,processo_id,tipo,estado,criado) VALUES(?,?,?,?,?)').bind(id, p.id, titulo, JSON.stringify(est), new Date().toISOString()),
      db.prepare("DELETE FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo='despacho'").bind(p.id, p.relator_id || 0),
      baixaStmt(db, p.id, 'relator'),   // o(a) relator(a) despachou: saem dos conclusos
    ]);
    if (u.admin) await log(c, 'publicou documento', `${p.classe} ${NUM(p.numero)}: ${titulo} (como relator)`);
    else if (u.teste) await log(c, 'teste: publicou documento', `${u.teste.nome} — ${p.classe} ${NUM(p.numero)}: ${titulo}`);
    return c.json({ ok: true, url: `/processo/${n}?ok=${encodeURIComponent('Documento publicado nos autos.')}` });
  });

  // Visualização do documento publicado (e impressão em PDF)
  app.get('/processo/:n/documento/:seq', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10), seq = parseInt(c.req.param('seq'), 10);
    const p = await carrega(db, n);
    if (!p) return pagina(c, 'Processo não encontrado', 'Processo', html`<div class="cd">Processo não encontrado.</div>`, 404);
    if (!podeVer(u, p)) return pagina(c, 'Documento', 'Documento', html`<div class="cd"><h2>Documento restrito</h2><p>O processo está em segredo de justiça ou sigilo.</p></div>`, 403);
    await garanteDocs(db);
    const r = await db.prepare('SELECT d.*, a.seq, a.quando, a.titulo FROM documentos d JOIN andamentos a ON a.id=d.andamento_id WHERE d.processo_id=? AND a.seq=?').bind(p.id, seq).first();
    if (!r) return pagina(c, 'Documento não encontrado', 'Documento', html`<div class="cd">Esta movimentação não tem documento formatado.</div>`, 404);
    let js = null; try { js = JSON.parse(r.estado); } catch { js = null; }
    const com = js && ehCom(js.tipo);   // ofício eletrônico ou mandado de intimação: outro modelo de página
    let s = null; try { s = com ? estadoComOk(js) : estadoOk(js); } catch { s = null; }
    if (!s) return pagina(c, 'Documento', 'Documento', html`<div class="cd">Não foi possível abrir o documento.</div>`, 500);
    const titulo = `${p.classe} ${NUM(p.numero)}`;
    const corpo = html`${com ? cssComPagina(s.tipo) : cssPagina(p)}
<div class="edr"><div class="eb-acoes no-print">${voltar(`/processo/${p.numero}`, 'Voltar ao processo', `${p.classe} ${NUM(p.numero)}`)}<span class="sp"></span><span class="eb-st">${r.titulo} · movimentação ${r.seq} · ${fmt(r.quando)}</span><button type="button" class="btn" data-print>Imprimir / salvar em PDF</button></div>
<p class="nt no-print">Para gerar o PDF: clique em “Imprimir / salvar em PDF”, escolha “Salvar como PDF” e desmarque “Cabeçalhos e rodapés”.</p>
<div class="folha-wrap">${com ? html`<div class="folha ${s.tipo === 'OFÍCIO' ? 'f-of' : 'f-man'}">${docComHtml(s, false)}</div>` : html`<div class="folha"><img class="d-stf" src="/img/stf-titulo.svg" alt="Supremo Tribunal Federal">${docHtml(s, false)}</div>`}</div></div>`;
    return pagina(c, `${r.titulo} – ${titulo}`, 'Documento', corpo, 200, { h1: '', crumb: html`<a href="/processo/${p.numero}">${titulo}</a> › ${r.titulo.toLowerCase()}`, icone: 'documento', css: ['/editor.css'], js: ['/editor.js'], wide: true });
  });
}
