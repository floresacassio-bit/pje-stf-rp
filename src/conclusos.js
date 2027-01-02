// Autos conclusos: ato próprio da Secretaria Judiciária (administração), não uma movimentação comum.
// Cada conclusão é um registro (tabela "conclusos") com a movimentação correspondente nos autos. Fica aberta até o(a) relator(a) agir
// (despacho, decisão, liberação) ou até a Secretaria dar baixa. O gabinete é avisado por DM (fila do bot) e pela seção "Autos conclusos" do menu.
import { html } from './util.js';
import { pagina, tag, MIN, PROC } from './layout.js';

export const TIT_CONCLUSOS = 'CONCLUSOS AO(À) RELATOR(A)';
export const RESP_SECRETARIA = 'SISTEMA PJe';   // a movimentação é igual à automática: responsável "SISTEMA PJe", sem nada a mais
// Atos do(a) relator(a) que encerram os conclusos (mesma lista de TIT_DESPACHO, em bot.js; aqui para evitar import circular)
const ATOS_RELATOR = ['DESPACHO', 'DECISÃO MONOCRÁTICA', 'DECISÃO LIMINAR', 'EXTINÇÃO SEM RESOLUÇÃO DO MÉRITO'];

let pronto = null;
export const garanteConclusos = db => pronto ||= (async () => {
  const existe = await db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='conclusos'").first();
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS conclusos(id INTEGER PRIMARY KEY AUTOINCREMENT, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, ministro_id INTEGER NOT NULL REFERENCES ministros(id), desde TEXT NOT NULL, urgente INTEGER NOT NULL DEFAULT 0, obs TEXT, por TEXT, baixa TEXT, baixa_motivo TEXT)'),
    db.prepare('CREATE UNIQUE INDEX IF NOT EXISTS ux_conclusos_aberto ON conclusos(processo_id) WHERE baixa IS NULL'),
    db.prepare('CREATE INDEX IF NOT EXISTS ix_conclusos_min ON conclusos(ministro_id, baixa)'),
  ]);
  if (!existe) {
    // Primeira vez: os processos que já estavam conclusos (última conclusão sem ato posterior do relator) entram na lista
    const marca = ATOS_RELATOR.map(() => '?').join(',');
    await db.prepare(`INSERT OR IGNORE INTO conclusos(processo_id, ministro_id, desde, urgente, por)
      SELECT p.id, p.relator_id, a.quando, p.liminar, 'SISTEMA PJe' FROM processos p
      JOIN andamentos a ON a.id=(SELECT MAX(id) FROM andamentos WHERE processo_id=p.id AND titulo LIKE 'CONCLUSO%')
      WHERE p.relator_id IS NOT NULL AND p.situacao='Em andamento'
        AND NOT EXISTS(SELECT 1 FROM andamentos x WHERE x.processo_id=p.id AND x.id>a.id AND (x.titulo IN (${marca}) OR x.titulo LIKE 'LIBERADO PARA JULGAMENTO%' OR x.titulo LIKE 'MEDIDA CAUTELAR SUBMETIDA%'))`).bind(...ATOS_RELATOR).run();
  }
})().catch(e => { pronto = null; throw e; });

// Comandos (para db.batch) que fazem os autos conclusos: o registro + a movimentação. mov = função de lançar movimentação do index.js.
export const concluiStmts = (db, mov, { processoId, ministroId, urgente = false, obs = '', por = 'SISTEMA PJe', resp = 'SISTEMA PJe', quando = new Date().toISOString() }) => [
  db.prepare('INSERT INTO conclusos(processo_id,ministro_id,desde,urgente,obs,por) VALUES(?,?,?,?,?,?)').bind(processoId, ministroId, quando, urgente ? 1 : 0, obs || null, por),
  mov(db, processoId, TIT_CONCLUSOS, obs || null, resp),   // a urgência fica no registro (tabela), não no texto da movimentação
];
// Baixa automática quando o(a) relator(a) age (ou a Secretaria encerra à mão)
export const baixaStmt = (db, processoId, motivo) => db.prepare('UPDATE conclusos SET baixa=?, baixa_motivo=? WHERE processo_id=? AND baixa IS NULL').bind(new Date().toISOString(), motivo, processoId);
export const atoDoRelator = titulo => ATOS_RELATOR.includes(titulo) || /^(LIBERADO PARA JULGAMENTO|MEDIDA CAUTELAR SUBMETIDA)/.test(titulo);
export const abertoDe = (db, processoId) => db.prepare('SELECT * FROM conclusos WHERE processo_id=? AND baixa IS NULL').bind(processoId).first();
export const contaConclusos = async (db, ministroId) => (await db.prepare('SELECT COUNT(*) AS n FROM conclusos WHERE ministro_id=? AND baixa IS NULL').bind(ministroId).first()).n;

const dias = desde => Math.max(0, Math.floor((Date.now() - Date.parse(desde)) / 864e5));
const rotuloDias = desde => { const n = dias(desde); return n === 0 ? 'hoje' : n === 1 ? 'há 1 dia' : `há ${n} dias`; };
export const tagConcluso = cc => cc ? tag(cc.urgente ? 'CONCLUSO — URGENTE' : 'CONCLUSO AO(À) RELATOR(A)', cc.urgente ? 'r' : 'b') : '';

// Caixa da administração na página do processo
// Linha dentro do cartão "Lançar movimentação (administração)": fazer conclusos ao relator ou dar baixa
export const caixaSecretaria = (p, cc) => !p.relator_id ? '' : cc
  ? html`<form class="il" method="post" action="/processo/${p.numero}/conclusos/baixa" data-confirma="Dar baixa nos conclusos deste processo?" style="margin:0 0 8px"><span>Autos conclusos a ${MIN(p.relator)} ${rotuloDias(cc.desde)}${cc.urgente ? ' (urgente)' : ''}.</span> <button class="bs">Dar baixa nos conclusos</button></form>`
  : html`<form class="il" method="post" action="/processo/${p.numero}/conclusos" style="margin:0 0 8px"><input name="obs" maxlength="200" placeholder="Observação (opcional)" aria-label="Observação dos conclusos" style="width:260px"><label style="display:inline-flex;gap:6px;align-items:center"><input type="checkbox" name="urgente" value="1" style="width:auto"> Urgente</label><button class="bs">Fazer conclusos ao(à) relator(a)</button></form>`;

export function registraConclusos(app, { falha, volta, log, mov, quandoRp }) {
  const linhas = (l, adm) => html`<div class="sc"><table class="tp"><thead><tr><th>Processo</th><th>Assunto</th>${adm ? html`<th>Relator(a)</th>` : ''}<th>Concluso</th><th>Observação</th>${adm ? html`<th>Ação</th>` : ''}</tr></thead><tbody>${l.map(x => html`<tr><td class="tp-n"><a href="/processo/${x.numero}">${PROC(x)}</a> ${x.urgente ? tag('URGENTE', 'r') : ''}${x.liminar ? tag('LIMINAR') : ''}</td><td>${x.assunto}</td>${adm ? html`<td>${MIN(x.relator)}</td>` : ''}<td title="${quandoRp(x.desde).toString().replace(/<[^>]+>/g, '')}">${quandoRp(x.desde)}<br><small>${rotuloDias(x.desde)} (tempo real)</small></td><td>${x.obs || ''}</td>${adm ? html`<td><form method="post" action="/processo/${x.numero}/conclusos/baixa" data-confirma="Dar baixa nos conclusos deste processo?"><button class="bs">Dar baixa</button></form></td>` : ''}</tr>`)}</tbody></table></div>`;
  const QC = "SELECT c.*, p.numero, p.classe, p.assunto, p.localizacao, p.liminar, m.nome AS relator FROM conclusos c JOIN processos p ON p.id=c.processo_id JOIN ministros m ON m.id=c.ministro_id WHERE c.baixa IS NULL";

  // Ministro: só os conclusos ao seu gabinete (urgentes primeiro, depois os mais antigos)
  app.get('/gabinete/conclusos', async c => {
    const u = c.get('u'); if (!u) return c.redirect('/login');
    if (u.admin) return c.redirect('/admin/conclusos');
    if (!u.ministro) return falha(c, 'Esta área é do gabinete dos ministros.');
    const l = (await c.env.DB.prepare(QC + ' AND c.ministro_id=? ORDER BY c.urgente DESC, c.desde').bind(u.ministro.id).all()).results;
    return pagina(c, 'Autos conclusos', 'Gabinete', html`<div class="cd"><h2>Autos conclusos ao gabinete (${l.length})</h2>${l.length ? linhas(l, false) : html`<p class="vazio">Nenhum processo concluso no momento.</p>`}<p class="nt">Os autos saem desta lista quando você despacha, decide ou libera o processo para julgamento.</p></div>`);
  });
  // Secretaria Judiciária (administração): todos os gabinetes, com filtro; e o formulário de conclusão manual
  app.get('/admin/conclusos', async c => {
    const db = c.env.DB, g = parseInt(c.req.query('g'), 10) || 0;
    const mins = (await db.prepare('SELECT id, nome FROM ministros ORDER BY nome').all()).results;
    const l = (await db.prepare(QC + (g ? ' AND c.ministro_id=?' : '') + ' ORDER BY c.urgente DESC, c.desde').bind(...(g ? [g] : [])).all()).results;
    return pagina(c, 'Conclusos', 'Secretaria Judiciária', html`<div class="cd"><h2>Fazer conclusos</h2><form method="post" action="/admin/conclusos/novo" class="acoes" style="align-items:end"><label>Nº do processo<input name="processo" type="number" min="1" required style="width:130px"></label><label>Observação (opcional)<input name="obs" maxlength="200" style="width:280px"></label><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="urgente" value="1" style="width:auto"> Urgente</label><button class="btn">Fazer conclusos</button></form><p class="nt">Os autos vão ao(à) relator(a) do processo e o gabinete é avisado por mensagem direta. Se já estiverem conclusos, nada muda.</p></div>
<div class="cd"><h2>Autos conclusos (${l.length})</h2><form method="get" class="acoes" style="align-items:end;margin-bottom:10px"><label>Gabinete<select name="g" onchange="this.form.submit()"><option value="">Todos</option>${mins.map(m => html`<option value="${m.id}" ${m.id === g ? 'selected' : ''}>${MIN(m.nome)}</option>`)}</select></label></form>${l.length ? linhas(l, true) : html`<p class="vazio">Nenhum processo concluso.</p>`}</div>`);
  });
  const concluir = async (c, p, b, voltaPara) => {
    const db = c.env.DB;
    if (!p) return falha(c, 'Processo não encontrado.');
    if (!p.relator_id) return falha(c, 'O processo ainda não tem relator(a): distribua-o antes de fazer os conclusos.');
    if (await abertoDe(db, p.id)) return falha(c, 'Os autos já estão conclusos ao(à) relator(a).');
    const rel = await db.prepare('SELECT nome FROM ministros WHERE id=?').bind(p.relator_id).first();
    const obs = String(b.obs || '').replace(/[|<>]/g, '').trim().slice(0, 200);
    try { await db.batch(concluiStmts(db, mov, { processoId: p.id, ministroId: p.relator_id, urgente: b.urgente === '1', obs, por: c.get('u').nick, resp: RESP_SECRETARIA })); }
    catch { return falha(c, 'Os autos já estão conclusos ao(à) relator(a).'); }
    await log(c, 'fez conclusos', `${PROC(p)} → ${rel ? rel.nome : ''}${b.urgente === '1' ? ' (urgente)' : ''}${obs ? ': ' + obs : ''}`);
    return volta(c, voltaPara, `Autos conclusos a ${MIN(rel && rel.nome)}.`);
  };
  app.post('/admin/conclusos/novo', async c => {
    const b = await c.req.parseBody(), n = parseInt(b.processo, 10);
    return concluir(c, n ? await c.env.DB.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first() : null, b, '/admin/conclusos');
  });
  app.post('/processo/:n/conclusos', async c => concluir(c, await c.env.DB.prepare('SELECT * FROM processos WHERE numero=?').bind(parseInt(c.req.param('n'), 10)).first(), await c.req.parseBody(), '/processo/' + parseInt(c.req.param('n'), 10)));
  app.post('/processo/:n/conclusos/baixa', async c => {
    const db = c.env.DB, n = parseInt(c.req.param('n'), 10);
    const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first();
    if (!p) return falha(c, 'Processo não encontrado.');
    if (!(await abertoDe(db, p.id))) return falha(c, 'Estes autos não estão conclusos.');
    await baixaStmt(db, p.id, 'secretaria').run();   // a baixa não vira movimentação: não polui os autos (só o log da administração registra)
    await log(c, 'deu baixa nos conclusos', PROC(p));
    return volta(c, c.req.header('referer') && /\/admin\/conclusos/.test(c.req.header('referer')) ? '/admin/conclusos' : '/processo/' + n, 'Baixa registrada.');
  });
}
