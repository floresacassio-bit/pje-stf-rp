import { html, raw, fmt, limpa } from './util.js';
import { pagina, voltar, NUM, RESP, MIN, generoMin, nomeClasse, polosDe } from './layout.js';
import { esc, tc, lista, dadosProcesso, cabecalhoPadrao, hojeIso, dataExtenso, garanteDocs, barra } from './despacho.js';
import { KINDS, estadoComOk, docComHtml, cssComPagina } from './comdoc.js';

// ---------- Comunicações do(a) relator(a): ofício eletrônico e mandado de intimação ----------
// Mesmo editor dos despachos (rascunho automático, publicação nos autos, impressão em PDF), com o modelo de página
// dos ofícios e mandados do STF. Rotas: /processo/:n/comunicacao/(oficio|mandado)[/rascunho|/descartar|/publicar].

const SLUG = { oficio: 'OFÍCIO', mandado: 'MANDADO' };
const FORMULAS = ['Atenciosamente,', 'Comunico a Vossa Excelência os termos do(a) despacho/decisão proferido(a) nos autos em epígrafe, cuja reprodução segue anexa.', 'Encaminho a Vossa Excelência, para ciência e providências, cópia da decisão proferida nos autos em epígrafe.', 'Solicito a Vossa Excelência que preste, no prazo de 10 (dez) dias, as informações necessárias ao julgamento do feito.', 'Requisito a Vossa Excelência o cumprimento da decisão em anexo, comunicando a este Relator as providências adotadas.', 'Secretaria Judiciária do Supremo Tribunal Federal,', 'cuja cópia segue anexa.', 'ou que as suas vezes fizer,', 'do inteiro teor do despacho proferido em'];
const AVISO_IMAGEM = '<p class="d-at"><b>Atenção:</b> A divulgação, transmissão, publicação, exposição ou qualquer outra forma de utilização da imagem deste(a) agente público(a), sem prévia e expressa autorização, pode acarretar responsabilização, nos termos da legislação vigente. O direito à imagem é protegido pela Constituição Federal e pela legislação infraconstitucional (CF/1988, art. 5º; CC, art. 20; Lei n. 13.709/2018, art. 5º I).</p>';

const maius = s => String(s || '').trim().toLocaleUpperCase('pt-BR');
const ministroTxt = (nome, g) => (g === 'f' ? 'Ministra ' : 'Ministro ') + maius(nome);

// Destinatários prontos: ministros e acessos institucionais cadastrados (PGR, AGU…)
async function destinatarios(db) {
  const L = [];
  const mins = (await db.prepare("SELECT nome, presidente FROM ministros WHERE status<>'vago' ORDER BY presidente DESC, nome").all()).results;
  for (const m of mins) {
    const g = generoMin(m.nome), pres = !!m.presidente;
    L.push({ rot: (g === 'f' ? 'Ministra ' : 'Ministro ') + tc(m.nome) + (pres ? ' — Presidente do STF' : ''), d1: g === 'f' ? 'A Sua Excelência a Senhora' : 'A Sua Excelência o Senhor', d2: ministroTxt(m.nome, g), d3: pres ? 'Presidente do Supremo Tribunal Federal' : '', d4: '', sauda: pres ? (g === 'f' ? 'Senhora Presidente,' : 'Senhor Presidente,') : (g === 'f' ? 'Senhora Ministra,' : 'Senhor Ministro,') });
  }
  let inst = [];
  try { inst = (await db.prepare('SELECT p.nome, i.funcao FROM institucionais i JOIN perfis p ON p.id=i.perfil_id WHERE i.ativo=1 ORDER BY i.funcao, p.nome').all()).results; } catch { inst = []; }
  for (const x of inst) {
    const g = generoMin(x.nome), curto = String(x.funcao).replace(/\s+d[aeo]s?\s+.*$/i, '');
    L.push({ rot: `${tc(x.nome)} — ${x.funcao}`, d1: g === 'f' ? 'A Sua Excelência a Senhora' : 'A Sua Excelência o Senhor', d2: maius(x.nome), d3: x.funcao, d4: '', sauda: (g === 'f' ? 'Senhora ' : 'Senhor ') + curto + ',' });
  }
  return L;
}

async function proximoNumero(db, tipo) {
  const k = KINDS[tipo];
  const n = (await db.prepare('SELECT COUNT(*) AS n FROM documentos WHERE tipo=?').bind(k.movimento).first()).n;
  const ano = hojeIso().slice(0, 4);
  return `${n + 1}/${ano}`;
}

function estadoPadrao(tipo, p, dp, relNome, genero, num, dest) {
  const data = hojeIso(), of = tipo === 'OFÍCIO';
  const rel = maius(relNome), cargo = genero === 'f' ? 'Ministra' : 'Ministro', funcao = genero === 'f' ? 'Relatora' : 'Relator';
  const base = {
    v: 1, tipo, genero, esp: 0, data, urg: 1, cab: 'autos',
    dt: of ? `${nomeClasse(p.classe)} ${NUM(p.numero)} Distrito Federal` : `${maius(nomeClasse(p.classe))} ${NUM(p.numero)} DISTRITO FEDERAL`,
    linhas: cabecalhoPadrao(p, dp, relNome, genero),
    ass: { cargo, nome: rel, funcao, nota: 'Documento assinado digitalmente' },
  };
  if (of) {
    const d = dest || { d1: 'A Sua Excelência o Senhor', d2: '', d3: '', d4: '', sauda: 'Senhor Ministro,' };
    return { ...base, x: { num: `Ofício eletrônico n° ${num}`, data: `Brasília, ${dataExtenso(data)}.`, d1: d.d1, d2: d.d2, d3: d.d3, d4: d.d4, ref: `Referência: ${nomeClasse(p.classe)} ${p.numero}` },
      corpo: `<p>${esc(d.sauda)}</p><p>Comunico a Vossa Excelência os termos do(a) despacho/decisão proferido(a) nos autos em epígrafe, cuja reprodução segue anexa.</p><p>Atenciosamente,</p>` };
  }
  return { ...base, x: { num: `MANDADO DE INTIMAÇÃO n° ${num}`, data: '', d1: '', d2: '', d3: '', d4: '', ref: '' },
    corpo: `<p>O ${cargo} ${esc(rel)}, do Supremo Tribunal Federal, Relator${genero === 'f' ? 'a' : ''} do processo em epígrafe, <b>MANDA</b> que o oficial de justiça <b>INTIME</b> [NOME DO INTIMADO], na pessoa do(a) advogado(a) [NOME] (OAB/[UF] [número]), ou que as suas vezes fizer, do inteiro teor do despacho proferido em ${esc(dataExtenso(data))}, cuja cópia segue anexa.</p><p>Secretaria Judiciária do Supremo Tribunal Federal, ${esc(dataExtenso(data))}.</p>${AVISO_IMAGEM}` };
}

export function registraComunicacoes(app, d) {
  const { volta, mov, log } = d;
  const carrega = (db, n) => db.prepare('SELECT p.*, m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.numero=?').bind(n).first();
  const podeRedigir = (u, p) => !!u && !u.pendente && (u.admin || (u.ministro && u.ministro.id === p.relator_id));
  const negado = c => c.text('Acesso negado: só o(a) relator(a) do processo (ou a administração) expede comunicações aqui.', 403);
  const tipoDe = c => SLUG[c.req.param('t')] || null;
  const chave = tipo => KINDS[tipo].chave;

  app.get('/processo/:n/comunicacao/:t', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10), tipo = tipoDe(c);
    if (!tipo) return c.text('Modelo desconhecido.', 404);
    const p = await carrega(db, n);
    if (!p) return pagina(c, 'Processo não encontrado', 'Processo', html`<div class="cd">Processo não encontrado.</div>`, 404);
    if (!podeRedigir(u, p)) return negado(c);
    await garanteDocs(db);
    const K = KINDS[tipo], of = tipo === 'OFÍCIO';
    const dp = await dadosProcesso(db, p);
    const dests = of ? await destinatarios(db) : [];
    const rasc = await db.prepare('SELECT dados, atualizado FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo=?').bind(p.id, p.relator_id || 0, chave(tipo)).first();
    let est = null; try { est = rasc ? estadoComOk(JSON.parse(rasc.dados)) : null; } catch { est = null; }
    const num = await proximoNumero(db, tipo);
    const genero = generoMin(p.relator || '');
    const padrao = estadoPadrao(tipo, p, dp, p.relator || '', genero, num, dests[0]);
    const s = est || padrao;
    const nomesAut = dp.partes.filter(x => x.polo === 'autor').map(x => tc(x.nome)), nomesReq = dp.partes.filter(x => x.polo === 'requerido').map(x => tc(x.nome));
    const [pa, pp] = polosDe(p.classe);
    const dados = [['Processo', `${p.classe} ${NUM(p.numero)}`], ['Classe', nomeClasse(p.classe)], ['Relator(a)', 'Min. ' + tc(p.relator || '')], ['Autuação', fmt(p.autuado_em).split(',')[0] || ''], ['Assunto', p.assunto]]
      .concat(nomesAut.length ? [[pa || 'Requerente', lista(nomesAut)]] : []).concat(nomesReq.length ? [[pp || 'Requerido', lista(nomesReq)]] : []).filter(x => x[1]);
    const titulo = `${p.classe} ${NUM(p.numero)}`, base = `/processo/${p.numero}/comunicacao/${c.req.param('t')}`;
    const estado = JSON.stringify({ s, padrao: { dt: padrao.dt, linhas: padrao.linhas, ref: padrao.x.ref }, dests, salvoEm: rasc ? rasc.atualizado : null });
    const corpo = html`${cssComPagina(tipo)}
<div class="edr" data-ed data-n="${p.numero}" data-base="${base}" data-com="${tipo}" data-estado="${estado}" data-confirma="Expedir e publicar nos autos? O documento aparecerá nas movimentações do processo e não poderá mais ser editado (apenas excluído pela administração).">
<div class="eb-linha eb-card no-print">
<input type="hidden" data-f="tipo" value="${tipo}">
${of ? html`<label>Destinatário(a) pronto(a)<select data-f="dest"><option value="">– escolher (preenche o endereçamento e a saudação) –</option>${dests.map((x, i) => html`<option value="${i}">${x.rot}</option>`)}</select></label>
<label>Identificação dos autos<select data-f="cab"><option value="autos" ${s.cab === 'ref' ? '' : raw('selected')}>Autos completos (partes e advogados)</option><option value="ref" ${s.cab === 'ref' ? raw('selected') : ''}>Apenas “Referência”</option></select></label>` : ''}
<label>Ministro(a)<select data-f="genero"><option value="m" ${s.genero === 'm' ? raw('selected') : ''}>Ministro / Relator</option><option value="f" ${s.genero === 'f' ? raw('selected') : ''}>Ministra / Relatora</option></select></label>
<label>Data<input type="date" data-f="data" value="${s.data}"></label>
<label>Selo<select data-f="urg"><option value="1" ${s.urg ? raw('selected') : ''}>URGENTE</option><option value="0" ${s.urg ? '' : raw('selected')}>Sem selo</option></select></label>
<label>Parágrafos<select data-f="esp"><option value="0" ${s.esp ? '' : raw('selected')}>Compactos</option><option value="1" ${s.esp ? raw('selected') : ''}>Espaçados</option></select></label>
</div>
<div class="eb-fixo eb-card no-print">
${barra(dados, { com: true, tam: 12, formulas: FORMULAS, rotFormulas: of ? 'Fórmulas do ofício e do mandado' : 'Fórmulas do mandado' })}
<div class="eb-acoes"><span class="eb-st" role="status" aria-live="polite" data-st>${rasc ? 'Rascunho salvo em ' + fmt(rasc.atualizado) : 'Ainda não salvo'}</span><span class="sp"></span><button type="button" class="bs" data-act="cab-reset" title="Refaz a identificação dos autos com as partes e advogados atuais do processo">Atualizar autos</button><button type="button" class="bs" data-act="salvar">Salvar rascunho</button><button type="button" class="bs" data-act="imprimir">Imprimir / PDF</button><button type="button" class="btn" data-act="publicar">Expedir e publicar nos autos</button></div>
</div>
<div class="folha-wrap"><div class="folha ${of ? 'f-of' : 'f-man'}" data-folha>${docComHtml(s, true)}</div></div>
<p class="nt no-print">Dicas: clique em qualquer parte do documento para editar (inclusive o endereçamento, o número e a assinatura). Os trechos entre colchetes são para preencher. Ctrl+Z/Ctrl+Y desfazem e refazem. Ao imprimir, escolha “Salvar como PDF” e desmarque “Cabeçalhos e rodapés” do navegador. As quebras de página mostradas na tela são aproximadas.</p>
<form method="post" action="${base}/descartar" class="no-print" data-confirma="Descartar o rascunho e recomeçar do modelo? O texto atual será perdido."><button class="bl">Descartar rascunho e recomeçar</button></form>
<div class="lkbox no-print">${voltar(`/processo/${p.numero}`, 'Voltar ao processo', `${p.classe} ${NUM(p.numero)}`)}</div>
</div>`;
    return pagina(c, `${K.nome} – ${titulo}`, K.nome, corpo, 200, { h1: '', crumb: html`<a href="/processo/${p.numero}">Processo ${titulo}</a> › Expedir ${K.nome.toLowerCase()}`, css: ['/editor.css'], js: ['/editor.js'], wide: true });
  });

  app.post('/processo/:n/comunicacao/:t/rascunho', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10), tipo = tipoDe(c);
    const p = tipo && await carrega(db, n);
    if (!p || !podeRedigir(u, p)) return c.json({ erro: 'Acesso negado.' }, 403);
    const txt = await c.req.text(); if (txt.length > 400000) return c.json({ erro: 'Documento grande demais.' }, 413);
    let est = null; try { est = estadoComOk(JSON.parse(txt)); } catch { est = null; }
    if (!est || est.tipo !== tipo) return c.json({ erro: 'Formato inválido.' }, 400);
    await garanteDocs(db);
    const quando = new Date().toISOString();
    await db.prepare('INSERT INTO rascunhos(processo_id,ministro_id,tipo,dados,atualizado) VALUES(?,?,?,?,?) ON CONFLICT(processo_id,ministro_id,tipo) DO UPDATE SET dados=excluded.dados, atualizado=excluded.atualizado').bind(p.id, p.relator_id || 0, chave(tipo), JSON.stringify(est), quando).run();
    return c.json({ ok: true, quando: fmt(quando) });
  });

  app.post('/processo/:n/comunicacao/:t/descartar', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10), tipo = tipoDe(c);
    const p = tipo && await carrega(db, n);
    if (!p || !podeRedigir(u, p)) return negado(c);
    await garanteDocs(db);
    await db.prepare('DELETE FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo=?').bind(p.id, p.relator_id || 0, chave(tipo)).run();
    return volta(c, `/processo/${n}/comunicacao/${c.req.param('t')}`, 'Rascunho descartado.');
  });

  app.post('/processo/:n/comunicacao/:t/publicar', async c => {
    const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10), tipo = tipoDe(c);
    const p = tipo && await carrega(db, n);
    if (!p || !podeRedigir(u, p)) return c.json({ erro: 'Acesso negado.' }, 403);
    const txt = await c.req.text(); if (txt.length > 400000) return c.json({ erro: 'Documento grande demais.' }, 413);
    let est = null; try { est = estadoComOk(JSON.parse(txt)); } catch { est = null; }
    if (!est || est.tipo !== tipo) return c.json({ erro: 'Formato inválido.' }, 400);
    if (!String(est.corpo).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim()) return c.json({ erro: 'O documento está sem texto.' }, 400);
    if (!est.x.num) return c.json({ erro: 'Informe o número do documento.' }, 400);
    await garanteDocs(db);
    const titulo = KINDS[tipo].movimento, relNome = p.relator || '';
    const resp = RESP(MIN(relNome), generoMin(relNome) === 'f' ? 'Relatora' : 'Relator');
    const id = (await mov(db, p.id, titulo, est.x.num, resp, limpa(est.corpo)).run()).meta.last_row_id;
    await db.batch([
      db.prepare('INSERT INTO documentos(andamento_id,processo_id,tipo,estado,criado) VALUES(?,?,?,?,?)').bind(id, p.id, titulo, JSON.stringify(est), new Date().toISOString()),
      db.prepare('DELETE FROM rascunhos WHERE processo_id=? AND ministro_id=? AND tipo=?').bind(p.id, p.relator_id || 0, chave(tipo)),
    ]);
    if (u.admin) await log(c, 'publicou documento', `${p.classe} ${NUM(p.numero)}: ${titulo} (como relator)`);
    else if (u.teste) await log(c, 'teste: publicou documento', `${u.teste.nome} — ${p.classe} ${NUM(p.numero)}: ${titulo}`);
    return c.json({ ok: true, url: `/processo/${n}?ok=${encodeURIComponent('Documento expedido e publicado nos autos.')}` });
  });
}
