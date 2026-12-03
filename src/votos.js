import { html, raw, fmt, limpa, limpaDoc } from './util.js';
import { pagina, MIN, NUM, generoMin, nomeClasse } from './layout.js';
import { barra, docHtml, clean, esc, tc, lista, dadosProcesso, cabecalhoPadrao, hojeIso } from './despacho.js';

// ---------- Editor de votos em sessão virtual ----------
// O voto formatado é um documento no padrão dos votos do STF (A4, Palatino 13 pt, margens de 4 cm à esquerda e 2 cm,
// classe e partes em versalete, "VOTO" centralizado, abertura "O Senhor Ministro … (Relator):" em versalete negrito,
// sem data nem assinatura). É o mesmo editor dos despachos (public/editor.js), em "modo voto".
// O versalete é o da própria fonte (recurso OpenType smcp da TeX Gyre Pagella), nunca letras maiúsculas reduzidas.
// Ele fica guardado em voto_docs (um por ministro em cada item da pauta) e, quando existe, é o que o botão "Voto" abre.

// Tipos de voto que podem ter voto formatado (impedido/suspeito não escrevem voto)
export const TIPOS_VOTO = ['acompanho', 'ressalvas', 'diverjo', 'acompanho_div'];
const ROT = {
  acompanho: 'Acompanho o(a) Relator(a)', ressalvas: 'Acompanho o(a) Relator(a) com ressalvas',
  diverjo: 'Divirjo do(a) Relator(a)', acompanho_div: 'Acompanho a divergência',
};
const FORMULAS_VOTO = [
  'Senhor Presidente,', 'Senhora Presidente,', 'Feitas essas considerações, passo ao exame do mérito.',
  'Acompanho o eminente Relator, pelos fundamentos por ele expostos.', 'Acompanho a eminente Relatora, pelos fundamentos por ela expostos.',
  'Acompanho o Relator, com a seguinte ressalva:', 'Divirjo, respeitosamente, do eminente Relator.', 'Divirjo, respeitosamente, da eminente Relatora.',
  'Ante o exposto, julgo procedente o pedido.', 'Ante o exposto, julgo improcedente o pedido.', 'Ante o exposto, julgo parcialmente procedente o pedido.',
  'Pedido julgado procedente.', 'Pedido julgado improcedente.', 'É como voto.',
];

// Quem pode redigir (e publicar) o voto formatado do ministro `m` neste item da pauta
export function podeVoto(u, s, it, m, gere) {
  if (!u || u.pendente || !m || !s || !it || s.status === 'encerrada') return false;
  if (m.id === it.relator_id) return ['em_julgamento', 'vista', 'destacado', 'adiado'].includes(it.status) && !!(u.admin || (u.ministro && u.ministro.id === m.id) || (gere && m.tipo === 'npc'));
  if (m.status !== 'ativo' || it.status !== 'em_julgamento') return false;
  return !!((u.ministro && u.ministro.id === m.id) || (gere && m.tipo === 'npc'));
}

// A tabela voto_docs é criada em garanteSessoes (src/sessoes.js)
export const votosFormatados = async (db, pautaId) => new Set((await db.prepare('SELECT ministro_id FROM voto_docs WHERE pauta_id=?').bind(pautaId).all()).results.map(x => x.ministro_id));

// ---------- Documento ----------
const classeCss = it => String(it.classe).replace(/[^A-Za-z0-9 .\-]/g, '').toUpperCase() + ' ' + NUM(it.numero);
// Página A4 como nos votos do STF: margens 4 cm (esq.) e 2 cm; a partir da 2ª página, "CLASSE N / DF" em negrito no alto e o número no canto inferior direito
export const cssPaginaVoto = it => html`<style>@page{size:A4;margin:3.9cm 2cm 2.5cm 4cm;@top-left{content:"${raw(classeCss(it))} / DF";font:700 10.4pt 'PJe Pagella',serif;vertical-align:top;padding-top:2.2cm}@bottom-right{content:counter(page);font:10.4pt 'PJe Pagella',serif;vertical-align:top;padding-top:.5cm}}@page :first{margin-top:3.5cm;@top-left{content:none}@bottom-right{content:none}}</style>`;

// Abertura em versalete negrito (versalete verdadeiro da fonte: classe d-vs)
const abertura = (nome, genero, relator) => `<span class="d-vs"><b>${genero === 'f' ? 'A Senhora Ministra' : 'O Senhor Ministro'} ${esc(tc(nome))}${relator ? (genero === 'f' ? ' (Relatora)' : ' (Relator)') : ''}:</b></span>`;

export function estadoVotoPadrao(p, dp, it, m, relNome, ehRel) {
  const genero = generoMin(m.nome) === 'f' ? 'f' : 'm';
  const [aut, req] = ['autor', 'requerido'].map(k => dp.partes.filter(x => x.polo === k).map(x => tc(x.nome)));
  const trata = `Trata-se de ${nomeClasse(p.classe)}${aut.length ? ' ajuizada por ' + lista(aut) : ''}${req.length ? ', em face de ' + lista(req) : ''}${p.liminar ? ', com pedido de medida liminar' : ''}.`;
  const corpo = ehRel
    ? `<p class="d-vt">VOTO</p><p class="d-nr">${abertura(m.nome, genero, true)} Senhor Presidente, </p><p class="d-ct">I. Relatório</p><p>${esc(trata)}</p><p class="d-ct">II. Fundamentação</p><p><br></p><p class="d-ct">III. Dispositivo</p><p>${it.proposta ? esc(it.proposta) : '<br>'}</p><p>É como voto.</p>`
    : `<p class="d-vt">VOTO VOGAL</p><p class="d-nr">${abertura(m.nome, genero, false)} Senhor Presidente, </p><p><br></p><p>É como voto.</p>`;
  return {
    v: 1, tipo: 'VOTO', tipoLivre: '', genero, esp: 0, data: hojeIso(),
    dt: `${nomeClasse(p.classe)} ${NUM(p.numero)} Distrito Federal`,
    linhas: cabecalhoPadrao(p, dp, relNome, generoMin(relNome) === 'f' ? 'f' : 'm'),
    corpo, dd: '', ass: { cargo: '', nome: '', funcao: '', nota: '' },
  };
}

// Valida e limpa o que vem do navegador. Devolve null se o formato estiver errado.
export function estadoVotoOk(b) {
  if (!b || typeof b !== 'object') return null;
  const linhas = (Array.isArray(b.linhas) ? b.linhas : []).slice(0, 80).map(l => ({ k: clean(l && l.k, 60), v: clean(l && l.v, 400) })).filter(l => l.k || l.v);
  return {
    v: 1, tipo: 'VOTO', tipoLivre: '', genero: b.genero === 'f' ? 'f' : 'm', esp: b.esp ? 1 : 0,
    data: /^\d{4}-\d{2}-\d{2}$/.test(b.data || '') ? b.data : hojeIso(),
    dt: clean(b.dt, 300), linhas, corpo: limpaDoc(String(b.corpo || '')), dd: '', ass: { cargo: '', nome: '', funcao: '', nota: '' },
  };
}
const semTexto = h => !String(h || '').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();

// Folha do voto já publicado (leitura e impressão em PDF), usada pela página do voto
export function folhaVoto(it, estadoJson, topo) {
  let s = null; try { s = estadoVotoOk(JSON.parse(estadoJson)); } catch { s = null; }
  if (!s) return null;
  return html`${cssPaginaVoto(it)}<div class="edr">${topo}<div class="folha-wrap"><div class="folha folha-voto">${docHtml(s, false)}</div></div></div>`;
}

export function registraVotos(app, d) {
  const { carregaItem, ministrosTodos, gere, aud, nomeSessao, garanteSessoes, volta, podeVer } = d;
  const caminho = '/sessoes/:sid/item/:pid/voto/:mid/formatado';
  const tipoRasc = it => 'voto' + it.id;
  const json = (c, o, st = 200) => c.json(o, st);

  // Carrega e confere tudo que as rotas precisam
  const prepara = async (c, comoJson) => {
    const u = c.get('u'), db = c.env.DB;
    const falha = (msg, st) => comoJson ? json(c, { erro: msg }, st) : c.text(msg, st);
    if (!u) return { resp: falha('Entre no site para redigir o voto.', 403) };
    await garanteSessoes(db);
    const { s, it } = await carregaItem(db, parseInt(c.req.param('sid'), 10), parseInt(c.req.param('pid'), 10));
    const mid = parseInt(c.req.param('mid'), 10);
    if (!it || !Number.isInteger(mid)) return { resp: falha('Item não encontrado.', 404) };
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m])), m = mapa.get(mid);
    if (!m) return { resp: falha('Ministro não encontrado.', 404) };
    if (!podeVoto(u, s, it, m, gere(u))) return { resp: falha('Acesso negado: o voto formatado só pode ser redigido pelo(a) próprio(a) ministro(a) (ou, no caso de ministro NPC, pela presidência/administração), com a sessão em andamento e o processo em julgamento.', 403) };
    return { u, db, s, it, ms, mapa, m, mid, ehRel: mid === it.relator_id, rel: mapa.get(it.relator_id) };
  };
  const carregaProc = (db, it) => db.prepare('SELECT p.*, m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.id=?').bind(it.processo_id).first();

  app.get('/sessoes/:sid/item/:pid/editor-voto', c => {
    const m = parseInt(c.req.query('ministro_id'), 10);
    if (!Number.isInteger(m)) return c.text('Escolha o(a) ministro(a).', 400);
    return c.redirect(`/sessoes/${parseInt(c.req.param('sid'), 10)}/item/${parseInt(c.req.param('pid'), 10)}/voto/${m}/editor`, 303);
  });

  app.get('/sessoes/:sid/item/:pid/voto/:mid/editor', async c => {
    const x = await prepara(c, false); if (x.resp) return x.resp;
    const { u, db, s, it, ms, mapa, m, mid, ehRel, rel } = x;
    const p = await carregaProc(db, it); if (!p) return c.text('Processo não encontrado.', 404);
    const dp = await dadosProcesso(db, p);
    const rasc = await db.prepare('SELECT dados, atualizado FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo=?').bind(it.processo_id, mid, tipoRasc(it)).first();
    const salvo = await db.prepare('SELECT estado, atualizado FROM voto_docs WHERE pauta_id=? AND ministro_id=?').bind(it.id, mid).first();
    const ler = j => { try { return estadoVotoOk(JSON.parse(j)); } catch { return null; } };
    const padrao = estadoVotoPadrao(p, dp, it, m, p.relator || '', ehRel);
    const est = (rasc && ler(rasc.dados)) || (salvo && ler(salvo.estado)) || padrao;
    const titulo = `${it.classe} ${NUM(it.numero)}`, volt = `/sessoes/${s.id}/item/${it.id}`, base = `${volt}/voto/${mid}/formatado`;
    const voto = await db.prepare('SELECT * FROM votos WHERE pauta_id=? AND ministro_id=?').bind(it.id, mid).first();
    const votos = (await db.prepare('SELECT * FROM votos WHERE pauta_id=?').bind(it.id).all()).results;
    const divs = votos.filter(v => v.tipo === 'diverjo' && v.ministro_id !== mid && mapa.has(v.ministro_id));
    const nomesAut = dp.partes.filter(q => q.polo === 'autor').map(q => tc(q.nome)), nomesReq = dp.partes.filter(q => q.polo === 'requerido').map(q => tc(q.nome));
    const generoM = est.genero;
    const dados = [['Abertura “O Senhor Ministro…”', `${generoM === 'f' ? 'A Senhora Ministra' : 'O Senhor Ministro'} ${tc(m.nome)}${ehRel ? (generoM === 'f' ? ' (Relatora)' : ' (Relator)') : ''}:`], ['Processo', titulo], ['Classe', nomeClasse(p.classe)], ['Relator(a)', 'Min. ' + tc(p.relator || '')], ['Assunto', p.assunto]]
      .concat(nomesAut.length ? [['Polo ativo', lista(nomesAut)]] : []).concat(nomesReq.length ? [['Polo passivo', lista(nomesReq)]] : []).filter(q => q[1]);
    const estadoJs = JSON.stringify({ s: est, padrao: { dt: padrao.dt, linhas: padrao.linhas }, dados: Object.fromEntries(dados), salvoEm: rasc ? rasc.atualizado : null });
    const status = rasc ? 'Rascunho salvo em ' + fmt(rasc.atualizado) : salvo ? 'Voto formatado já publicado em ' + fmt(salvo.atualizado) + ' (você está editando uma cópia)' : 'Ainda não salvo';
    const tipoAtual = voto ? voto.tipo : '';
    const campos = ehRel
      ? html`<label class="vx-l">Proposta de voto (o resumo que aparece no painel e na pauta)<input data-x="proposta" maxlength="300" required value="${it.proposta || ''}" placeholder="Ex.: Julgo procedente o pedido, para declarar a inconstitucionalidade do art. 25."></label>`
      : html`<fieldset class="ops vx-f"><legend class="fl">Seu voto</legend>${TIPOS_VOTO.map(k => html`<label class="op"><input type="radio" name="vx-tipo" data-x="tipo" value="${k}" ${tipoAtual === k ? raw('checked') : ''} ${k === 'acompanho_div' && !divs.length ? raw('disabled') : ''}>${ROT[k]}${k === 'acompanho_div' && !divs.length ? html` <small class="fn">(ainda não há divergência)</small>` : ''}</label>`)}</fieldset><label class="vx-l" data-div ${tipoAtual === 'acompanho_div' ? '' : raw('hidden')}>Acompanhar a divergência de<select data-x="acompanha_id"><option value="">Escolha…</option>${divs.map(v => html`<option value="${v.ministro_id}" ${voto && voto.acompanha_id === v.ministro_id ? raw('selected') : ''}>${MIN(mapa.get(v.ministro_id).nome)}</option>`)}</select></label>`;
    const consulta = html`<details class="cd mm no-print"><summary>Consultar o processo e a proposta do(a) relator(a)</summary><div class="ct"><p><b>Assunto:</b> ${p.assunto}</p>${it.proposta ? html`<p><b>Proposta do(a) relator(a):</b> ${it.proposta}</p>` : ''}${p.sintese ? html`<p><b>Síntese dos fatos</b></p><div>${raw(limpa(p.sintese))}</div>` : ''}${p.pedido ? html`<p><b>Pedido</b></p><div>${raw(limpa(p.pedido))}</div>` : ''}</div></details>`;
    const corpo = html`${cssPaginaVoto(it)}
<div class="edr" data-ed data-n="${p.numero}" data-base="${base}" data-estado="${estadoJs}" data-confirma="${ehRel ? 'Publicar o voto formatado? Ele passa a ser o voto do(a) relator(a) mostrado na sessão e a proposta ficará registrada.' : 'Publicar o voto formatado? O seu voto será registrado na sessão com este documento.'}">
<div class="eb-card no-print"><p class="vx-t"><b>${ehRel ? 'Voto do(a) relator(a)' : 'Voto'} – ${MIN(m.nome)}</b> · ${titulo} · ${nomeSessao(s)}</p>
<div class="eb-linha">${campos}
<label>Parágrafos<select data-f="esp"><option value="0" ${est.esp ? '' : raw('selected')}>Compactos (Fux, Fachin, Moraes)</option><option value="1" ${est.esp ? raw('selected') : ''}>Espaçados (Mendonça)</option></select></label>
<select data-f="tipo" hidden><option>VOTO</option></select><input data-f="tipoLivre" value="" hidden><select data-f="genero" hidden><option value="m" ${est.genero === 'm' ? raw('selected') : ''}>m</option><option value="f" ${est.genero === 'f' ? raw('selected') : ''}>f</option></select><input type="date" data-f="data" value="${est.data}" hidden></div></div>
<div class="eb-fixo eb-card no-print">
${barra(dados, { voto: true, formulas: FORMULAS_VOTO, rotFormulas: 'Fórmulas do voto' })}
<div class="eb-acoes"><span class="eb-st" role="status" aria-live="polite" data-st>${status}</span><span class="sp"></span><button type="button" class="bs" data-act="cab-reset" title="Refaz o título e a tabela de partes com os dados atuais do processo">Atualizar cabeçalho</button><button type="button" class="bs" data-act="salvar">Salvar rascunho</button><button type="button" class="bs" data-act="imprimir">Imprimir / PDF</button><button type="button" class="btn" data-act="publicar">Publicar voto</button></div>
</div>
${consulta}
<div class="folha-wrap"><div class="folha folha-voto" data-folha>${docHtml(est, true)}</div></div>
<p class="nt no-print">Dicas: clique em qualquer parte do documento para editar (inclusive o título e a tabela de partes). “Versalete” na barra aplica o versalete verdadeiro da fonte: digite o nome com maiúsculas só nas iniciais (ex.: “O Senhor Ministro Luiz Fux (Relator):”). Ctrl+Z/Ctrl+Y desfazem e refazem. Ao imprimir, escolha “Salvar como PDF” e desmarque “Cabeçalhos e rodapés” do navegador. As quebras de página mostradas na tela são aproximadas.</p>
<div class="acoes no-print" style="gap:10px">${rasc ? html`<form method="post" action="${base}/descartar" data-confirma="Descartar o rascunho e recomeçar do modelo? O texto atual será perdido."><button class="bl">Descartar rascunho e recomeçar</button></form>` : ''}${salvo ? html`<form method="post" action="${base}/remover" data-confirma="Excluir o voto formatado? O botão “Voto” voltará a mostrar o texto digitado (se houver)."><button class="bl">Excluir o voto formatado publicado</button></form>` : ''}</div>
<div class="lkbox no-print"><a class="bs" href="${volt}">← Voltar ao julgamento</a></div>
</div>`;
    return pagina(c, 'Voto formatado – ' + titulo, 'Voto', corpo, 200, { h1: '', crumb: html`<a href="/sessoes">Sessões virtuais</a> › <a href="/sessoes/${s.id}">${nomeSessao(s)}</a> › <a href="${volt}">${titulo}</a> › Redigir voto`, css: ['/editor.css'], js: ['/editor.js'], wide: true });
  });

  app.post(caminho + '/rascunho', async c => {
    const x = await prepara(c, true); if (x.resp) return x.resp;
    const txt = await c.req.text(); if (txt.length > 400000) return json(c, { erro: 'Documento grande demais.' }, 413);
    let est = null; try { est = estadoVotoOk(JSON.parse(txt)); } catch { est = null; }
    if (!est) return json(c, { erro: 'Formato inválido.' }, 400);
    const quando = new Date().toISOString();
    await x.db.prepare('INSERT INTO rascunhos(processo_id,ministro_id,tipo,dados,atualizado) VALUES(?,?,?,?,?) ON CONFLICT(processo_id,ministro_id,tipo) DO UPDATE SET dados=excluded.dados, atualizado=excluded.atualizado').bind(x.it.processo_id, x.mid, tipoRasc(x.it), JSON.stringify(est), quando).run();
    return json(c, { ok: true, quando: fmt(quando) });
  });

  app.post(caminho + '/descartar', async c => {
    const x = await prepara(c, false); if (x.resp) return x.resp;
    await x.db.prepare('DELETE FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo=?').bind(x.it.processo_id, x.mid, tipoRasc(x.it)).run();
    return volta(c, `/sessoes/${x.s.id}/item/${x.it.id}/voto/${x.mid}/editor`, 'Rascunho descartado.');
  });

  app.post(caminho + '/remover', async c => {
    const x = await prepara(c, false); if (x.resp) return x.resp;
    const { u, db, s, it, m, ehRel } = x;
    if (ehRel && !u.admin && (await db.prepare('SELECT 1 FROM votos WHERE pauta_id=?').bind(it.id).first())) return volta(c, `/sessoes/${s.id}/item/${it.id}/voto/${x.mid}/editor`, null, 'Já há votos registrados, então o voto do(a) relator(a) não pode mais ser alterado. Procure a administração se houver erro.');
    await db.batch([db.prepare('DELETE FROM voto_docs WHERE pauta_id=? AND ministro_id=?').bind(it.id, x.mid), db.prepare('DELETE FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo=?').bind(it.processo_id, x.mid, tipoRasc(it))]);
    await aud(c, 'voto formatado excluído', `${it.classe} ${NUM(it.numero)}: ${MIN(m.nome)}`, !(u.ministro && u.ministro.id === m.id));
    return volta(c, `/sessoes/${s.id}/item/${it.id}`, 'Voto formatado excluído.');
  });

  app.post(caminho + '/publicar', async c => {
    const x = await prepara(c, true); if (x.resp) return x.resp;
    const { u, db, s, it, ms, mapa, m, mid, ehRel } = x;
    const txt = await c.req.text(); if (txt.length > 400000) return json(c, { erro: 'Documento grande demais.' }, 413);
    let b = null; try { b = JSON.parse(txt); } catch { b = null; }
    const est = estadoVotoOk(b); if (!est) return json(c, { erro: 'Formato inválido.' }, 400);
    if (semTexto(est.corpo)) return json(c, { erro: 'O voto está sem texto.' }, 400);
    const ex = (b && typeof b.extra === 'object' && b.extra) || {};
    const agora = new Date().toISOString();
    const salva = db.prepare('INSERT INTO voto_docs(pauta_id,ministro_id,estado,atualizado) VALUES(?,?,?,?) ON CONFLICT(pauta_id,ministro_id) DO UPDATE SET estado=excluded.estado, atualizado=excluded.atualizado').bind(it.id, mid, JSON.stringify(est), agora);
    const limpaRasc = db.prepare('DELETE FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo=?').bind(it.processo_id, mid, tipoRasc(it));
    const ok = msg => json(c, { ok: true, url: `/sessoes/${s.id}/item/${it.id}?ok=${encodeURIComponent(msg)}` });
    if (ehRel) {
      const proposta = clean(ex.proposta, 300);
      if (!proposta) return json(c, { erro: 'Escreva a proposta de voto (o resumo do que o(a) relator(a) decide), no campo acima do editor.' }, 400);
      const tem = await db.prepare('SELECT 1 FROM votos WHERE pauta_id=?').bind(it.id).first();
      if (tem && it.proposta && !u.admin) return json(c, { erro: 'Já há votos registrados, então o voto do(a) relator(a) não pode mais ser alterado. Procure a administração se houver erro.' }, 409);
      await db.batch([db.prepare('UPDATE pauta SET proposta=? WHERE id=?').bind(proposta, it.id), salva, limpaRasc]);
      await aud(c, 'voto formatado do relator', `${it.classe} ${NUM(it.numero)}`, !(u.ministro && u.ministro.id === m.id));
      return ok(it.proposta ? 'Voto formatado atualizado.' : 'Voto formatado e proposta publicados. Os ministros já podem votar quando a sessão estiver aberta.');
    }
    // Voto de outro ministro: registra o voto (mesmas regras da votação) junto com o documento
    if (s.status !== 'aberta') return json(c, { erro: 'A sessão não está aberta para votação. Salve como rascunho e publique quando ela abrir.' }, 409);
    if (!it.proposta) return json(c, { erro: 'O(A) relator(a) ainda não publicou a proposta de voto.' }, 409);
    const tipo = String(ex.tipo || ''); if (!TIPOS_VOTO.includes(tipo)) return json(c, { erro: 'Escolha o seu voto (campo “Seu voto”, acima do editor).' }, 400);
    const votos = (await db.prepare('SELECT * FROM votos WHERE pauta_id=?').bind(it.id).all()).results;
    let acompanha = null;
    if (tipo === 'acompanho_div') {
      acompanha = parseInt(ex.acompanha_id, 10);
      if (!votos.some(v => v.tipo === 'diverjo' && v.ministro_id === acompanha && v.ministro_id !== mid)) return json(c, { erro: 'Escolha qual divergência você acompanha.' }, 400);
    }
    const antes = votos.find(v => v.ministro_id === mid);
    if (antes && antes.tipo === 'diverjo' && tipo !== 'diverjo' && votos.some(v => v.tipo === 'acompanho_div' && v.acompanha_id === mid)) return json(c, { erro: 'Há ministros que acompanham essa divergência. Ela não pode ser retirada agora.' }, 409);
    await db.batch([db.prepare("INSERT INTO votos(pauta_id,ministro_id,tipo,acompanha_id,texto,quando) VALUES(?,?,?,?,'',?) ON CONFLICT(pauta_id,ministro_id) DO UPDATE SET tipo=excluded.tipo,acompanha_id=excluded.acompanha_id,quando=excluded.quando").bind(it.id, mid, tipo, acompanha, agora), salva, limpaRasc]);
    await aud(c, 'voto', `${it.classe} ${NUM(it.numero)}: ${MIN(m.nome)} – ${ROT[tipo]} (voto formatado)`, !(u.ministro && u.ministro.id === m.id));
    return ok('Voto registrado com o documento formatado.');
  });
}
