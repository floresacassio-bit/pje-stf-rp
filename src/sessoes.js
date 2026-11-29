import { html, raw, fmt, limpa } from './util.js';
import { pagina, tag, rte, MIN, NUM, RESP, ico, AVATAR } from './layout.js';

// ---------- Sessões virtuais: pauta, votos e placar ----------
// Quem pauta é a presidência (ou a administração). O relator publica a proposta de voto;
// os ministros votam; ao encerrar a sessão o resultado de cada item vai para as movimentações do processo.

const ORGAOS = ['Plenário', 'Primeira Turma', 'Segunda Turma'];
const ROT = {
  acompanho: 'Acompanho o(a) Relator(a)',
  ressalvas: 'Acompanho o(a) Relator(a) com ressalvas',
  diverjo: 'Divirjo do(a) Relator(a)',
  acompanho_div: 'Acompanho a divergência',
  impedido: 'Impedido(a)',
  suspeito: 'Suspeito(a)',
};
const COM_RELATOR = ['acompanho', 'ressalvas'], DIVERGENCIA = ['diverjo', 'acompanho_div'];
const dia = s => s ? String(s).split('-').reverse().join('/') : '–';
const dataOk = s => !s || /^\d{4}-\d{2}-\d{2}$/.test(s);
export const gere = u => !!u && !!(u.admin || (u.ministro && u.ministro.presidente));

// ---------- Tabelas (criadas sozinhas na primeira vez, sem passo manual) ----------
let tab;
export const garanteSessoes = db => tab ||= db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS ministro_fotos(ministro_id INTEGER PRIMARY KEY, mime TEXT NOT NULL, dados TEXT NOT NULL, atualizado TEXT NOT NULL)'),
  db.prepare("CREATE TABLE IF NOT EXISTS sessoes(id INTEGER PRIMARY KEY AUTOINCREMENT, numero INTEGER NOT NULL, ano INTEGER NOT NULL, orgao TEXT NOT NULL DEFAULT 'Plenário', inicio TEXT, fim TEXT, status TEXT NOT NULL DEFAULT 'agendada', aberta_em TEXT, encerrada_em TEXT, criado TEXT NOT NULL)"),
  db.prepare("CREATE TABLE IF NOT EXISTS pauta(id INTEGER PRIMARY KEY AUTOINCREMENT, sessao_id INTEGER NOT NULL REFERENCES sessoes(id) ON DELETE CASCADE, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, ordem INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'em_julgamento', proposta TEXT, relatorio TEXT, voto TEXT, por_id INTEGER, resultado TEXT, placar TEXT)"),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_pauta_s ON pauta(sessao_id, ordem)'),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_pauta_p ON pauta(processo_id)'),
  db.prepare('CREATE TABLE IF NOT EXISTS votos(id INTEGER PRIMARY KEY AUTOINCREMENT, pauta_id INTEGER NOT NULL REFERENCES pauta(id) ON DELETE CASCADE, ministro_id INTEGER NOT NULL, tipo TEXT NOT NULL, acompanha_id INTEGER, texto TEXT, quando TEXT NOT NULL, UNIQUE(pauta_id, ministro_id))'),
]).catch(e => { tab = null; throw e; });

// ---------- Fotos dos ministros (aparecem só no painel de votação) ----------
export async function fotosMap(db) {
  await garanteSessoes(db);
  const r = (await db.prepare('SELECT ministro_id, atualizado FROM ministro_fotos').all()).results;
  return new Map(r.map(x => [x.ministro_id, x.atualizado]));
}
export const fotoImg = (m, fotos) => fotos.has(m.id)
  ? html`<img class="ft" src="/foto/${m.id}?v=${String(fotos.get(m.id)).replace(/\D/g, '')}" alt="" width="52" height="52" loading="lazy">`
  : html`<span class="ft">${AVATAR}</span>`;

// ---------- Placar ----------
// Aptos a votar: ministros ativos, o relator e quem já votou. Impedidos/suspeitos saem da conta da maioria.
export function placar(it, votos, ministros) {
  const rel = it.relator_id, voto = new Map(votos.map(v => [v.ministro_id, v]));
  let a = 0, d = 0, imp = 0, pend = 0;
  for (const m of ministros) {
    if (!(m.status === 'ativo' || m.id === rel || voto.has(m.id))) continue;
    if (m.id === rel) { if (it.proposta) a++; else pend++; continue; }
    const v = voto.get(m.id);
    if (!v) pend++; else if (COM_RELATOR.includes(v.tipo)) a++; else if (DIVERGENCIA.includes(v.tipo)) d++; else imp++;
  }
  const aptos = a + d + pend, maioria = Math.floor(aptos / 2) + 1;
  return { a, d, imp, pend, aptos, maioria, formada: a >= maioria ? 'relator' : d >= maioria ? 'divergencia' : null };
}
const placarDe = (it, votos, ministros) => it.placar ? JSON.parse(it.placar) : placar(it, votos, ministros);
const barra = p => { const t = Math.max(1, p.a + p.d + p.imp + p.pend); return html`<div class="pl" role="img" aria-label="Com o relator ${p.a}, divergência ${p.d}, impedidos ${p.imp}, aguardando ${p.pend}"><i class="a" style="width:${p.a / t * 100}%"></i><i class="d" style="width:${p.d / t * 100}%"></i><i class="x" style="width:${p.imp / t * 100}%"></i></div>`; };
const RESULT = { relator: 'Relator(a) acompanhado(a)', divergencia: 'Prevaleceu a divergência', empate: 'Empate', adiado: 'Sem voto do(a) relator(a)' };
const situacao = (it, mapa) => {
  const por = it.por_id && mapa.get(it.por_id) ? ' – ' + MIN(mapa.get(it.por_id).nome) : '';
  if (it.status === 'julgado') return tag('JULGADO', 'g');
  if (it.status === 'vista') return tag('PEDIDO DE VISTA' + por, 'o');
  if (it.status === 'destacado') return tag('DESTACADO' + por, 'o');
  if (it.status === 'retirado') return tag('RETIRADO DE PAUTA', 'k');
  if (it.status === 'adiado') return tag('ADIADO', 'k');
  return it.proposta ? tag('EM JULGAMENTO', 'b') : tag('AGUARDANDO O(A) RELATOR(A)', 'k');
};
const STSESSAO = { agendada: ['AGENDADA', 'k'], aberta: ['ABERTA PARA VOTAÇÃO', 'g'], encerrada: ['ENCERRADA', 'b'] };
const nomeSessao = s => `Sessão Virtual ${s.numero}/${s.ano}`;

export async function votosPendentes(db, u) {
  if (!u.ministro || u.ministro.status !== 'ativo') return 0;
  await garanteSessoes(db);
  return (await db.prepare("SELECT COUNT(*) AS n FROM pauta i JOIN sessoes s ON s.id=i.sessao_id JOIN processos p ON p.id=i.processo_id WHERE s.status='aberta' AND i.status='em_julgamento' AND COALESCE(i.proposta,'')!='' AND p.relator_id!=? AND NOT EXISTS(SELECT 1 FROM votos v WHERE v.pauta_id=i.id AND v.ministro_id=?)").bind(u.ministro.id, u.ministro.id).first()).n;
}
// Itens de pauta de um processo (para o link na página do processo)
export async function pautaDoProcesso(db, pid) {
  await garanteSessoes(db);
  return (await db.prepare("SELECT i.id, i.status, s.id AS sid, s.numero, s.ano, s.status AS sstatus FROM pauta i JOIN sessoes s ON s.id=i.sessao_id WHERE i.processo_id=? ORDER BY s.ano DESC, s.numero DESC").bind(pid).all()).results;
}

export function registraSessoes(app, d) {
  const { falha, volta, txt, mov, log, podeVer, agora } = d;
  const aud = (c, acao, det, forca) => { const u = c.get('u'); return (u.admin || u.teste || forca) ? log(c, (u.teste ? 'teste: ' : '') + acao, (u.teste ? u.teste.nome + ' — ' : '') + det) : null; };
  const ator = u => u.admin ? 'SISTEMA PJe' : u.ministro ? RESP(MIN(u.ministro.nome), u.ministro.presidente ? 'Presidente do STF' : 'Ministro') : 'SISTEMA PJe';
  const ministrosTodos = async db => (await db.prepare('SELECT * FROM ministros ORDER BY id').all()).results;
  const verItem = (u, p) => podeVer(u, p) || !!(u && (u.ministro || u.admin));

  // ----- foto -----
  app.get('/foto/:id', async c => {
    const db = c.env.DB; await garanteSessoes(db);
    const r = await db.prepare('SELECT mime, dados FROM ministro_fotos WHERE ministro_id=?').bind(parseInt(c.req.param('id'), 10)).first();
    if (!r) return c.notFound();
    const bin = atob(r.dados), b = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) b[k] = bin.charCodeAt(k);
    c.set('semcsp', true);
    return new Response(b, { headers: { 'Content-Type': r.mime, 'Cache-Control': 'public, max-age=604800', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
  });
  app.post('/admin/ministros/:id/foto', async c => {
    const u = c.get('u'); if (!u || !u.admin) return c.json({ erro: 'Acesso negado.' }, 403);
    const db = c.env.DB, id = parseInt(c.req.param('id'), 10); await garanteSessoes(db);
    const m = await db.prepare('SELECT nome FROM ministros WHERE id=?').bind(id).first(); if (!m) return c.json({ erro: 'Ministro não encontrado.' }, 404);
    const dados = (await c.req.text()).trim();
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(dados) || dados.length > 280000) return c.json({ erro: 'Imagem inválida ou grande demais.' }, 400);
    let ini; try { ini = atob(dados.slice(0, 8)); } catch { ini = ''; }
    if (!(ini.charCodeAt(0) === 0xff && ini.charCodeAt(1) === 0xd8)) return c.json({ erro: 'A foto precisa ser JPEG.' }, 400);
    await db.prepare('INSERT INTO ministro_fotos(ministro_id,mime,dados,atualizado) VALUES(?,?,?,?) ON CONFLICT(ministro_id) DO UPDATE SET mime=excluded.mime,dados=excluded.dados,atualizado=excluded.atualizado').bind(id, 'image/jpeg', dados, agora()).run();
    await log(c, 'foto do ministro', MIN(m.nome));
    return c.json({ ok: true });
  });
  app.post('/admin/ministros/:id/foto/remover', async c => {
    const u = c.get('u'); if (!u || !u.admin) return c.text('Acesso negado.', 403);
    const db = c.env.DB, id = parseInt(c.req.param('id'), 10); await garanteSessoes(db);
    await db.prepare('DELETE FROM ministro_fotos WHERE ministro_id=?').bind(id).run();
    await log(c, 'foto removida', '#' + id);
    return volta(c, '/admin/ministros', 'Foto removida.');
  });

  // ----- lista de sessões -----
  app.get('/sessoes', async c => {
    const u = c.get('u'), db = c.env.DB; await garanteSessoes(db);
    const ss = (await db.prepare('SELECT s.*, (SELECT COUNT(*) FROM pauta WHERE sessao_id=s.id) AS itens FROM sessoes s ORDER BY s.ano DESC, s.numero DESC').all()).results;
    const nova = gere(u) ? html`<div class="cd"><h2>Nova sessão virtual</h2><form method="post" action="/sessoes/nova"><div class="gr"><label>Órgão julgador<select name="orgao">${ORGAOS.map(x => html`<option>${x}</option>`)}</select></label><label>Início<input type="date" name="inicio"></label><label>Previsão de término<input type="date" name="fim"></label></div><button class="btn">Criar sessão</button></form><p class="nt" style="margin:12px 0 0">Depois de criar, inclua os processos em pauta. A votação só começa quando a sessão for aberta.</p></div>` : '';
    const tabela = ss.length ? html`<div class="sc"><table><tr><th>Sessão</th><th>Órgão julgador</th><th>Início</th><th>Previsão de término</th><th>Processos</th><th>Situação</th></tr>${ss.map((s, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td><a href="/sessoes/${s.id}"><b>${nomeSessao(s)}</b></a></td><td>${s.orgao}</td><td>${dia(s.inicio)}</td><td>${dia(s.fim)}</td><td>${s.itens}</td><td>${tag(...STSESSAO[s.status])}</td></tr>`)}</table></div>` : html`<p class="vazio">Nenhuma sessão virtual ainda.</p>`;
    return pagina(c, 'Sessões virtuais', 'Sessões virtuais', html`${nova}<div class="cd"><h2>${ico('sessao')} Sessões</h2>${tabela}</div>`, 200, { sub: 'Painel eletrônico de votação das sessões virtuais.' });
  });
  app.post('/sessoes/nova', async c => {
    const u = c.get('u'), db = c.env.DB; if (!gere(u)) return c.text('Acesso negado.', 403);
    await garanteSessoes(db);
    const b = await c.req.parseBody(), inicio = String(b.inicio || ''), fim = String(b.fim || '');
    if (!dataOk(inicio) || !dataOk(fim)) return falha(c, 'Data inválida.');
    if (inicio && fim && fim < inicio) return falha(c, 'A previsão de término não pode ser anterior ao início.');
    const orgao = ORGAOS.includes(b.orgao) ? b.orgao : ORGAOS[0], ano = +(inicio.slice(0, 4) || new Date().getFullYear());
    const r = await db.prepare('INSERT INTO sessoes(numero,ano,orgao,inicio,fim,criado) VALUES((SELECT COALESCE(MAX(numero),0)+1 FROM sessoes WHERE ano=?),?,?,?,?,?) RETURNING id').bind(ano, ano, orgao, inicio || null, fim || null, agora()).first();
    await aud(c, 'sessão virtual criada', `#${r.id} (${orgao})`, true);
    return volta(c, '/sessoes/' + r.id, 'Sessão criada. Inclua os processos em pauta.');
  });

  // ----- uma sessão -----
  const sessao = async (db, id) => db.prepare('SELECT * FROM sessoes WHERE id=?').bind(id).first();
  app.get('/sessoes/:id', async c => {
    const u = c.get('u'), db = c.env.DB; await garanteSessoes(db);
    const s = await sessao(db, parseInt(c.req.param('id'), 10));
    if (!s) return pagina(c, 'Sessão não encontrada', 'Sessões virtuais', html`<div class="cd">Sessão não encontrada.</div>`, 404);
    const itens = (await db.prepare('SELECT i.*, p.numero, p.classe, p.assunto, p.sigilo, p.relator_id, p.perfil_id FROM pauta i JOIN processos p ON p.id=i.processo_id WHERE i.sessao_id=? ORDER BY i.ordem').bind(s.id).all()).results;
    const votos = (await db.prepare('SELECT v.* FROM votos v JOIN pauta i ON i.id=v.pauta_id WHERE i.sessao_id=?').bind(s.id).all()).results;
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m]));
    const g = gere(u), aberta = s.status === 'aberta', enc = s.status === 'encerrada';
    const linhas = itens.map((it, i) => {
      const ver = verItem(u, it), p = placarDe(it, votos.filter(v => v.pauta_id === it.id && mapa.has(v.ministro_id)), ms);
      return html`<tr class="${i % 2 ? 'z' : ''}"><td class="sq">${it.ordem}</td><td><a href="/sessoes/${s.id}/item/${it.id}"><b>${it.classe} ${NUM(it.numero)}</b></a><br><small class="fn">${it.sigilo === 'publico' || ver ? it.assunto : 'Conteúdo restrito'}</small></td><td>${MIN((mapa.get(it.relator_id) || {}).nome)}</td><td>${ver ? (it.proposta || html`<span class="vazio">Aguardando o voto do(a) relator(a)</span>`) : html`<span class="vazio">Conteúdo restrito</span>`}</td><td>${ver ? html`<b>${p.a} × ${p.d}</b>${p.imp ? html` <small class="fn">(${p.imp} impedido(s))</small>` : ''}${barra(p)}${it.status === 'em_julgamento' && p.formada ? html`<small class="fn">Maioria formada</small>` : ''}` : '–'}</td><td>${situacao(it, mapa)}${it.resultado ? html`<br><small class="fn">${RESULT[it.resultado] || ''}</small>` : ''}</td></tr>`;
    });
    const tabela = itens.length ? html`<div class="sc"><table><tr><th>Ordem</th><th>Processo</th><th>Relator(a)</th><th>Proposta do(a) relator(a)</th><th>Placar</th><th>Situação</th></tr>${linhas}</table></div>` : html`<p class="vazio">Nenhum processo em pauta.</p>`;
    const gestao = g && !enc ? html`<div class="cd"><h2>Presidência</h2><div class="acoes">${!aberta ? html`<form method="post" action="/sessoes/${s.id}/abrir"><button class="btn">Abrir sessão para votação</button></form>` : html`<form method="post" action="/sessoes/${s.id}/encerrar" data-confirma="Encerrar a sessão? O resultado de cada item será proclamado e registrado nas movimentações dos processos."><button class="btn">Encerrar sessão e proclamar resultados</button></form>`}${s.status === 'agendada' ? html`<form method="post" action="/sessoes/${s.id}/excluir" data-confirma="Excluir esta sessão agendada e tirar os processos da pauta?"><button class="bs">Excluir sessão</button></form>` : ''}</div>
<h2 style="margin-top:20px">Incluir processo em pauta</h2><form class="il" method="post" action="/sessoes/${s.id}/pautar"><input name="numero" inputmode="numeric" placeholder="Nº do processo (ex.: 01)" aria-label="Número do processo" required style="min-width:240px"><button class="btn">Incluir em pauta</button></form>
<details class="mm" style="margin-top:16px"><summary>Alterar órgão e datas</summary><form method="post" action="/sessoes/${s.id}/editar" style="margin-top:12px"><div class="gr"><label>Órgão julgador<select name="orgao">${ORGAOS.map(x => html`<option ${x === s.orgao ? 'selected' : ''}>${x}</option>`)}</select></label><label>Início<input type="date" name="inicio" value="${s.inicio || ''}"></label><label>Previsão de término<input type="date" name="fim" value="${s.fim || ''}"></label></div><button class="bs">Salvar</button></form></details></div>` : '';
    return pagina(c, nomeSessao(s), nomeSessao(s), html`<div class="sv-h"><div><dl class="kv"><dt>Órgão Julgador:</dt><dd>${s.orgao}</dd><dt>Lista:</dt><dd>${s.numero}-${s.ano}</dd><dt>Data início:</dt><dd>${dia(s.inicio)}</dd><dt>Data prevista fim:</dt><dd>${dia(s.fim)}</dd>${enc ? html`<dt>Encerrada em:</dt><dd>${fmt(s.encerrada_em)}</dd>` : ''}<dt>Situação:</dt><dd>${tag(...STSESSAO[s.status])}</dd></dl></div></div>${gestao}<div class="cd"><h2>${ico('sessao')} Pauta</h2>${tabela}</div>`, 200, { crumb: html`<a href="/sessoes">Sessões virtuais</a> › ${nomeSessao(s)}`, h1: nomeSessao(s) });
  });
  app.post('/sessoes/:id/editar', async c => {
    const u = c.get('u'), db = c.env.DB; if (!gere(u)) return c.text('Acesso negado.', 403);
    await garanteSessoes(db); const s = await sessao(db, parseInt(c.req.param('id'), 10)); if (!s || s.status === 'encerrada') return falha(c, 'Sessão não encontrada ou já encerrada.');
    const b = await c.req.parseBody(), inicio = String(b.inicio || ''), fim = String(b.fim || '');
    if (!dataOk(inicio) || !dataOk(fim) || (inicio && fim && fim < inicio)) return falha(c, 'Datas inválidas (o término não pode ser anterior ao início).');
    await db.prepare('UPDATE sessoes SET orgao=?,inicio=?,fim=? WHERE id=?').bind(ORGAOS.includes(b.orgao) ? b.orgao : s.orgao, inicio || null, fim || null, s.id).run();
    await aud(c, 'sessão virtual alterada', nomeSessao(s));
    return volta(c, '/sessoes/' + s.id, 'Sessão atualizada.');
  });
  app.post('/sessoes/:id/pautar', async c => {
    const u = c.get('u'), db = c.env.DB; if (!gere(u)) return c.text('Acesso negado.', 403);
    await garanteSessoes(db); const s = await sessao(db, parseInt(c.req.param('id'), 10)); if (!s || s.status === 'encerrada') return falha(c, 'Sessão não encontrada ou já encerrada.');
    const n = parseInt(String((await c.req.parseBody()).numero || '').trim(), 10);
    const p = Number.isFinite(n) ? await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first() : null;
    if (!p) return falha(c, 'Processo não encontrado. Digite apenas o número (ex.: 01).');
    if (!p.relator_id) return falha(c, 'O processo ainda não tem relator(a) distribuído(a).');
    if (await db.prepare('SELECT 1 FROM pauta WHERE sessao_id=? AND processo_id=?').bind(s.id, p.id).first()) return falha(c, 'Este processo já está nesta sessão.');
    if (await db.prepare("SELECT 1 FROM pauta i JOIN sessoes x ON x.id=i.sessao_id WHERE i.processo_id=? AND x.status!='encerrada' AND i.status!='retirado'").bind(p.id).first()) return falha(c, 'Este processo já está em pauta em outra sessão que ainda não foi encerrada.');
    await db.batch([
      db.prepare('INSERT INTO pauta(sessao_id,processo_id,ordem) VALUES(?,?,(SELECT COALESCE(MAX(ordem),0)+1 FROM pauta WHERE sessao_id=?))').bind(s.id, p.id, s.id),
      mov(db, p.id, 'INCLUÍDO EM PAUTA DE SESSÃO VIRTUAL', `${nomeSessao(s)} – ${s.orgao}. Início: ${dia(s.inicio)}. Previsão de término: ${dia(s.fim)}.`, ator(u)),
    ]);
    await aud(c, 'incluiu em pauta', `${p.classe} ${NUM(p.numero)} → ${nomeSessao(s)}`);
    return volta(c, '/sessoes/' + s.id, `${p.classe} ${NUM(p.numero)} incluído em pauta.`);
  });
  app.post('/sessoes/:id/abrir', async c => {
    const u = c.get('u'), db = c.env.DB; if (!gere(u)) return c.text('Acesso negado.', 403);
    await garanteSessoes(db); const s = await sessao(db, parseInt(c.req.param('id'), 10)); if (!s || s.status !== 'agendada') return falha(c, 'Só é possível abrir uma sessão agendada.');
    if (!(await db.prepare("SELECT 1 FROM pauta WHERE sessao_id=? AND status='em_julgamento'").bind(s.id).first())) return falha(c, 'Inclua ao menos um processo em pauta antes de abrir a sessão.');
    await db.prepare("UPDATE sessoes SET status='aberta', aberta_em=? WHERE id=?").bind(agora(), s.id).run();
    await aud(c, 'sessão virtual aberta', nomeSessao(s));
    return volta(c, '/sessoes/' + s.id, 'Sessão aberta. Os ministros já podem votar.');
  });
  app.post('/sessoes/:id/excluir', async c => {
    const u = c.get('u'), db = c.env.DB; if (!gere(u)) return c.text('Acesso negado.', 403);
    await garanteSessoes(db); const s = await sessao(db, parseInt(c.req.param('id'), 10)); if (!s || s.status !== 'agendada') return falha(c, 'Só é possível excluir uma sessão agendada.');
    const its = (await db.prepare('SELECT processo_id FROM pauta WHERE sessao_id=?').bind(s.id).all()).results;
    await db.batch([
      ...its.map(i => mov(db, i.processo_id, 'RETIRADO DE PAUTA DE SESSÃO VIRTUAL', `${nomeSessao(s)} cancelada.`, ator(u))),
      db.prepare('DELETE FROM votos WHERE pauta_id IN (SELECT id FROM pauta WHERE sessao_id=?)').bind(s.id),
      db.prepare('DELETE FROM pauta WHERE sessao_id=?').bind(s.id),
      db.prepare('DELETE FROM sessoes WHERE id=?').bind(s.id),
    ]);
    await aud(c, 'sessão virtual excluída', nomeSessao(s));
    return volta(c, '/sessoes', 'Sessão excluída.');
  });
  app.post('/sessoes/:id/encerrar', async c => {
    const u = c.get('u'), db = c.env.DB; if (!gere(u)) return c.text('Acesso negado.', 403);
    await garanteSessoes(db); const s = await sessao(db, parseInt(c.req.param('id'), 10)); if (!s || s.status !== 'aberta') return falha(c, 'Só é possível encerrar uma sessão aberta.');
    const itens = (await db.prepare("SELECT i.*, p.numero, p.classe, p.relator_id FROM pauta i JOIN processos p ON p.id=i.processo_id WHERE i.sessao_id=? AND i.status='em_julgamento' ORDER BY i.ordem").bind(s.id).all()).results;
    const votos = (await db.prepare('SELECT v.* FROM votos v JOIN pauta i ON i.id=v.pauta_id WHERE i.sessao_id=? ORDER BY v.id').bind(s.id).all()).results;
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m]));
    const ops = [];
    for (const it of itens) {
      const vs = votos.filter(v => v.pauta_id === it.id && mapa.has(v.ministro_id));
      if (!it.proposta) {
        ops.push(db.prepare("UPDATE pauta SET status='adiado', resultado='adiado' WHERE id=?").bind(it.id), mov(db, it.processo_id, 'JULGAMENTO EM SESSÃO VIRTUAL NÃO CONCLUÍDO', `${nomeSessao(s)}: o(a) relator(a) não apresentou proposta de voto; o processo saiu do julgamento.`, 'SISTEMA PJe'));
        continue;
      }
      const p = placar(it, vs, ms), res = p.a > p.d ? 'relator' : p.d > p.a ? 'divergencia' : 'empate';
      const abre = vs.find(v => v.tipo === 'diverjo'), rel = mapa.get(it.relator_id);
      const texto = res === 'relator' ? `${it.proposta} Relator(a) ${MIN(rel && rel.nome)} acompanhado(a) ${p.d === 0 ? 'por unanimidade' : 'por maioria'} (${p.a} × ${p.d}).`
        : res === 'divergencia' ? `Vencido(a) o(a) relator(a) ${MIN(rel && rel.nome)}. Prevaleceu a divergência inaugurada por ${MIN(abre && mapa.get(abre.ministro_id).nome)} (${p.d} × ${p.a}).`
          : `Empate na votação (${p.a} × ${p.d}).`;
      ops.push(db.prepare("UPDATE pauta SET status='julgado', resultado=?, placar=? WHERE id=?").bind(res, JSON.stringify(p), it.id), mov(db, it.processo_id, 'JULGAMENTO EM SESSÃO VIRTUAL CONCLUÍDO', `${nomeSessao(s)} – ${s.orgao}. ${txt(texto, 400)}`, 'SISTEMA PJe'));
    }
    ops.push(db.prepare("UPDATE sessoes SET status='encerrada', encerrada_em=? WHERE id=?").bind(agora(), s.id));
    await db.batch(ops);
    await aud(c, 'sessão virtual encerrada', nomeSessao(s));
    return volta(c, '/sessoes/' + s.id, 'Sessão encerrada. Resultados registrados nos processos.');
  });

  // ----- painel de um item da pauta -----
  const carregaItem = async (db, sid, pid) => {
    const s = await sessao(db, sid); if (!s) return {};
    const it = await db.prepare('SELECT i.*, p.numero, p.classe, p.assunto, p.sigilo, p.relator_id, p.perfil_id FROM pauta i JOIN processos p ON p.id=i.processo_id WHERE i.id=? AND i.sessao_id=?').bind(pid, sid).first();
    return { s, it };
  };
  app.get('/sessoes/:sid/item/:pid', async c => {
    const u = c.get('u'), db = c.env.DB; await garanteSessoes(db);
    const { s, it } = await carregaItem(db, parseInt(c.req.param('sid'), 10), parseInt(c.req.param('pid'), 10));
    if (!it) return pagina(c, 'Item não encontrado', 'Sessões virtuais', html`<div class="cd">Item não encontrado.</div>`, 404);
    const titulo = `${it.classe} ${NUM(it.numero)}`, crumb = html`<a href="/sessoes">Sessões virtuais</a> › <a href="/sessoes/${s.id}">${nomeSessao(s)}</a> › ${titulo}`;
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m])), fotos = await fotosMap(db);
    const rel = mapa.get(it.relator_id);
    if (!verItem(u, it)) return pagina(c, titulo, titulo, html`<div class="sv-h"><div class="sv-b"><dl class="kv"><dt>Processo:</dt><dd>${titulo}</dd><dt>Órgão Julgador:</dt><dd>${s.orgao}</dd><dt>Lista:</dt><dd>${s.numero}-${s.ano}</dd></dl></div></div><div class="cd"><h2>Conteúdo restrito</h2><p>Este processo tramita sob segredo de justiça. Os votos só podem ser vistos pelos ministros, pelas partes e pela administração.</p></div>`, 200, { crumb, h1: titulo });
    const votos = (await db.prepare('SELECT * FROM votos WHERE pauta_id=? ORDER BY id').bind(it.id).all()).results.filter(v => mapa.has(v.ministro_id));
    const p = placarDe(it, votos, ms), votoDe = new Map(votos.map(v => [v.ministro_id, v]));
    const g = gere(u), sAberta = s.status === 'aberta', emJulg = it.status === 'em_julgamento';
    const aberto = sAberta && emJulg && !!it.proposta;
    const eu = u && u.ministro && u.ministro.status === 'ativo' && u.ministro.id !== it.relator_id ? u.ministro : null;
    const npcs = g ? ms.filter(m => m.tipo === 'npc' && m.status === 'ativo' && m.id !== it.relator_id) : [];
    const podeRelatar = !!u && s.status !== 'encerrada' && ['em_julgamento', 'vista', 'destacado', 'adiado'].includes(it.status) && (u.admin || (u.ministro && u.ministro.id === it.relator_id) || (g && rel && rel.tipo === 'npc'));
    const divs = votos.filter(v => v.tipo === 'diverjo');

    // Caixas de votos
    const linha = (m, v) => html`<div class="pm ${v && v.tipo === 'diverjo' ? 'dvx' : ''}">${fotoImg(m, fotos)}<div class="pt"><div class="nm">${MIN(m.nome)}</div>${v && v.tipo === 'acompanho_div' ? html`<small class="fn">Acompanha: ${MIN((mapa.get(v.acompanha_id) || {}).nome)}</small>` : ''}${v && v.texto ? html`<details class="mm vt"><summary>Ver voto</summary><div class="ct">${raw(limpa(v.texto))}</div></details>` : ''}</div></div>`;
    const caixa = (tipo, titulo, cls, vazio) => {
      const l = votos.filter(v => v.tipo === tipo);
      if (!l.length && !vazio) return '';
      return html`<div class="pn-b ${cls}"><h3>${titulo}</h3>${l.length ? l.map(v => linha(mapa.get(v.ministro_id), v)) : html`<p class="vazio">Nenhum voto.</p>`}</div>`;
    };
    const impl = votos.filter(v => v.tipo === 'impedido' || v.tipo === 'suspeito');
    const aguardando = ms.filter(m => m.id !== it.relator_id && m.status === 'ativo' && !votoDe.has(m.id));
    const relatorBox = html`<div class="pn-b rl"><h3>Relator(a)</h3>${rel ? html`<div class="pm">${fotoImg(rel, fotos)}<div class="pt"><div class="nm">${MIN(rel.nome)}</div></div></div>` : ''}${it.proposta ? html`<div class="rl-d">${it.relatorio ? html`<details class="mm vt"><summary>Relatório</summary><div class="ct">${raw(limpa(it.relatorio))}</div></details>` : ''}${it.voto ? html`<details class="mm vt"><summary>Voto</summary><div class="ct">${raw(limpa(it.voto))}</div></details>` : ''}</div>` : html`<p class="vazio">O(A) relator(a) ainda não publicou a proposta de voto.</p>`}</div>`;
    const proposta = it.proposta ? html`<h2 class="sv-t">${it.proposta}</h2>` : html`<h2 class="sv-t vazio">Aguardando o voto do(a) relator(a)</h2>`;
    const topo = html`<div class="sv-h">${rel ? fotoImg(rel, fotos) : ''}<div class="sv-b">${proposta}<dl class="kv"><dt>Relator(a):</dt><dd>${MIN(rel && rel.nome)}</dd><dt>Órgão Julgador:</dt><dd>${s.orgao}</dd><dt>Lista:</dt><dd>${s.numero}-${s.ano}</dd><dt>Processo:</dt><dd><a href="/processo/${it.numero}">${titulo}</a></dd><dt>Data início:</dt><dd>${dia(s.inicio)}</dd><dt>Data prevista fim:</dt><dd>${dia(s.fim)}</dd><dt>Situação:</dt><dd>${situacao(it, mapa)}</dd></dl></div></div>`;
    const placarHtml = html`<div class="cd"><h2>Placar</h2><div class="pc"><div class="pc1 a"><b>${p.a}</b><small>Com o(a) relator(a)</small></div><div class="pc1 d"><b>${p.d}</b><small>Divergência</small></div><div class="pc1"><b>${p.imp}</b><small>Impedidos/suspeitos</small></div><div class="pc1"><b>${p.pend}</b><small>Aguardando</small></div></div>${barra(p)}<p class="nt" style="margin:10px 0 0">${it.resultado ? html`<b>${RESULT[it.resultado]}</b> (${p.a} × ${p.d}).` : p.formada === 'relator' ? html`<b>Maioria formada com o(a) relator(a)</b> (${p.maioria} de ${p.aptos} votos necessários).` : p.formada === 'divergencia' ? html`<b>Maioria formada pela divergência</b> (${p.maioria} de ${p.aptos} votos necessários).` : html`Maioria: ${p.maioria} de ${p.aptos} votos. Ainda não formada.`}</p></div>`;

    // Formulários
    const votoForm = (m, atual, npc) => html`<form method="post" action="/sessoes/${s.id}/item/${it.id}/voto" data-voto>${npc ? html`<label>Votar em nome de (ministro NPC)<select name="ministro_id" required><option value="">Escolha…</option>${npcs.map(x => html`<option value="${x.id}" >${MIN(x.nome)}${votoDe.has(x.id) ? ' (já votou)' : ''}</option>`)}</select></label>` : ''}<fieldset class="ops"><legend class="fl">Voto</legend>${Object.entries(ROT).map(([k, t]) => html`<label class="op"><input type="radio" name="tipo" value="${k}" ${atual && atual.tipo === k ? 'checked' : ''} ${k === 'acompanho_div' && !divs.length ? 'disabled' : ''} required>${t}${k === 'acompanho_div' && !divs.length ? html` <small class="fn">(ainda não há divergência)</small>` : ''}</label>`)}</fieldset><div data-div><label>Acompanhar a divergência de<select name="acompanha_id"><option value="">Escolha…</option>${divs.filter(v => !m || v.ministro_id !== m.id).map(v => html`<option value="${v.ministro_id}" ${atual && atual.acompanha_id === v.ministro_id ? 'selected' : ''}>${MIN(mapa.get(v.ministro_id).nome)}</option>`)}</select></label></div>${rte('texto', 'Voto ou justificativa (opcional; obrigatório para divergir)', atual ? atual.texto : '')}<button class="btn">${atual ? 'Alterar voto' : 'Registrar voto'}</button></form>`;
    let votar = '';
    if (u && u.ministro && u.ministro.id === it.relator_id && sAberta && emJulg) votar = html`<div class="cd"><p class="nt" style="margin:0">Você é o(a) relator(a): o seu voto é a proposta acima.</p></div>`;
    else if (aberto && (eu || npcs.length)) {
      const meu = eu ? votoDe.get(eu.id) : null;
      votar = html`${eu ? html`<div class="cd"><h2>Seu voto – ${MIN(eu.nome)}</h2>${votoForm(eu, meu, false)}<div class="acoes" style="margin-top:12px">${meu ? html`<form method="post" action="/sessoes/${s.id}/item/${it.id}/voto/remover"><button class="bs">Retirar meu voto</button></form>` : ''}<form method="post" action="/sessoes/${s.id}/item/${it.id}/vista" data-confirma="Pedir vista suspende o julgamento deste processo na sessão. Confirmar?"><button class="bs">Pedir vista</button></form><form method="post" action="/sessoes/${s.id}/item/${it.id}/destaque" data-confirma="Destacar retira o processo do julgamento virtual. Confirmar?"><button class="bs">Destacar</button></form></div></div>` : ''}${npcs.length ? html`<div class="cd"><h2>Votar por ministro NPC (presidência/administração)</h2>${votoForm(null, null, true)}</div>` : ''}`;
    } else if (u && u.ministro && !aberto && s.status !== 'encerrada') {
      votar = html`<div class="cd"><p class="nt" style="margin:0">${!emJulg ? 'Este item não está em julgamento.' : !it.proposta ? 'A votação deste item começa quando o(a) relator(a) publicar a proposta de voto.' : 'A sessão ainda não foi aberta para votação.'}</p></div>`;
    }
    const relForm = podeRelatar ? html`<details class="cd mm"${!it.proposta ? raw(' open') : ''}><summary>${it.proposta ? 'Editar proposta de voto do(a) relator(a)' : 'Publicar proposta de voto do(a) relator(a)'}</summary><form method="post" action="/sessoes/${s.id}/item/${it.id}/proposta" style="margin-top:12px"><label>Proposta (resumo do voto, ex.: “Julgo improcedente a presente ação direta de inconstitucionalidade.”)<input name="proposta" required maxlength="300" value="${it.proposta || ''}"></label>${rte('relatorio', 'Relatório', it.relatorio)}${rte('voto', 'Voto', it.voto)}<button class="btn">${it.proposta ? 'Salvar proposta' : 'Publicar proposta'}</button></form></details>` : '';
    const presid = g && s.status !== 'encerrada' ? html`<div class="cd"><h2>Presidência</h2><div class="acoes">${emJulg || it.status === 'vista' || it.status === 'destacado' ? html`<form method="post" action="/sessoes/${s.id}/item/${it.id}/retirar" data-confirma="Retirar este processo da pauta?"><button class="bs">Retirar de pauta</button></form>` : ''}${['vista', 'destacado', 'retirado', 'adiado'].includes(it.status) ? html`<form method="post" action="/sessoes/${s.id}/item/${it.id}/reabrir"><button class="bs">Voltar ao julgamento</button></form>` : ''}</div></div>` : '';
    return pagina(c, titulo, titulo, html`${topo}${placarHtml}<div class="pn-g">${relatorBox}${caixa('acompanho', 'Acompanho o(a) Relator(a)', 'ok', true)}${caixa('ressalvas', 'Acompanho o(a) Relator(a) com ressalvas', 'ok')}${caixa('diverjo', 'Divirjo do(a) Relator(a)', 'dv', true)}${caixa('acompanho_div', 'Acompanho a divergência', 'dv')}${impl.length ? html`<div class="pn-b"><h3>Impedidos e suspeitos</h3>${impl.map(v => html`<div class="pm">${fotoImg(mapa.get(v.ministro_id), fotos)}<div class="pt"><div class="nm">${MIN(mapa.get(v.ministro_id).nome)}</div><small class="fn">${ROT[v.tipo]}</small></div></div>`)}</div>` : ''}${emJulg && s.status !== 'encerrada' ? html`<div class="pn-b ag"><h3>Aguardando voto</h3>${aguardando.length ? aguardando.map(m => html`<div class="pm">${fotoImg(m, fotos)}<div class="pt"><div class="nm">${MIN(m.nome)}</div></div></div>`) : html`<p class="vazio">Todos já votaram.</p>`}</div>` : ''}</div>${relForm}${votar}${presid}`, 200, { crumb, h1: titulo, sub: `${nomeSessao(s)} – ${s.orgao}` });
  });

  // ----- ações no item -----
  const agir = (rota, exige, fn) => app.post('/sessoes/:sid/item/:pid/' + rota, async c => {
    const u = c.get('u'), db = c.env.DB; if (!u) return c.text('Acesso negado.', 403);
    await garanteSessoes(db);
    const { s, it } = await carregaItem(db, parseInt(c.req.param('sid'), 10), parseInt(c.req.param('pid'), 10));
    if (!it) return falha(c, 'Item não encontrado.');
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m]));
    const ctx = { u, db, s, it, ms, mapa, voltaItem: (ok, er) => volta(c, `/sessoes/${s.id}/item/${it.id}`, ok, er) };
    const bloqueio = exige(ctx); if (bloqueio) return typeof bloqueio === 'function' ? bloqueio(c) : falha(c, bloqueio);
    return fn(c, ctx);
  });
  const nega = c => c.text('Acesso negado.', 403);

  agir('proposta', ({ u, s, it, mapa }) => {
    const rel = mapa.get(it.relator_id);
    if (s.status === 'encerrada') return 'A sessão já foi encerrada.';
    if (!(u.admin || (u.ministro && u.ministro.id === it.relator_id) || (gere(u) && rel && rel.tipo === 'npc'))) return 'Apenas o(a) relator(a) pode publicar a proposta de voto.';
    return null;
  }, async (c, { u, db, s, it, ms }) => {
    const b = await c.req.parseBody(), proposta = txt(b.proposta, 300);
    if (!proposta) return falha(c, 'Escreva a proposta de voto (o resumo do que o(a) relator(a) decide).');
    const tem = await db.prepare('SELECT 1 FROM votos WHERE pauta_id=?').bind(it.id).first();
    if (tem && it.proposta && !u.admin) return falha(c, 'Já há votos registrados, então a proposta não pode mais ser alterada. Procure a administração se houver erro.');
    await db.prepare('UPDATE pauta SET proposta=?, relatorio=?, voto=? WHERE id=?').bind(proposta, limpa(b.relatorio || ''), limpa(b.voto || ''), it.id).run();
    await aud(c, 'proposta do relator', `${it.classe} ${NUM(it.numero)}`, !(u.ministro && u.ministro.id === it.relator_id));
    return volta(c, `/sessoes/${s.id}/item/${it.id}`, it.proposta ? 'Proposta atualizada.' : 'Proposta publicada. Os ministros já podem votar quando a sessão estiver aberta.');
  });

  agir('voto', ({ s, it }) => s.status !== 'aberta' ? 'A sessão não está aberta para votação.' : it.status !== 'em_julgamento' ? 'Este item não está em julgamento.' : !it.proposta ? 'O(A) relator(a) ainda não publicou a proposta de voto.' : null,
    async (c, { u, db, s, it, ms, mapa }) => {
      const b = await c.req.parseBody(), idm = String(b.ministro_id || '').trim();
      const m = idm ? mapa.get(parseInt(idm, 10)) : u.ministro && mapa.get(u.ministro.id);
      if (!m) return falha(c, 'Ministro não encontrado.');
      const proprio = u.ministro && u.ministro.id === m.id, porNpc = !proprio && gere(u) && m.tipo === 'npc';
      if (!proprio && !porNpc) return nega(c);
      if (m.status !== 'ativo') return falha(c, 'Este ministro não está ativo e não pode votar.');
      if (m.id === it.relator_id) return falha(c, 'O(A) relator(a) não vota: o voto dele(a) é a proposta.');
      const tipo = String(b.tipo || ''); if (!ROT[tipo]) return falha(c, 'Escolha o seu voto.');
      const texto = limpa(b.texto || ''), vazio = !texto.replace(/<[^>]*>/g, '').trim();
      const votos = (await db.prepare('SELECT * FROM votos WHERE pauta_id=?').bind(it.id).all()).results;
      let acompanha = null;
      if (tipo === 'diverjo' && vazio) return falha(c, 'Para divergir, escreva o seu voto (a fundamentação da divergência).');
      if (tipo === 'acompanho_div') {
        acompanha = parseInt(b.acompanha_id, 10);
        if (!votos.some(v => v.tipo === 'diverjo' && v.ministro_id === acompanha && v.ministro_id !== m.id)) return falha(c, 'Escolha qual divergência você acompanha.');
      }
      const antes = votos.find(v => v.ministro_id === m.id);
      if (antes && antes.tipo === 'diverjo' && tipo !== 'diverjo' && votos.some(v => v.tipo === 'acompanho_div' && v.acompanha_id === m.id)) return falha(c, 'Há ministros que acompanham essa divergência. Ela não pode ser retirada agora.');
      await db.prepare('INSERT INTO votos(pauta_id,ministro_id,tipo,acompanha_id,texto,quando) VALUES(?,?,?,?,?,?) ON CONFLICT(pauta_id,ministro_id) DO UPDATE SET tipo=excluded.tipo,acompanha_id=excluded.acompanha_id,texto=excluded.texto,quando=excluded.quando').bind(it.id, m.id, tipo, acompanha, texto, agora()).run();
      await aud(c, 'voto', `${it.classe} ${NUM(it.numero)}: ${MIN(m.nome)} – ${ROT[tipo]}`, porNpc);
      return volta(c, `/sessoes/${s.id}/item/${it.id}`, 'Voto registrado.');
    });

  agir('voto/remover', ({ u, s, it }) => !u.ministro ? nega : s.status !== 'aberta' || it.status !== 'em_julgamento' ? 'A sessão não está aberta para votação.' : null,
    async (c, { u, db, s, it }) => {
      const votos = (await db.prepare('SELECT * FROM votos WHERE pauta_id=?').bind(it.id).all()).results;
      if (votos.some(v => v.tipo === 'acompanho_div' && v.acompanha_id === u.ministro.id)) return falha(c, 'Há ministros que acompanham a sua divergência. O voto não pode ser retirado agora.');
      await db.prepare('DELETE FROM votos WHERE pauta_id=? AND ministro_id=?').bind(it.id, u.ministro.id).run();
      await aud(c, 'voto retirado', `${it.classe} ${NUM(it.numero)}: ${MIN(u.ministro.nome)}`);
      return volta(c, `/sessoes/${s.id}/item/${it.id}`, 'Voto retirado.');
    });

  const suspende = (rota, status, titulo) => agir(rota, ({ u, s, it }) => !(u.ministro && u.ministro.status === 'ativo') ? nega : s.status !== 'aberta' || it.status !== 'em_julgamento' ? 'O item não está em julgamento.' : null,
    async (c, { u, db, s, it }) => {
      await db.batch([db.prepare('UPDATE pauta SET status=?, por_id=? WHERE id=?').bind(status, u.ministro.id, it.id), mov(db, it.processo_id, titulo, `${nomeSessao(s)} – ${s.orgao}.`, ator(u))]);
      await aud(c, titulo.toLowerCase(), `${it.classe} ${NUM(it.numero)}`);
      return volta(c, `/sessoes/${s.id}/item/${it.id}`, 'Registrado.');
    });
  suspende('vista', 'vista', 'PEDIDO DE VISTA EM SESSÃO VIRTUAL');
  suspende('destaque', 'destacado', 'DESTAQUE EM SESSÃO VIRTUAL');

  agir('retirar', ({ u, s, it }) => !gere(u) ? nega : s.status === 'encerrada' ? 'A sessão já foi encerrada.' : null,
    async (c, { u, db, s, it }) => {
      await db.batch([db.prepare("UPDATE pauta SET status='retirado' WHERE id=?").bind(it.id), mov(db, it.processo_id, 'RETIRADO DE PAUTA DE SESSÃO VIRTUAL', `${nomeSessao(s)} – ${s.orgao}.`, ator(u))]);
      await aud(c, 'retirou de pauta', `${it.classe} ${NUM(it.numero)}`);
      return volta(c, `/sessoes/${s.id}`, 'Processo retirado de pauta.');
    });
  agir('reabrir', ({ u, s }) => !gere(u) ? nega : s.status === 'encerrada' ? 'A sessão já foi encerrada.' : null,
    async (c, { u, db, s, it }) => {
      if (await db.prepare("SELECT 1 FROM pauta i JOIN sessoes x ON x.id=i.sessao_id WHERE i.processo_id=? AND i.id!=? AND x.status!='encerrada' AND i.status!='retirado'").bind(it.processo_id, it.id).first()) return falha(c, 'Este processo está em pauta em outra sessão.');
      await db.prepare("UPDATE pauta SET status='em_julgamento', por_id=NULL, resultado=NULL WHERE id=?").bind(it.id).run();
      await aud(c, 'voltou ao julgamento', `${it.classe} ${NUM(it.numero)}`);
      return volta(c, `/sessoes/${s.id}/item/${it.id}`, 'Processo de volta ao julgamento.');
    });
}
