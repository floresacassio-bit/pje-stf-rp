import { html, raw, limpa, fmt, fmtRpHora } from './util.js';
import { dataRP } from '../public/tempo.js';
import { garanteDocs, estadoOk, docHtml } from './despacho.js';
import { ehCom, estadoComOk, docComHtml } from './comdoc.js';
import { pagina, voltar, NUM, MIN, nomeClasse, sigiloTag, ico, ehPGR, oabTxt, respHtml } from './layout.js';

// ---------- Exportar processo ----------
// Abre uma página pronta para imprimir / salvar em PDF, com a capa do processo e (conforme a opção) as movimentações,
// já com o texto dos documentos publicados. Opções: capa, última semana, último mês, últimos 6 meses, último ano, tudo,
// deliberações (despachos e decisões) e selecionar (a pessoa marca as movimentações). Os períodos contam em tempo de RP.
// Rota: /processo/:n/exportar?modo=capa|semana|mes|6meses|ano|tudo|deliberacoes|selecionar|sel[&seq=1&seq=2…]

export const MODOS = [['capa', 'Capa'], ['semana', 'Última semana'], ['mes', 'Último mês'], ['6meses', 'Últimos 6 meses'], ['ano', 'Último ano'], ['tudo', 'Tudo'], ['deliberacoes', 'Deliberações'], ['selecionar', 'Selecionar']];
const GRUPOS = [['capa'], ['semana', 'mes', '6meses', 'ano'], ['tudo'], ['deliberacoes'], ['selecionar']];
const ROTULO = Object.fromEntries(MODOS);

// Menu "Exportar processo ▾" (fica no cabeçalho da lista de andamentos)
export const menuExportar = p => html`<details class="xp"><summary class="bs">${ico('baixar')}<span>Exportar processo</span><svg class="xp-seta" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary><div class="xp-m">${GRUPOS.map((g, i) => html`${i ? html`<hr>` : ''}${g.map(k => html`<a href="/processo/${p.numero}/exportar?modo=${k}">${ROTULO[k]}</a>`)}`)}</div></details>`;

// Dia de RP (número de dias) de um instante real; null quando o tempo do RP está parado
const rpDia = ms => { const r = dataRP(ms); return r ? Date.UTC(r.ano, r.mes - 1, r.dia) / 864e5 : null; };
const recuaMeses = (r, n) => { const a = new Date(Date.UTC(r.ano, r.mes - 1 - n, 1)), max = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 1, 0)).getUTCDate(); return Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), Math.min(r.dia, max)) / 864e5; };
const dBR = d => { const x = new Date(d * 864e5); return String(x.getUTCDate()).padStart(2, '0') + '/' + String(x.getUTCMonth() + 1).padStart(2, '0') + '/' + x.getUTCFullYear(); };
// Primeiro dia de RP do período (ou null se não há limite / o tempo do RP está parado)
function inicioPeriodo(modo, agora) {
  const r = dataRP(agora); if (!r) return null;
  const hoje = Date.UTC(r.ano, r.mes - 1, r.dia) / 864e5;
  return modo === 'semana' ? hoje - 7 : modo === 'mes' ? recuaMeses(r, 1) : modo === '6meses' ? recuaMeses(r, 6) : modo === 'ano' ? recuaMeses(r, 12) : null;
}
const DELIB = /^(despacho|decis|extin|ac[oó]rd|senten|referend|julgado)/i;
const DELIB_DOC = /^(DESPACHO|DECIS|EXTIN|ACÓRD|ACORD)/i;
const nomeDoc = t => { const x = String(t || 'Documento').toLowerCase(); return x.charAt(0).toUpperCase() + x.slice(1); };

export function registraExportar(app, { podeVer, etiquetas, perfilCom, rotulosDe }) {
  const nega = (c, p, titulo) => pagina(c, 'Exportar – ' + titulo, 'Exportar processo', html`<div class="cd"><h2>Processo restrito</h2><p>O processo está em segredo de justiça ou sigilo. A exportação é restrita às partes, aos advogados habilitados, à relatoria, à presidência e à administração.</p></div>`, 403, { h1: '', crumb: titulo });

  app.get('/processo/:n/exportar', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10);
    const p = await db.prepare('SELECT p.*,m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.numero=?').bind(n).first();
    if (!p) return pagina(c, 'Processo não encontrado', 'Processo', html`<div class="cd">Processo não encontrado.</div>`, 404);
    const titulo = `${p.classe} ${NUM(p.numero)}`;
    if (!podeVer(u, p)) return nega(c, p, titulo);
    const qm = c.req.query('modo') || '', modo = Object.hasOwn(ROTULO, qm) ? qm : qm === 'sel' ? 'sel' : '';
    const opc = { h1: '', crumb: html`<a href="/processo/${p.numero}">${titulo}</a> › exportar`, icone: 'baixar', css: ['/editor.css'], js: ['/editor.js'], wide: true };
    const ands = (await db.prepare('SELECT * FROM andamentos WHERE processo_id=? ORDER BY seq').bind(p.id).all()).results;
    const vt = voltar(`/processo/${p.numero}`, 'Voltar ao processo', titulo);

    // ---- escolher as movimentações ----
    if (modo === 'selecionar' || (modo === 'sel' && !c.req.queries('seq'))) {
      const aviso = modo === 'sel' ? html`<div class="msg er" role="alert">Marque pelo menos uma movimentação.</div>` : '';
      return pagina(c, 'Exportar – ' + titulo, 'Exportar processo', html`<div class="eb-acoes no-print">${vt}</div>${aviso}<form class="cd" method="get" action="/processo/${p.numero}/exportar"><input type="hidden" name="modo" value="sel"><h2>Selecionar movimentações</h2><p class="nt">Marque o que deve entrar na exportação. O texto dos documentos publicados nas movimentações marcadas vai junto.</p><div class="acoes" style="margin:0 0 12px"><button type="button" class="bs" data-marca="1">Marcar todas</button><button type="button" class="bs" data-marca="0">Limpar</button></div>${ands.length ? html`<ul class="xp-sel">${[...ands].reverse().map(a => html`<li><label><input type="checkbox" name="seq" value="${a.seq}"><span class="xs"><b>${a.seq}</b> · ${fmtRpHora(a.quando) || fmt(a.quando)} · <span class="ev">${a.titulo}</span>${a.descricao ? html`<small>${a.descricao}</small>` : ''}</span></label></li>`)}</ul>` : html`<p class="vazio">Este processo ainda não tem movimentações.</p>`}<div class="acoes" style="margin-top:14px"><button class="btn" ${ands.length ? '' : raw('disabled')}>Gerar exportação</button></div></form>`, 200, { ...opc, js: [] });
    }
    if (!modo) return c.redirect(`/processo/${p.numero}/exportar?modo=capa`, 302);

    // ---- escolhe as movimentações do modo ----
    const agora = Date.now();
    let lista = [], resumo = '';
    if (modo === 'capa') resumo = 'Capa do processo';
    else if (modo === 'tudo') { lista = ands; resumo = 'Todas as movimentações'; }
    else if (modo === 'deliberacoes') { lista = ands; resumo = 'Deliberações (despachos e decisões)'; }
    else if (modo === 'sel') {
      const s = new Set(c.req.queries('seq').slice(0, 5000).map(x => parseInt(x, 10)).filter(Number.isFinite));
      lista = ands.filter(a => s.has(a.seq)); resumo = `Movimentações selecionadas (${lista.length})`;
    } else {
      const ini = inicioPeriodo(modo, agora), fim = rpDia(agora);
      lista = ini == null ? ands : ands.filter(a => { const d = rpDia(Date.parse(a.quando)); return d == null || d >= ini; });
      resumo = ROTULO[modo] + (ini != null && fim != null ? ` (de ${dBR(ini)} a ${dBR(fim)}, em tempo de RP)` : '');
    }
    // documentos formatados e anexos das movimentações escolhidas
    await garanteDocs(db);
    const docs = new Map((await db.prepare('SELECT * FROM documentos WHERE processo_id=?').bind(p.id).all()).results.map(d => [d.andamento_id, d]));
    if (modo === 'deliberacoes') lista = ands.filter(a => DELIB.test(a.titulo) || (docs.has(a.id) && DELIB_DOC.test((() => { try { return JSON.parse(docs.get(a.id).estado).tipo || ''; } catch { return ''; } })())));
    const anx = (await db.prepare('SELECT x.* FROM anexos x WHERE x.andamento_id IN (SELECT id FROM andamentos WHERE processo_id=?) ORDER BY x.id').bind(p.id).all()).results;

    // ---- capa ----
    const partes = (await db.prepare('SELECT * FROM partes WHERE processo_id=? ORDER BY id').bind(p.id).all()).results;
    const adv = p.perfil_id ? await perfilCom(db, p.perfil_id) : null;
    const habs = (await db.prepare('SELECT x.*, i.funcao FROM habilitacoes h JOIN perfis x ON x.id=h.perfil_id LEFT JOIN institucionais i ON i.perfil_id=x.id WHERE h.processo_id=? ORDER BY h.id').bind(p.id).all()).results;
    const lp = polo => partes.filter(x => x.polo === polo).map(x => x.nome).join(' / ') || '–';
    const rot = rotulosDe(p.classe);
    const advs = [adv, ...habs].filter(x => x && !ehPGR(x.funcao)).map(x => x.funcao ? x.funcao.toUpperCase() + ' – ' + x.nome : x.nome + (x.oab ? ' (' + oabTxt(x.oab) + ')' : '')).join(' / ') || '–';
    const sig = p.sigilo === 'publico' ? 'Público' : p.sigilo === 'absoluto' ? 'Sigilo absoluto' : 'Segredo de justiça';
    const linha = (k, v) => v ? html`<tr><th scope="row">${k}</th><td>${v}</td></tr>` : '';
    const capa = html`<table class="xp-capa"><tbody>${linha('Classe', nomeClasse(p.classe) + ' (' + p.classe + ')')}${linha('Número', NUM(p.numero))}${linha('Assunto', p.assunto)}${linha('Autuação', fmtRpHora(p.autuado_em) || fmt(p.autuado_em))}${linha('Relator(a)', MIN(p.relator))}${linha('Situação', p.situacao)}${linha('Sigilo', sig)}${linha('Etiquetas', [p.liminar ? 'LIMINAR' : '', ...(p.etiquetas || '').split(',').map(x => x.trim().toUpperCase())].filter(Boolean).join(', '))}${rot.a ? linha(rot.a, lp('autor')) : ''}${rot.p ? linha(rot.p, lp('requerido')) : ''}${linha('Advogado(a/s)', advs)}</tbody></table>`;

    // ---- movimentações ----
    const peca = a => {
      const d = docs.get(a.id); if (!d) return '';
      let js = null; try { js = JSON.parse(d.estado); } catch { return ''; }
      try {
        if (ehCom(js && js.tipo)) { const s = estadoComOk(js); return s ? html`<div class="folha ${s.tipo === 'OFÍCIO' ? 'f-of' : 'f-man'}">${docComHtml(s, false)}</div>` : ''; }
        const s = estadoOk(js); return s ? html`<div class="folha">${docHtml(s, false)}</div>` : '';
      } catch { return ''; }
    };
    const mov = a => {
      const ax = anx.filter(x => x.andamento_id === a.id);
      return html`<section class="xp-mov"><h3><span class="xs-n">${a.seq}</span> ${a.titulo}</h3><p class="xs-m">${fmtRpHora(a.quando) || fmt(a.quando)} · ${respHtml(a.responsavel, p.relator)}</p>${a.descricao ? html`<p>${a.descricao}</p>` : ''}${a.conteudo && !docs.has(a.id) ? html`<div class="xs-c">${raw(limpa(a.conteudo))}</div>` : ''}${peca(a)}${ax.length ? html`<p class="xs-a">Anexo(s): ${ax.map((x, i) => html`${i ? ' · ' : ''}<a href="${x.url}">${x.titulo}</a>`)}</p>` : ''}</section>`;
    };
    const movs = modo === 'capa' ? '' : lista.length ? html`<h2 class="xp-h">Movimentações <small>(${lista.length}${lista.length === ands.length ? '' : ' de ' + ands.length})</small></h2>${lista.map(mov)}` : html`<h2 class="xp-h">Movimentações</h2><p class="vazio">Nenhuma movimentação ${modo === 'deliberacoes' ? 'de despacho ou decisão' : 'neste período'}.</p>`;

    const gerado = new Date().toISOString();
    const pag = html`<div class="xpg"><header class="xp-cab"><div class="xp-org">Supremo Tribunal Federal · Processo Judicial Eletrônico</div><h1>${titulo}</h1><p class="xp-sub">${resumo}</p><div class="xp-tags">${sigiloTag(p.sigilo)}${etiquetas(p)}</div></header>${capa}${movs}<footer class="xp-rod">Exportado em ${fmtRpHora(gerado) || fmt(gerado)}${u ? ' por ' + u.nome : ''} · PJe-STF RP</footer></div>`;
    return pagina(c, 'Exportar – ' + titulo, 'Exportar processo', html`<style>@page{size:A4;margin:2cm 2cm 2cm 2.2cm}</style><div class="eb-acoes no-print">${vt}<span class="sp"></span><span class="eb-st">${resumo}</span><button type="button" class="btn" data-print>Imprimir / salvar em PDF</button></div><p class="nt no-print">Para gerar o PDF: clique em “Imprimir / salvar em PDF”, escolha “Salvar como PDF” e desmarque “Cabeçalhos e rodapés”.</p>${pag}`, 200, opc);
  });
}
