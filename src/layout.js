import { html, raw, limpa } from './util.js';

// Classes processuais (RIST, art. 40) com a nomenclatura dos polos de cada uma.
// [sigla, nome completo, polo ativo, polo passivo]. Polo vazio = a classe não tem esse polo.
// ATENÇÃO: as classes marcadas "presumido" não constavam no PDF de nomenclaturas; sigla e polos foram presumidos.
export const CLASSES = [
  ['ACO', 'Ação Cível Originária', 'Autor', 'Réu'],
  ['ADO', 'Ação Direta de Inconstitucionalidade por Omissão', 'Requerente', 'Interessado'],
  ['ADC', 'Ação Declaratória de Constitucionalidade', 'Requerente', 'Interessado'],
  ['ADI', 'Ação Direta de Inconstitucionalidade', 'Requerente', 'Interessado'],
  ['AO', 'Ação contra Órgão Nacional de Administração e Disciplina Judicial ou do Ministério Público', 'Autor', 'Réu'], // presumido
  ['AP', 'Ação Penal', 'Autor/Querelante', 'Réu/Querelado'],
  ['AR', 'Ação Rescisória', 'Autor', 'Réu'],
  ['ARE', 'Agravo (contra a inadmissão de Recurso Extraordinário)', 'Agravante', 'Agravado'], // presumido
  ['ADPF', 'Arguição de Descumprimento de Preceito Fundamental', 'Requerente', 'Interessado'],
  ['AImp', 'Arguição de Impedimento', 'Arguente', 'Arguido'],
  ['AS', 'Arguição de Suspeição', 'Arguente', 'Arguido'],
  ['Cm', 'Comunicação', 'Comunicante', 'Interessado'],
  ['CAt', 'Conflito de Atribuições', 'Suscitante', 'Suscitado'], // presumido
  ['CC', 'Conflito de Competência', 'Suscitante', 'Suscitado'],
  ['DPP', 'Dissolução de Partido Político', 'Requerente', 'Requerido'], // presumido
  ['DAP', 'Divergência sobre Ato Presidencial', 'Requerente', 'Requerido'], // presumido
  ['Ext', 'Extradição', 'Requerente', 'Extraditando'],
  ['HC', 'Habeas Corpus', 'Impetrante/Paciente', 'Coator'],
  ['HD', 'Habeas Data', 'Impetrante', 'Impetrado'],
  ['IPres', 'Incapacidade Presidencial', 'Requerente', 'Requerido'], // presumido
  ['Inq', 'Inquérito', '', 'Investigado'],
  ['InsF', 'Inspeção Federal', 'Requerente', 'Requerido'], // presumido
  ['IF', 'Intervenção Federal', 'Requerente', 'Requerido'],
  ['LCE', 'Liberação de Competência Estadual', 'Requerente', 'Requerido'], // presumido
  ['MI', 'Mandado de Injunção', 'Impetrante', 'Impetrado'],
  ['MS', 'Mandado de Segurança', 'Impetrante', 'Impetrado'],
  ['Pet', 'Petição', 'Requerente', 'Requerido'],
  ['PAdm', 'Processo Administrativo', 'Requerente', 'Requerido'],
  ['PSV', 'Proposta de Súmula Vinculante', 'Proponente', ''],
  ['Rcl', 'Reclamação', 'Reclamante', 'Reclamado/Interessado/Beneficiário'],
  ['RCO', 'Recurso contra Condenação Originária', 'Recorrente', 'Recorrido'], // presumido
  ['RVM', 'Recurso de Verificação de Mandato', 'Recorrente', 'Recorrido'], // presumido
  ['RE', 'Recurso Extraordinário', 'Recorrente', 'Recorrido'],
  ['RO', 'Recurso Ordinário', 'Recorrente', 'Recorrido'], // presumido
  ['RvC', 'Revisão Criminal', 'Requerente', 'Requerido'],
  ['VFL', 'Verificação Formal de Lei', 'Requerente', 'Requerido'], // presumido
];
const POLO_PADRAO = ['Requerente', 'Requerido'];
export const classeInfo = s => CLASSES.find(x => x[0] === s) || null;
export const nomeClasse = s => { const c = classeInfo(s); return c ? c[1] : s; };
export const polosDe = s => { const c = classeInfo(s); return c ? [c[2], c[3]] : POLO_PADRAO; };
export const POLOS_JSON = JSON.stringify(Object.fromEntries(CLASSES.map(c => [c[0], [c[2], c[3]]])));

// OAB: guardada como "NÚMERO/UF" (ex.: 456/SP) e exibida como "OAB/SP 456"
export const UFS = [['AC','Acre'],['AL','Alagoas'],['AP','Amapá'],['AM','Amazonas'],['BA','Bahia'],['CE','Ceará'],['DF','Distrito Federal'],['ES','Espírito Santo'],['GO','Goiás'],['MA','Maranhão'],['MT','Mato Grosso'],['MS','Mato Grosso do Sul'],['MG','Minas Gerais'],['PA','Pará'],['PB','Paraíba'],['PR','Paraná'],['PE','Pernambuco'],['PI','Piauí'],['RJ','Rio de Janeiro'],['RN','Rio Grande do Norte'],['RS','Rio Grande do Sul'],['RO','Rondônia'],['RR','Roraima'],['SC','Santa Catarina'],['SP','São Paulo'],['SE','Sergipe'],['TO','Tocantins']];
export const oabOk = o => /^\d{1,8}\/[A-Z]{2}$/.test(o || '');
export const oabTxt = o => { const m = /^(\d+)\/([A-Z]{2})$/.exec(o || ''); return m ? `OAB/${m[2]} ${m[1]}` : o ? `OAB ${o}` : ''; };
export const oabPartes = o => { const [n, uf] = String(o || '').split('/'); return { n: n || '', uf: uf || '' }; };
export const ufSelect = (valor = '', nome = 'uf', estilo = '', obrig = false) => html`<select name="${nome}" aria-label="Estado (UF) da OAB" style="${estilo}" ${obrig ? raw('required') : ''}><option value=""></option>${UFS.map(([u, n]) => html`<option value="${u}" ${u === valor ? raw('selected') : ''}>${u} - ${n}</option>`)}</select>`;

// Número do processo sempre com no mínimo 2 dígitos: 01, 02, ... 10, 100
export const NUM = n => String(n).padStart(2, '0');

const LOGO = raw('<svg width="70" height="40" viewBox="8 8 546 314" role="img" aria-label="STF"><path fill="#fff" d="M8 8H175V49.5C175 141.5 115.1 241.7 8 253ZM8 264H20.3C83 265.5 134.8 290.3 163 321H8ZM197 8H364V49.5C364 141.5 304.1 241.7 197 253ZM197 264H209.3C272 265.5 323.8 290.3 352 321H197ZM386 8H553V49.5C553 141.5 493.1 241.7 386 253ZM386 264H398.3C461 265.5 512.8 290.3 541 321H386Z"/></svg>');
export const tag = (t, c = 'o') => html`<span class="tg ${c}">${t}</span>`;
const SIG = { publico: ['PÚBLICO', 'g'], segredo: ['SEGREDO DE JUSTIÇA', 'k'], absoluto: ['SIGILO ABSOLUTO', 'r'] };
export const sigiloTag = s => tag(...(SIG[s] || SIG.segredo));
export const MIN = n => n ? 'MIN. ' + n : '–';

// Responsável por uma movimentação: guardado como "NOME|Função" (sem mudar o banco).
export const RESP = (nome, funcao) => funcao ? nome + '|' + funcao : nome;
export const respHtml = s => { const [n, f] = String(s || '').split('|'); return f ? html`${n}<br><small class="fn">${f}</small>` : html`${n}`; };
export const FUNCOES = ['Ministro', 'Presidente do STF', 'Procurador-Geral da República', 'Advogado-Geral da União', 'Advogado', 'Autoridade', 'Parte'];

const IC = d => raw(`<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="${d}" stroke="#1c2a21" stroke-width="2" fill="none"/></svg>`);
const AL = { justifyLeft: ['M3 5h14M3 9h9M3 13h14M3 17h9', 'Alinhar à esquerda'], justifyCenter: ['M3 5h14M6 9h8M3 13h14M6 17h8', 'Centralizar'], justifyRight: ['M3 5h14M8 9h9M3 13h14M8 17h9', 'Alinhar à direita'], justifyFull: ['M3 5h14M3 9h14M3 13h14M3 17h14', 'Justificar'] };
// Editor de texto formatado (negrito, itálico, sublinhado, alinhamento)
export const rte = (nome, rotulo, valor = '') => html`<div style="margin-bottom:12px"><span class="fl">${rotulo}</span><div class="rte" data-rte><div class="tl"><button type="button" class="tbn" data-cmd="bold" aria-label="Negrito"><b>B</b></button><button type="button" class="tbn" data-cmd="italic" aria-label="Itálico"><i>I</i></button><button type="button" class="tbn" data-cmd="underline" aria-label="Sublinhado"><u>U</u></button><span class="al"><button type="button" class="tbn" data-al aria-label="Alinhamento" aria-expanded="false">${IC(AL.justifyLeft[0])}<span style="font-size:10px;margin-left:4px">▼</span></button><div class="mn" hidden>${Object.entries(AL).map(([c, [d, n]]) => html`<button type="button" class="tbn" data-cmd="${c}" aria-label="${n}">${IC(d)}</button>`)}</div></span></div><div class="ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${rotulo}">${raw(limpa(valor))}</div><input type="hidden" name="${nome}"></div></div>`;

// Campo de classe: começa em branco, só com a setinha; ao digitar a lista vai diminuindo.
// "Outro" (se permitido) libera a escrita livre no próprio campo.
// Campos enviados: classe (sigla ou "Outro") e classe_outro (texto livre).
export function comboClasse({ valor = '', outro = true, rotulo = 'Classe', obrigatorio = true, nome = 'classe', id = '', placeholder = '', estilo = '' } = {}) {
  const info = classeInfo(valor);
  const livre = valor && !info;
  const ini = info ? `${info[1]} (${info[0]})` : livre ? valor : '';
  return html`<div class="cb" ${id ? raw('id="' + id + '"') : ''} style="${estilo}" data-cb data-outro="${outro ? '1' : ''}" ${livre ? raw('data-livre="1"') : ''}><input class="cbi" type="text" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-label="${rotulo}" placeholder="${placeholder}" autocomplete="off" value="${ini}" ${obrigatorio ? raw('required') : ''}><button type="button" class="cba" tabindex="-1" aria-label="Mostrar a lista de classes"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 4.5l5 5 5-5" stroke="#1c2a21" stroke-width="2" fill="none"/></svg></button><ul class="cbl" role="listbox" hidden>${CLASSES.map(c => html`<li role="option" data-v="${c[0]}" data-n="${c[1]}">${c[1]} (${c[0]})</li>`)}${outro ? html`<li role="option" data-v="Outro" data-n="Outro">Outro</li>` : ''}</ul><input type="hidden" name="${nome}" value="${info ? valor : livre ? 'Outro' : ''}"><input type="hidden" name="${nome}_outro" value="${livre ? valor : ''}"></div>`;
}

export function pagina(c, titulo, sub, corpo, status = 200) {
  const u = c.get('u');
  const dir = u ? html`<span style="font-size:13px">${u.nome}</span><a class="bs" href="/meus">Meus processos</a>${u.admin ? html`<a class="bs" href="/admin">Administração</a>` : ''}<a class="bs" href="/sair">Sair</a>` : html`<a class="bs" href="/login">Entrar com Discord</a>`;
  const ok = c.req.query('ok'), er = c.req.query('erro');
  const flash = ok ? html`<div class="msg" role="status">${ok.slice(0, 200)}</div>` : er ? html`<div class="msg er" role="alert">${er.slice(0, 200)}</div>` : '';
  const pg = html`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PJe – ${titulo}</title><link rel="stylesheet" href="/style.css"></head><body><div class="hd"><div class="hi"><a href="/" style="display:flex" aria-label="Início">${LOGO}</a><div><b>PJe – Processo Judicial Eletrônico</b><br><small>Supremo Tribunal Federal – ${sub}</small></div><span class="sp"></span>${dir}</div></div><div class="wr">${flash}${corpo}</div><script src="/app.js" defer></script></body></html>`;
  return c.html(pg.s, status);
}
