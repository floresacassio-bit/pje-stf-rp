import { html, raw, limpaDoc } from './util.js';

// ---------- Comunicações do(a) relator(a): ofício eletrônico e mandado de intimação ----------
// Documento no padrão do STF: A4, Palatino 12 pt, brasão e "Supremo Tribunal Federal" no alto, selo URGENTE,
// título com número, destinatário, identificação dos autos, corpo justificado e assinatura centralizada.
// Este módulo só monta e valida o documento (sem rotas), para servir ao editor e à visualização dos publicados.

export const KINDS = {
  OFÍCIO: { chave: 'oficio', movimento: 'OFÍCIO ELETRÔNICO EXPEDIDO', nome: 'Ofício eletrônico', pagina: { esq: '3cm', dir: '2cm' } },
  MANDADO: { chave: 'mandado', movimento: 'MANDADO DE INTIMAÇÃO EXPEDIDO', nome: 'Mandado de intimação', pagina: { esq: '2.8cm', dir: '1.8cm' } },
};
export const ehCom = t => t === 'OFÍCIO' || t === 'MANDADO';
const clean = (s, n) => String(s ?? '').replace(/[\r\n\t|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// Valida e limpa o que vem do navegador. Devolve null se o formato estiver errado.
export function estadoComOk(b) {
  if (!b || typeof b !== 'object' || !ehCom(b.tipo)) return null;
  const x = b.x && typeof b.x === 'object' ? b.x : {};
  const linhas = (Array.isArray(b.linhas) ? b.linhas : []).slice(0, 80).map(l => ({ k: clean(l && l.k, 60), v: clean(l && l.v, 400) })).filter(l => l.k || l.v);
  const a = b.ass && typeof b.ass === 'object' ? b.ass : {};
  const of = b.tipo === 'OFÍCIO';
  return {
    v: 1, tipo: b.tipo, genero: b.genero === 'f' ? 'f' : 'm', esp: b.esp ? 1 : 0,
    data: /^\d{4}-\d{2}-\d{2}$/.test(b.data || '') ? b.data : '',
    urg: b.urg ? 1 : 0, cab: of && b.cab === 'ref' ? 'ref' : 'autos',
    x: { num: clean(x.num, 80), data: of ? clean(x.data, 120) : '', d1: of ? clean(x.d1, 160) : '', d2: of ? clean(x.d2, 160) : '', d3: of ? clean(x.d3, 200) : '', d4: of ? clean(x.d4, 200) : '', ref: of ? clean(x.ref, 200) : '' },
    dt: clean(b.dt, 300), linhas, corpo: limpaDoc(String(b.corpo || '')),
    ass: { cargo: clean(a.cargo, 40), nome: clean(a.nome, 120), funcao: clean(a.funcao, 60), nota: clean(a.nota, 120) },
  };
}

// HTML do documento (igual no editor, na visualização e na impressão). editavel = campos editáveis do editor.
export function docComHtml(s, editavel = false) {
  const ed = (r, ph = '') => editavel ? raw(` data-r="${r}" contenteditable="plaintext-only" spellcheck="true"${ph ? ` data-ph="${ph}"` : ''}`) : '';
  const x = s.x || {}, ass = s.ass || {}, of = s.tipo === 'OFÍCIO';
  const brasao = html`<div class="d-brasao" role="img" aria-label="Supremo Tribunal Federal"><img class="b-arm" src="/img/brasao-republica.png" alt="" draggable="false"><img class="b-tit" src="/img/stf-titulo.svg" alt="" draggable="false"></div>`;
  const urg = html`<p class="x-urg">${s.urg ? html`<span>URGENTE</span>` : ''}</p>`;
  const num = html`<p class="x-num"${ed('x-num', of ? 'Ofício eletrônico n° 0/0000' : 'MANDADO DE INTIMAÇÃO n° 0/0000')}>${x.num}</p>`;
  const autos = html`<div class="d-cab"${editavel ? raw(' data-r="dh"') : ''}><p class="d-tit"${ed('dt')}>${s.dt}</p>${(s.linhas || []).map((l, i) => html`<div class="d-lin"><span class="d-rot"${ed('k' + i)}>${l.k}</span><span class="d-val"${ed('v' + i)}>${l.v}</span></div>`)}</div>`;
  const corpo = html`<div class="d-corpo"${editavel ? raw(' data-r="corpo" contenteditable="true" role="textbox" aria-multiline="true" aria-label="Texto do documento" spellcheck="true"') : ''}>${raw(limpaDoc(s.corpo || ''))}</div>`;
  const fecho = html`<div class="d-ass"><p>${editavel ? html`<span class="d-cargo"${ed('ass-cargo')}>${ass.cargo}</span>` : ass.cargo} ${editavel ? html`<span class="d-nm"${ed('ass-nome')}>${ass.nome}</span>` : html`<span class="d-nm">${ass.nome}</span>`}</p><p class="d-fn"${ed('ass-funcao')}>${ass.funcao}</p>${ass.nota || editavel ? html`<p class="d-nt"${ed('ass-nota')}>${ass.nota}</p>` : ''}</div>`;
  const topo = html`${brasao}${urg}${num}`;
  const dest = html`<div class="x-dest">${['d1', 'd2', 'd3', 'd4'].map((k, i) => (x[k] || editavel) ? html`<p${ed('x-' + k, ['A Sua Excelência o Senhor / a Senhora', 'Cargo e nome do(a) destinatário(a)', 'Função', 'Complemento (opcional)'][i])}>${x[k]}</p>` : '')}</div>`;
  const ident = of && s.cab === 'ref' ? html`<p class="x-ref"${ed('x-ref', 'Referência: classe e número')}>${x.ref}</p>` : autos;
  return html`<div class="doc d-com ${of ? 'd-of' : 'd-man'}${of && s.cab === 'ref' ? ' c-ref' : ''}${s.esp ? ' d-esp' : ''}">${topo}${of ? html`<p class="x-data"${ed('x-data')}>${x.data}</p>${dest}` : ''}${ident}${corpo}${fecho}</div>`;
}

// Página A4 como nos documentos do STF: o brasão começa a 1,2 cm do topo da 1ª página; margens conforme o modelo
export const cssComPagina = tipo => { const k = KINDS[tipo] || KINDS.OFÍCIO; return html`<style>@page{size:A4;margin:2.5cm ${raw(k.pagina.dir)} 2.5cm ${raw(k.pagina.esq)}}@page :first{margin-top:1.2cm}</style>`; };
