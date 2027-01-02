import { html, raw, limpa, esc } from './util.js';
import { dataRP, fmtRP, rotuloRP, avisoRecesso } from '../public/tempo.js';

// Classes processuais com a nomenclatura dos polos de cada uma.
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
  ['VFL', 'Verificação Formal de Lei', 'Requerente', 'Interessado'], // o Presidente da República provoca; o Presidente da Assembleia Nacional é só ouvido (RISTF do RP, arts. 178 e 179). Sigla presumida.
];
const POLO_PADRAO = ['Requerente', 'Requerido'];
export const classeInfo = s => CLASSES.find(x => x[0] === s) || null;
export const nomeClasse = s => { const c = classeInfo(s); return c ? c[1] : s; };
export const polosDe = s => { const c = classeInfo(s); return c ? [c[2], c[3]] : POLO_PADRAO; };
export const POLOS_JSON = JSON.stringify(Object.fromEntries(CLASSES.map(c => [c[0], [c[2], c[3]]])));

// OAB: guardada e exibida como "NÚMERO/ANO" (ex.: 456/2026). Zeros à esquerda são ignorados.
export const oabOk = o => { const m = /^(\d{1,8})\/(\d{4})$/.exec(o || ''); return !!m && +m[1] > 0 && +m[2] >= 1900 && +m[2] <= 2100; };
export const oabNorm = t => { const m = /^\s*(\d{1,8})\s*\/\s*(\d{4})\s*$/.exec(String(t || '')); if (!m) return null; const o = +m[1] + '/' + m[2]; return oabOk(o) ? o : null; };
export const oabTxt = o => o ? `OAB ${o}` : '';

// Número do processo sempre com no mínimo 2 dígitos: 01, 02, ... 10, 100
export const NUM = n => String(n).padStart(2, '0');
// Localização (origem) do processo, depois do número: "Inq 04/DF". Padrão DF; editável na retificação.
export const LOC_PADRAO = 'DF';
export const locDe = x => String(x || '').toUpperCase().replace(/[^A-ZÀ-Ü]/g, '').slice(0, 12) || LOC_PADRAO;
export const UFS = [['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'], ['CE', 'Ceará'], ['DF', 'Distrito Federal'], ['ES', 'Espírito Santo'], ['GO', 'Goiás'], ['MA', 'Maranhão'], ['MT', 'Mato Grosso'], ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'], ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'], ['PE', 'Pernambuco'], ['PI', 'Piauí'], ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'], ['RS', 'Rio Grande do Sul'], ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'], ['SE', 'Sergipe'], ['TO', 'Tocantins']];
// Opções do seletor de localização; `atual` fora da lista (valor antigo/personalizado) é mantido como opção
export const opcoesLoc = atual => { const a = atual || LOC_PADRAO; return html`${UFS.map(([u, n]) => html`<option value="${u}"${u === a ? raw(' selected') : ''}>${u} – ${n}</option>`)}${UFS.some(([u]) => u === a) ? '' : html`<option value="${a}" selected>${a}</option>`}`; };
export const PROC = p => `${p.classe} ${NUM(p.numero)}/${p.localizacao || LOC_PADRAO}`;

// Botão do tema: a lua aparece no tema claro (leva ao escuro) e o sol no escuro (leva ao claro); o texto é ajustado pelo app.js
const BOTAO_TEMA = raw('<button type="button" class="tm" data-tema-alt aria-label="Mudar para o tema escuro" title="Mudar para o tema escuro"><svg class="lua" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg><svg class="sol" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>');
const LOGO = raw('<span class="lg" aria-hidden="true"></span>');
// Avatar padrão (pessoa sem foto), em tons do site
export const AVATAR = raw('<svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="20" style="fill:var(--av1)"/><circle cx="20" cy="15.5" r="6.5" style="fill:var(--av2)"/><path d="M6.6 33.4C9 27.6 14 24.8 20 24.8s11 2.8 13.4 8.6A20 20 0 0 1 20 40a20 20 0 0 1-13.4-6.6z" style="fill:var(--av2)"/></svg>');
const DISCORD = raw('<span class="dc" aria-hidden="true"></span>');
// Ícones do painel de votação (como no PJe real): relatório (documento), voto (martelo) e anexo (clipe).
// Os dois primeiros herdam a cor do texto (currentColor); o clipe é a imagem /clipe.png usada como máscara.
export const ICO_RELATORIO = raw('<svg class="ic2" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M14 3.4V8h4.6z" fill="currentColor"/><path d="M8.6 12.2h6.8M8.6 16h6.8" stroke="currentColor" stroke-width="2.3"/></svg>');
export const ICO_VOTO = raw('<svg class="ic2" viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><g transform="rotate(45 15.5 8.5)"><rect x="11" y="5.7" width="9" height="5.6" rx=".6"/><rect x="9" y="4.3" width="3" height="8.4" rx="1.1"/><rect x="17.5" y="4.3" width="3" height="8.4" rx="1.1"/></g><path d="M14.2 10 5.6 18.6" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" fill="none"/></g></svg>');
export const CLIPE = raw('<span class="cl" aria-hidden="true"></span>');
export const tag = (t, c = 'o') => html`<span class="tg ${c}">${t}</span>`;
const SIG = { publico: ['PÚBLICO', 'g'], segredo: ['SEGREDO DE JUSTIÇA', 'k'], absoluto: ['SIGILO ABSOLUTO', 'r'] };
export const sigiloTag = s => tag(...(SIG[s] || SIG.segredo));
export const MIN = n => n ? 'MIN. ' + n : '–';

// Responsável por uma movimentação: guardado como "NOME|Função" (sem mudar o banco).
// Data atual no RP (a página é atualizada por /relogio.js a cada poucos segundos)
const relogioRP = () => { const r = dataRP(Date.now()); return html`<span class="rp" data-rp title="Data atual no RP (a cada 30 minutos reais passa uma data nova)"><small>Data no RP</small><b>${rotuloRP(r)}</b></span>`; };
// Faixa de aviso quando o RP está em recesso (o relogio.js põe e tira a faixa sozinho quando o recesso começa ou termina)
const avisoRec = () => { const t = avisoRecesso(dataRP(Date.now())); return t ? html`<div class="rec" role="status" data-rec>${t}</div>` : ''; };
// O PGR (ou a PGR) e qualquer integrante da cúpula do MPF: função "Procurador-Geral", "Procuradora-Geral", "Vice-Procurador-Geral",
// "Subprocuradora-Geral", "Procuradoria-Geral da República" ou "PGR". Não é advogado: nunca entra na lista de advogados.
export const ehPGR = f => /\b(sub|vice[- ]?)?procurador(?:a|ia)?[- ]geral\b|^\s*pgr\b/i.test(String(f || ''));
export const RESP = (nome, funcao) => funcao ? nome + '|' + funcao : nome;
// Gênero do(a) ministro(a), pelo primeiro nome (o cadastro não tem esse campo)
export const generoMin = nome => /a$/i.test(String(nome || '').trim().split(/\s+/)[0]) ? 'f' : 'm';
// Função de um ministro ao movimentar um processo: Relator(a) no próprio caso; Presidente do STF só em caso de outro relator
export const funcaoMin = (m, relatorId) => m.id === relatorId ? (generoMin(m.nome) === 'f' ? 'Relatora' : 'Relator') : m.presidente ? 'Presidente do STF' : 'Ministro';
// Responsável da movimentação. Se for o relator do processo, mostra Relator(a) (vale também para movimentações antigas)
export const respHtml = (s, relNome) => {
  let [n, f] = String(s || '').split('|');
  if (f && relNome && n === MIN(relNome) && (f === 'Presidente do STF' || f === 'Ministro')) f = generoMin(relNome) === 'f' ? 'Relatora' : 'Relator';
  return f ? html`${n}<br><small class="fn fr">${f}</small>` : html`${n}`;
};
export const FUNCOES = ['Ministro', 'Presidente do STF', 'Procurador-Geral da República', 'Advogado-Geral da União', 'Presidente do Conselho de Ministros', 'Presidente da República', 'Presidente da Assembleia', 'Governador', 'Advogado', 'Autoridade', 'Parte'];

const IC = d => raw(`<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="${d}" stroke="currentColor" stroke-width="2" fill="none"/></svg>`);
const AL = { justifyLeft: ['M3 5h14M3 9h9M3 13h14M3 17h9', 'Alinhar à esquerda'], justifyCenter: ['M3 5h14M6 9h8M3 13h14M6 17h8', 'Centralizar'], justifyRight: ['M3 5h14M8 9h9M3 13h14M8 17h9', 'Alinhar à direita'], justifyFull: ['M3 5h14M3 9h14M3 13h14M3 17h14', 'Justificar'] };
// Editor de texto formatado (negrito, itálico, sublinhado, alinhamento)
export const rte = (nome, rotulo, valor = '') => html`<div style="margin-bottom:12px"><span class="fl">${rotulo}</span><div class="rte" data-rte><div class="tl"><button type="button" class="tbn" data-cmd="bold" aria-label="Negrito"><b>B</b></button><button type="button" class="tbn" data-cmd="italic" aria-label="Itálico"><i>I</i></button><button type="button" class="tbn" data-cmd="underline" aria-label="Sublinhado"><u>U</u></button><span class="al"><button type="button" class="tbn" data-al aria-label="Alinhamento" aria-expanded="false">${IC(AL.justifyLeft[0])}<span style="font-size:10px;margin-left:4px">▼</span></button><div class="mn" hidden>${Object.entries(AL).map(([c, [d, n]]) => html`<button type="button" class="tbn" data-cmd="${c}" aria-label="${n}">${IC(d)}</button>`)}</div></span></div><div class="ed" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${rotulo}">${raw(String(valor ?? "").trim() === "null" ? "" : limpa(valor))}</div><input type="hidden" name="${nome}"></div></div>`;

// Campo de classe: começa em branco, só com a setinha; ao digitar a lista vai diminuindo.
// "Outro" (se permitido) libera a escrita livre no próprio campo.
// Campos enviados: classe (sigla ou "Outro") e classe_outro (texto livre).
export function comboClasse({ valor = '', outro = true, rotulo = 'Classe', obrigatorio = true, nome = 'classe', id = '', placeholder = '', estilo = '' } = {}) {
  const info = classeInfo(valor);
  const livre = valor && !info;
  const ini = info ? `${info[1]} (${info[0]})` : livre ? valor : '';
  return html`<div class="cb" ${id ? raw('id="' + id + '"') : ''} style="${estilo}" data-cb data-outro="${outro ? '1' : ''}" ${livre ? raw('data-livre="1"') : ''}><input class="cbi" type="text" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-label="${rotulo}" placeholder="${placeholder}" autocomplete="off" value="${ini}" ${obrigatorio ? raw('required') : ''}><button type="button" class="cba" tabindex="-1" aria-label="Mostrar a lista de classes"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 4.5l5 5 5-5" stroke="currentColor" stroke-width="2" fill="none"/></svg></button><ul class="cbl" role="listbox" hidden>${CLASSES.map(c => html`<li role="option" data-v="${c[0]}" data-n="${c[1]}">${c[1]} (${c[0]})</li>`)}${outro ? html`<li role="option" data-v="Outro" data-n="Outro">Outro</li>` : ''}</ul><input type="hidden" name="${nome}" value="${info ? valor : livre ? 'Outro' : ''}"><input type="hidden" name="${nome}_outro" value="${livre ? valor : ''}"></div>`;
}

// ---------- Ícones (traço simples, herdam a cor do texto) ----------
const ICONES = {
  email: '<path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 7l9 6 9-6"/>',
  martelo: '<path d="M13 10l7.383 7.418c.823.82.823 2.148 0 2.967a2.11 2.11 0 0 1-2.976 0l-7.407-7.385"/><path d="M6 9l4 4"/><path d="M13 10l-4-4"/><path d="M3 21h7"/><path d="M6.793 15.793l-3.586-3.586a1 1 0 0 1 0-1.414l2.293-2.293.5.5 3-3-.5-.5 2.293-2.293a1 1 0 0 1 1.414 0l3.586 3.586a1 1 0 0 1 0 1.414l-2.293 2.293-.5-.5-3 3 .5.5-2.293 2.293a1 1 0 0 1-1.414 0z"/>',
  pastaenvio: '<path d="M13 19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v3.5"/><path d="M16 22l5-5"/><path d="M21 21.5V17h-4.5"/>',
  calendario: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M16 3v4M8 3v4M4 11h16"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  clipe: '<path d="M15 7l-6.5 6.5a1.5 1.5 0 0 0 3 3L18 10a3 3 0 0 0-6-6l-6.5 6.5a4.5 4.5 0 0 0 9 9L21 12.5"/>',
  elo: '<path d="M9 15l6-6"/><path d="M11 6l.5-.5a5 5 0 0 1 7 7l-.5.5"/><path d="M13 18l-.4.5a5 5 0 0 1-7.1 0 5 5 0 0 1 0-7.1l.5-.4"/>',
  inicio: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22V12h6v10"/>',
  sino: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
  busca: '<circle cx="11" cy="11" r="8"/><path d="M21 21l-4.3-4.3"/>',
  pasta: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
  nova: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M12 18v-6M9 15h6"/>',
  raio: '<path d="M13 2L3 14h9l-1 8 10-12h-9z"/>',
  lapis: '<path d="M4 20h4l10.5-10.5a2.828 2.828 0 1 0-4-4L4 16v4"/><path d="M13.5 6.5l4 4"/>',
  lixeira: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12"/><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3"/>',
  xbaixar: '<path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/><path d="M7 11l5 5l5-5"/><path d="M12 4v12"/>',
  xcapa: '<path d="M3 7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3z"/><path d="M7 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0"/><path d="M15 8h2M15 12h2M7 16h10"/>',
  xsemana: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M16 3v4M8 3v4M4 11h16M7 14h.013M10.01 14h.005M13.01 14h.005M16.015 14h.005M13.015 17h.005M7.01 17h.005M10.01 17h.005"/>',
  xmes: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M16 3v4M8 3v4M4 11h16M8 14v4M12 14v4M16 14v4"/>',
  xsemestre: '<path d="M11.795 21H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4"/><path d="M18 14v4h4"/><path d="M14 18a4 4 0 1 0 8 0a4 4 0 1 0-8 0"/><path d="M15 3v4M7 3v4M3 11h16"/>',
  xano: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M16 3v4M8 3v4M4 11h16M11 15h1M12 15v3"/>',
  xtudo: '<path d="M15 3v4a1 1 0 0 0 1 1h4"/><path d="M18 17h-7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4l5 5v7a2 2 0 0 1-2 2z"/><path d="M16 17v2a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h2"/>',
  xmarcar: '<path d="M9 11l3 3l8-8"/><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/>',
  autos: '<rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M7.5 11V8a4.5 4.5 0 0 1 9 0v3M12 15v2"/>',
  gabinete: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  usuario: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  usuarios: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
  escudo: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  painel: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
  arq: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  lista: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  baixar: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
  sair: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  volta: '<path d="M19 12H5M12 19l-7-7 7-7"/>',
  menu: '<path d="M3 12h18M3 6h18M3 18h18"/>',
  lado: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  sessao: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M7.5 10.5l3 3 6-6"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  relogio: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
};
// Trilha de navegação do alto da página: casinha + "Início", etapas como links em pílula e a página atual em destaque.
// O `crumb` continua escrito como antes ("<a>…</a> › <a>…</a> › página atual"); aqui ele é separado nas etapas.
// Iniciais maiúsculas nas etapas (sem mexer em tags, entidades, siglas nem números; "de", "da", "do"… ficam minúsculas)
const MIUDAS = new Set(['a', 'o', 'e', 'de', 'da', 'do', 'das', 'dos', 'em', 'na', 'no', 'nas', 'nos', 'ao', 'para', 'por', 'com', 'sem']);
const iniciais = t => String(t).split(/(<[^>]+>|&[#\w]+;)/).map((x, k) => k % 2 ? x : x.replace(/(^|[\s(\/–-])(\p{L})(\p{L}*)/gu, (m, pre, a, resto, off) => pre + (MIUDAS.has((a + resto).toLowerCase()) && (off > 0 || pre) ? a + resto : a.toLocaleUpperCase('pt-BR') + resto))).join('');
// Ícone do tipo de documento da página atual (mesmo traço dos demais ícones do site): despacho, decisões, ofício, mandado, voto, ata…
const ICONES_TIPO = {
  despacho: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  decisao: '<path d="M12 3v18M6 21h12M5 7h14"/><path d="M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>',
  liminar: ICONES.raio,
  extincao: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  oficio: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  mandado: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 15l2 2 4-4"/>',
  voto: '<path d="M9 11l3 3 8-8"/><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h9"/>',
  relatorio: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
  ata: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2M9 12h6M9 16h6"/>',
  documento: ICONES.arq,
};
// Cada etapa da trilha leva o ícone da sua página (os mesmos do menu lateral); processo (ex.: ADPF 01) = papel; documentos = ícone do tipo
const TIPO_ICONE = [[/^[A-Za-zÀ-ú]{1,8}\s+\d[\d.\-/]*$/, 'documento'], [/extin/i, 'extincao'], [/liminar/i, 'liminar'], [/\bata\b/i, 'ata'], [/monocr|decis/i, 'decisao'], [/despacho/i, 'despacho'], [/of[ií]cio/i, 'oficio'], [/mandado/i, 'mandado'], [/voto/i, 'voto'], [/relat[óo]rio/i, 'relatorio'],
  [/publica[cç][õo]es no discord/i, 'chat'], [/notifica/i, 'sino'], [/consulta|pesquisa/i, 'busca'], [/sess(ão|ões)/i, 'sessao'], [/sorteio/i, 'raio'], [/processos/i, 'pasta'], [/nova a[cç]ão|protocolar/i, 'nova'], [/painel|administra/i, 'painel'], [/log de|auditoria/i, 'lista'], [/backup/i, 'baixar'], [/ministros|advogados/i, 'usuarios'], [/cadastro/i, 'usuario'], [/acesso|autoridades|aviso|teste/i, 'escudo'], [/^processo$|documento|arquivo/i, 'documento']];
const ICONES_TODOS = { ...ICONES, ...ICONES_TIPO };
const iconeTipo = (t, padrao = '') => { const txt = String(t).replace(/<[^>]+>/g, '').replace(/&[#\w]+;/g, ' ').trim(); const m = TIPO_ICONE.find(([re]) => re.test(txt)); const k = m ? m[1] : padrao; return k && ICONES_TODOS[k] ? html`<svg class="ti" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${raw(ICONES_TODOS[k])}</svg>` : ''; };
// Etapa do meio (link): ícone da página antes do texto, com iniciais maiúsculas
const iniciaisComIcone = e => { const m = /^(<a\b[^>]*>)([\s\S]*)(<\/a>)$/.exec(e); const ic = iconeTipo(e).s; return m ? m[1] + ic + iniciais(m[2]) + m[3] : ic + iniciais(e); };
const trilha = (sub, crumb, u, iconePadrao = '', secao = '') => {
  if (sub === 'Início') return html`<nav class="cr" aria-label="Você está em"><ol><li aria-current="page"><span class="hm"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${raw(ICONES.inicio)}</svg>Início</span></li></ol></nav>`;
  const etapas = (crumb ? String(esc(crumb)) : String(esc(sub))).split(' › ');
  // Início não é "pai" das outras páginas: a trilha começa pela categoria do painel lateral (só rótulo, sem link), se houver
  const plano = t => String(t).replace(/<[^>]+>/g, '').replace(/&[#\w]+;/g, ' ').trim().toLowerCase();
  const sec = secao && plano(secao) !== plano(etapas[0]) ? html`<li><span class="sec">${secao}</span></li>` : '';
  return html`<nav class="cr" aria-label="Você está em"><ol>${sec}${etapas.map((e, i) => i === etapas.length - 1 ? html`<li aria-current="page"><span>${iconeTipo(e, iconePadrao)}${raw(iniciais(e))}</span></li>` : html`<li>${raw(iniciaisComIcone(e))}</li>`)}</ol></nav>`;
};

// Botão "Voltar" (pílula: círculo com seta + texto + referência): usado nos editores, na ata e na leitura de votos
export const voltar = (href, rotulo, ref = '') => html`<a class="vt" href="${href}"><span class="c"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></span>${rotulo}${ref ? html` <small>${ref}</small>` : ''}</a>`;
export const ico = n => raw(`<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[n] || ''}</svg>`);

// Perfil de quem está na sessão (para o cabeçalho)
export const papel = u => u.admin ? 'Administração' : [u.ministro ? (u.ministro.presidente ? 'Presidente do STF' : 'Ministro(a)') : '', u.perfis.length ? (u.perfis[0].funcao || 'Advogado(a)') : ''].filter(Boolean).join(' · ') || 'Usuário';

// Itens do painel lateral, conforme o perfil. g = título de grupo; h = destino; n = contador.
function itensMenu(u) {
  if (!u) return [{ t: 'Consulta pública', i: 'busca', h: '/pesquisa' }, { t: 'Sessões virtuais', i: 'sessao', h: '/sessoes' }];
  if (u.admin) return [
    { t: 'Painel', i: 'painel', h: '/admin' },
    { g: 'Rotina do tribunal' }, { t: 'Protocolar ação', d: 'Protocolar como autoridade', i: 'nova', h: '/admin/protocolar' }, { t: 'Conclusos', d: 'Conclusos (Secretaria)', i: 'lista', h: '/admin/conclusos' }, { t: 'Sorteio de relator', i: 'raio', h: '/admin/sorteio' }, { t: 'Autos acautelados', i: 'autos', h: '/admin/autos' }, { t: 'Pesquisa de processos', i: 'busca', h: '/pesquisa' }, { t: 'Sessões virtuais', i: 'sessao', h: '/sessoes' },
    { g: 'Cadastros' }, { t: 'Ministros', i: 'gabinete', h: '/admin/ministros' }, { t: 'Advogados', i: 'usuarios', h: '/admin/advogados' }, { t: 'Autoridades e logins', i: 'escudo', h: '/admin/autoridades' },
    { g: 'Discord' }, { t: 'Bot do Discord', i: 'sino', h: '/admin/bot' }, { t: 'Publicações', d: 'Publicações no Discord', i: 'chat', h: '/admin/discord' },
    { g: 'Sistema' }, { t: 'Modo de teste', i: 'usuario', h: '/admin/teste' }, { t: 'Log de auditoria', i: 'lista', h: '/admin/log' }, { t: 'Exportar backup', i: 'baixar', h: '/admin/backup' },
  ];
  if (u.pendente) return [{ t: 'Concluir cadastro', i: 'usuario', h: '/cadastro' }];
  const adv = u.perfis.length > 0, min = !!u.ministro;
  const l = [{ g: 'Geral' }, { t: 'Início', i: 'inicio', h: '/' }, { t: 'Notificações', i: 'sino', h: '/notificacoes', n: u.naoLidas }, { t: 'Pesquisa', i: 'busca', h: '/pesquisa' }, { t: 'Sessões virtuais', i: 'sessao', h: '/sessoes' }];
  if (adv || min) l.push({ g: min && !adv ? 'Gabinete' : 'Processos' }, { t: min && !adv ? 'Processos do gabinete' : 'Meus processos', i: 'pasta', h: '/meus' });
  if (min) l.push({ t: 'Autos conclusos', i: 'lista', h: '/gabinete/conclusos', n: u.conclusos, ln: 'pendentes' });
  if (min) l.push({ t: 'Pedidos de liminar', i: 'raio', h: '/meus?f=liminar' }, { t: 'Autos acautelados', i: 'autos', h: '/gabinete/autos' });
  if (adv) l.push({ t: 'Nova ação', i: 'nova', h: '/protocolar' });
  if (!adv && !min && u.ehAdmin) l.push({ g: 'Conta' }, { t: 'Cadastro de advogado', i: 'usuario', h: '/cadastro' });
  return l;
}

export function pagina(c, titulo, sub, corpo, status = 200, opc = {}) {
  const u = c.get('u'), caminho = new URL(c.req.url).pathname, f = c.req.query('f') || '';
  const on = h => { const [pt, qs] = h.split('?'); return (pt === caminho || (pt === '/sessoes' && caminho.startsWith('/sessoes')) || (!u && caminho === '/' && pt === '/pesquisa')) && (qs ? qs === 'f=' + f : !f); };
  const itens = itensMenu(u);
  const item = x => html`<a class="ni ${on(x.h) ? 'on' : ''}" href="${x.h}" title="${x.d || x.t}" ${on(x.h) ? raw('aria-current="page"') : ''}>${ico(x.i)}<span class="lb">${x.t}</span>${x.n ? html`<span class="nb" aria-label="${x.n} ${x.ln || 'não lidas'}">${x.n > 99 ? '99+' : x.n}</span>` : ''}</a>`;
  // Itens agrupados por categoria (cada categoria é recolhível; o app.js guarda quais ficaram fechadas)
  const grupos = [];
  for (const x of itens) { if (x.g || !grupos.length) grupos.push({ g: x.g || '', l: [] }); if (!x.g) grupos[grupos.length - 1].l.push(x); }
  const chevron = raw('<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
  const nav = grupos.map((gr, k) => gr.g
    ? html`<div class="sgrp" data-g="${gr.g}"><button type="button" class="sg" aria-expanded="true" aria-controls="gi${k}"><span>${gr.g}</span>${chevron}</button><div class="gi" id="gi${k}">${gr.l.map(item)}</div></div>`
    : html`<div class="sgrp"><div class="gi">${gr.l.map(item)}</div></div>`);
  // Categoria da página atual (rótulo da trilha): a do item do menu que está ativo; páginas de processo ficam em "Processos"
  const iat = itens.findIndex(x => x.h && on(x.h));
  let secao = iat >= 0 ? (itens.slice(0, iat).reverse().find(x => x.g) || {}).g || '' : '';
  if (!secao && u && !u.admin && !u.pendente && caminho.startsWith('/processo/')) secao = 'Processos';
  const rodape = !u
    ? html`<a class="ni" href="/login" title="Entrar">${DISCORD}<span class="lb">Entrar</span></a><a class="ni" href="/acesso" title="Acesso institucional (login e senha)">${ico('escudo')}<span class="lb">Acesso institucional</span></a>`
    : html`${u.teste ? html`<form method="post" action="/modo-teste/sair"><button class="ni" title="Sair do modo de teste">${ico('volta')}<span class="lb">Sair do modo de teste</span></button></form>` : ''}${u.ehAdmin && !u.admin && !u.teste ? html`<form method="post" action="/modo-admin/entrar"><button class="ni" title="Acesso administrativo">${ico('escudo')}<span class="lb">Acesso administrativo</span></button></form>` : ''}${u.admin ? html`<form method="post" action="/modo-admin/sair"><button class="ni" title="Voltar ao acesso comum">${ico('volta')}<span class="lb">Voltar ao acesso comum</span></button></form>` : ''}<a class="ni" href="/sair" title="Sair">${ico('sair')}<span class="lb">Sair</span></a>`;
  const oab = u && !u.admin ? (u.perfis.find(x => !x.npc && x.oab) || {}).oab : '';
  const chip = u ? html`<div class="usr"><span class="av">${AVATAR}</span><span class="un"><b>${u.nome}</b><small>${papel(u)}${oab ? ' · ' + oabTxt(oab) : ''}</small></span></div>` : html`<a class="ent" href="/login" title="Entrar com o Discord">${DISCORD}Entrar</a>`;
  const ok = c.req.query('ok'), er = c.req.query('erro');
  const flash = ok ? html`<div class="msg" role="status">${ok.slice(0, 200)}</div>` : er ? html`<div class="msg er" role="alert">${er.slice(0, 200)}</div>` : '';
  const h1 = opc.h1 === undefined ? sub : opc.h1;
  const cab = html`<div class="ph0">${trilha(sub, opc.crumb, u, opc.icone, secao)}${h1 ? html`<h1>${h1}</h1>` : ''}${opc.sub ? html`<p class="sb">${opc.sub}</p>` : ''}</div>`;
  const pg = html`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>PJe – ${titulo}</title><meta name="color-scheme" content="light dark"><meta name="theme-color" content="#ffffff"><script src="/tema.js"></script><link rel="icon" type="image/png" href="/favicon.png"><link rel="stylesheet" href="/style.css">${(opc.css || []).map(h => html`<link rel="stylesheet" href="${h}">`)}</head><body><a class="skip" href="#cj">Ir para o conteúdo</a><header class="top"><button type="button" class="mb" data-menu aria-label="Menu" aria-expanded="true" aria-controls="side" title="Menu">${ico('lado')}</button><a class="brand" href="/" aria-label="Início">${LOGO}<span><b>PJe – Processo Judicial Eletrônico</b><small>Supremo Tribunal Federal</small></span></a><span class="sp"></span>${relogioRP()}${BOTAO_TEMA}${chip}</header><div class="shell"><div class="ov" data-ov hidden></div><nav class="side" id="side" aria-label="Menu principal">${u && u.admin ? html`<div class="modo">MODO ADMINISTRATIVO</div>` : u && u.teste ? html`<div class="modo">MODO DE TESTE</div>` : ''}<div class="itens">${nav}</div><div class="rod">${rodape}</div></nav><main class="main" id="cj">${cab}<div class="pg${opc.wide ? ' wide' : ''}">${u && u.teste ? html`<div class="tst" role="status"><span>Modo de teste: você está vendo o site como <b>${u.teste.nome}</b> (${u.teste.tipo === 'min' ? 'ministro' : 'advogado'}). Nada do que fizer aqui é real: tudo é apagado quando você sair.</span><form method="post" action="/modo-teste/sair"><button class="bs">Sair e apagar tudo</button></form></div>` : ''}${avisoRec()}${flash}${corpo}</div></main></div><script src="/app.js" defer></script><script type="module" src="/relogio.js"></script>${(opc.js || []).map(h => html`<script src="${h}" defer></script>`)}</body></html>`;
  return c.html(pg.s, status);
}
