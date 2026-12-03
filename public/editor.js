(() => {
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];

// Página do documento já publicado: botão de imprimir / salvar em PDF
$$('[data-print]').forEach(b => { b.onclick = () => window.print(); });

const raiz = $('[data-ed]');
if (!raiz) return;
const folha = $('[data-folha]', raiz);
const ST = JSON.parse(raiz.dataset.estado);
const N = raiz.dataset.n;
const COM = raiz.dataset.com || '';   // 'OFÍCIO' ou 'MANDADO': modelo de comunicação do relator (senão, despacho/voto)
// Rotas do editor: despacho (padrão) ou voto em sessão (data-base). Campos extras da página (tipo do voto, proposta…) vão junto na publicação.
const BASE = raiz.dataset.base || `/processo/${N}/despacho`;
const extras = () => { const o = {}; $$('[data-x]', raiz).forEach(e => { if (e.type === 'radio') { if (e.checked) o[e.dataset.x] = e.value; } else o[e.dataset.x] = e.value; }); return o; };
const F = nome => $('[data-f="' + nome + '"]', raiz);
const R = id => $('[data-r="' + id + '"]', folha);
const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const txtDe = e => e ? e.textContent.replace(/\s+/g, ' ').trim() : '';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const extenso = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${+m[3] === 1 ? '1º' : +m[3]} de ${MESES[+m[2] - 1]} de ${m[1]}` : ''; };
const PLAIN = (() => { const d = document.createElement('div'); d.setAttribute('contenteditable', 'plaintext-only'); return d.contentEditable === 'plaintext-only'; })();
try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch {}

// ---------- Seleção: guardada como (região, posição no texto), para sobreviver a desfazer/refazer ----------
const regiaoDe = no => { const el = no && (no.nodeType === 1 ? no : no.parentElement); const r = el && el.closest('[data-r]'); return r && r.dataset.r !== 'dh' && folha.contains(r) ? r : null; };
const posTxt = (el, no, off) => { const r = document.createRange(); r.selectNodeContents(el); r.setEnd(no, off); return r.toString().length; };
const blocosDe = c => $$('p,li,div', c).filter(e => !e.querySelector('p,li,div'));
// No corpo a posição é (parágrafo, posição no texto do parágrafo); assim parágrafos vazios são lembrados com exatidão
function ponto(el, no, off) {
  if (el.dataset.r !== 'corpo') return posTxt(el, no, off);
  const bs = blocosDe(el); let b = (no.nodeType === 1 ? no : no.parentElement).closest('p,li,div');
  while (b && b !== el && bs.indexOf(b) < 0) b = b.parentElement && b.parentElement.closest('p,li,div');
  if (!b || b === el || !el.contains(b)) return { i: -1, o: posTxt(el, no, off) };
  return { i: bs.indexOf(b), o: posTxt(b, no, off) };
}
function capturaSel() {
  const s = getSelection(); if (!s.rangeCount) return null;
  const rg = s.getRangeAt(0), el = regiaoDe(rg.startContainer);
  if (!el || !el.contains(rg.endContainer)) return null;
  return { r: el.dataset.r, a: ponto(el, rg.startContainer, rg.startOffset), b: ponto(el, rg.endContainer, rg.endOffset) };
}
function noEm(el, pos) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, acc = 0, ultimo = null;
  while ((n = w.nextNode())) { const l = n.nodeValue.length; if (pos <= acc + l) return [n, pos - acc]; acc += l; ultimo = n; }
  return ultimo ? [ultimo, ultimo.nodeValue.length] : [el, 0];
}
function noDoPonto(el, p) {
  if (typeof p === 'number' || p.i < 0) return noEm(el, typeof p === 'number' ? p : p.o);
  const b = blocosDe(el)[p.i]; return b ? noEm(b, p.o) : noEm(el, 0);
}
function restauraSel(c) {
  if (!c) return; const el = R(c.r); if (!el) return;
  try { el.focus({ preventScroll: true }); const [n1, o1] = noDoPonto(el, c.a), [n2, o2] = noDoPonto(el, c.b), rg = document.createRange(); rg.setStart(n1, o1); rg.setEnd(n2, o2); const s = getSelection(); s.removeAllRanges(); s.addRange(rg); } catch {}
}
let ult = null, ultRange = null;
const guardaSel = () => { const c = capturaSel(); if (c) { ult = c; ultRange = c.r === 'corpo' ? getSelection().getRangeAt(0).cloneRange() : null; } };
document.addEventListener('selectionchange', () => { guardaSel(); atualizaBarra(); });

// ---------- Desfazer / refazer (guarda o documento inteiro) ----------
const pilha = []; let pos = -1, tPilha = null;
const hDoc = () => folha.innerHTML.replace(/<div class="pgb no-print"[^>]*><span>[^<]*<\/span><\/div>/g, '');
const instantaneo = () => ({ h: hDoc(), sel: capturaSel() });
function empurra() {
  clearTimeout(tPilha); tPilha = null;
  const h = hDoc();
  if (pos >= 0 && pilha[pos].h === h) { const s = capturaSel(); if (s) pilha[pos].sel = s; return false; }
  pilha.length = pos + 1; pilha.push(instantaneo()); if (pilha.length > 150) pilha.shift(); pos = pilha.length - 1; return true;
}
function aplica(i) { pos = i; const s = pilha[i]; folha.innerHTML = s.h; prepara(); restauraSel(s.sel); mudou(); }
const desfaz = () => { empurra(); if (pos > 0) aplica(pos - 1); };
const refaz = () => { if (pos < pilha.length - 1) aplica(pos + 1); };
const op = fn => { guardaSel(); empurra(); fn(); normaliza(); empurra(); mudou(); };

// ---------- Estrutura do documento ----------
let cabEl = null, refEl = null;   // ofício: bloco “autos completos” e linha “Referência” (um deles fica fora da página)
function prepara() {
  if (!PLAIN) $$('[contenteditable="plaintext-only"]', folha).forEach(e => e.setAttribute('contenteditable', 'true'));
  if (COM) { const c = $('.d-cab', folha), r = $('.x-ref', folha); if (c) cabEl = c; if (r) refEl = r; if (F('cab')) F('cab').value = r ? 'ref' : 'autos'; $('.doc', folha).classList.toggle('c-ref', !!r); }
  const dh = $('.d-cab', folha); if (!dh) { guias(); return; }
  $$('.d-lin', dh).forEach(r => { if (!$('.rm', r)) { const b = document.createElement('button'); b.type = 'button'; b.className = 'rm no-print'; b.contentEditable = 'false'; b.title = 'Remover esta linha do cabeçalho'; b.setAttribute('aria-label', 'Remover esta linha do cabeçalho'); b.textContent = '×'; r.appendChild(b); } });
  if (!$('.add-lin', dh)) { const b = document.createElement('button'); b.type = 'button'; b.className = 'add-lin bs no-print'; b.contentEditable = 'false'; b.textContent = '+ Linha do cabeçalho'; dh.appendChild(b); }
  $$('.d-lin', dh).forEach((r, i) => { const k = $('.d-rot', r), v = $('.d-val', r); if (k) k.dataset.r = 'k' + i; if (v) v.dataset.r = 'v' + i; });
  guias();
}
// Todo texto solto no corpo vira parágrafo; sempre há pelo menos um parágrafo
function normaliza() {
  const c = R('corpo'); if (!c) return;
  const loose = [...c.childNodes].filter(n => n.nodeType === 3 || (n.nodeType === 1 && !/^(P|DIV|UL|OL|BLOCKQUOTE|H[1-6])$/.test(n.nodeName)));
  let p = null;
  for (const n of [...c.childNodes]) {
    if (loose.includes(n)) { if (n.nodeType === 3 && !n.nodeValue.trim() && !p) { n.remove(); continue; } if (!p) { p = document.createElement('p'); c.insertBefore(p, n); } p.appendChild(n); } else p = null;
  }
  if (!c.firstElementChild) c.innerHTML = '<p><br></p>';
  $$('span', c).forEach(s => { if (!s.getAttribute('class') && !s.getAttribute('style')) { while (s.firstChild) s.parentNode.insertBefore(s.firstChild, s); s.remove(); } });
  $$('span', c).forEach(s => { const n = s.nextSibling; if (n && n.nodeType === 1 && n.nodeName === 'SPAN' && n.className === s.className && n.getAttribute('style') === s.getAttribute('style')) { while (n.firstChild) s.appendChild(n.firstChild); n.remove(); } });
  c.normalize();
}

// ---------- Salvamento ----------
const stEl = $('[data-st]', raiz); let sujo = false, tSalva = null, salvando = false, stBase = stEl.textContent;
const hora = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function coletaCom() {
  const doc = $('.doc', folha), of = COM === 'OFÍCIO', x = { num: txtDe(R('x-num')) };
  if (of) { x.data = txtDe(R('x-data')); for (const k of ['d1', 'd2', 'd3', 'd4']) x[k] = txtDe(R('x-' + k)); x.ref = txtDe(R('x-ref')) || txtDe(refEl); }
  return {
    v: 1, tipo: COM, genero: F('genero').value, esp: +F('esp').value, data: F('data').value, urg: +F('urg').value, cab: of && F('cab').value === 'ref' ? 'ref' : 'autos', x,
    dt: txtDe(R('dt')), linhas: $$('.d-lin', doc).map(r => ({ k: txtDe($('.d-rot', r)), v: txtDe($('.d-val', r)) })), corpo: R('corpo').innerHTML,
    ass: { cargo: txtDe(R('ass-cargo')), nome: txtDe(R('ass-nome')), funcao: txtDe(R('ass-funcao')), nota: txtDe(R('ass-nota')) },
  };
}
function coleta() {
  if (COM) return coletaCom();
  const doc = $('.doc', folha);
  return {
    v: 1, tipo: F('tipo').value, tipoLivre: F('tipoLivre').value, genero: F('genero').value, esp: +F('esp').value, data: F('data').value,
    dt: txtDe(R('dt')), linhas: $$('.d-lin', doc).map(r => ({ k: txtDe($('.d-rot', r)), v: txtDe($('.d-val', r)) })),
    corpo: R('corpo').innerHTML, dd: txtDe(R('dd')),
    ass: { cargo: txtDe(R('ass-cargo')), nome: txtDe(R('ass-nome')), funcao: txtDe(R('ass-funcao')), nota: txtDe(R('ass-nota')) },
  };
}
function status(t, erro) { stEl.textContent = t; stEl.classList.toggle('er', !!erro); }
function mudou() { sujo = true; status('Alterações ainda não salvas…'); clearTimeout(tSalva); tSalva = setTimeout(salvar, 2500); guias(); }
async function salvar(manual) {
  clearTimeout(tSalva); if (salvando) { tSalva = setTimeout(salvar, 1000); return true; }
  if (!sujo && !manual) return true;
  salvando = true; sujo = false; status('Salvando…');
  try {
    const r = await fetch(`${BASE}/rascunho`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(coleta()) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.erro || 'Falha ao salvar.');
    status('Rascunho salvo às ' + hora()); return true;
  } catch (e) { sujo = true; status('Não foi possível salvar (' + e.message + '). O texto continua aqui; tentando de novo…', true); tSalva = setTimeout(salvar, 15000); return false; }
  finally { salvando = false; }
}
window.addEventListener('beforeunload', e => { if (sujo) { e.preventDefault(); e.returnValue = ''; } });
const aviso = t => { status(t, true); setTimeout(() => { if (stEl.textContent === t) status(sujo ? 'Alterações ainda não salvas…' : stBase.startsWith('Rascunho') ? stBase : 'Rascunho salvo'); }, 3500); };

// ---------- Blocos (parágrafos) ----------
const blocos = () => {
  const s = getSelection(), c = R('corpo'); if (!s.rangeCount || !c) return [];
  const rg = s.getRangeAt(0);
  return blocosDe(c).filter(e => rg.intersectsNode(e));
};
const naCorpo = () => { guardaSel(); if (ult && ult.r === 'corpo') return true; aviso('Clique no texto do documento (e selecione o trecho) antes de usar esta ferramenta.'); return false; };
const foco = () => { const c = R('corpo'); if (ultRange && ult && ult.r === 'corpo' && ultRange.startContainer.isConnected && c.contains(ultRange.startContainer)) { c.focus({ preventScroll: true }); const s = getSelection(); s.removeAllRanges(); s.addRange(ultRange); } else if (ult) restauraSel(ult); else c.focus(); };
const limpaAttr = e => { if (!e.getAttribute('style')) e.removeAttribute('style'); if (!e.getAttribute('class')) e.removeAttribute('class'); };
function cmd(nome, val) { if (!naCorpo()) return; op(() => { foco(); document.execCommand('styleWithCSS', false, false); document.execCommand(nome, false, val); }); }
const emBloco = fn => { if (!naCorpo()) return; op(() => { foco(); blocos().forEach(b => { fn(b); limpaAttr(b); }); }); };
const emLista = () => blocos().some(b => b.nodeName === 'LI');
function recuo(delta) {
  if (!naCorpo()) return;
  if (emLista()) return cmd(delta > 0 ? 'indent' : 'outdent');
  emBloco(b => { const cur = Math.round(parseFloat(getComputedStyle(b).marginLeft) / 37.795 * 2) / 2, novo = Math.max(0, Math.min(12, Math.round(cur) + delta)); if (novo <= 0) b.style.marginLeft = ''; else b.style.marginLeft = novo + 'cm'; });
}

// ---------- Formatação em trechos (versalete, tamanho, cor, realce) ----------
function palavraSeVazio(rg) {
  if (!rg.collapsed) return rg;
  const n = rg.startContainer; if (n.nodeType !== 3) return rg;
  const t = n.nodeValue, ok = ch => /[\p{L}\p{N}_'’-]/u.test(ch || '');
  let a = rg.startOffset, b = a; while (a > 0 && ok(t[a - 1])) a--; while (b < t.length && ok(t[b])) b++;
  if (a === b) return rg; rg.setStart(n, a); rg.setEnd(n, b); return rg;
}
function emTrecho(fn) {
  if (!naCorpo()) return;
  op(() => {
    foco(); const s = getSelection(); if (!s.rangeCount) return;
    let rg = palavraSeVazio(s.getRangeAt(0).cloneRange()); if (rg.collapsed) { aviso('Selecione o trecho que quer formatar.'); return; }
    let { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo } = rg;
    if (ec.nodeType === 3 && eo > 0 && eo < ec.nodeValue.length) ec.splitText(eo);
    if (sc.nodeType === 3 && so > 0 && so < sc.nodeValue.length) { const n = sc.splitText(so); if (sc === ec) { ec = n; eo -= so; } sc = n; so = 0; }
    rg.setStart(sc, so); rg.setEnd(ec, eo);
    const topo = rg.commonAncestorContainer.nodeType === 3 ? rg.commonAncestorContainer.parentNode : rg.commonAncestorContainer;
    const w = document.createTreeWalker(topo, NodeFilter.SHOW_TEXT), nos = []; let n;
    while ((n = w.nextNode())) if (n.nodeValue.length && rg.intersectsNode(n) && R('corpo').contains(n)) nos.push(n);
    if (rg.commonAncestorContainer.nodeType === 3 && !nos.length) nos.push(rg.commonAncestorContainer);
    if (!nos.length) return;
    const todos = nos.map(x => { const pa = x.parentNode; if (pa.nodeName === 'SPAN' && pa.childNodes.length === 1) return pa; const sp = document.createElement('span'); pa.insertBefore(sp, x); sp.appendChild(x); return sp; });
    fn(todos, nos);
    todos.forEach(limpaAttr);
    normaliza();
    const f = nos[0], l = nos[nos.length - 1]; if (f.isConnected && l.isConnected) { const r2 = document.createRange(); r2.setStart(f, 0); r2.setEnd(l, l.nodeValue.length); s.removeAllRanges(); s.addRange(r2); }
  });
}
const versalete = () => emTrecho((sps, nos) => {
  const todosVs = nos.every(x => getComputedStyle(x.parentElement).fontVariantCaps === 'small-caps');
  sps.forEach(sp => { if (todosVs) { sp.classList.remove('d-vs'); if (getComputedStyle(sp).fontVariantCaps === 'small-caps') sp.classList.add('d-nvs'); } else { sp.classList.remove('d-nvs'); sp.classList.add('d-vs'); } });
});

// ---------- Link ----------
function abreLink(btn) {
  if (!naCorpo()) return;
  const s = getSelection(), pop = $('[data-pop="link"]', raiz);
  const a = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('a');
  pop.dataset.edita = a && R('corpo').contains(a) ? '1' : '';
  $('[data-f="lk-txt"]', pop).value = pop.dataset.edita ? a.textContent : s.toString();
  $('[data-f="lk-url"]', pop).value = pop.dataset.edita ? a.getAttribute('href') : '';
  pop._a = pop.dataset.edita ? a : null;
  abrePop('link', btn); setTimeout(() => $('[data-f="lk-url"]', pop).focus(), 0);
}
function aplicaLink() {
  const pop = $('[data-pop="link"]', raiz);
  let url = $('[data-f="lk-url"]', pop).value.trim(), txt = $('[data-f="lk-txt"]', pop).value.trim();
  if (url && !/^https?:\/\//i.test(url)) url = /^[\w-]+(\.[\w-]+)+(\/|$|\?|#)/.test(url) ? 'https://' + url : '';
  if (!url) { aviso('Digite um endereço válido (começando com https://).'); return; }
  fechaPops();
  op(() => {
    foco();
    const a = pop._a;
    if (a && a.isConnected) { a.setAttribute('href', url); a.target = '_blank'; a.rel = 'noopener noreferrer'; if (txt && txt !== a.textContent) a.textContent = txt; return; }
    const sel = getSelection().toString();
    if (!sel || (txt && txt !== sel)) document.execCommand('insertHTML', false, `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(txt || url)}</a>`);
    else { document.execCommand('createLink', false, url); $$('a', R('corpo')).forEach(x => { x.target = '_blank'; x.rel = 'noopener noreferrer'; }); }
  });
}
function removeLink() {
  const pop = $('[data-pop="link"]', raiz); fechaPops();
  op(() => { foco(); const a = pop._a; if (a && a.isConnected) { while (a.firstChild) a.parentNode.insertBefore(a.firstChild, a); a.remove(); } else document.execCommand('unlink'); });
}

// ---------- Caixas flutuantes ----------
function fechaPops() { $$('.pop', raiz).forEach(p => { p.hidden = true; }); $$('[aria-haspopup]', raiz).forEach(b => b.setAttribute('aria-expanded', 'false')); }
function abrePop(id, btn) { const p = $('[data-pop="' + id + '"]', raiz), abrir = p.hidden; fechaPops(); if (abrir) { p.hidden = false; btn.setAttribute('aria-expanded', 'true'); } }
document.addEventListener('mousedown', e => { if (!e.target.closest('.pw')) fechaPops(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') fechaPops(); });

// ---------- Inserir texto no cursor ----------
function insere(t) {
  op(() => { if (ult) restauraSel(ult); else R('corpo').focus(); document.execCommand('insertText', false, t); });
}

// ---------- Cabeçalho ----------
function montaCab(dt, linhas) { montaCabEm($('.d-cab', folha), dt, linhas); prepara(); }
function montaCabEm(dh, dt, linhas) {
  dh.innerHTML = '';
  const p = document.createElement('p'); p.className = 'd-tit'; p.setAttribute('contenteditable', 'plaintext-only'); p.spellcheck = true; p.dataset.r = 'dt'; p.textContent = dt; dh.appendChild(p);
  linhas.forEach(l => dh.appendChild(linhaEl(l.k, l.v)));
}
function linhaEl(k, v) {
  const r = document.createElement('div'); r.className = 'd-lin';
  for (const [cl, t] of [['d-rot', k], ['d-val', v]]) { const s = document.createElement('span'); s.className = cl; s.setAttribute('contenteditable', 'plaintext-only'); s.spellcheck = true; s.textContent = t; r.appendChild(s); }
  return r;
}
const generoCab = (k, g) => g === 'f' ? k.replace(/^Relator$/, 'Relatora') : k.replace(/^Relatora$/, 'Relator');

// ---------- Painel de ferramentas ----------
const ACOES = {
  undo: desfaz, redo: refaz,
  bold: () => cmd('bold'), italic: () => cmd('italic'), underline: () => cmd('underline'), strikeThrough: () => cmd('strikeThrough'), superscript: () => cmd('superscript'), subscript: () => cmd('subscript'),
  versalete,
  justifyLeft: () => emBloco(b => { b.style.textAlign = 'left'; }), justifyCenter: () => emBloco(b => { b.style.textAlign = 'center'; }), justifyRight: () => emBloco(b => { b.style.textAlign = 'right'; }), justifyFull: () => emBloco(b => { b.style.textAlign = 'justify'; }),
  insertUnorderedList: () => cmd('insertUnorderedList'), insertOrderedList: () => cmd('insertOrderedList'),
  indent: () => recuo(1), outdent: () => recuo(-1),
  limpar: () => { if (!naCorpo()) return; op(() => { foco(); document.execCommand('removeFormat'); const s = getSelection(), rg = s.rangeCount && s.getRangeAt(0); $$('span,a', R('corpo')).forEach(x => { if (rg && rg.intersectsNode(x) && x.nodeName === 'SPAN') { while (x.firstChild) x.parentNode.insertBefore(x.firstChild, x); x.remove(); } }); blocos().forEach(b => { b.removeAttribute('style'); }); }); },
  link: (b) => abreLink(b), 'lk-ok': aplicaLink, 'lk-rm': removeLink,
  cor: b => abrePop('cor', b), realce: b => abrePop('realce', b), espaco: b => abrePop('espaco', b), inserir: b => abrePop('inserir', b),
  'cor-v': (b) => { const v = b.dataset.val; fechaPops(); emTrecho(sps => sps.forEach(sp => { sp.style.color = v === '#000000' ? '' : v; })); const bar = $('[data-bar="cor"]', raiz); if (bar) bar.style.background = v || '#000'; },
  'realce-v': b => { const v = b.dataset.val; fechaPops(); emTrecho(sps => sps.forEach(sp => { sp.style.backgroundColor = v; })); },
  lh: b => { const v = b.dataset.val; fechaPops(); emBloco(x => { x.style.lineHeight = v; }); },
  mt: b => { const v = b.dataset.val; fechaPops(); emBloco(x => { x.style.marginTop = v === '' ? '' : v + 'pt'; }); },
  mb: b => { const v = b.dataset.val; fechaPops(); emBloco(x => { x.style.marginBottom = v === '' ? '' : v + 'pt'; }); },
  recuo1: () => { fechaPops(); emBloco(x => x.classList.toggle('d-nr')); },
  ins: b => { fechaPops(); insere(b.dataset.val); },
  'cab-reset': () => { if (COM && !$('.d-cab', folha)) { aviso('Em “Identificação dos autos”, escolha “Autos completos” para refazer o cabeçalho.'); return; } if (!confirm('Refazer o cabeçalho com os dados atuais do processo? Suas alterações no cabeçalho serão perdidas.')) return; op(() => montaCab(ST.padrao.dt, ST.padrao.linhas.map(l => ({ k: generoCab(l.k, F('genero').value), v: l.v })))); },
  salvar: () => salvar(true),
  imprimir: () => { empurra(); window.print(); },
  publicar: async () => {
    if (!confirm(raiz.dataset.confirma || 'Publicar nos autos? O documento aparecerá nas movimentações do processo e não poderá mais ser editado (apenas excluído pela administração).')) return;
    status('Publicando…'); sujo = false; clearTimeout(tSalva);
    try {
      const r = await fetch(`${BASE}/publicar`, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ ...coleta(), extra: extras() }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.erro || 'Falha ao publicar.');
      location.href = j.url;
    } catch (e) { sujo = true; status(e.message, true); }
  },
};
raiz.addEventListener('mousedown', e => { if (e.target.closest('.tl2 button, .pop button')) e.preventDefault(); });
raiz.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (!b || b.tagName === 'SELECT' || b.tagName === 'OPTION') return;
  const f = ACOES[b.dataset.act]; if (f) f(b);
});
raiz.addEventListener('change', e => {
  const s = e.target.closest('select[data-act]'); if (!s) return;
  if (s.dataset.act === 'estilo') { const v = s.value; emBloco(b => { if (b.nodeName === 'LI') return; b.className = v; b.removeAttribute('style'); }); }
  if (s.dataset.act === 'tam') { const v = s.value; emTrecho(sps => sps.forEach(sp => { sp.style.fontSize = v + 'pt'; })); }
  foco();
});

// ---------- Configurações do documento ----------
let dataAuto = `Brasília, ${extenso(ST.s.data)}.`;
if (!COM) F('tipo').addEventListener('change', () => {
  F('tipoLivre').closest('label').hidden = F('tipo').value !== 'OUTRO';
  const h = $('.d-ct', R('corpo')), t = txtDe(h);
  if (h && /^(DESPACHO|DECISÃO):?$/.test(t)) op(() => { h.textContent = (F('tipo').value === 'DESPACHO' ? 'DESPACHO' : 'DECISÃO') + ':'; });
  mudou();
});
if (!COM) F('tipoLivre').addEventListener('input', mudou);
F('genero').addEventListener('change', () => {
  const g = F('genero').value;
  op(() => {
    $$('.d-lin .d-rot', folha).forEach(k => { k.textContent = generoCab(k.textContent, g); });
    const c = R('ass-cargo'), fn = R('ass-funcao');
    if (c && /^Ministr[oa]$/.test(txtDe(c))) c.textContent = g === 'f' ? 'Ministra' : 'Ministro';
    if (fn && /^Relatora?$/.test(txtDe(fn))) fn.textContent = g === 'f' ? 'Relatora' : 'Relator';
  });
});
let dataExt = extenso(ST.s.data);
F('data').addEventListener('change', () => {
  const novo = `Brasília, ${extenso(F('data').value)}.`, dd = R('dd') || R('x-data');
  if (dd && F('data').value && txtDe(dd) === dataAuto) op(() => { dd.textContent = novo; });
  if (COM === 'MANDADO' && F('data').value && dataExt && extenso(F('data').value) !== dataExt) {   // a data do mandado está no próprio texto
    const novoExt = extenso(F('data').value), velho = dataExt;
    op(() => { const w = document.createTreeWalker(R('corpo'), NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.nodeValue.includes(velho)) n.nodeValue = n.nodeValue.split(velho).join(novoExt); });
  }
  dataAuto = novo; dataExt = extenso(F('data').value) || dataExt; mudou();
});
if (COM) {
  F('urg').addEventListener('change', () => op(() => { const u = $('.x-urg', folha); u.innerHTML = F('urg').value === '1' ? '<span>URGENTE</span>' : ''; }));
  if (F('cab')) F('cab').addEventListener('change', () => op(() => {
    const ref = F('cab').value === 'ref', cur = ref ? $('.d-cab', folha) : $('.x-ref', folha);
    if (!cur) return;
    let novo = ref ? refEl : cabEl;
    if (!novo) {
      if (ref) { novo = document.createElement('p'); novo.className = 'x-ref'; novo.setAttribute('contenteditable', 'plaintext-only'); novo.spellcheck = true; novo.dataset.r = 'x-ref'; novo.textContent = ST.padrao.ref; }
      else { novo = document.createElement('div'); novo.className = 'd-cab'; novo.dataset.r = 'dh'; montaCabEm(novo, ST.padrao.dt, ST.padrao.linhas.map(l => ({ k: generoCab(l.k, F('genero').value), v: l.v }))); }
    }
    cur.replaceWith(novo); if (ref) refEl = novo; else cabEl = novo; prepara();
  }));
  if (F('dest')) F('dest').addEventListener('change', () => {
    const d = ST.dests[+F('dest').value]; if (!d) return;
    op(() => {
      for (const k of ['d1', 'd2', 'd3', 'd4']) { const e = R('x-' + k); if (e) e.textContent = d[k] || ''; }
      const p1 = $('p', R('corpo'));   // saudação (primeiro parágrafo), só se for uma saudação do tipo “Senhor(a) …,”
      if (p1 && /^Senhor[a]?\b.*,\s*$/.test(txtDe(p1))) p1.textContent = d.sauda;
    });
    F('dest').value = '';
  });
}
F('esp').addEventListener('change', () => { op(() => { $('.doc', folha).classList.toggle('d-esp', F('esp').value === '1'); }); });

// ---------- Eventos do documento ----------
folha.addEventListener('input', e => {
  clearTimeout(tPilha); tPilha = setTimeout(empurra, 600); mudou();
  if (e.inputType === 'insertParagraph' && corrigeProx) { corrigeProx = false; const b = blocos()[0]; if (b && /^d-(ct|tt|st|ml)$/.test(b.className)) { b.className = ''; b.removeAttribute('style'); } }
});
let corrigeProx = false;
// Atalhos do editor (valem mesmo quando o foco está num botão, como depois de remover uma linha do cabeçalho)
document.addEventListener('keydown', e => {
  if (e.target.closest && e.target.closest('input,textarea,select') && !folha.contains(e.target)) return;
  const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (c && k === 'z' && !e.shiftKey) { e.preventDefault(); desfaz(); return; }
  if (c && (k === 'y' || (k === 'z' && e.shiftKey))) { e.preventDefault(); refaz(); return; }
  if (c && k === 'k' && folha.contains(e.target)) { e.preventDefault(); const b = $('[data-act="link"]', raiz); if (b) abreLink(b); }
});
folha.addEventListener('keydown', e => {
  const reg = regiaoDe(e.target);
  if (e.key === 'Enter' && reg && reg.dataset.r !== 'corpo') { e.preventDefault(); const cs = $$('[data-r]', folha).filter(x => x.hasAttribute('contenteditable')), i = cs.indexOf(reg); if (cs[i + 1]) cs[i + 1].focus(); return; }
  if (e.key === 'Enter' && !e.shiftKey && reg && reg.dataset.r === 'corpo') {
    const b = blocos()[0], s = getSelection();
    if (b && /^d-(ct|tt|st|ml)$/.test(b.className) && s.rangeCount && s.getRangeAt(0).collapsed) { const rg = document.createRange(); rg.selectNodeContents(b); rg.setStart(s.anchorNode, s.anchorOffset); corrigeProx = rg.toString().length === 0; } else corrigeProx = false;
  }
});
folha.addEventListener('beforeinput', e => {
  if (e.inputType === 'historyUndo') { e.preventDefault(); desfaz(); } else if (e.inputType === 'historyRedo') { e.preventDefault(); refaz(); }
});
folha.addEventListener('click', e => {
  const rm = e.target.closest('.rm'), add = e.target.closest('.add-lin');
  if (rm) { op(() => { rm.closest('.d-lin').remove(); prepara(); }); return; }
  if (add) { op(() => { const r = linhaEl('Adv.(a/s)', ''); $('.d-cab', folha).insertBefore(r, add); prepara(); $('.d-val', r).focus(); }); return; }
  const a = e.target.closest('a'); if (a && (e.ctrlKey || e.metaKey)) window.open(a.href, '_blank', 'noopener');
});
folha.addEventListener('dragover', e => { if (e.dataTransfer && e.dataTransfer.types.includes('Files')) e.preventDefault(); });
folha.addEventListener('drop', e => { if (e.dataTransfer && e.dataTransfer.files.length) e.preventDefault(); });

// Colar: no cabeçalho e na assinatura só texto; no corpo, só a formatação permitida
function saneia(h) {
  const d = new DOMParser().parseFromString(h, 'text/html');
  const cor = v => { const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec((v || '').trim()); if (m) { if (m[4] !== undefined && +m[4] === 0) return ''; return '#' + [m[1], m[2], m[3]].map(x => ('0' + Math.min(255, +x).toString(16)).slice(-2)).join(''); } return /^#[0-9a-f]{6}$/i.test((v || '').trim()) ? v.trim() : ''; };
  const CL = new Set(['d-ct', 'd-ci', 'd-em', 'd-tt', 'd-st', 'd-pn', 'd-ml', 'd-nr', 'd-at']);
  const anda = no => {
    let o = '';
    for (const c of no.childNodes) {
      if (c.nodeType === 3) { o += esc(c.nodeValue); continue; }
      if (c.nodeType !== 1) continue;
      const t = c.nodeName, st = c.style;
      if (/^(STYLE|SCRIPT|HEAD|TITLE|META|LINK|IMG|SVG|IFRAME|OBJECT)$/.test(t)) continue;
      const dentro = anda(c);
      if (t === 'BR') { o += '<br>'; continue; }
      let a = '', f = '';
      const w = st.fontWeight, neg = w === 'bold' || w === 'bolder' || +w >= 600;
      if (t === 'B' || t === 'STRONG') { if (!w || neg) { a = '<b>'; f = '</b>'; } }
      else if (t === 'I' || t === 'EM') { if (st.fontStyle !== 'normal') { a = '<i>'; f = '</i>'; } }
      else if (t === 'U') { a = '<u>'; f = '</u>'; }
      else if (t === 'S' || t === 'STRIKE' || t === 'DEL') { a = '<s>'; f = '</s>'; }
      else if (t === 'SUP' || t === 'SUB') { a = '<' + t.toLowerCase() + '>'; f = '</' + t.toLowerCase() + '>'; }
      else if (t === 'A') { const href = c.getAttribute('href') || ''; if (/^https?:\/\//i.test(href)) { a = `<a href="${esc(href)}">`; f = '</a>'; } }
      else if (t === 'SPAN' || t === 'FONT') {
        const ab = [], fe = [];
        if (neg) { ab.push('<b>'); fe.unshift('</b>'); } if (st.fontStyle === 'italic') { ab.push('<i>'); fe.unshift('</i>'); }
        const td = st.textDecoration + ' ' + st.textDecorationLine; if (/underline/.test(td)) { ab.push('<u>'); fe.unshift('</u>'); } if (/line-through/.test(td)) { ab.push('<s>'); fe.unshift('</s>'); }
        const cl = [...c.classList].filter(x => x === 'd-vs' || x === 'd-nvs'); if (/small-caps/.test(st.fontVariantCaps + st.fontVariant)) cl.push('d-vs');
        const cc = cor(st.color || c.getAttribute('color')), bg = cor(st.backgroundColor);
        const sty = [cc && cc !== '#000000' ? 'color:' + cc : '', bg && bg !== '#ffffff' ? 'background-color:' + bg : ''].filter(Boolean);
        if (cl.length || sty.length) { ab.push(`<span${cl.length ? ` class="${[...new Set(cl)].join(' ')}"` : ''}${sty.length ? ` style="${sty.join(';')}"` : ''}>`); fe.unshift('</span>'); }
        a = ab.join(''); f = fe.join('');
      }
      else if (/^(P|DIV|H[1-6]|BLOCKQUOTE)$/.test(t)) {
        const tag = t === 'DIV' ? 'div' : 'p', cl = /^H[1-6]$/.test(t) ? ['d-tt'] : t === 'BLOCKQUOTE' ? ['d-ci'] : [...c.classList].filter(x => CL.has(x));
        const sty = []; if (/^(left|right|center|justify)$/.test(st.textAlign)) sty.push('text-align:' + st.textAlign);
        a = `<${tag}${cl.length ? ` class="${cl.join(' ')}"` : ''}${sty.length ? ` style="${sty.join(';')}"` : ''}>`; f = `</${tag}>`;
      }
      else if (t === 'UL' || t === 'OL' || t === 'LI') { a = '<' + t.toLowerCase() + '>'; f = '</' + t.toLowerCase() + '>'; }
      o += a + dentro + f;
    }
    return o;
  };
  return anda(d.body);
}
folha.addEventListener('paste', e => {
  const cd = e.clipboardData, reg = regiaoDe(e.target); if (!cd || !reg) return;
  e.preventDefault();
  const plain = cd.getData('text/plain') || '';
  if (reg.dataset.r !== 'corpo') { document.execCommand('insertText', false, plain.replace(/\s+/g, ' ')); return; }
  const h = cd.getData('text/html');
  if (h) document.execCommand('insertHTML', false, saneia(h));
  else document.execCommand('insertHTML', false, plain.split(/\r?\n/).filter(x => x.trim()).map(x => '<p>' + esc(x) + '</p>').join('') || esc(plain));
});

// ---------- Estado da barra (negrito ativo, estilo e tamanho do trecho) ----------
let rafBarra = 0;
function atualizaBarra() {
  if (rafBarra) return; rafBarra = requestAnimationFrame(() => {
    rafBarra = 0;
    const s = getSelection(); if (!s.rangeCount || !regiaoDe(s.anchorNode) || regiaoDe(s.anchorNode).dataset.r !== 'corpo') return;
    for (const c of ['bold', 'italic', 'underline', 'strikeThrough', 'superscript', 'subscript']) { const b = $('[data-act="' + c + '"]', raiz); if (b) { let on = false; try { on = document.queryCommandState(c); } catch {} b.classList.toggle('on', on); } }
    const el = s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement; if (!el) return;
    const vs = $('[data-act="versalete"]', raiz); if (vs) vs.classList.toggle('on', getComputedStyle(el).fontVariantCaps === 'small-caps');
    const pt = Math.round(parseFloat(getComputedStyle(el).fontSize) * 0.75), ts = $('[data-act="tam"]', raiz); if (ts && [...ts.options].some(o => +o.value === pt)) ts.value = String(pt);
    const bl = el.closest('p,div'), es = $('[data-act="estilo"]', raiz); if (bl && es && bl.closest('.d-corpo')) { const k = [...bl.classList].find(x => /^d-(pn|nr|tt|st|ci|em|ct|ml|vt|at)$/.test(x)) || ''; es.value = k; }
  });
}

// ---------- Tela: ajuste ao tamanho da janela e quebras de página aproximadas ----------
const CM = 37.795;
function ajusta() {
  const av = folha.parentElement.clientWidth - 8, z = Math.min(1, av / (21 * CM));
  if (z < 0.999) folha.style.zoom = String(z); else folha.style.removeProperty('zoom');
}
function guias() {
  $$('.pgb', folha).forEach(x => x.remove());
  const alt = folha.scrollHeight; let y = COM ? (1.2 + 26.0) * CM : (2.2 + 25.0) * CM, k = 2; const passo = COM ? 24.7 * CM : 23.3 * CM;
  while (y < alt - 2.5 * CM) { const g = document.createElement('div'); g.className = 'pgb no-print'; g.style.top = y + 'px'; g.contentEditable = 'false'; g.innerHTML = '<span>página ' + k + ' (aprox.)</span>'; folha.appendChild(g); y += passo; k++; }
}
window.addEventListener('resize', ajusta);

// ---------- Início ----------
prepara(); normaliza(); ajusta();
pilha.push(instantaneo()); pos = 0; sujo = false;
window.addEventListener('load', guias);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(guias);
})();
