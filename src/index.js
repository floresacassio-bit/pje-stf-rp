import { calculaPesos, cargasRecentes, FATOR_PADRAO, DIAS_PADRAO, DEGRAUS_MAX } from './sorteio.js';
import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { dataRP, ehRetro } from '../public/tempo.js';
import { html, raw, fmt, fmtRp, fmtRpHora, fmtDiaReal, retroDe, limpa, sorteia, sorteiaPeso, assina, confere, hashSenha, novoSalt, senhaAleatoria, iguais, canonSenha } from './util.js';
import { registraSessoes, garanteSessoes, fotosMap, fotoImg, votosPendentes, pautaDoProcesso, painelPauta, quantosAptos } from './sessoes.js';
import { registraDespacho, processosComDoc, garanteDocs } from './despacho.js';
import { registraComunicacoes } from './comunicacoes.js';
import { registraExportar, menuExportar } from './exportar.js';
import { garanteConclusos, concluiStmts, baixaStmt, atoDoRelator, abertoDe, contaConclusos, tagConcluso, caixaSecretaria, registraConclusos, RESP_SECRETARIA, TIT_CONCLUSOS } from './conclusos.js';
import { botDepois, garanteBot, cardDm, registraBot, entregaFila, avisaPrevencao, cfgGet, cfgSet } from './bot.js';
import { pubDepois, publica, registraPub, pubDoProcesso, celulaDiscord, apagaPostDiscord } from './publica.js';
import { prefixo, bancoTeste, existeTeste, criaTeste, apagaTeste } from './sandbox.js';
import { pagina, tag, rte, sigiloTag, MIN, NUM, RESP, respHtml, funcaoMin, ehPGR, FUNCOES, CLASSES, classeInfo, nomeClasse, polosDe, POLOS_JSON, comboClasse, ico, papel, oabOk, oabNorm, oabTxt, PROC, locDe, opcoesLoc } from './layout.js';

const app = new Hono();
const arr = v => v == null ? [] : Array.isArray(v) ? v : [v];
const txt = (s, n = 300) => String(s || '').replace(/\|/g, '').trim().slice(0, n);
const up = (s, n = 120) => txt(s, n).toUpperCase();
const isAdmin = (env, id) => (env.ADMIN_IDS || '').split(',').map(x => x.trim()).filter(Boolean).includes(id);
const agora = () => new Date().toISOString();
// Data de RP com a hora e o minuto reais ("24/05/2004, 14:14"); o dia real fica na dica ao passar o mouse
// Ato registrado durante o recesso de fim de ano: recebe a data de RP congelada e a marca "protocolado no recesso"
const noRecesso = iso => !!(iso && dataRP(Date.parse(iso))?.recesso);
const quandoRp = iso => fmtRp(iso) ? html`<span class="qrp" title="${ehRetro(Date.parse(iso)) ? 'Data de RP lançada retroativamente pela administração' : 'Off-RP: ' + fmtDiaReal(iso)}">${fmtRpHora(iso)}</span>${noRecesso(iso) ? html`<br><small class="rec-tag">protocolado no recesso</small>` : ''}` : html`${fmt(iso)}`;
// "DECISÃO MONOCRÁTICA" → "Decisão monocrática" (nome do documento no botão)
const nomeDoc = t => { const x = String(t || 'Documento').toLowerCase(); return x.charAt(0).toUpperCase() + x.slice(1); };
const volta = (c, url, ok, erro) => c.redirect(url + (ok ? '?ok=' + encodeURIComponent(ok) : erro ? '?erro=' + encodeURIComponent(erro) : ''), 303);
const falha = (c, msg) => pagina(c, 'Atenção', 'Aviso', html`<div class="cd"><h2>Não foi possível concluir</h2><p>${msg}</p><button class="bs" data-back>Voltar e corrigir</button></div>`, 400);
// Erro inesperado: vai para o log do Worker e a página diz o que houve (o detalhe técnico só aparece para a administração)
app.onError(async (e, c) => {
  console.error('erro', c.req.method, new URL(c.req.url).pathname, e && e.stack || e);
  const u = c.get('u'), det = u && (u.admin || u.ehAdmin) ? String(e && e.message || e).slice(0, 300) : '';
  try { return await pagina(c, 'Erro', 'Erro interno do servidor', html`<div class="cd"><h2>Erro interno do servidor</h2><p>O PJe não conseguiu concluir a operação.</p>${det ? html`<p><b>Detalhe técnico (só a administração vê):</b> <code>${det}</code></p>` : ''}<button class="bs" data-back>Voltar</button></div>`, 500); }
  catch { return c.text('Erro interno do servidor.', 500); }
});
const SITUACOES = ['Em andamento', 'Julgado', 'Arquivado', 'Suspenso'];
const STATUS = ['ativo', 'ausente', 'impedido', 'vago'];
const TITULOS_MIN = ['DESPACHO', 'DECISÃO MONOCRÁTICA', 'DECISÃO LIMINAR', 'EXTINÇÃO SEM RESOLUÇÃO DO MÉRITO', 'OUTRO'];

// Acrescenta um andamento (usar dentro de db.batch)
const TIT_PREVENCAO = 'AGUARDANDO DISTRIBUIÇÃO — POSSÍVEL PREVENÇÃO';
const aguardaPrev = p => !p.relator_id && !!p.prevencao;   // processo parado na fila de distribuição por possível prevenção
const pendentePrev = (p, u) => !aguardaPrev(p) ? '' : html`<div class="cd"><h2>Distribuição pendente — possível prevenção</h2><p>Apontado pela parte: <b>${p.prevencao}</b>.</p>${u && u.admin ? html`<form method="post" action="/processo/${p.numero}/prevencao/reconhecer" class="acoes" style="align-items:end"><label>Nº do processo prevento<input name="prevento" type="number" min="1" required placeholder="número do processo (ex.: 2)" style="width:190px"></label><button class="btn">Reconhecer prevenção</button></form><form method="post" action="/processo/${p.numero}/prevencao/afastar" style="margin-top:8px"><button class="bs">Afastar prevenção e sortear</button></form>` : html`<p class="nt">A administração fará a distribuição do processo.</p>`}</div>`;
const mov = (db, pid, t, d, r, cont, quando) => db.prepare('INSERT INTO andamentos(processo_id,seq,quando,titulo,descricao,responsavel,conteudo) VALUES(?,(SELECT COALESCE(MAX(seq),0)+1 FROM andamentos WHERE processo_id=?),?,?,?,?,?)').bind(pid, pid, quando || agora(), t, d || null, r, cont || null);
const log = (c, acao, det) => c.env.DB.prepare('INSERT INTO logs(quando,admin_id,acao,detalhes) VALUES(?,?,?,?)').bind(agora(), c.get('u').id, acao, det || '').run();

// ---------- Acessos institucionais (PGR, AGU, chefe do governo, advogados…), habilitações e sorteio ----------
// As tabelas são criadas sozinhas na primeira requisição (igual ao que já é feito com os arquivos).
let tabelasInst;
const garanteInst = db => tabelasInst ||= db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS institucionais(perfil_id INTEGER PRIMARY KEY REFERENCES perfis(id) ON DELETE CASCADE, funcao TEXT NOT NULL, login TEXT UNIQUE, salt TEXT, hash TEXT, ver INTEGER NOT NULL DEFAULT 1, ativo INTEGER NOT NULL DEFAULT 1, criado TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS habilitacoes(id INTEGER PRIMARY KEY AUTOINCREMENT, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, perfil_id INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE, quando TEXT NOT NULL, UNIQUE(processo_id, perfil_id))'),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_hab_perfil ON habilitacoes(perfil_id)'),
  db.prepare('CREATE TABLE IF NOT EXISTS inst_tentativas(login TEXT PRIMARY KEY, n INTEGER NOT NULL, desde TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL)'),
]).catch(e => { tabelasInst = null; throw e; });
const PERFIL_SQL = 'SELECT p.*, i.funcao FROM perfis p LEFT JOIN institucionais i ON i.perfil_id=p.id';
const perfilCom = (db, id) => db.prepare(PERFIL_SQL + ' WHERE p.id=?').bind(id).first();
// Processos em que o perfil foi habilitado pela administração (ex.: PGR emitindo parecer, AGU defendendo a norma): número -> perfil
async function carregaHab(db, u) {
  u.hab = new Map();
  const ids = u.perfis.map(x => x.id); if (!ids.length) return;
  const r = (await db.prepare(`SELECT p.numero, h.perfil_id FROM habilitacoes h JOIN processos p ON p.id=h.processo_id WHERE h.perfil_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results;
  for (const x of r) u.hab.set(x.numero, x.perfil_id);
}
// Pesos do sorteio de relator: jogador x NPC. Ordem: tela /admin/sorteio (banco) > variáveis PESO_JOGADOR / PESO_NPC > padrão 10 e 1
async function pesosSorteio(c) {
  const m = Object.fromEntries((await c.env.DB.prepare("SELECT chave,valor FROM config WHERE chave IN ('peso_jogador','peso_npc','sorteio_fator','sorteio_dias')").all()).results.map(r => [r.chave, r.valor]));
  const n = (...vs) => { for (const x of vs) { const k = parseFloat(x); if (Number.isFinite(k) && k >= 0) return k; } return null; };
  const f = n(m.sorteio_fator), d = n(m.sorteio_dias);
  return { jogador: n(m.peso_jogador, c.env.PESO_JOGADOR) ?? 10, npc: n(m.peso_npc, c.env.PESO_NPC) ?? 1, fator: f > 0 && f <= 1 ? f : FATOR_PADRAO, dias: d >= 1 ? d : DIAS_PADRAO };
}
const pesoDe = (m, p) => m.tipo === 'jogador' ? p.jogador : p.npc;
// Peso de cada ativo já com a compensação de carga entre jogadores (NPC fixo)
async function pesosEfetivos(c, mins, p) { return calculaPesos(mins, await cargasRecentes(c.env.DB, p.dias), p, p.fator); }
async function sorteiaRelator(c) {
  const mins = (await c.env.DB.prepare("SELECT * FROM ministros WHERE status='ativo'").all()).results;
  if (!mins.length) return null;
  const p = await pesosSorteio(c), ef = await pesosEfetivos(c, mins, p);
  return sorteiaPeso(mins, m => ef.get(m.id).peso);
}
const loginNorm = v => { const l = String(v || '').trim().toLowerCase(); return /^[a-z0-9][a-z0-9._-]{1,29}$/.test(l) ? l : ''; };
const novaCredencial = async () => { const senha = senhaAleatoria(), salt = novoSalt(); return { senha, salt, hash: await hashSenha(senha, salt) }; };
const FUNCOES_AUT = ['Procurador-Geral da República', 'Advogado-Geral da União', 'Presidente do Conselho de Ministros', 'Presidente da República', 'Presidente da Assembleia', 'Governador', 'Defensor Público-Geral', 'Advogado', 'Autoridade'];
const rotPerfil = x => x.funcao ? `${x.funcao} – ${x.nome}` : x.nome + (x.oab ? ' (' + oabTxt(x.oab) + ')' : '');
// ---------- Arquivos enviados (guardados no D1, em partes de texto base64) ----------
const MAX_ARQ = 10 * 1024 * 1024, PARTE = 400000;
const BLOQ = /\.(exe|bat|cmd|com|scr|msi|js|mjs|vbs|vbe|ps1|jar|dll|sh|apk|lnk|reg|hta|cpl|html?|svg)$/i;
const MIMES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf', txt: 'text/plain', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm' };
const mimeDe = nome => MIMES[(nome.split('.').pop() || '').toLowerCase()] || 'application/octet-stream';
let tabelasArq;
const garanteArquivos = db => tabelasArq ||= db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS arquivos(id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, mime TEXT NOT NULL, tamanho INTEGER NOT NULL, dono TEXT NOT NULL, criado TEXT NOT NULL, completo INTEGER NOT NULL DEFAULT 0)'),
  db.prepare('CREATE TABLE IF NOT EXISTS arquivo_partes(arquivo_id INTEGER NOT NULL, n INTEGER NOT NULL, dados TEXT NOT NULL, PRIMARY KEY(arquivo_id, n))'),
]).catch(e => { tabelasArq = null; throw e; });
// Anexos de um envio: links https e arquivos já enviados por este usuário (titulo + url, vindos em pares)
async function anexosDe(c, b) {
  const t = arr(b.anexo_titulo), u = arr(b.anexo_url), out = [];
  if (u.some(x => /^arquivo:/.test(x))) { await garanteArquivos(c.env.DB); await garanteSessoes(c.env.DB); }
  for (let i = 0; i < t.length && out.length < 20; i++) {
    const url = txt(u[i], 500), titulo = txt(t[i], 120);
    if (/^https?:\/\//i.test(url)) out.push([titulo || 'Link', url]);
    else if (/^arquivo:\d+$/.test(url) && !out.some(x => x[1] === url)) {
      const f = await c.env.DB.prepare("SELECT nome FROM arquivos WHERE id=? AND dono=? AND completo=1 AND NOT EXISTS(SELECT 1 FROM anexos WHERE url='arquivo:'||arquivos.id) AND NOT EXISTS(SELECT 1 FROM autos_acautelados WHERE url='arquivo:'||arquivos.id) AND NOT EXISTS(SELECT 1 FROM voto_anexos WHERE arquivo_id=arquivos.id)").bind(+url.slice(8), c.get('u').id).first();
      if (f) out.push([titulo || f.nome, url]);
    }
  }
  return out;
}
const ANEXOS_UI = raw('<div id="links"></div><p style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="bs" data-addfile="#links">+ Arquivo</button><button type="button" class="bs" data-addlink="#links">+ Link</button></p>');
const salvaAnexos = (db, aid, links) => links.map(([t, u]) => db.prepare('INSERT INTO anexos(andamento_id,titulo,url) VALUES(?,?,?)').bind(aid, t, u));
// Polos (ativo/passivo) de um processo, conforme a classe
const rotulosDe = classe => { const [a, p] = polosDe(classe); return { a, p }; };
// Lê a classe enviada pelo campo de classe (lista ou "Outro")
const classeDe = (b, padrao = '') => { const v = txt(b.classe, 40); if (v === 'Outro') return txt(b.classe_outro, 40) || padrao; return classeInfo(v) ? v : padrao; };

function podeVer(u, p) {
  if (p.sigilo === 'publico') return true;
  if (!u) return false;
  if (u.admin) return true;
  if (u.ministro && u.ministro.id === p.relator_id) return true;
  if (p.sigilo === 'absoluto') return false;
  if (u.ministro && u.ministro.presidente) return true;
  return u.perfis.some(x => x.id === p.perfil_id) || !!(u.hab && u.hab.has(p.numero));
}
const podeSigilo = (u, p) => u && (u.admin || (u.ministro && (u.ministro.id === p.relator_id || u.ministro.presidente)));
const etiquetas = p => html`${p.liminar ? tag('LIMINAR') : ''}${(p.etiquetas || '').split(',').map(x => x.trim()).filter(Boolean).map(x => tag(x.toUpperCase(), 'r'))}`;

// ---------- Notificações: movimentações dos meus processos que não fui eu quem fez ----------
const corte30 = () => new Date(Date.now() - 30 * 864e5).toISOString();
let tabNotif;
// Colunas novas de processos (criadas na primeira requisição depois do deploy): localizacao (origem, padrão DF) e prevencao (possível prevenção apontada)
let tabLoc = null;
const COLUNAS_PROC = [['localizacao', "TEXT NOT NULL DEFAULT 'DF'"], ['prevencao', 'TEXT']];
let tabAutos = null;
const garanteAutos = db => tabAutos ||= db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS autos_acautelados(id INTEGER PRIMARY KEY AUTOINCREMENT, ministro_id INTEGER NOT NULL REFERENCES ministros(id), processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, titulo TEXT NOT NULL, descricao TEXT, url TEXT NOT NULL, criado TEXT NOT NULL, por TEXT)'),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_autos_min ON autos_acautelados(ministro_id, processo_id)'),
]).catch(e => { tabAutos = null; throw e; });
const garanteLocal = db => tabLoc ||= (async () => {
  const tem = async () => new Set((await db.prepare('PRAGMA table_info(processos)').all()).results.map(x => x.name));
  for (const [col, def] of COLUNAS_PROC) {
    if ((await tem()).has(col)) continue;
    try { await db.prepare(`ALTER TABLE processos ADD COLUMN ${col} ${def}`).run(); } catch (e) { if (!(await tem()).has(col)) throw e; }
  }
})().catch(e => { tabLoc = null; throw e; });
const garanteNotif = db => tabNotif ||= db.prepare('CREATE TABLE IF NOT EXISTS notif(discord_id TEXT PRIMARY KEY, ate TEXT NOT NULL)').run().catch(e => { tabNotif = null; throw e; });
function condNotif(u) {
  const ids = u.perfis.map(x => x.id), mid = u.ministro ? u.ministro.id : -1;
  if (!ids.length && mid < 0) return null;
  const meus = [...u.perfis.map(x => x.nome), ...(u.ministro ? [MIN(u.ministro.nome)] : [])];
  const ph = ids.map(() => '?').join(',');
  return { sql: `(p.relator_id=? ${ids.length ? `OR p.perfil_id IN (${ph}) OR p.id IN (SELECT processo_id FROM habilitacoes WHERE perfil_id IN (${ph}))` : ''}) AND substr(a.responsavel,1,instr(a.responsavel||'|','|')-1) NOT IN (${meus.map(() => '?').join(',')})`, b: [mid, ...ids, ...ids, ...meus] };
}
async function contaNaoLidas(db, u) {
  const q = condNotif(u); if (!q) return 0;
  await garanteNotif(db);
  return (await db.prepare(`SELECT COUNT(*) AS n FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE ${q.sql} AND a.quando > MAX(?, COALESCE((SELECT ate FROM notif WHERE discord_id=?), ''))`).bind(...q.b, corte30(), u.id).first()).n;
}
async function limiteLeitura(db, u) {
  await garanteNotif(db);
  const r = await db.prepare('SELECT ate FROM notif WHERE discord_id=?').bind(u.id).first();
  return r && r.ate > corte30() ? r.ate : corte30();
}
async function movimentos(db, u, limite) {
  const q = condNotif(u); if (!q) return [];
  return (await db.prepare(`SELECT a.*,p.classe,p.numero,p.localizacao FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE ${q.sql} AND a.quando > ? ORDER BY a.quando DESC, a.id DESC LIMIT ${limite}`).bind(...q.b, corte30()).all()).results;
}
const meusProcessos = async (db, u) => {
  const ids = u.perfis.map(x => x.id), mid = u.ministro ? u.ministro.id : -1;
  const ph = ids.map(() => '?').join(',');
  return (await db.prepare(`SELECT p.*,m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.relator_id=? ${ids.length ? `OR p.perfil_id IN (${ph}) OR p.id IN (SELECT processo_id FROM habilitacoes WHERE perfil_id IN (${ph}))` : ''} ORDER BY p.numero DESC`).bind(mid, ...ids, ...ids).all()).results;
};

// ---------- Sessão, proteção e cabeçalhos ----------
app.use('*', botDepois);
app.use('*', pubDepois);
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (c.req.method === 'POST') { const o = c.req.header('origin'); if (!o || new URL(o).host !== url.host) return c.text('Requisição recusada.', 403); }
  await garanteInst(c.env.DB);
  await garanteBot(c.env.DB);
  await garanteLocal(c.env.DB); await garanteAutos(c.env.DB); await garanteConclusos(c.env.DB);
  const tok = getCookie(c, 'sid'); let s = tok && c.env.SESSION_SECRET && !url.pathname.startsWith('/foto/') ? await confere(tok, c.env.SESSION_SECRET) : null;
  // Sessão de acesso institucional (login e senha): vale só enquanto o acesso estiver ativo, com a mesma versão (trocar a senha derruba as sessões)
  if (s && s.inst) { const ok = await c.env.DB.prepare('SELECT 1 FROM institucionais i JOIN perfis p ON p.id=i.perfil_id WHERE i.perfil_id=? AND i.ativo=1 AND i.ver=? AND p.discord_id=?').bind(s.inst, s.ver, s.id).first(); if (!ok) s = null; }
  let u = null;
  if (s) {
    // Quem é administrador entra como jogador comum. O modo administrativo é outro acesso (botão no menu),
    // com a identidade do Discord (sem cadastro) e sem perfil de advogado/ministro.
    // Acesso institucional (login e senha) nunca é administrador, mesmo que o perfil esteja ligado a um ID de admin.
    const ehAdmin = !s.inst && isAdmin(c.env, s.id), modo = ehAdmin && !!s.adm;
    u = { id: s.id, nick: s.nome, nome: s.nome, ehAdmin, admin: modo, oab: !!s.oab, perfis: [], ministro: null, pendente: false, naoLidas: 0, conclusos: 0, teste: null, hab: new Map() };
    const como = ehAdmin && !modo && typeof s.como === 'string' ? /^(adv|min):(\d+)$/.exec(s.como) : null;
    if (como && prefixo(s.id) && !/^\/(modo-teste\/sair|sair)$/.test(url.pathname)) {
      // Modo de teste isolado: daqui em diante todo acesso ao banco vai para a cópia temporária do administrador
      const real = c.env.DB;
      await Promise.all([garanteArquivos(real), garanteNotif(real), garanteSessoes(real), garanteDocs(real)]);
      if (!(await existeTeste(real, s.id))) await criaTeste(real, s.id);
      c.set('dbReal', real);
      c.env = { ...c.env, DB: bancoTeste(real, prefixo(s.id)) };
    }
    if (como && !/^\/(modo-teste\/sair|sair)$/.test(url.pathname)) {
      // Modo de teste: o administrador vê o site como um advogado ou ministro já cadastrado
      if (como[1] === 'adv') { const x = await perfilCom(c.env.DB, +como[2]); if (x) { u.perfis = [x]; u.nome = x.nome; u.teste = { tipo: 'adv', nome: x.nome }; await carregaHab(c.env.DB, u); } }
      else { const x = await c.env.DB.prepare('SELECT * FROM ministros WHERE id=?').bind(+como[2]).first(); if (x) { u.ministro = x; u.nome = x.nome; u.teste = { tipo: 'min', nome: MIN(x.nome) }; } }
    }
    if (u.teste) { if (c.req.method === 'GET' && !/^\/(upload|arquivo\/)/.test(url.pathname)) { try { u.naoLidas = await contaNaoLidas(c.env.DB, u); } catch { u.naoLidas = 0; } if (u.ministro) { try { u.conclusos = await contaConclusos(c.env.DB, u.ministro.id); } catch { u.conclusos = 0; } } } }
    else if (!modo) {
      // Acesso institucional: só o perfil ao qual o login pertence (nunca os outros perfis ou o gabinete do mesmo ID do Discord)
      u.perfis = s.inst ? (await c.env.DB.prepare(PERFIL_SQL + ' WHERE p.id=?').bind(s.inst).all()).results : (await c.env.DB.prepare(PERFIL_SQL + ' WHERE p.discord_id=?').bind(s.id).all()).results;
      u.ministro = s.inst ? null : await c.env.DB.prepare('SELECT * FROM ministros WHERE discord_id=?').bind(s.id).first();
      await carregaHab(c.env.DB, u);
      // Nome exibido: o do cadastro interno (nunca o apelido do Discord, quando já houver cadastro)
      const p0 = u.perfis.find(x => !x.npc) || u.perfis[0];
      u.nome = p0 ? p0.nome : u.ministro ? u.ministro.nome : s.nome;
      // Precisa concluir o cadastro interno (nome e OAB)?
      u.pendente = u.perfis.some(x => !x.npc && !oabOk(x.oab)) || (!u.ehAdmin && !u.ministro && !u.perfis.length);
      if (!u.pendente && c.req.method === 'GET' && !/^\/(upload|arquivo\/)/.test(url.pathname)) { try { u.naoLidas = await contaNaoLidas(c.env.DB, u); } catch { u.naoLidas = 0; } }
      if (u.ministro && c.req.method === 'GET' && !/^\/(upload|arquivo\/)/.test(url.pathname)) { try { u.conclusos = await contaConclusos(c.env.DB, u.ministro.id); } catch { u.conclusos = 0; } }
    }
  }
  c.set('u', u);
  await next();
  if (!c.get('semcsp')) c.header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  c.header('X-Content-Type-Options', 'nosniff'); c.header('Referrer-Policy', 'same-origin');
});
const entrar = async (c, id, nome, extra = {}) => setCookie(c, 'sid', await assina({ id, nome, exp: Date.now() + 7 * 864e5, ...extra }, c.env.SESSION_SECRET), { httpOnly: true, sameSite: 'Lax', path: '/', maxAge: 604800, secure: new URL(c.req.url).protocol === 'https:' });

// ---------- Login com Discord ----------
app.get('/login', c => {
  if (!c.env.DISCORD_CLIENT_ID) return falha(c, 'O login com Discord ainda não foi configurado.');
  const state = crypto.randomUUID();
  setCookie(c, 'st', state, { httpOnly: true, sameSite: 'Lax', maxAge: 600, path: '/', secure: new URL(c.req.url).protocol === 'https:' });
  return c.redirect('https://discord.com/oauth2/authorize?' + new URLSearchParams({ client_id: c.env.DISCORD_CLIENT_ID, response_type: 'code', redirect_uri: new URL('/auth/callback', c.req.url).href, scope: 'identify guilds.members.read', state }));
});
app.get('/auth/callback', async c => {
  const code = c.req.query('code'), st = c.req.query('state');
  if (!code || !st || st !== getCookie(c, 'st')) return falha(c, 'Falha na verificação do login. Tente entrar novamente.');
  const r = await fetch('https://discord.com/api/oauth2/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: c.env.DISCORD_CLIENT_ID, client_secret: c.env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: new URL('/auth/callback', c.req.url).href }) });
  if (!r.ok) return falha(c, 'O Discord recusou o login. Tente novamente.');
  const auth = { Authorization: 'Bearer ' + (await r.json()).access_token };
  const me = await (await fetch('https://discord.com/api/users/@me', { headers: auth })).json();
  const db = c.env.DB, nome = up(me.global_name || me.username), admin = isAdmin(c.env, me.id);
  const tem = await db.prepare("SELECT (SELECT COUNT(*) FROM perfis WHERE discord_id=?) AS p, (SELECT COUNT(*) FROM ministros WHERE discord_id=?) AS m, (SELECT COUNT(*) FROM perfis WHERE discord_id=? AND npc=0 AND (oab IS NULL OR oab NOT GLOB '[0-9]*/[0-9][0-9][0-9][0-9]')) AS i").bind(me.id, me.id, me.id).first();
  deleteCookie(c, 'st', { path: '/' });
  // O login é o mesmo para todos e entra sempre como jogador comum (mesmo para administradores).
  if (!tem.p && !tem.m) {
    if (admin) { await entrar(c, me.id, nome, { oab: 1 }); return c.redirect('/'); }
    // Primeiro acesso: só quem tem o cargo de OAB no servidor pode se cadastrar.
    // O cadastro em si (nome e OAB) é preenchido dentro do site, em /cadastro.
    const m = await fetch(`https://discord.com/api/users/@me/guilds/${c.env.DISCORD_GUILD_ID}/member`, { headers: auth });
    const mem = m.ok ? await m.json() : null;
    if (!mem || !(mem.roles || []).includes(c.env.DISCORD_OAB_ROLE_ID)) return falha(c, 'O cadastro está disponível apenas para quem possui o cargo de OAB no servidor.');
    await entrar(c, me.id, nome, { oab: 1 });
    return c.redirect('/cadastro');
  }
  await entrar(c, me.id, nome);
  return c.redirect(tem.i ? '/cadastro' : '/');
});
app.get('/sair', async c => {
  const u = c.get('u');
  if (u && u.ehAdmin) { try { await apagaTeste(c.env.DB, u.id); } catch { /* a limpeza automática cuida depois */ } }
  deleteCookie(c, 'sid', { path: '/' }); return c.redirect('/');
});

// ---------- Acesso institucional: login e senha, sem Discord (PGR, AGU, chefe do governo, advogados, autoridades) ----------
app.get('/acesso', c => {
  if (c.get('u')) return c.redirect('/');
  return pagina(c, 'Acesso institucional', 'Acesso institucional', html`<div class="cd"><h2>Entrar com login e senha</h2><p>Para autoridades e advogados que receberam da administração um login e uma senha (não é preciso ter Discord). Quem usa o Discord entra pelo botão “Entrar”.</p><form method="post" action="/acesso" style="max-width:420px"><div class="bx"><label>Login<input name="login" required maxlength="40" autocomplete="username" autocapitalize="none" spellcheck="false"></label><label>Senha<input name="senha" type="password" required maxlength="64" autocomplete="current-password"></label></div><button class="btn">Entrar</button></form></div>`);
});
app.post('/acesso', async c => {
  const db = c.env.DB, b = await c.req.parseBody(), login = loginNorm(b.login), senha = String(b.senha || '');
  const erro = m => volta(c, '/acesso', null, m || 'Login ou senha incorretos.');
  if (!c.env.SESSION_SECRET) return falha(c, 'O site ainda não foi configurado (SESSION_SECRET).');
  const x = login ? await db.prepare('SELECT i.*, p.discord_id, p.nome FROM institucionais i JOIN perfis p ON p.id=i.perfil_id WHERE i.login=?').bind(login).first() : null;
  // Mesmo tempo de resposta para login inexistente (não revela quais logins existem)
  if (!x || !x.ativo || !x.hash) { await hashSenha(senha, novoSalt()); return erro(); }
  const janela = new Date(Date.now() - 15 * 60e3).toISOString();
  const t = await db.prepare('SELECT * FROM inst_tentativas WHERE login=?').bind(login).first();
  if (t && t.n >= 6 && t.desde > janela) return erro('Muitas tentativas incorretas. Aguarde 15 minutos e tente de novo.');
  if (!iguais(await hashSenha(senha, x.salt), x.hash)) {
    await db.prepare('INSERT INTO inst_tentativas(login,n,desde) VALUES(?,1,?) ON CONFLICT(login) DO UPDATE SET n=CASE WHEN desde<? THEN 1 ELSE n+1 END, desde=CASE WHEN desde<? THEN excluded.desde ELSE desde END').bind(login, agora(), janela, janela).run();
    return erro();
  }
  await db.prepare('DELETE FROM inst_tentativas WHERE login=?').bind(login).run();
  await entrar(c, x.discord_id, x.nome, { inst: x.perfil_id, ver: x.ver });
  return c.redirect('/', 303);
});
// Somente para testes locais (DEV_LOGIN só existe no arquivo .dev.vars do seu computador)
app.get('/dev-login', async c => {
  if (c.env.DEV_LOGIN !== '1') return c.notFound();
  const id = c.req.query('id') || '1', nome = up(c.req.query('nome') || 'USUARIO TESTE');
  if (c.req.query('pend') === '1') { await entrar(c, id, nome, { oab: 1 }); return c.redirect('/cadastro'); }
  if (c.req.query('perfil') === '1' && !(await c.env.DB.prepare('SELECT 1 FROM perfis WHERE discord_id=?').bind(id).first())) await c.env.DB.prepare('INSERT INTO perfis(discord_id,nome,oab,npc) VALUES(?,?,?,0)').bind(id, nome, '1/2026').run();
  await entrar(c, id, nome); return c.redirect('/');
});

// ---------- Modo administrativo: acesso separado, só para administradores ----------
app.post('/modo-admin/entrar', async c => {
  const u = c.get('u'); if (!u || !u.ehAdmin) return c.text('Acesso negado.', 403);
  try { await apagaTeste(c.env.DB, u.id); } catch { /* a limpeza automática cuida depois */ }
  await entrar(c, u.id, u.nick, { oab: u.oab ? 1 : 0, adm: 1 });
  return c.redirect('/admin', 303);
});
app.post('/modo-admin/sair', async c => {
  const u = c.get('u'); if (!u) return c.redirect('/', 303);
  await entrar(c, u.id, u.nick, { oab: u.oab ? 1 : 0 });
  return c.redirect('/', 303);
});

// ---------- Cadastro interno (primeiro acesso) ----------
function dadosCadastro(c) {
  const u = c.get('u');
  if (!u) return { ir: c.redirect('/login') };
  if (u.admin) return { ir: c.redirect('/admin') };
  if (u.teste) return { ir: c.redirect('/') };
  if (u.perfis.some(x => !x.npc && oabOk(x.oab))) return { ir: c.redirect('/meus') };
  const inc = u.perfis.find(x => !x.npc && !oabOk(x.oab)) || null;
  if (!u.ehAdmin && !u.oab && !inc) return { ir: c.redirect('/login') };
  return { u, inc };
}
app.get('/cadastro', c => {
  const d = dadosCadastro(c); if (d.ir) return d.ir;
  return pagina(c, 'Cadastro', 'Cadastro de advogado', html`<div class="cd"><h2>Cadastro de advogado</h2><p>Para usar o PJe, conclua seu cadastro. Essas informações aparecem nos processos em que você atuar.</p><form method="post" action="/cadastro"><div class="bx"><label>Nome completo<input name="nome" required maxlength="80" autocomplete="off" style="text-transform:uppercase"></label><label>Número da OAB (número/ano)<input name="oab" required maxlength="13" placeholder="Ex.: 456/2026" pattern="\\s*\\d{1,8}\\s*/\\s*\\d{4}\\s*" title="Use o formato NÚMERO/ANO, por exemplo 456/2026" autocomplete="off"></label></div><button class="btn">Concluir cadastro</button></form></div>`);
});
app.post('/cadastro', async c => {
  const d = dadosCadastro(c); if (d.ir) return d.ir;
  const b = await c.req.parseBody(), db = c.env.DB;
  const nome = up(String(b.nome || '').replace(/\s+/g, ' '), 80), oab = oabNorm(b.oab);
  if (nome.length < 3) return falha(c, 'Informe seu nome completo.');
  if (!oab) return falha(c, 'Informe a OAB no formato NÚMERO/ANO, por exemplo 456/2026.');
  const dup = await db.prepare('SELECT 1 FROM perfis WHERE oab=? AND discord_id!=?').bind(oab, d.u.id).first();
  if (dup) return falha(c, `A ${oabTxt(oab)} já está cadastrada por outro usuário. Procure a administração se houver erro.`);
  if (d.inc) await db.prepare('UPDATE perfis SET nome=?,oab=? WHERE id=?').bind(nome, oab, d.inc.id).run();
  else await db.prepare('INSERT INTO perfis(discord_id,nome,oab,npc) VALUES(?,?,?,0)').bind(d.u.id, nome, oab).run();
  return volta(c, '/meus', 'Cadastro concluído. Bem-vindo(a), ' + nome + '.');
});

// ---------- Pesquisa, início e notificações ----------
// Nomes em letras simples (Min. Sabrina Odebrecht), com de/da/do/e em minúsculas
const nomeSimples = t => String(t || '').toLowerCase().replace(/(^|[\s.(\-/])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/ (De|Da|Do|Das|Dos|E)(?= )/g, x => x.toLowerCase());
// Lista de processos no estilo do STF: cabeçalho e linhas só com fios finos, texto simples, link só em verde, sem sublinhado
const tabelaProc = rows => html`<div class="sc"><table class="tp"><thead><tr><th>Processo</th><th>Assunto</th><th>Relator(a)</th><th>Autuação</th><th>Situação</th></tr></thead><tbody>${rows.map(p => html`<tr><td class="tp-n"><a href="/processo/${p.numero}">${PROC(p)}</a></td><td class="tp-a">${p.sigilo === 'publico' ? p.assunto : 'Conteúdo restrito'}</td><td data-l="Relator(a)">${nomeSimples(MIN(p.relator))}</td><td data-l="Autuação">${quandoRp(p.autuado_em)}</td><td class="tp-s">${sigiloTag(p.sigilo)}${etiquetas(p)}${tag(p.situacao.toUpperCase(), 'b')}</td></tr>`)}</tbody></table></div>`;
async function pesquisa(c) {
  const tipo = c.req.query('tipo') || 'classe_numero', classe = c.req.query('classe') || '', q = txt(c.req.query('q'), 100);
  const w = [], b = [];
  if (tipo === 'parte' && q) { w.push('EXISTS(SELECT 1 FROM partes x WHERE x.processo_id=p.id AND x.nome LIKE ?)'); b.push('%' + q + '%'); }
  else if (tipo === 'advogado' && q) { w.push('EXISTS(SELECT 1 FROM perfis x WHERE x.id=p.perfil_id AND x.nome LIKE ?)'); b.push('%' + q + '%'); }
  else if (tipo === 'classe_numero' || tipo === 'numero_unico') {
    if (q) { const n = parseInt(q, 10); if (!Number.isFinite(n)) return falha(c, 'Digite apenas o número do processo.'); w.push('p.numero=?'); b.push(n); }
    if (tipo === 'classe_numero' && classeInfo(classe)) { w.push('p.classe=?'); b.push(classe); }
  }
  const rows = (await c.env.DB.prepare(`SELECT p.*,m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.numero DESC LIMIT ${w.length ? 50 : 15}`).bind(...b).all()).results;
  const opt = (v, t, s) => html`<option value="${v}" ${s === v ? 'selected' : ''}>${t}</option>`;
  return pagina(c, 'Consulta processual', 'Consulta processual', html`<div class="cd"><form class="pq" method="get" action="/pesquisa" style="display:flex;flex-wrap:wrap;border:1px solid var(--borda);border-radius:6px;overflow:hidden;background:var(--sup)"><select id="tipo" name="tipo" aria-label="Tipo de pesquisa" style="margin:0;border:0;border-right:1px solid var(--linha);border-radius:0;width:auto;min-width:220px">${opt('classe_numero', 'Por Classe e Número', tipo)}${opt('numero_unico', 'Por Número Único', tipo)}${opt('parte', 'Por Parte', tipo)}${opt('advogado', 'Por Advogado', tipo)}</select>${comboClasse({ valor: classe, outro: false, obrigatorio: false, id: 'cls', placeholder: 'Classe', estilo: 'min-width:300px;margin:0;border:0;border-right:1px solid var(--linha);border-radius:0;align-self:stretch' })}<input id="q" name="q" value="${q}" aria-label="Pesquisa" style="margin:0;border:0;border-radius:0;flex:1 1 240px;min-width:0"><button class="btn" style="border-radius:0">Pesquisar</button></form></div><div class="cd"><h2>${w.length ? 'Resultado da pesquisa' : 'Processos recentes'}</h2>${rows.length ? tabelaProc(rows) : html`<p class="vazio">Nenhum processo encontrado.</p>`}</div>`);
}
app.get('/pesquisa', pesquisa);

const tile = (ic, n, rot, href, alerta) => html`<a class="sx ${alerta ? 'al' : ''}" href="${href}">${ico(ic)}<span><b>${n}</b><small>${rot}</small></span></a>`;
const itemMov = (a, nv) => html`<div class="nf ${nv ? 'nv' : ''}"><span class="nd" aria-hidden="true"></span><div class="nx"><a href="/processo/${a.numero}"><b>${PROC(a)}</b></a> <span class="ev">${a.titulo}</span>${a.descricao ? html`<div>${a.descricao}</div>` : ''}<small class="fn">${fmt(a.quando)} · ${String(a.responsavel).split('|')[0]}${nv ? ' · nova' : ''}</small></div></div>`;
async function inicio(c) {
  const u = c.get('u'), db = c.env.DB, adv = u.perfis.length > 0, min = !!u.ministro;
  const rows = await meusProcessos(db, u), andamento = rows.filter(p => p.situacao === 'Em andamento');
  const lim = await limiteLeitura(db, u), movs = await movimentos(db, u, 6);
  let pend = 0; try { pend = await votosPendentes(db, u); } catch { pend = 0; }
  const pres = !!(u.ministro && u.ministro.presidente); let aptos = 0; if (pres) { try { aptos = await quantosAptos(db); } catch { aptos = 0; } }
  const pn = (u.nome.split(' ')[0] || '').toLowerCase().replace(/^./, x => x.toUpperCase());
  const atalhos = html`<div class="acoes">${adv ? html`<a class="btn" href="/protocolar">${ico('nova')} Nova ação</a>` : ''}<a class="bs" href="/pesquisa">${ico('busca')} Pesquisar processo</a></div>`;
  return pagina(c, 'Início', 'Início', html`<div class="stats">${tile('pasta', rows.length, min && !adv ? 'Processos no gabinete' : 'Meus processos', '/meus')}${tile('relogio', andamento.length, 'Em andamento', '/meus')}${min ? tile('raio', andamento.filter(p => p.liminar).length, 'Pedidos de liminar em andamento', '/meus?f=liminar', true) : ''}${min ? tile('sessao', pend, 'Votos pendentes em sessão virtual', '/sessoes', pend > 0) : ''}${pres ? tile('pasta', aptos, 'Liberados pelos relatores, aguardando pauta', '/sessoes', aptos > 0) : ''}${tile('sino', u.naoLidas, 'Notificações não lidas', '/notificacoes', u.naoLidas > 0)}</div>
${!adv && !min ? html`<div class="cd"><h2>Cadastro de advogado</h2><p>Você ainda não tem cadastro de advogado. Para protocolar ações como jogador, <a href="/cadastro">faça seu cadastro</a>.</p></div>` : ''}
<div class="dg"><div class="cd"><h2>${ico('pasta')} Processos recentes</h2>${rows.length ? tabelaProc(rows.slice(0, 8)) : html`<p class="vazio">Você ainda não tem processos.</p>`}${rows.length > 8 ? html`<p style="margin:12px 0 0"><a href="/meus">Ver todos os ${rows.length} processos</a></p>` : ''}</div>
<div><div class="cd"><h2>Atalhos</h2>${atalhos}</div><div class="cd"><h2>${ico('sino')} Últimas movimentações</h2>${movs.length ? html`${movs.map(a => itemMov(a, a.quando > lim))}<p style="margin:12px 0 0"><a href="/notificacoes">Ver todas as notificações</a></p>` : html`<p class="vazio">Nenhuma movimentação recente nos seus processos.</p>`}</div></div></div>`, 200, { h1: 'Olá, ' + pn, sub: papel(u) });
}
app.get('/', async c => {
  const u = c.get('u');
  if (u && u.admin) return c.redirect('/admin');
  if (u && u.pendente) return c.redirect('/cadastro');
  return u ? inicio(c) : pesquisa(c);
});
app.get('/notificacoes', async c => {
  const u = c.get('u'), db = c.env.DB;
  if (!u) return c.redirect('/login');
  if (u.admin) return c.redirect('/admin');
  if (u.pendente) return c.redirect('/cadastro');
  const lim = await limiteLeitura(db, u), movs = await movimentos(db, u, 60);
  await db.prepare('INSERT INTO notif(discord_id,ate) VALUES(?,?) ON CONFLICT(discord_id) DO UPDATE SET ate=excluded.ate').bind(u.id, agora()).run();
  u.naoLidas = 0;
  const cardBot = await cardDm(c);
  return pagina(c, 'Notificações', 'Notificações', html`${cardBot}<div class="cd">${movs.length ? movs.map(a => itemMov(a, a.quando > lim)) : html`<p class="vazio">Nenhuma movimentação nos últimos 30 dias nos seus processos.</p>`}</div>`, 200, { sub: 'Movimentações dos seus processos nos últimos 30 dias. As novas aparecem destacadas.' });
});

// ---------- Processo ----------
app.get('/processo/:n', async c => {
  const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10);
  const p = await db.prepare('SELECT p.*,m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.numero=?').bind(n).first();
  if (!p) return pagina(c, 'Processo não encontrado', 'Processo', html`<div class="cd">Processo não encontrado.</div>`, 404);
  const ver = podeVer(u, p), titulo = PROC(p);
  const cc = await abertoDe(db, p.id);
  let lib0 = null;
  const topo = (extra = '') => html`<div class="ph"><div style="font-size:12px">${nomeClasse(p.classe).toUpperCase()} – Autuado em ${quandoRp(p.autuado_em)}</div><h1 style="margin:2px 0 8px;font-size:26px">${titulo}</h1>${sigiloTag(p.sigilo)}${etiquetas(p)}${tag(p.situacao.toUpperCase(), 'b')}${tagConcluso(cc)}${lib0 ? tag(lib0.tipo === 'referendo' ? 'REFERENDO DE CAUTELAR' : 'LIBERADO PARA JULGAMENTO', 'g') : ''}<div style="margin-top:8px">Relator(a): ${p.relator ? MIN(p.relator) : html`<i>a distribuir</i>`}</div>${extra}</div>`;
  const OPC = { h1: '', crumb: titulo };
  if (!ver) return pagina(c, titulo, 'Processo', html`${topo()}<div class="cd"><h2>Processo em ${p.sigilo === 'absoluto' ? 'sigilo absoluto' : 'segredo de justiça'}</h2><p>O conteúdo é restrito às partes, aos advogados habilitados, à relatoria, à presidência e à administração.</p></div>`, 200, OPC);
  const partes = (await db.prepare('SELECT * FROM partes WHERE processo_id=? ORDER BY id').bind(p.id).all()).results;
  const adv = p.perfil_id ? await perfilCom(db, p.perfil_id) : null;
  const habs = (await db.prepare('SELECT x.*, i.funcao FROM habilitacoes h JOIN perfis x ON x.id=h.perfil_id LEFT JOIN institucionais i ON i.perfil_id=x.id WHERE h.processo_id=? ORDER BY h.id').bind(p.id).all()).results;
  const lista = polo => partes.filter(x => x.polo === polo).map(x => x.nome).join(' / ') || '–';
  const ands = (await db.prepare('SELECT * FROM andamentos WHERE processo_id=? ORDER BY seq DESC').bind(p.id).all()).results;
  await garanteArquivos(db);
  const anx = (await db.prepare("SELECT x.* FROM anexos x WHERE x.andamento_id IN (SELECT id FROM andamentos WHERE processo_id=?) ORDER BY x.id").bind(p.id).all()).results;
  const docs = await processosComDoc(db, p.id);
  const rot = rotulosDe(p.classe);
  // Advogados (o PGR não é advogado). Cada nome fica num bloco sem quebra: se faltar espaço, a linha quebra entre as pessoas, nunca no meio do nome.
  const advNomes = [adv, ...habs].filter(x => x && !ehPGR(x.funcao)).map(x => x.funcao ? x.funcao.toUpperCase() + ' – ' + x.nome : x.nome + (x.oab ? ' (' + oabTxt(x.oab) + ')' : ''));
  const advHtml = advNomes.length ? advNomes.map((t, i) => html`<span class="nw">${t}</span>${i < advNomes.length - 1 ? ' / ' : ''}`) : '–';
  const partesHtml = html`<div class="gr pt" style="margin-top:12px;font-size:13px">${rot.a ? html`<div><small>${rot.a.toUpperCase()}</small><br><b>${lista('autor')}</b></div>` : ''}${rot.p ? html`<div><small>${rot.p.toUpperCase()}</small><br><b>${lista('requerido')}</b></div>` : ''}<div><small>ADV.(A/S)</small><br><b>${advHtml}</b></div></div>`;
  const eAdm = !!(u && u.admin), vazio = raw('<td></td>');
  const pubMap = eAdm ? await pubDoProcesso(db, p.id) : new Map();
  const linhas = ands.map((a, i) => {
    const ax = anx.filter(x => x.andamento_id === a.id);
    // Movimentação de ministro com arquivo (feita fora do editor do site, ex.: acórdão em PDF): aparece como o despacho, com botão que leva o nome da movimentação, e não como "Ver anexo(s)" de parte
    const comoDoc = ax.length > 0 && !docs.has(a.id) && /\|(Ministro|Ministra|Relator|Relatora|Presidente do STF)$/.test(a.responsavel || '');
    const botoes = comoDoc ? html`<div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">${ax.map((x, j) => html`<a class="bs bdoc" href="${/^arquivo:\d+$/.test(x.url) ? '/arquivo/' + x.url.slice(8) : x.url}" target="_blank" rel="noopener${/^arquivo:/.test(x.url) ? '' : ' noreferrer'}"${/^arquivo:/.test(x.url) ? raw(' data-arq') : ''}>${ico('arq')}<span>${nomeDoc(a.titulo)}${j ? ' (anexo ' + (j + 1) + ')' : ''}</span></a>`)}</div>` : '';
    return html`<tr class="${i % 2 ? 'z' : ''}"><td class="sq">${a.seq}</td><td>${quandoRp(a.quando)}</td><td><span class="ev ${/^CONCLUSO/.test(a.titulo) ? 'ev-c' : ''}">${a.titulo}</span><br>${a.descricao || ''}${docs.has(a.id) ? html`<div style="margin-top:6px"><a class="bs bdoc" href="/processo/${p.numero}/documento/${a.seq}">${ico('arq')}<span>${nomeDoc(a.titulo)}</span></a></div>` : a.conteudo ? html`<details class="mm"><summary>Ver conteúdo</summary><div class="ct">${raw(limpa(a.conteudo))}</div></details>` : ''}${comoDoc ? botoes : ax.length ? html`<div class="vanx-w"><button type="button" class="vanx" data-sub="${a.id}" aria-expanded="false">Ver anexo(s)</button></div>` : ''}</td><td>${respHtml(a.responsavel, p.relator)}</td>${eAdm ? html`<td class="ac"><div class="ais"><button type="button" class="ai" data-alterna="#ed-d-${a.id}" aria-expanded="false" title="Alterar data (RP)" aria-label="Alterar data (RP) da movimentação ${a.seq}">${ico('calendario')}</button><button type="button" class="ai" data-alterna="#ed-n-${a.id}" aria-expanded="false" title="Corrigir nome" aria-label="Corrigir nome da movimentação ${a.seq}">${ico('lapis')}</button>${celulaDiscord(a, pubMap.get(a.id), p)}<form class="ai-f" method="post" action="/processo/${p.numero}/andamento/${a.id}/excluir" data-confirma="Excluir a movimentação ${a.seq} (${a.titulo})? Os arquivos dela também serão apagados e as movimentações seguintes serão renumeradas."><button class="ai ai-x" title="Excluir movimentação" aria-label="Excluir a movimentação ${a.seq}">${ico('lixeira')}</button></form></div></td>` : ''}</tr>${eAdm ? html`<tr class="ed" id="ed-d-${a.id}" hidden><td></td><td colspan="4"><form class="il" method="post" action="/processo/${p.numero}/andamento/${a.id}/data"><b>Alterar data (RP)</b><input name="data_rp" placeholder="dd/mm/aaaa" maxlength="10" required aria-label="Nova data de RP da movimentação ${a.seq}" style="width:110px"><input name="hora_rp" placeholder="hh:mm" maxlength="5" aria-label="Hora" style="width:70px"><button class="bs">Salvar</button></form></td></tr><tr class="ed" id="ed-n-${a.id}" hidden><td></td><td colspan="4"><form class="il" method="post" action="/processo/${p.numero}/andamento/${a.id}/nome"><b>Corrigir nome</b><input name="titulo" value="${a.titulo}" maxlength="120" required aria-label="Novo nome da movimentação ${a.seq}" style="flex:1;min-width:220px;max-width:560px"><button class="bs">Salvar</button></form></td></tr>` : ''}${(comoDoc ? [] : ax).map((x, j) => html`<tr class="sub" data-m="${a.id}" hidden><td class="sq">${a.seq}.${j + 1}</td>${vazio}<td>${/^arquivo:\d+$/.test(x.url) ? html`Arquivo: <a href="/arquivo/${x.url.slice(8)}" target="_blank" rel="noopener" data-arq>${x.titulo}</a>` : html`Link: <a href="${x.url}" target="_blank" rel="noopener noreferrer">${x.titulo}</a>`}</td>${vazio}${eAdm ? vazio : ''}</tr>`)}`;
  });
  // Ferramentas por perfil
  const eRel = u && u.ministro && (u.ministro.id === p.relator_id);
  const ePart = u && (u.perfis.some(x => x.id === p.perfil_id) || u.hab.has(p.numero));
  const links = ANEXOS_UI;
  // Administração: pode lançar movimentação em nome de uma autoridade ou advogado cadastrado (PGR, AGU…)
  const atores = u && u.admin ? (await db.prepare('SELECT x.id, x.nome, x.oab, i.funcao FROM perfis x LEFT JOIN institucionais i ON i.perfil_id=x.id WHERE i.perfil_id IS NOT NULL OR x.npc=1 ORDER BY i.funcao IS NULL, i.funcao, x.nome').all()).results : [];
  const sig = podeSigilo(u, p) ? html`<div class="cd"><h2>Nível de sigilo</h2><form class="il" method="post" action="/processo/${p.numero}/sigilo"><select name="nivel" aria-label="Nível de sigilo"><option value="publico" ${p.sigilo === 'publico' ? 'selected' : ''}>Público</option><option value="segredo" ${p.sigilo === 'segredo' ? 'selected' : ''}>Segredo de justiça</option><option value="absoluto" ${p.sigilo === 'absoluto' ? 'selected' : ''}>Sigilo absoluto</option></select><button class="bs">Alterar</button></form></div>` : '';
  const movForm = (u && (u.admin || eRel || ePart)) ? html`<div class="cd mv"><div class="mvh"><h2>${u.admin ? 'Lançar movimentação' : eRel ? 'Lançar movimentação' : 'Peticionar'}</h2>${u.admin || eRel ? html`<div class="mva"><a class="bs" href="/processo/${p.numero}/despacho" title="Redigir despacho no editor formatado (padrão STF)">${ico('arq')} Despacho</a><a class="bs" href="/processo/${p.numero}/comunicacao/oficio" title="Expedir ofício eletrônico">${ico('email')} Ofício</a><a class="bs" href="/processo/${p.numero}/comunicacao/mandado" title="Expedir mandado de intimação">${ico('martelo')} Mandado</a>${u.admin && p.relator_id ? html`<button type="button" class="bs" data-alterna="#mv-conc" aria-expanded="false">${ico('pastaenvio')} Conclusos${cc ? ' ✓' : ''}</button>` : ''}</div>` : ''}</div>${u.admin && p.relator_id ? html`<div id="mv-conc" class="mvbox" hidden>${caixaSecretaria(p, cc)}</div>` : ''}<form method="post" action="/processo/${p.numero}/movimentar">${u.admin ? html`<div class="mvsum"><span class="mvi">${ico('usuario')} Como <b data-mv-como>SISTEMA PJe</b></span><span class="mvi">${ico('calendario')} Quando <b data-mv-quando>agora</b></span><button type="button" class="bs" data-alterna="#mv-quem" data-rotulo="Alterar|Recolher" aria-expanded="false"><span class="rt">Alterar</span></button></div><div id="mv-quem" class="mvbox" hidden><div class="mvg"><label>Atuar como (autoridade ou advogado cadastrado)<select name="ator"><option value="">– SISTEMA PJe, ou informar nome abaixo –</option>${atores.map(x => html`<option value="${x.id}">${rotPerfil(x)}</option>`)}</select></label><label>Ou outro nome (vazio = SISTEMA PJe)<input name="responsavel"></label><label>Função de quem atua (ex.: Procurador-Geral da República)<input name="funcao" list="funcoes"></label><span></span><label>Data de RP do ato (retroativa; vazio = agora)<input name="data_rp" placeholder="dd/mm/aaaa" maxlength="10" inputmode="numeric"></label><label>Hora do ato (opcional)<input name="hora_rp" placeholder="hh:mm" maxlength="5" inputmode="numeric"></label></div><datalist id="funcoes">${FUNCOES.map(x => html`<option value="${x}"></option>`)}</datalist></div>` : ''}<div class="${u.admin ? 'mvg mvt' : 'bx'}">${eRel && !u.admin ? html`<label>Tipo<select name="titulo_sel">${TITULOS_MIN.map(x => html`<option>${x}</option>`)}</select></label>` : ''}<label>${eRel && !u.admin ? 'Título (se “Outro”)' : 'Título da movimentação'}<input name="titulo_livre"></label>${u.admin ? html`<label>Descrição curta<input name="descricao"></label>` : ''}</div>${u.admin ? html`<div class="mvc"><button type="button" class="bs" data-alterna="#mv-cont" data-rotulo="Adicionar conteúdo (texto longo)|Recolher conteúdo" aria-expanded="false">${ico('mais')} <span class="rt">Adicionar conteúdo (texto longo)</span></button><span class="nt" style="margin:0">Texto escrito direto aqui, sem anexar arquivo.</span></div><div id="mv-cont" hidden>${rte('conteudo', 'Conteúdo')}</div>` : rte('conteudo', 'Conteúdo')}<div id="links"></div><hr class="mvhr"><div class="mvr"><span class="mvx"><button type="button" class="lkb" data-addfile="#links">${ico('clipe')} Arquivo</button><button type="button" class="lkb" data-addlink="#links">${ico('elo')} Link</button></span><button class="btn">Lançar movimentação</button></div></form></div>` : '';
  const adm = u && u.admin ? await painelAdminProcesso(db, p, partes) : '';
  const exclProc = u && u.admin ? html`<details class="cd mm"><summary>Excluir o processo inteiro (administração)</summary><form method="post" action="/processo/${p.numero}/excluir-processo" style="margin-top:12px" data-confirma="Excluir DEFINITIVAMENTE ${p.classe} ${NUM(p.numero)}, com todas as movimentações, anexos, pauta, votos e o post do Discord? Não dá para desfazer."><p class="nt"><b>Não dá para desfazer.</b> Apaga o processo, as partes, todas as movimentações, os documentos e anexos, as habilitações, a pauta e os votos dele, e <b>apaga também o post do processo no fórum do Discord</b>. Fica só o registro no log de auditoria.</p><label>Para confirmar, digite <b>EXCLUIR</b><input name="confirma" autocomplete="off" required placeholder="EXCLUIR"></label> <button class="bl">Excluir ${p.classe} ${NUM(p.numero)} para sempre</button></form></details>` : '';
  let sv = '', pp = '';
  try { const r = await painelPauta(db, u, p); lib0 = r.lib; pp = r.html; } catch { pp = ''; }
  try { const pa = await pautaDoProcesso(db, p.id); if (pa.length) sv = html`<div class="cd"><h2>Sessões virtuais</h2>${pa.map(x => html`<p style="margin:0 0 6px"><a href="/sessoes/${x.sid}/item/${x.id}">Sessão Virtual ${x.numero}/${x.ano}</a> – ${x.status === 'julgado' ? 'julgado' : x.status === 'em_julgamento' ? (x.sstatus === 'aberta' ? 'em votação' : x.sstatus === 'agendada' ? 'em pauta' : 'encerrada') : x.status}</p>`)}</div>`; } catch { sv = ''; }
  return pagina(c, titulo, 'Processo', html`${topo(partesHtml)}${pendentePrev(p, u)}<div class="cd"><div class="cdh"><h2>Andamentos</h2>${menuExportar(p)}</div><div class="sc"><table><tr><th>Seq.</th><th>Data/hora</th><th>Movimentação</th><th>Responsável</th>${eAdm ? raw('<th>Ações</th>') : ''}</tr>${linhas}</table></div></div>${pp}${sv}${movForm}${sig}${adm}${exclProc}`, 200, OPC);
});
async function painelAdminProcesso(db, p, partes) {
  const mins = (await db.prepare("SELECT * FROM ministros WHERE status!='vago' ORDER BY nome").all()).results;
  const ls = polo => partes.filter(x => x.polo === polo).map(x => x.nome).join('\n');
  const rot = rotulosDe(p.classe);
  const habs = (await db.prepare('SELECT h.id AS hid, x.nome, x.oab, i.funcao FROM habilitacoes h JOIN perfis x ON x.id=h.perfil_id LEFT JOIN institucionais i ON i.perfil_id=x.id WHERE h.processo_id=? ORDER BY h.id').bind(p.id).all()).results;
  const cand = (await db.prepare('SELECT x.id, x.nome, x.oab, i.funcao FROM perfis x LEFT JOIN institucionais i ON i.perfil_id=x.id WHERE x.id!=COALESCE(?,0) AND x.id NOT IN (SELECT perfil_id FROM habilitacoes WHERE processo_id=?) ORDER BY i.funcao IS NULL, i.funcao, x.nome').bind(p.perfil_id, p.id).all()).results;
  return html`<details class="cd mm"><summary>Retificar dados (administração)</summary><form method="post" action="/processo/${p.numero}/retificar" data-polos="${POLOS_JSON}" style="margin-top:12px"><div class="bx"><label>Classe${comboClasse({ valor: p.classe })}</label><label>Assunto<input name="assunto" value="${p.assunto}"></label><label>Localização (origem, depois do número)<select name="localizacao">${opcoesLoc(p.localizacao)}</select></label><div data-polo-a><label><span data-lab-a>${rot.a || 'Requerente'}</span> – um por linha<textarea name="autores" rows="2">${ls('autor')}</textarea></label></div><div data-polo-p><label><span data-lab-p>${rot.p || 'Requerido'}</span> – um por linha<textarea name="requeridos" rows="2">${ls('requerido')}</textarea></label></div><label>Etiquetas (separadas por vírgula, ex.: RÉU PRESO)<input name="etiquetas" value="${p.etiquetas}"></label><label>Data da autuação no RP (retroativa; vazio = não muda)<input name="data_rp" placeholder="dd/mm/aaaa" maxlength="10"></label><label>Situação<select name="situacao">${SITUACOES.map(x => html`<option ${x === p.situacao ? 'selected' : ''}>${x}</option>`)}</select></label><label>Pedido de liminar<select name="liminar"><option value="0">Não</option><option value="1" ${p.liminar ? 'selected' : ''}>Sim</option></select></label></div>${rte('sintese', 'Síntese dos fatos', p.sintese)}${rte('pedido', 'Pedido', p.pedido)}<button class="btn">Salvar retificação</button></form></details><details class="cd mm"><summary>Redistribuir (administração)</summary><form class="il" method="post" action="/processo/${p.numero}/redistribuir" style="margin-top:12px"><select name="ministro" aria-label="Novo relator">${mins.map(m => html`<option value="${m.id}">${MIN(m.nome)}</option>`)}</select><input name="justificativa" placeholder="Justificativa" aria-label="Justificativa" required style="min-width:280px"><button class="bs">Redistribuir</button></form></details><details class="cd mm"><summary>Habilitar autoridade ou advogado (administração)</summary><p class="nt" style="margin-top:12px">Quem for habilitado passa a ver o processo, recebe as notificações e pode peticionar nele (por exemplo, o PGR para emitir parecer e a AGU para defender a norma impugnada).</p>${habs.length ? html`<div style="margin:0 0 12px">${habs.map(h => html`<form class="il" method="post" action="/processo/${p.numero}/habilitacao/${h.hid}/remover"><span>${rotPerfil(h)}</span><button class="bl">Remover habilitação</button></form>`)}</div>` : ''}${cand.length ? html`<form class="il" method="post" action="/processo/${p.numero}/habilitar"><select name="perfil_id" aria-label="Quem habilitar">${cand.map(x => html`<option value="${x.id}">${rotPerfil(x)}</option>`)}</select><button class="bs">Habilitar</button></form>` : html`<p class="vazio">Não há mais perfis a habilitar.</p>`}</details>`;
}
app.post('/processo/:n/sigilo', async c => {
  const u = c.get('u'), db = c.env.DB, n = parseInt(c.req.param('n'), 10);
  const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first();
  if (!p || !podeSigilo(u, p)) return c.text('Acesso negado.', 403);
  const nivel = (await c.req.parseBody()).nivel; if (!['publico', 'segredo', 'absoluto'].includes(nivel)) return c.text('Nível inválido.', 400);
  const nome = { publico: 'PÚBLICO', segredo: 'SEGREDO DE JUSTIÇA', absoluto: 'SIGILO ABSOLUTO' }[nivel];
  await db.batch([db.prepare('UPDATE processos SET sigilo=? WHERE id=?').bind(nivel, p.id), mov(db, p.id, 'NÍVEL DE SIGILO ALTERADO', 'Novo nível: ' + nome + '.', 'SISTEMA PJe')]);
  if (u.admin) await log(c, 'sigilo', `${p.classe} ${NUM(p.numero)}: ${nome}`);
  await logTeste(c, 'sigilo', `${p.classe} ${NUM(p.numero)}: ${nome}`);
  return volta(c, '/processo/' + n, 'Nível de sigilo alterado.');
});
app.post('/processo/:n/movimentar', async c => {
  const u = c.get('u'), db = c.env.DB, n = parseInt(c.req.param('n'), 10), b = await c.req.parseBody({ all: true });
  const p = await db.prepare('SELECT p.*,m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.numero=?').bind(n).first();
  if (!p || !u) return c.text('Acesso negado.', 403);
  const eRel = u.ministro && u.ministro.id === p.relator_id, livre = up(b.titulo_livre);
  const perfil = u.perfis.find(x => x.id === p.perfil_id) || u.perfis.find(x => x.id === u.hab.get(p.numero));
  let titulo, resp, desc = null;
  if (u.admin) {
    titulo = livre; desc = txt(b.descricao, 300);
    const aut = b.ator ? await perfilCom(db, parseInt(b.ator, 10)) : null;
    const nomeAtor = up(b.responsavel), funcao = txt(b.funcao, 60);
    if (b.ator && !aut) return falha(c, 'Autoridade ou advogado não encontrado.');
    if (!aut && nomeAtor && !funcao) return falha(c, 'Informe a função de quem atua (ex.: Procurador-Geral da República, Advogado, Ministro).');
    resp = aut ? RESP(aut.nome, aut.funcao || 'Advogado') : nomeAtor ? RESP(nomeAtor, funcao) : 'SISTEMA PJe';
  }
  else if (eRel) { const sel = txt(b.titulo_sel, 80); titulo = sel === 'OUTRO' ? livre : sel; resp = RESP(MIN(u.ministro.nome), funcaoMin(u.ministro, p.relator_id)); }
  else if (perfil) { titulo = livre || 'PETIÇÃO'; resp = RESP(perfil.nome, perfil.funcao || 'Advogado'); }
  else return c.text('Acesso negado.', 403);
  let quando = null;
  if (u.admin) { try { quando = retroDe(b.data_rp, b.hora_rp); } catch (e) { return falha(c, e.message); } }
  if (!titulo) return falha(c, 'Informe o título da movimentação.');
  if (/^CONCLUSO/.test(titulo)) return falha(c, 'Os conclusos não são movimentação comum: a Secretaria Judiciária (administração) usa a opção “Fazer conclusos”.');
  const anx = await anexosDe(c, b);
  const r = { id: (await mov(db, p.id, titulo, desc, resp, limpa(b.conteudo || ''), quando).run()).meta.last_row_id };
  if (eRel || atoDoRelator(titulo)) await baixaStmt(db, p.id, 'relator').run();   // o(a) relator(a) agiu: saem dos conclusos
  const ax = salvaAnexos(db, r.id, anx); if (ax.length) await db.batch(ax);
  await logTeste(c, 'movimentou', `${p.classe} ${NUM(p.numero)}: ${titulo}`);
  if (u.admin) await log(c, 'movimentou', `${p.classe} ${NUM(p.numero)}: ${titulo} (como ${resp.replace('|', ', ')})${quando ? ' — data retroativa de RP: ' + fmtRpHora(quando) : ''}`);
  return volta(c, '/processo/' + n, 'Movimentação lançada.');
});

// ---------- Upload e visualização de arquivos ----------
const podeAnexar = u => u && (u.admin || u.ministro || u.perfis.length);
const nPartes = tam => Math.ceil(Math.ceil(tam / 3) * 4 / PARTE);
app.post('/upload/iniciar', async c => {
  const u = c.get('u'); if (!podeAnexar(u)) return c.json({ erro: 'Acesso negado.' }, 403);
  const db = c.env.DB; await garanteArquivos(db);
  const b = await c.req.json().catch(() => ({}));
  const nome = txt(b.nome, 120).replace(/[\\/:*?"<>]/g, '_'), tam = Math.floor(Number(b.tamanho));
  if (!nome || !(tam > 0)) return c.json({ erro: 'Arquivo inválido.' }, 400);
  if (tam > MAX_ARQ) return c.json({ erro: 'O arquivo excede o limite de 10 MB.' }, 413);
  if (BLOQ.test(nome)) return c.json({ erro: 'Este tipo de arquivo não é permitido.' }, 400);
  // limpa envios abandonados (não anexados a nenhum andamento nem a nenhum voto, com mais de 1 dia)
  await garanteSessoes(db);
  const corte = new Date(Date.now() - 864e5).toISOString(), sem = "criado<? AND NOT EXISTS(SELECT 1 FROM anexos WHERE url='arquivo:'||arquivos.id) AND NOT EXISTS(SELECT 1 FROM autos_acautelados WHERE url='arquivo:'||arquivos.id) AND NOT EXISTS(SELECT 1 FROM voto_anexos WHERE arquivo_id=arquivos.id)";
  await db.batch([db.prepare(`DELETE FROM arquivo_partes WHERE arquivo_id IN (SELECT id FROM arquivos WHERE ${sem})`).bind(corte), db.prepare(`DELETE FROM arquivos WHERE ${sem}`).bind(corte)]);
  const r = await db.prepare('INSERT INTO arquivos(nome,mime,tamanho,dono,criado) VALUES(?,?,?,?,?)').bind(nome, mimeDe(nome), tam, u.id, agora()).run();
  return c.json({ id: r.meta.last_row_id, parte: PARTE });
});
app.post('/upload/:id/fim', async c => {
  const u = c.get('u'); if (!podeAnexar(u)) return c.json({ erro: 'Acesso negado.' }, 403);
  const db = c.env.DB, id = parseInt(c.req.param('id'), 10);
  const f = await db.prepare('SELECT * FROM arquivos WHERE id=? AND dono=? AND completo=0').bind(id, u.id).first();
  if (!f) return c.json({ erro: 'Envio não encontrado.' }, 404);
  const st = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(dados)),0) AS t FROM arquivo_partes WHERE arquivo_id=?').bind(id).first();
  if (st.t !== Math.ceil(f.tamanho / 3) * 4 || st.n !== nPartes(f.tamanho)) return c.json({ erro: 'O envio ficou incompleto. Tente novamente.' }, 400);
  await db.prepare('UPDATE arquivos SET completo=1 WHERE id=?').bind(id).run();
  return c.json({ ok: true });
});
app.post('/upload/:id/:n', async c => {
  const u = c.get('u'); if (!podeAnexar(u)) return c.json({ erro: 'Acesso negado.' }, 403);
  const db = c.env.DB, id = parseInt(c.req.param('id'), 10), n = parseInt(c.req.param('n'), 10);
  const f = await db.prepare('SELECT * FROM arquivos WHERE id=? AND dono=? AND completo=0').bind(id, u.id).first();
  if (!f) return c.json({ erro: 'Envio não encontrado.' }, 404);
  const dados = await c.req.text();
  if (!(n >= 0 && n < nPartes(f.tamanho)) || !dados || dados.length > PARTE || !/^[A-Za-z0-9+/=]{4,}$/.test(dados.slice(0, 64))) return c.json({ erro: 'Parte inválida.' }, 400);
  await db.prepare('INSERT OR REPLACE INTO arquivo_partes(arquivo_id,n,dados) VALUES(?,?,?)').bind(id, n, dados).run();
  return c.json({ ok: true });
});
// Arquivo + processo ao qual pertence (para conferir sigilo). O arquivo pode estar numa movimentação
// ou ser o voto formatado de um ministro numa sessão virtual (de_voto = 1).
async function arquivoDoProcesso(c, id) {
  const db = c.env.DB; await garanteArquivos(db);
  const r = await db.prepare("SELECT f.nome AS arq_nome, f.mime, f.tamanho, a.titulo AS anexo_titulo, 0 AS de_voto, p.* FROM arquivos f JOIN anexos a ON a.url='arquivo:'||f.id JOIN andamentos d ON d.id=a.andamento_id JOIN processos p ON p.id=d.processo_id WHERE f.id=? AND f.completo=1").bind(id).first();
  if (r) return r;
  const au = await db.prepare("SELECT f.nome AS arq_nome, f.mime, f.tamanho, a.titulo AS anexo_titulo, 0 AS de_voto, a.ministro_id AS auto_min, p.* FROM arquivos f JOIN autos_acautelados a ON a.url='arquivo:'||f.id JOIN processos p ON p.id=a.processo_id WHERE f.id=? AND f.completo=1").bind(id).first();
  if (au) return au;
  await garanteSessoes(db);
  return db.prepare("SELECT f.nome AS arq_nome, f.mime, f.tamanho, a.titulo AS anexo_titulo, 1 AS de_voto, p.* FROM arquivos f JOIN voto_anexos a ON a.arquivo_id=f.id JOIN pauta i ON i.id=a.pauta_id JOIN processos p ON p.id=i.processo_id WHERE f.id=? AND f.completo=1").bind(id).first();
}
app.get('/arquivo/:id', async c => {
  const u = c.get('u'), id = parseInt(c.req.param('id'), 10);
  const r = await arquivoDoProcesso(c, id);
  if (!r) return pagina(c, 'Arquivo não encontrado', 'Arquivo', html`<div class="cd">Arquivo não encontrado.</div>`, 404);
  // Voto em sessão virtual: mesma regra da tela do voto (partes, relatoria, presidência e administração, e também os demais ministros)
  // Autos acautelados: só o gabinete a que foram entregues e a administração (nem as partes nem os outros ministros)
  if (r.auto_min) { if (!(u && (u.admin || (u.ministro && u.ministro.id === r.auto_min)))) return pagina(c, 'Acesso restrito', 'Arquivo', html`<div class="cd"><h2>Acesso restrito</h2><p>Este arquivo está acautelado no gabinete e só pode ser visto pelo(a) ministro(a) e pela administração.</p></div>`, 403); }
  else if (!(podeVer(u, r) || (r.de_voto && u && (u.ministro || u.admin)))) return pagina(c, 'Acesso restrito', 'Arquivo', html`<div class="cd"><h2>Acesso restrito</h2><p>O conteúdo deste processo é restrito às partes, aos advogados habilitados, à relatoria, à presidência e à administração.</p><a class="bs" href="/processo/${r.numero}">Voltar ao processo</a></div>`, 403);
  const m = r.mime, pdf = m === 'application/pdf', n = nPartes(r.tamanho), db = c.env.DB;
  // O que o navegador sabe mostrar abre na hora; o resto é baixado.
  const inline = !c.req.query('baixar') && (pdf || /^(image\/(jpeg|png|gif|webp)|text\/plain|audio\/|video\/)/.test(m));
  const ext = (/\.[A-Za-z0-9]{1,8}$/.exec(r.arq_nome) || [''])[0];
  const nomeBase = String(r.anexo_titulo || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || r.arq_nome.replace(/\.[^.]+$/, '');
  const nomeArq = ext && nomeBase.toLowerCase().endsWith(ext.toLowerCase()) ? nomeBase : nomeBase + ext;
  const ascii = nomeArq.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  let i = 0;
  const corpo = new ReadableStream({
    async pull(ctrl) {
      try {
        let x = await db.prepare('SELECT dados FROM arquivo_partes WHERE arquivo_id=? AND n=?').bind(id, i).first();
        if (!x && c.get('dbReal')) x = await c.get('dbReal').prepare('SELECT dados FROM arquivo_partes WHERE arquivo_id=? AND n=?').bind(id, i).first();   // modo de teste: arquivos que já existiam
        if (!x) throw new Error('parte ausente');
        const bin = atob(x.dados), b = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) b[k] = bin.charCodeAt(k);
        ctrl.enqueue(b);
        if (++i >= n) ctrl.close();
      } catch (e) { ctrl.error(e); }
    },
  });
  c.set('semcsp', true);
  const h = { 'Content-Type': m, 'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nomeArq)}`, 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff' };
  if (!pdf) h['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  return new Response(corpo, { headers: h });
});

// ---------- Meus processos (advogado e/ou ministro) ----------
app.get('/meus', async c => {
  const u = c.get('u'), db = c.env.DB; if (!u) return c.redirect('/login');
  if (u.admin) return c.redirect('/admin');
  if (u.pendente) return c.redirect('/cadastro');
  const lim = c.req.query('f') === 'liminar', adv = u.perfis.length > 0, min = !!u.ministro;
  let rows = await meusProcessos(db, u);
  if (lim) rows = rows.filter(p => p.liminar && p.situacao === 'Em andamento');
  const tit = lim ? 'Pedidos de liminar' : min && !adv ? 'Processos do gabinete' : 'Meus processos';
  return pagina(c, tit, tit, html`${adv && !lim ? html`<div class="acoes" style="margin-bottom:20px"><a class="btn" href="/protocolar">${ico('nova')} Nova ação</a></div>` : ''}<div class="cd"><h2>${lim ? 'Pedidos de liminar em andamento' : 'Processos em que atuo'}</h2>${rows.length ? tabelaProc(rows) : html`<p class="vazio">${lim ? 'Nenhum pedido de liminar em andamento.' : 'Você ainda não tem processos.'}</p>`}</div>`);
});

// ---------- Protocolo ----------
// Formulário único: usado pelo advogado (/protocolar) e pela administração para protocolar como PGR, AGU etc. (/admin/protocolar)
const formProtocolo = ({ action, perfis, rotulo, autor = '' }) => html`<form method="post" action="${action}" data-polos="${POLOS_JSON}"><div class="cd"><h2>1. Dados do processo</h2><div class="gr"><label>Classe${comboClasse()}</label><label>Assunto<input name="assunto" required></label><label>Localização (origem)<select name="localizacao">${opcoesLoc()}</select></label><label>Pedido de liminar<select name="liminar"><option value="0">Não</option><option value="1">Sim</option></select></label></div><div class="bx" style="margin-top:12px"><label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" name="prevencao" value="1" style="width:auto"> Marcar possível prevenção</label><label>Processo(s) com possível prevenção (opcional)<input name="prevencao_ref" maxlength="200" placeholder="Ex.: ADPF 01/DF"></label><p class="nt" style="margin:0">Se marcar, o processo <b>não é sorteado na hora</b>: fica aguardando distribuição e a administração analisa a prevenção. Reconhecida, o processo vai para o relator do processo prevento; afastada, é sorteado.</p></div></div><div class="cd"><h2>2. Partes</h2><div class="bx"><div data-polo-a><label><span data-lab-a>Requerente</span><input name="autor" value="${autor}"></label></div><div data-polo-p><label><span data-lab-p>Requerido</span><span class="fx"><input id="req"><button type="button" class="bs" id="addreq">Adicionar</button></span></label><div id="reqs" style="margin-bottom:12px"></div></div><label>${rotulo}<select name="perfil_id" data-autosel>${perfis.map(x => html`<option value="${x.id}" data-autor="${x.funcao ? x.funcao.toUpperCase() : ''}">${rotPerfil(x)}</option>`)}</select></label></div></div><div class="cd"><h2>3. Síntese dos fatos e pedido</h2>${rte('sintese', 'Síntese dos fatos')}${rte('pedido', 'Pedido')}</div><div class="cd"><h2>4. Documentos e provas</h2>${ANEXOS_UI}</div><div class="cd"><h2>5. Petição em texto (opcional)</h2>${rte('peticao', 'Petição')}<p class="nt">No processo, a petição aparece minimizada; o conteúdo abre ao clicar na movimentação.</p></div><button class="btn">Protocolar</button></form>`;
app.get('/protocolar', c => {
  const u = c.get('u'); if (!u) return c.redirect('/login');
  if (u.pendente) return c.redirect('/cadastro');
  if (!u.perfis.length) return falha(c, 'Apenas advogados e autoridades cadastrados podem protocolar ações.');
  const f = u.perfis[0].funcao;
  return pagina(c, 'Protocolo', 'Nova ação', formProtocolo({ action: '/protocolar', perfis: u.perfis, rotulo: f ? 'Protocolando como' : 'Advogado(a)', autor: f ? f.toUpperCase() : '' }));
});
// Autua o processo (usado pelos dois protocolos). perfil = quem peticiona; adm = protocolo feito pela administração.
async function autuar(c, perfil, b, adm) {
  const db = c.env.DB;
  const classe = classeDe(b);
  const assunto = txt(b.assunto, 200), rot = rotulosDe(classe);
  const autor = rot.a ? up(b.autor, 200) : '', reqs = rot.p ? arr(b.requerido).map(x => up(x, 200)).filter(Boolean) : [];
  if (!perfil) return falha(c, 'Advogado ou autoridade inválido.');
  if (!classe) return falha(c, 'Escolha a classe do processo.');
  if (!assunto || !txt(b.sintese, 10).replace(/<[^>]*>/g, '').trim()) return falha(c, 'Preencha o assunto e a síntese dos fatos.');
  if (rot.a && !autor) return falha(c, `Informe o polo ativo (${rot.a}).`);
  if (rot.p && !reqs.length) return falha(c, `Informe ao menos um nome no polo passivo (${rot.p}).`);
  const anx = await anexosDe(c, b);
  // Sorteio do relator: ministros jogadores têm peso maior que os NPCs (ver /admin/sorteio)
  const prev = b.prevencao === '1', refPrev = txt(b.prevencao_ref, 200);
  const rel = prev ? null : await sorteiaRelator(c);   // com possível prevenção marcada não há sorteio: a administração distribui
  const sint = limpa(b.sintese), ped = limpa(b.pedido || ''), pet = limpa(b.peticao || '');
  const p = await db.prepare('INSERT INTO processos(numero,classe,assunto,sintese,pedido,liminar,sigilo,relator_id,perfil_id,autuado_em,localizacao,prevencao) VALUES((SELECT COALESCE(MAX(numero),0)+1 FROM processos),?,?,?,?,?,?,?,?,?,?,?) RETURNING id,numero').bind(classe, assunto, sint, ped, b.liminar === '1' ? 1 : 0, 'segredo', rel ? rel.id : null, perfil.id, agora(), locDe(b.localizacao), prev ? (refPrev || 'Sem processo indicado') : null).first();
  const conteudo = `<p><b>Síntese dos fatos</b></p>${sint}${ped ? '<p><b>Pedido</b></p>' + ped : ''}${pet ? '<p><b>Petição</b></p>' + pet : ''}`;
  const a1 = await db.prepare('INSERT INTO andamentos(processo_id,seq,quando,titulo,descricao,responsavel,conteudo) VALUES(?,1,?,?,?,?,?) RETURNING id').bind(p.id, agora(), 'JUNTADA DE PETIÇÃO INICIAL', null, RESP(perfil.nome, perfil.funcao || 'Advogado'), conteudo).first();
  await db.batch([
    ...(autor ? [db.prepare('INSERT INTO partes(processo_id,polo,nome) VALUES(?,?,?)').bind(p.id, 'autor', autor)] : []),
    ...reqs.map(r => db.prepare('INSERT INTO partes(processo_id,polo,nome) VALUES(?,?,?)').bind(p.id, 'requerido', r)),
    ...salvaAnexos(db, a1.id, anx),
    mov(db, p.id, 'TRIAGEM CONCLUÍDA', 'Dados obrigatórios validados. Processo autuado sob segredo de justiça.', 'SISTEMA PJe'),
    prev ? mov(db, p.id, TIT_PREVENCAO, `Possível prevenção apontada pela parte${refPrev ? ': ' + refPrev : ''}. O processo será distribuído pela administração depois da análise da prevenção.`, 'SISTEMA PJe') : rel ? mov(db, p.id, 'DISTRIBUÍDO POR SORTEIO', 'Relator(a): ' + MIN(rel.nome) + '.', 'SISTEMA PJe') : mov(db, p.id, 'AGUARDANDO DISTRIBUIÇÃO', 'Não há ministros ativos para o sorteio.', 'SISTEMA PJe'),
    ...(rel ? concluiStmts(db, mov, { processoId: p.id, ministroId: rel.id, urgente: b.liminar === '1', resp: 'SISTEMA PJe' }) : []),
  ]);
  if (prev && !(c.get('u') && c.get('u').teste)) {
    const av = await db.prepare('SELECT id FROM andamentos WHERE processo_id=? AND titulo=? ORDER BY id DESC LIMIT 1').bind(p.id, TIT_PREVENCAO).first();
    try { if (av) await avisaPrevencao(db, c.env, p.id, av.id); } catch (e) { console.error('aviso-prevencao', e && e.message); }
  }
  if (adm) await log(c, 'protocolou como autoridade', `${classe} ${NUM(p.numero)} – ${perfil.funcao ? perfil.funcao + ': ' : ''}${perfil.nome}${rel ? ' (relator sorteado: ' + rel.nome + ')' : prev ? ' (possível prevenção: aguarda distribuição)' : ''}`);
  await logTeste(c, 'protocolou', `${classe} ${NUM(p.numero)}`);
  return volta(c, '/processo/' + p.numero, `Processo ${classe} ${NUM(p.numero)} protocolado.`);
}
app.post('/protocolar', async c => {
  const u = c.get('u'); if (!u) return c.text('Acesso negado.', 403);
  const b = await c.req.parseBody({ all: true });
  if (u.pendente) return c.redirect('/cadastro');
  return autuar(c, u.perfis.find(x => String(x.id) === String(b.perfil_id)), b, false);
});

// ---------- Administração ----------
const adm = async (c, next) => { const u = c.get('u'); if (u && u.admin) return next(); if (u && u.teste) return falha(c, 'Saia do modo de teste (botão no menu lateral) para acessar a administração.'); if (u && u.ehAdmin) return falha(c, 'Entre no modo administrativo pelo botão “Acesso administrativo” do menu lateral.'); return c.text('Acesso restrito à administração.', 403); };
app.use('/admin', adm); app.use('/admin/*', adm); app.use('/processo/:n/retificar', adm); app.use('/processo/:n/redistribuir', adm); app.use('/processo/:n/prevencao/*', adm); app.use('/processo/:n/conclusos', adm); app.use('/processo/:n/conclusos/*', adm); app.use('/processo/:n/habilitar', adm); app.use('/processo/:n/habilitacao/:id/remover', adm); app.use('/processo/:n/andamento/:id/excluir', adm); app.use('/processo/:n/excluir-processo', adm); app.use('/processo/:n/andamento/:id/nome', adm); app.use('/processo/:n/andamento/:id/data', adm); app.use('/processo/:n/andamento/:id/discord', adm);
// ---------- Modo de teste: o administrador vê o site como advogado ou ministro ----------
const ADV_TESTE = 'teste-advogado';
app.get('/admin/teste', async c => {
  const db = c.env.DB;
  const perfis = (await db.prepare('SELECT * FROM perfis ORDER BY npc DESC, nome').all()).results;
  const mins = (await db.prepare('SELECT * FROM ministros ORDER BY presidente DESC, nome').all()).results;
  const temTeste = perfis.some(x => x.discord_id === ADV_TESTE);
  return pagina(c, 'Modo de teste', 'Modo de teste', html`<div class="cd"><h2>Ver como advogado</h2><p>Abre o site exatamente como o advogado escolhido o vê: menu, processos, protocolo de ação e petições.</p><form class="il" method="post" action="/admin/teste/entrar"><input type="hidden" name="tipo" value="adv"><select name="id" aria-label="Advogado">${temTeste ? '' : html`<option value="novo">Advogado de teste (criar agora)</option>`}${perfis.map(x => html`<option value="${x.id}">${x.nome}${x.oab ? ' (' + oabTxt(x.oab) + ')' : ''}${x.discord_id === ADV_TESTE ? ' – teste' : ''}</option>`)}</select><button class="btn">Entrar como advogado</button></form></div>
<div class="cd"><h2>Ver como ministro</h2><p>Abre o site como o ministro escolhido o vê: processos do gabinete, pedidos de liminar, despachos, decisões e nível de sigilo.</p>${mins.length ? html`<form class="il" method="post" action="/admin/teste/entrar"><input type="hidden" name="tipo" value="min"><select name="id" aria-label="Ministro">${mins.map(m => html`<option value="${m.id}">${MIN(m.nome)}${m.presidente ? ' (presidente)' : ''}</option>`)}</select><button class="btn">Entrar como ministro</button></form>` : html`<p class="vazio">Nenhum ministro cadastrado. Cadastre um em <a href="/admin/ministros">Ministros</a>.</p>`}</div>
<div class="cd"><p class="nt"><b>Nada é de verdade aqui.</b> Ao entrar, o site cria uma cópia temporária dos dados só para você. Tudo o que fizer (protocolar, peticionar, lançar decisão, redigir despacho, mudar sigilo, enviar arquivos) acontece só nessa cópia: ninguém vê e o site real não muda. Ao sair do modo de teste, a cópia é apagada e tudo o que você fez some.</p></div>`, 200, { sub: 'Entre como advogado ou ministro para conferir como o site aparece para eles.' });
});
app.post('/admin/teste/entrar', async c => {
  const u = c.get('u'), b = await c.req.parseBody(), db = c.env.DB;
  let tipo = b.tipo === 'min' ? 'min' : 'adv', id = parseInt(b.id, 10), nome;
  const novoAdv = tipo === 'adv' && b.id === 'novo';
  if (novoAdv) nome = 'ADVOGADO TESTE';
  else if (tipo === 'adv') { const x = await db.prepare('SELECT nome FROM perfis WHERE id=?').bind(id).first(); nome = x && x.nome; }
  else { const x = await db.prepare('SELECT nome FROM ministros WHERE id=?').bind(id).first(); nome = x && x.nome; }
  if (!nome || (!novoAdv && !Number.isFinite(id))) return falha(c, 'Pessoa não encontrada.');
  if (!prefixo(u.id)) return falha(c, 'Não foi possível abrir o modo de teste para esta conta.');
  // Cópia temporária dos dados: tudo o que for feito no teste acontece só nela e some ao sair
  try {
    await Promise.all([garanteArquivos(db), garanteNotif(db), garanteSessoes(db), garanteDocs(db)]);
    await criaTeste(db, u.id);
    if (novoAdv) {
      const t = bancoTeste(db, prefixo(u.id));
      const ex = await t.prepare('SELECT id FROM perfis WHERE discord_id=?').bind(ADV_TESTE).first();
      id = ex ? ex.id : (await t.prepare("INSERT INTO perfis(discord_id,nome,oab,npc) VALUES(?,?,?,1) RETURNING id").bind(ADV_TESTE, 'ADVOGADO TESTE', '999999/2026').first()).id;
    }
  } catch (e) { return falha(c, 'Não foi possível preparar o modo de teste: ' + (e && e.message || e)); }
  await entrar(c, u.id, u.nick, { oab: u.oab ? 1 : 0, como: tipo + ':' + id });
  await log(c, 'modo de teste', `entrou (cópia isolada) como ${tipo === 'adv' ? 'advogado' : 'ministro'}: ${nome}`);
  return c.redirect('/', 303);
});
app.post('/modo-teste/sair', async c => {
  const u = c.get('u'); if (!u || !u.ehAdmin) return c.text('Acesso negado.', 403);
  await apagaTeste(c.env.DB, u.id);   // apaga toda a cópia: nada do que foi feito no teste fica
  await entrar(c, u.id, u.nick, { oab: u.oab ? 1 : 0, adm: 1 });
  await log(c, 'modo de teste', 'saiu; cópia de teste apagada');
  return c.redirect('/admin/teste', 303);
});
// Ações feitas no modo de teste ficam registradas
const logTeste = (c, acao, det) => c.get('u').teste ? log(c, 'teste: ' + acao, `${c.get('u').teste.nome} — ${det || ''}`) : null;

app.get('/admin', async c => {
  const db = c.env.DB, u = c.get('u');
  const n = await db.prepare("SELECT (SELECT COUNT(*) FROM processos) AS p, (SELECT COUNT(*) FROM processos WHERE situacao='Em andamento') AS a, (SELECT COUNT(*) FROM ministros) AS m, (SELECT COUNT(*) FROM perfis) AS v").first();
  const procs = (await db.prepare('SELECT p.*,m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id ORDER BY p.numero DESC LIMIT 20').all()).results;
  const nPrev = (await db.prepare('SELECT COUNT(*) AS n FROM processos WHERE relator_id IS NULL AND prevencao IS NOT NULL').first()).n;
  return pagina(c, 'Administração', 'Painel administrativo', html`<div class="stats">${tile('pasta', n.p, 'Processos', '/pesquisa')}${tile('relogio', n.a, 'Em andamento', '/pesquisa')}${tile('gabinete', n.m, 'Ministros', '/admin/ministros')}${tile('usuarios', n.v, 'Perfis de advogado', '/admin/advogados')}</div>
<div class="cd"><h2>Atalhos</h2><div class="acoes"><a class="btn" href="/admin/protocolar">${ico('nova')} Protocolar como autoridade</a><a class="bs" href="/admin/autoridades">${ico('escudo')} Autoridades e logins</a><a class="bs" href="/admin/sorteio">${ico('raio')} Sorteio de relator</a><a class="${nPrev ? 'btn' : 'bs'}" href="/admin/distribuicao">${ico('raio')} Distribuições pendentes${nPrev ? ' (' + nPrev + ')' : ''}</a></div></div>
<div class="cd"><h2>Processos recentes</h2>${procs.length ? tabelaProc(procs) : html`<p class="vazio">Nenhum processo ainda.</p>`}</div>
<div class="cd"><h2>Backup</h2><p>Baixa todos os dados (processos, partes, andamentos, anexos, perfis, ministros, sessões virtuais, pautas, votos, liberações e log) num arquivo. Guarde-o em local seguro, principalmente antes de mudanças grandes. Dos arquivos enviados o backup traz só a lista (nome e tamanho); o conteúdo fica no banco de dados da Cloudflare.</p><a class="bs" href="/admin/backup">${ico('baixar')} Exportar backup</a></div>`, 200, { sub: 'Conectado como ' + u.nick + ' (Discord). Nas ações registradas no log, esta é a sua identidade administrativa.' });
});
app.get('/admin/ministros', async c => {
  const mins = (await c.env.DB.prepare('SELECT m.*,(SELECT COUNT(*) FROM processos WHERE relator_id=m.id) AS n FROM ministros m ORDER BY m.id').all()).results;
  const fotos = await fotosMap(c.env.DB);
  return pagina(c, 'Ministros', 'Ministros', html`<div class="cd"><div class="sc"><table><tr><th>Foto (só no painel de votação)</th><th>Nome</th><th>Tipo</th><th>Discord (ID)</th><th>Status</th><th>Ações</th></tr>${mins.map((m, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td><div class="pm">${fotoImg(m, fotos)}<div><label class="bs fo">${fotos.has(m.id) ? 'Trocar foto' : 'Enviar foto'}<input type="file" accept="image/*" data-foto="${m.id}" hidden></label>${fotos.has(m.id) ? html`<form class="il" method="post" action="/admin/ministros/${m.id}/foto/remover"><button class="bl">Remover foto</button></form>` : ''}<small class="fn fe" role="status"></small></div></div></td><td>${MIN(m.nome)} ${m.presidente ? tag('PRESIDENTE', 'b') : ''}</td><td>${m.tipo === 'jogador' ? 'Jogador' : 'NPC'}</td><td>${m.discord_id || '–'}</td><td><form class="il" method="post" action="/admin/ministros/${m.id}/status"><select name="status" aria-label="Status">${STATUS.map(s => html`<option ${s === m.status ? 'selected' : ''}>${s}</option>`)}</select><button class="bs">Salvar</button></form></td><td><form class="il" method="post" action="/admin/ministros/${m.id}/presidente"><button class="bl">Tornar presidente</button></form><form class="il" method="post" action="/admin/ministros/${m.id}/remover"><button class="bl">Remover</button></form></td></tr>`)}</table></div></div><div class="cd"><h2>Cadastrar ministro</h2><form class="il" method="post" action="/admin/ministros/novo"><input name="nome" placeholder="Nome" aria-label="Nome" required><input name="discord_id" placeholder="ID do Discord (jogador)" aria-label="ID do Discord"><select name="tipo" aria-label="Tipo"><option value="npc">NPC</option><option value="jogador">Jogador</option></select><button class="bs">Cadastrar ministro</button></form></div>`);
});
app.get('/admin/advogados', async c => {
  const perfis = (await c.env.DB.prepare(PERFIL_SQL + ' ORDER BY p.id').all()).results;
  return pagina(c, 'Advogados', 'Advogados', html`<div class="cd"><div class="sc"><table><tr><th>Nome</th><th>Discord (ID)</th><th>OAB</th><th>Ações</th></tr>${perfis.map((x, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td>${x.nome} ${x.funcao ? tag(x.funcao.toUpperCase(), 'b') : x.npc ? tag('TEMPORÁRIO', 'k') : ''}</td><td>${x.discord_id}</td><td colspan="2"><form class="il" method="post" action="/admin/perfis/${x.id}/editar"><input name="nome" value="${x.nome}" aria-label="Nome"><input name="oab" value="${x.oab || ''}" placeholder="Número/ano" aria-label="OAB (número/ano)" maxlength="13" style="max-width:140px"><button class="bs">Salvar</button></form><form class="il" method="post" action="/admin/perfis/${x.id}/remover"><button class="bl">Remover</button></form></td></tr>`)}</table></div></div><div class="cd"><h2>Criar advogado temporário</h2><form class="il" method="post" action="/admin/perfis/novo"><input name="discord_id" placeholder="ID do Discord do jogador" aria-label="ID do Discord" required><input name="nome" placeholder="Nome do advogado" aria-label="Nome" required><input name="oab" placeholder="OAB (número/ano)" aria-label="OAB (número/ano)" maxlength="13" style="max-width:170px"><button class="bs">Criar advogado temporário</button></form></div>`);
});
// ---------- Painel: protocolar como PGR, AGU e demais autoridades ----------
app.get('/admin/protocolar', async c => {
  const db = c.env.DB;
  const perfis = (await db.prepare(PERFIL_SQL + ' WHERE i.perfil_id IS NOT NULL OR p.npc=1 ORDER BY i.funcao IS NULL, i.funcao, p.nome').all()).results;
  if (!perfis.some(x => x.funcao)) return pagina(c, 'Protocolar como autoridade', 'Protocolar como autoridade', html`<div class="cd"><h2>Nenhuma autoridade cadastrada</h2><p>Para protocolar em nome do Procurador-Geral da República (ou da AGU, do chefe do governo etc.), cadastre antes a autoridade. Não é preciso criar login: ela pode ser usada só por este painel.</p><a class="btn" href="/admin/autoridades?funcao=${encodeURIComponent('Procurador-Geral da República')}">Cadastrar o PGR</a></div>`);
  const pgr = x => ehPGR(x.funcao) ? 0 : 1;
  perfis.sort((a, b) => pgr(a) - pgr(b));
  return pagina(c, 'Protocolar como autoridade', 'Protocolar como autoridade', html`<div class="cd"><p class="nt" style="margin:0">Escolha em nome de quem a ação será protocolada. O processo é autuado, distribuído por sorteio e fica visível para essa autoridade, caso ela tenha login. A ação fica registrada no log de auditoria com a sua identidade. <a href="/admin/autoridades">Gerenciar autoridades e logins</a>.</p></div>${formProtocolo({ action: '/admin/protocolar', perfis, rotulo: 'Protocolar como', autor: (perfis[0].funcao || '').toUpperCase() })}`, 200, { sub: 'Protocole ações em nome do PGR, da AGU, do Presidente da República, do chefe do governo ou de qualquer advogado temporário.' });
});
app.post('/admin/protocolar', async c => {
  const b = await c.req.parseBody({ all: true }), id = parseInt(b.perfil_id, 10);
  return autuar(c, Number.isFinite(id) ? await perfilCom(c.env.DB, id) : null, b, true);
});

// ---------- Autoridades e logins institucionais (sem Discord) ----------
const telaCredenciais = (c, titulo, funcao, nome, login, senha) => {
  c.header('Cache-Control', 'no-store');
  return pagina(c, 'Acesso institucional', titulo, html`<div class="cd"><h2>${titulo}</h2><p>Entregue estes dados à pessoa. <b>A senha só aparece agora</b>: o site guarda apenas uma versão criptografada e não consegue mostrá-la depois (só gerar outra).</p><p>Autoridade: <b>${funcao} – ${nome}</b></p><p>Endereço: <b>${new URL(c.req.url).origin}/acesso</b></p><p>Login: <b style="font-size:18px">${login}</b></p><p>Senha: <b style="font-size:22px;letter-spacing:1px;font-family:monospace">${senha}</b></p><a class="bs" href="/admin/autoridades">Voltar às autoridades</a></div>`);
};
app.get('/admin/autoridades', async c => {
  const db = c.env.DB, pre = txt(c.req.query('funcao'), 60);
  const rows = (await db.prepare('SELECT i.*, p.nome, p.oab, p.discord_id, (SELECT COUNT(*) FROM processos WHERE perfil_id=p.id) AS n, (SELECT COUNT(*) FROM habilitacoes WHERE perfil_id=p.id) AS h FROM institucionais i JOIN perfis p ON p.id=i.perfil_id ORDER BY i.funcao, p.nome').all()).results;
  const vinc = x => x.discord_id.startsWith('inst:') ? '' : x.discord_id;
  const linha = (x, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td><b>${x.funcao}</b><br>${x.nome}${x.oab ? html`<br><small class="fn">${oabTxt(x.oab)}</small>` : ''}</td><td>${x.login ? html`<b>${x.login}</b><br>${x.ativo ? tag('LOGIN ATIVO', 'g') : tag('LOGIN DESATIVADO', 'r')}` : html`<span class="vazio">sem login</span>`}</td><td>${vinc(x) || '–'}</td><td>${x.n} próprios<br>${x.h} habilitado(s)</td><td>
<form class="il" method="post" action="/admin/autoridades/${x.perfil_id}/editar"><input name="funcao" value="${x.funcao}" aria-label="Função" required><input name="nome" value="${x.nome}" aria-label="Nome" required><input name="oab" value="${x.oab || ''}" placeholder="OAB (opcional)" aria-label="OAB" maxlength="13" style="max-width:130px"><button class="bs">Salvar</button></form>
${x.login ? html`<form class="il" method="post" action="/admin/autoridades/${x.perfil_id}/senha" data-confirma="Gerar uma nova senha para ${x.nome}? A senha atual deixa de valer e quem estiver conectado será desconectado."><button class="bs">Gerar nova senha</button></form><form class="il" method="post" action="/admin/autoridades/${x.perfil_id}/ativo"><button class="bs">${x.ativo ? 'Desativar login' : 'Reativar login'}</button></form>` : html`<form class="il" method="post" action="/admin/autoridades/${x.perfil_id}/acesso"><input name="login" placeholder="login (ex.: pgr)" aria-label="Login" required maxlength="30" autocapitalize="none"><button class="bs">Criar login</button></form>`}
<form class="il" method="post" action="/admin/autoridades/${x.perfil_id}/discord"><input name="discord_id" value="${vinc(x)}" placeholder="ID do Discord (vazio = sem vínculo)" aria-label="ID do Discord" maxlength="30"><button class="bs">Vincular Discord</button></form>
<form class="il" method="post" action="/admin/autoridades/${x.perfil_id}/remover" data-confirma="Remover ${x.funcao} – ${x.nome}? Só é possível se não tiver processos."><button class="bl">Remover</button></form></td></tr>`;
  return pagina(c, 'Autoridades', 'Autoridades e logins', html`<div class="cd"><p class="nt" style="margin:0"><b>Como funciona.</b> Cada autoridade (PGR, AGU, Presidente da República, chefe do governo, advogado…) é um cadastro com função e nome. Sem login, ela só é usada por você, em <a href="/admin/protocolar">Protocolar como autoridade</a>. Com login e senha (acesso institucional), quem recebe entra em <b>/acesso</b> sem precisar de Discord e protocola e peticiona sozinho(a). Você pode também vincular o cadastro a um ID do Discord, para um jogador assumir o cargo (ele passa a entrar pelo Discord e o login continua valendo, se existir).</p></div>
<div class="cd"><h2>Autoridades cadastradas</h2>${rows.length ? html`<div class="sc"><table><tr><th>Autoridade</th><th>Login</th><th>Discord (ID)</th><th>Processos</th><th>Ações</th></tr>${rows.map(linha)}</table></div>` : html`<p class="vazio">Nenhuma autoridade cadastrada ainda.</p>`}</div>
<div class="cd"><h2>Cadastrar autoridade</h2><form method="post" action="/admin/autoridades/novo"><div class="bx"><label>Função<input name="funcao" list="fa" required maxlength="60" value="${pre}" placeholder="ex.: Procurador-Geral da República"></label><datalist id="fa">${FUNCOES_AUT.map(x => html`<option value="${x}"></option>`)}</datalist><label>Nome<input name="nome" required maxlength="80" placeholder="ex.: ANTONIO FERNANDO BARROS E SILVA DE SOUZA"></label><label>Login (opcional; vazio = só pelo painel)<input name="login" maxlength="30" placeholder="ex.: pgr, agu, pcm" autocapitalize="none"></label><label>OAB (opcional)<input name="oab" maxlength="13" placeholder="número/ano"></label><label>ID do Discord (opcional)<input name="discord_id" maxlength="30"></label></div><button class="btn">Cadastrar</button></form></div>`, 200, { sub: 'Logins sem Discord para PGR, AGU, chefe do governo, advogados e outras autoridades.' });
});
app.post('/admin/autoridades/novo', async c => {
  const db = c.env.DB, b = await c.req.parseBody();
  const nome = up(b.nome, 80), funcao = txt(b.funcao, 60), login = loginNorm(b.login), disc = txt(b.discord_id, 30);
  if (nome.length < 3 || !funcao) return falha(c, 'Informe a função e o nome.');
  if (txt(b.login, 40) && !login) return falha(c, 'Login inválido. Use de 2 a 30 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado.');
  const o = oabAdmin(b); if (o.erro) return falha(c, o.erro);
  if (login && await db.prepare('SELECT 1 FROM institucionais WHERE login=?').bind(login).first()) return falha(c, 'Já existe um acesso com esse login.');
  const p = await db.prepare('INSERT INTO perfis(discord_id,nome,oab,npc) VALUES(?,?,?,1) RETURNING id').bind(disc || 'inst:' + crypto.randomUUID().slice(0, 8), nome, o.oab).first();
  const cr = login ? await novaCredencial() : {};
  await db.prepare('INSERT INTO institucionais(perfil_id,funcao,login,salt,hash,ver,ativo,criado) VALUES(?,?,?,?,?,1,1,?)').bind(p.id, funcao, login || null, cr.salt || null, cr.hash || null, agora()).run();
  await log(c, 'autoridade nova', `${funcao}: ${nome}${login ? ' (login ' + login + ')' : ''}`);
  return login ? telaCredenciais(c, 'Autoridade cadastrada', funcao, nome, login, cr.senha) : volta(c, '/admin/autoridades', 'Autoridade cadastrada.');
});
const autoridade = (db, id) => db.prepare('SELECT i.*, p.nome FROM institucionais i JOIN perfis p ON p.id=i.perfil_id WHERE i.perfil_id=?').bind(parseInt(id, 10)).first();
app.post('/admin/autoridades/:id/editar', async c => {
  const db = c.env.DB, x = await autoridade(db, c.req.param('id')); if (!x) return falha(c, 'Autoridade não encontrada.');
  const b = await c.req.parseBody(), o = oabAdmin(b); if (o.erro) return falha(c, o.erro);
  const nome = up(b.nome, 80), funcao = txt(b.funcao, 60); if (nome.length < 3 || !funcao) return falha(c, 'Informe a função e o nome.');
  await db.batch([db.prepare('UPDATE perfis SET nome=?,oab=? WHERE id=?').bind(nome, o.oab, x.perfil_id), db.prepare('UPDATE institucionais SET funcao=? WHERE perfil_id=?').bind(funcao, x.perfil_id)]);
  await log(c, 'autoridade editada', `#${x.perfil_id}: ${funcao} – ${nome}`); return volta(c, '/admin/autoridades', 'Autoridade atualizada.');
});
app.post('/admin/autoridades/:id/senha', async c => {
  const db = c.env.DB, x = await autoridade(db, c.req.param('id')); if (!x || !x.login) return falha(c, 'Esta autoridade não tem login.');
  const cr = await novaCredencial();
  await db.batch([db.prepare('UPDATE institucionais SET salt=?,hash=?,ver=ver+1 WHERE perfil_id=?').bind(cr.salt, cr.hash, x.perfil_id), db.prepare('DELETE FROM inst_tentativas WHERE login=?').bind(x.login)]);
  await log(c, 'autoridade: nova senha', `${x.funcao} – ${x.nome} (login ${x.login})`);
  return telaCredenciais(c, 'Nova senha gerada', x.funcao, x.nome, x.login, cr.senha);
});
app.post('/admin/autoridades/:id/acesso', async c => {
  const db = c.env.DB, x = await autoridade(db, c.req.param('id')); if (!x) return falha(c, 'Autoridade não encontrada.');
  if (x.login) return falha(c, 'Esta autoridade já tem login.');
  const login = loginNorm((await c.req.parseBody()).login); if (!login) return falha(c, 'Login inválido. Use de 2 a 30 caracteres: letras minúsculas, números, ponto, hífen ou sublinhado.');
  if (await db.prepare('SELECT 1 FROM institucionais WHERE login=?').bind(login).first()) return falha(c, 'Já existe um acesso com esse login.');
  const cr = await novaCredencial();
  await db.prepare('UPDATE institucionais SET login=?,salt=?,hash=?,ver=ver+1,ativo=1 WHERE perfil_id=?').bind(login, cr.salt, cr.hash, x.perfil_id).run();
  await log(c, 'autoridade: login criado', `${x.funcao} – ${x.nome} (login ${login})`);
  return telaCredenciais(c, 'Login criado', x.funcao, x.nome, login, cr.senha);
});
app.post('/admin/autoridades/:id/ativo', async c => {
  const db = c.env.DB, x = await autoridade(db, c.req.param('id')); if (!x) return falha(c, 'Autoridade não encontrada.');
  await db.prepare('UPDATE institucionais SET ativo=?,ver=ver+1 WHERE perfil_id=?').bind(x.ativo ? 0 : 1, x.perfil_id).run();
  await log(c, x.ativo ? 'autoridade: login desativado' : 'autoridade: login reativado', `${x.funcao} – ${x.nome}`);
  return volta(c, '/admin/autoridades', x.ativo ? 'Login desativado. Quem estava conectado foi desconectado.' : 'Login reativado.');
});
app.post('/admin/autoridades/:id/discord', async c => {
  const db = c.env.DB, x = await autoridade(db, c.req.param('id')); if (!x) return falha(c, 'Autoridade não encontrada.');
  const disc = txt((await c.req.parseBody()).discord_id, 30);
  await db.batch([db.prepare('UPDATE perfis SET discord_id=? WHERE id=?').bind(disc || 'inst:' + crypto.randomUUID().slice(0, 8), x.perfil_id), db.prepare('UPDATE institucionais SET ver=ver+1 WHERE perfil_id=?').bind(x.perfil_id)]);
  await log(c, 'autoridade: vínculo Discord', `${x.funcao} – ${x.nome}: ${disc || 'sem vínculo'}`);
  return volta(c, '/admin/autoridades', disc ? 'Vinculada ao ID do Discord informado. Se tinha login, a pessoa precisa entrar de novo.' : 'Vínculo com o Discord removido. Se tinha login, a pessoa precisa entrar de novo.');
});
app.post('/admin/autoridades/:id/remover', async c => {
  const db = c.env.DB, x = await autoridade(db, c.req.param('id')); if (!x) return falha(c, 'Autoridade não encontrada.');
  if ((await db.prepare('SELECT COUNT(*) AS n FROM processos WHERE perfil_id=?').bind(x.perfil_id).first()).n) return volta(c, '/admin/autoridades', null, 'Esta autoridade tem processos e não pode ser removida. Desative o login, se for o caso.');
  await db.batch([db.prepare('DELETE FROM habilitacoes WHERE perfil_id=?').bind(x.perfil_id), db.prepare('DELETE FROM institucionais WHERE perfil_id=?').bind(x.perfil_id), db.prepare('DELETE FROM perfis WHERE id=?').bind(x.perfil_id), ...(x.login ? [db.prepare('DELETE FROM inst_tentativas WHERE login=?').bind(x.login)] : [])]);
  await log(c, 'autoridade removida', `${x.funcao} – ${x.nome}`); return volta(c, '/admin/autoridades', 'Autoridade removida.');
});

// ---------- Habilitação em processos ----------
app.post('/processo/:n/habilitar', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), id = parseInt((await c.req.parseBody()).perfil_id, 10);
  const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first(), x = Number.isFinite(id) ? await perfilCom(db, id) : null;
  if (!p || !x) return falha(c, 'Processo ou perfil não encontrado.');
  if (x.id === p.perfil_id) return falha(c, 'Este perfil já é o peticionário principal do processo.');
  await db.batch([db.prepare('INSERT OR IGNORE INTO habilitacoes(processo_id,perfil_id,quando) VALUES(?,?,?)').bind(p.id, x.id, agora()), mov(db, p.id, 'HABILITAÇÃO', 'Habilitado(a) no processo: ' + rotPerfil(x) + '.', 'SISTEMA PJe')]);
  await log(c, 'habilitou', `${p.classe} ${NUM(p.numero)}: ${rotPerfil(x)}`); return volta(c, '/processo/' + n, 'Habilitação registrada.');
});
app.post('/processo/:n/habilitacao/:id/remover', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), hid = parseInt(c.req.param('id'), 10);
  const h = await db.prepare('SELECT h.id, h.processo_id, p.classe, p.numero, x.id AS pid FROM habilitacoes h JOIN processos p ON p.id=h.processo_id JOIN perfis x ON x.id=h.perfil_id WHERE h.id=? AND p.numero=?').bind(hid, n).first();
  if (!h) return falha(c, 'Habilitação não encontrada.');
  const x = await perfilCom(db, h.pid);
  await db.batch([db.prepare('DELETE FROM habilitacoes WHERE id=?').bind(hid), mov(db, h.processo_id, 'HABILITAÇÃO REVOGADA', 'Habilitação revogada: ' + rotPerfil(x) + '.', 'SISTEMA PJe')]);
  await log(c, 'revogou habilitação', `${h.classe} ${NUM(h.numero)}: ${rotPerfil(x)}`); return volta(c, '/processo/' + n, 'Habilitação revogada.');
});

// ---------- Sorteio do relator: peso dos ministros jogadores x NPCs ----------
app.get('/admin/sorteio', async c => {
  const db = c.env.DB, p = await pesosSorteio(c);
  const mins = (await db.prepare('SELECT * FROM ministros ORDER BY presidente DESC, nome').all()).results;
  const ef = await pesosEfetivos(c, mins, p), ativos = mins.filter(m => m.status === 'ativo'), tot = ativos.reduce((s, m) => s + ef.get(m.id).peso, 0);
  const pct = m => m.status !== 'ativo' ? '–' : (tot > 0 ? ef.get(m.id).peso / tot * 100 : 100 / ativos.length).toFixed(1).replace('.', ',') + '%';
  const npcComDiscord = mins.filter(m => m.tipo !== 'jogador' && m.discord_id), jogSemDiscord = mins.filter(m => m.tipo === 'jogador' && !m.discord_id);
  const nj = ativos.filter(m => m.tipo === 'jogador').length, nn = ativos.length - nj;
  return pagina(c, 'Sorteio de relator', 'Sorteio de relator', html`<div class="cd"><h2>Pesos do sorteio</h2><p>Cada ação nova é distribuída por sorteio entre os ministros com status <b>ativo</b>. O ministro <b>jogador</b> entra no sorteio com o peso abaixo e o <b>NPC</b> com o outro. A chance de cada um é o peso dele dividido pela soma dos pesos. Com 10 e 1, um jogador tem 10 vezes a chance de cada NPC. Peso 0 tira o grupo do sorteio (só vale se o outro grupo tiver peso e ministros ativos).</p><form class="il" method="post" action="/admin/sorteio"><label style="margin:0">Peso de cada ministro jogador<input name="peso_jogador" type="number" min="0" max="1000" step="any" value="${p.jogador}" required style="max-width:120px"></label><label style="margin:0">Peso de cada ministro NPC<input name="peso_npc" type="number" min="0" max="1000" step="any" value="${p.npc}" required style="max-width:120px"></label><label style="margin:0">Fator por processo a mais (jogadores)<input name="fator" type="number" min="0.1" max="1" step="0.05" value="${p.fator}" required style="max-width:100px"></label><label style="margin:0">Janela (dias reais)<input name="dias" type="number" min="1" max="90" step="1" value="${p.dias}" required style="max-width:90px"></label><button class="btn">Salvar</button></form><p class="nt"><b>Compensação de carga entre jogadores.</b> Para cada jogador conta-se quantos processos lhe foram distribuídos (ou redistribuídos) nos últimos <b>${p.dias} dias</b>. Cada processo a mais que o jogador mais leve multiplica o peso dele por <b>${String(p.fator).replace('.', ',')}</b> (no máximo ${DEGRAUS_MAX} degraus; fator 1 desliga a compensação). Assim o mesmo jogador dificilmente é sorteado várias vezes seguidas. Os NPCs têm peso fixo e não entram nessa conta.</p><p class="nt">Ativos hoje: ${nj} jogador(es) e ${nn} NPC(s). Chance de o processo cair com algum jogador: <b>${nj && tot > 0 ? (ativos.filter(m => m.tipo === 'jogador').reduce((s, m) => s + ef.get(m.id).peso, 0) / tot * 100).toFixed(1).replace('.', ',') + '%' : '0%'}</b>.</p></div>
<div class="cd"><h2>Chance de cada ministro</h2><div class="sc"><table><tr><th>Ministro</th><th>Tipo</th><th>Status</th><th>Peso base</th><th>Processos na janela</th><th>Peso agora</th><th>Chance por processo novo</th></tr>${mins.map((m, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td>${MIN(m.nome)} ${m.presidente ? tag('PRESIDENTE', 'b') : ''}</td><td>${m.tipo === 'jogador' ? 'Jogador' : 'NPC'}</td><td>${m.status}</td><td>${m.status === 'ativo' ? pesoDe(m, p) : '–'}</td><td>${m.status === 'ativo' && m.tipo === 'jogador' ? ef.get(m.id).carga : '–'}</td><td>${m.status === 'ativo' ? ef.get(m.id).peso.toFixed(2).replace('.', ',') : '–'}</td><td><b>${pct(m)}</b></td></tr>`)}</table></div><p class="nt">Só quem está <b>ativo</b> entra no sorteio. Ausente, impedido ou vago ficam de fora. A redistribuição manual (na página do processo) não muda.</p></div>
${npcComDiscord.length || jogSemDiscord.length ? html`<div class="cd"><h2>Conferir cadastro</h2>${npcComDiscord.length ? html`<p class="nt">Estes ministros têm ID do Discord mas estão como <b>NPC</b>, então têm peso de NPC: ${npcComDiscord.map(m => MIN(m.nome)).join(', ')}. Se forem jogadores, cadastre-os como Jogador em <a href="/admin/ministros">Ministros</a>.</p>` : ''}${jogSemDiscord.length ? html`<p class="nt">Estes estão como <b>Jogador</b> mas sem ID do Discord (não conseguem entrar no site): ${jogSemDiscord.map(m => MIN(m.nome)).join(', ')}.</p>` : ''}</div>` : ''}`, 200, { sub: 'Os ministros jogadores têm muito mais chance de ser sorteados que os NPCs; quem já recebeu mais processos recentemente tem a chance reduzida.' });
});
app.post('/admin/sorteio', async c => {
  const b = await c.req.parseBody(), pj = parseFloat(b.peso_jogador), pn = parseFloat(b.peso_npc), fa = b.fator === undefined ? null : parseFloat(b.fator), di = b.dias === undefined ? null : parseInt(b.dias, 10);
  if (![pj, pn].every(x => Number.isFinite(x) && x >= 0 && x <= 1000)) return falha(c, 'Informe pesos entre 0 e 1000.');
  if (fa !== null && !(fa >= 0.1 && fa <= 1)) return falha(c, 'O fator por processo a mais fica entre 0,1 e 1 (1 desliga a compensação).');
  if (di !== null && !(di >= 1 && di <= 90)) return falha(c, 'A janela fica entre 1 e 90 dias.');
  if (pj === 0 && pn === 0) return falha(c, 'Os dois pesos não podem ser zero.');
  const up2 = (k, v) => c.env.DB.prepare('INSERT INTO config(chave,valor) VALUES(?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor').bind(k, String(v));
  await c.env.DB.batch([up2('peso_jogador', pj), up2('peso_npc', pn), ...(fa !== null ? [up2('sorteio_fator', fa)] : []), ...(di !== null ? [up2('sorteio_dias', di)] : [])]);
  await log(c, 'sorteio: pesos', `jogador=${pj}, npc=${pn}, fator=${fa ?? '-'}, janela=${di ?? '-'} dias`); return volta(c, '/admin/sorteio', 'Pesos do sorteio salvos.');
});

app.get('/admin/log', async c => {
  const logs = (await c.env.DB.prepare('SELECT * FROM logs ORDER BY id DESC LIMIT 100').all()).results;
  return pagina(c, 'Log de auditoria', 'Log de auditoria', html`<div class="cd"><div class="sc"><table><tr><th>Data/hora</th><th>Administrador (ID)</th><th>Ação</th><th>Detalhes</th></tr>${logs.map((l, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td>${fmt(l.quando)}</td><td>${l.admin_id}</td><td>${l.acao}</td><td>${l.detalhes}</td></tr>`)}</table></div></div>`, 200, { sub: 'Registro interno das últimas 100 ações administrativas.' });
});
app.get('/admin/backup', async c => {
  const db = c.env.DB, tabelas = ['perfis', 'ministros', 'processos', 'partes', 'andamentos', 'anexos', 'arquivos', 'logs', 'sessoes', 'pauta', 'votos', 'voto_anexos', 'liberacoes', 'habilitacoes'];
  await garanteArquivos(db); await garanteSessoes(db);
  // Acessos institucionais: o backup NÃO leva a senha (nem o hash); só função, login e situação. Pesos do sorteio vão em "config".
  const res = await db.batch([...tabelas.map(t => db.prepare('SELECT * FROM ' + t + ' ORDER BY id')), db.prepare('SELECT perfil_id,funcao,login,ativo,criado FROM institucionais ORDER BY perfil_id'), db.prepare('SELECT * FROM config ORDER BY chave')]);
  const dados = { sistema: 'PJe STF-RP', gerado_em: agora(), tabelas: { ...Object.fromEntries(tabelas.map((t, i) => [t, res[i].results])), institucionais: res[tabelas.length].results, config: res[tabelas.length + 1].results } };
  await log(c, 'backup', 'Exportação de backup');
  const nome = 'pje-stf-rp-backup-' + agora().slice(0, 19).replace(/[:T]/g, '-') + '.json';
  return new Response(JSON.stringify(dados, null, 1), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + nome + '"', 'Cache-Control': 'no-store' } });
});
app.post('/admin/ministros/novo', async c => {
  const b = await c.req.parseBody(), nome = up(String(b.nome || '').replace(/^MIN\.?\s*/i, ''), 80); if (!nome) return falha(c, 'Informe o nome.');
  try { await c.env.DB.prepare('INSERT INTO ministros(nome,discord_id,tipo) VALUES(?,?,?)').bind(nome, txt(b.discord_id, 30) || null, b.tipo === 'jogador' ? 'jogador' : 'npc').run(); }
  catch (e) { console.error('ministro novo', e && e.stack || e); return falha(c, 'O banco de dados recusou o cadastro: ' + String(e && e.message || e).slice(0, 250)); }
  await log(c, 'ministro novo', nome); return volta(c, '/admin/ministros', 'Ministro cadastrado.');
});
app.post('/admin/ministros/:id/status', async c => {
  const s = (await c.req.parseBody()).status; if (!STATUS.includes(s)) return c.text('Status inválido.', 400);
  await c.env.DB.prepare('UPDATE ministros SET status=? WHERE id=?').bind(s, c.req.param('id')).run();
  await log(c, 'ministro status', `#${c.req.param('id')}: ${s}`); return volta(c, '/admin/ministros', 'Status atualizado.');
});
app.post('/admin/ministros/:id/presidente', async c => {
  await c.env.DB.batch([c.env.DB.prepare('UPDATE ministros SET presidente=0'), c.env.DB.prepare('UPDATE ministros SET presidente=1 WHERE id=?').bind(c.req.param('id'))]);
  await log(c, 'presidente', '#' + c.req.param('id')); return volta(c, '/admin/ministros', 'Presidência atualizada.');
});
app.post('/admin/ministros/:id/remover', async c => {
  const id = c.req.param('id'), n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM processos WHERE relator_id=?').bind(id).first();
  if (n.n) return volta(c, '/admin/ministros', null, 'Este ministro tem processos. Redistribua antes de remover (ou marque como vago).');
  await c.env.DB.prepare('DELETE FROM ministros WHERE id=?').bind(id).run(); await log(c, 'ministro removido', '#' + id); return volta(c, '/admin/ministros', 'Ministro removido.');
});
// OAB vinda dos formulários da administração: NÚMERO/ANO (vazio = sem OAB)
const oabAdmin = b => {
  if (!txt(b.oab, 20)) return { oab: null };
  const oab = oabNorm(b.oab);
  return oab ? { oab } : { erro: 'Informe a OAB no formato NÚMERO/ANO, por exemplo 456/2026.' };
};
app.post('/admin/perfis/novo', async c => {
  const b = await c.req.parseBody(), nome = up(b.nome, 80), id = txt(b.discord_id, 30); if (!nome || !id) return falha(c, 'Informe o ID do Discord e o nome.');
  const o = oabAdmin(b); if (o.erro) return falha(c, o.erro);
  await c.env.DB.prepare('INSERT INTO perfis(discord_id,nome,oab,npc) VALUES(?,?,?,1)').bind(id, nome, o.oab).run();
  await log(c, 'perfil novo', `${nome} (${id})`); return volta(c, '/admin/advogados', 'Advogado temporário criado.');
});
app.post('/admin/perfis/:id/editar', async c => {
  const b = await c.req.parseBody(), o = oabAdmin(b); if (o.erro) return falha(c, o.erro);
  await c.env.DB.prepare('UPDATE perfis SET nome=?,oab=? WHERE id=?').bind(up(b.nome, 80), o.oab, c.req.param('id')).run();
  await log(c, 'perfil editado', `#${c.req.param('id')}`); return volta(c, '/admin/advogados', 'Perfil atualizado.');
});
app.post('/admin/perfis/:id/remover', async c => {
  const id = c.req.param('id'), n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM processos WHERE perfil_id=?').bind(id).first();
  if (n.n) return volta(c, '/admin/advogados', null, 'Este advogado tem processos e não pode ser removido.');
  if (await c.env.DB.prepare('SELECT 1 FROM institucionais WHERE perfil_id=?').bind(id).first()) return volta(c, '/admin/advogados', null, 'Este perfil é uma autoridade. Remova-o em Autoridades e logins.');
  await c.env.DB.prepare('DELETE FROM habilitacoes WHERE perfil_id=?').bind(id).run();
  await c.env.DB.prepare('DELETE FROM perfis WHERE id=?').bind(id).run(); await log(c, 'perfil removido', '#' + id); return volta(c, '/admin/advogados', 'Perfil removido.');
});
app.post('/processo/:n/retificar', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), b = await c.req.parseBody();
  const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first(); if (!p) return c.notFound();
  const linhas = s => String(s || '').split('\n').map(x => up(x, 200)).filter(Boolean);
  const classe = classeDe(b, p.classe), sit = SITUACOES.includes(b.situacao) ? b.situacao : p.situacao;
  let autuacao = null; try { autuacao = retroDe(b.data_rp, '00:00'); } catch (e) { return falha(c, e.message); }
  await db.batch([
    ...(autuacao ? [db.prepare('UPDATE processos SET autuado_em=? WHERE id=?').bind(autuacao, p.id)] : []),
    db.prepare('UPDATE processos SET classe=?,assunto=?,sintese=?,pedido=?,liminar=?,etiquetas=?,situacao=?,localizacao=? WHERE id=?').bind(classe, txt(b.assunto, 200) || p.assunto, limpa(b.sintese || ''), limpa(b.pedido || ''), b.liminar === '1' ? 1 : 0, txt(b.etiquetas, 200), sit, b.localizacao === undefined ? (p.localizacao || 'DF') : locDe(b.localizacao), p.id),
    db.prepare('DELETE FROM partes WHERE processo_id=?').bind(p.id),
    ...(rotulosDe(classe).a ? linhas(b.autores) : []).map(x => db.prepare('INSERT INTO partes(processo_id,polo,nome) VALUES(?,?,?)').bind(p.id, 'autor', x)),
    ...(rotulosDe(classe).p ? linhas(b.requeridos) : []).map(x => db.prepare('INSERT INTO partes(processo_id,polo,nome) VALUES(?,?,?)').bind(p.id, 'requerido', x)),
    mov(db, p.id, 'DADOS RETIFICADOS', 'Dados retificados por determinação da administração.', 'SISTEMA PJe'),
  ]);
  await log(c, 'retificou', `${p.classe} ${NUM(p.numero)}`); return volta(c, '/processo/' + n, 'Dados retificados.');
});
app.post('/processo/:n/andamento/:id/excluir', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), id = parseInt(c.req.param('id'), 10);
  const a = await db.prepare('SELECT a.*,p.classe,p.numero FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE a.id=? AND p.numero=?').bind(id, n).first();
  if (!a) return falha(c, 'Movimentação não encontrada.');
  await garanteArquivos(db);
  // arquivos enviados que pertencem só a esta movimentação são apagados junto
  const meus = "SELECT CAST(substr(url,9) AS INTEGER) FROM anexos WHERE andamento_id=? AND url LIKE 'arquivo:%'";
  await db.batch([
    db.prepare(`DELETE FROM arquivo_partes WHERE arquivo_id IN (${meus})`).bind(id),
    db.prepare(`DELETE FROM arquivos WHERE id IN (${meus})`).bind(id),
    db.prepare('DELETE FROM anexos WHERE andamento_id=?').bind(id),
    db.prepare('DELETE FROM andamentos WHERE id=?').bind(id),
    db.prepare('UPDATE andamentos SET seq=seq-1 WHERE processo_id=? AND seq>?').bind(a.processo_id, a.seq),
  ]);
  await log(c, 'excluiu movimentação', `${a.classe} ${NUM(a.numero)}: mov. ${a.seq} (${a.titulo})`);
  return volta(c, '/processo/' + n, `Movimentação ${a.seq} excluída.`);
});
// Excluir o processo inteiro (administração): apaga tudo o que é dele, inclusive o post do fórum no Discord
app.post('/processo/:n/excluir-processo', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), b = await c.req.parseBody();
  const p = await db.prepare('SELECT id, numero, classe FROM processos WHERE numero=?').bind(n).first();
  if (!p) return falha(c, 'Processo não encontrado.');
  if (String(b.confirma || '').trim().toUpperCase() !== 'EXCLUIR') return falha(c, 'Para excluir o processo, digite EXCLUIR no campo de confirmação.');
  await Promise.all([garanteArquivos(db), garanteSessoes(db), garanteDocs(db), garanteBot(db)]);
  const dp = c.get('u')?.teste ? { apagou: false, txt: 'modo de teste: o Discord não é tocado' } : await apagaPostDiscord(c.env, db, p.id);   // primeiro o post no Discord (se falhar, o processo é apagado mesmo assim e o aviso diz o que fazer)
  const cont = await db.prepare('SELECT (SELECT COUNT(*) FROM andamentos WHERE processo_id=?) AS mov, (SELECT COUNT(*) FROM anexos WHERE andamento_id IN (SELECT id FROM andamentos WHERE processo_id=?)) AS anx').bind(p.id, p.id).first();
  const meus = "SELECT CAST(substr(url,9) AS INTEGER) FROM anexos WHERE url LIKE 'arquivo:%' AND andamento_id IN (SELECT id FROM andamentos WHERE processo_id=?)";
  const votos = 'SELECT arquivo_id FROM voto_anexos WHERE pauta_id IN (SELECT id FROM pauta WHERE processo_id=?)';
  await db.batch([
    db.prepare(`DELETE FROM arquivo_partes WHERE arquivo_id IN (${meus}) OR arquivo_id IN (${votos})`).bind(p.id, p.id),
    db.prepare(`DELETE FROM arquivos WHERE id IN (${meus}) OR id IN (${votos})`).bind(p.id, p.id),
    db.prepare('DELETE FROM voto_anexos WHERE pauta_id IN (SELECT id FROM pauta WHERE processo_id=?)').bind(p.id),
    db.prepare('DELETE FROM votos WHERE pauta_id IN (SELECT id FROM pauta WHERE processo_id=?)').bind(p.id),
    db.prepare('DELETE FROM pauta WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM liberacoes WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM documentos WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM rascunhos WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM anexos WHERE andamento_id IN (SELECT id FROM andamentos WHERE processo_id=?)').bind(p.id),
    db.prepare('DELETE FROM andamentos WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM partes WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM habilitacoes WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM fila_dm WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM discord_posts WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM discord_threads WHERE processo_id=?').bind(p.id),
    db.prepare('DELETE FROM processos WHERE id=?').bind(p.id),
  ]);
  await log(c, 'excluiu processo', `${p.classe} ${NUM(p.numero)}: ${cont.mov} movimentação(ões), ${cont.anx} anexo(s). Post do Discord: ${dp.txt}`);
  return volta(c, '/', `${p.classe} ${NUM(p.numero)} excluído com todas as movimentações.${dp.aviso ? ' ' + dp.aviso : dp.apagou ? ' O post do Discord também foi apagado.' : ''}`);
});
app.post('/processo/:n/andamento/:id/data', async c => {
  // Ato retroativo: a administração digita a data de RP do ato. Não muda a ordem (número) da movimentação nem notifica ninguém.
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), id = parseInt(c.req.param('id'), 10), b = await c.req.parseBody();
  const a = await db.prepare('SELECT a.id,a.seq,a.titulo,a.quando,p.classe,p.numero,p.localizacao FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE a.id=? AND p.numero=?').bind(id, n).first();
  if (!a) return falha(c, 'Movimentação não encontrada.');
  let q; try { q = retroDe(b.data_rp, b.hora_rp); } catch (e) { return falha(c, e.message); }
  if (!q) return falha(c, 'Informe a data de RP no formato dd/mm/aaaa.');
  await db.prepare('UPDATE andamentos SET quando=? WHERE id=?').bind(q, a.id).run();
  await log(c, 'alterou a data de movimentação', `${PROC(a)}, mov. ${a.seq} (${a.titulo}): ${fmtRpHora(a.quando)} → ${fmtRpHora(q)} (retroativa)`);
  return volta(c, '/processo/' + n, 'Data da movimentação alterada.');
});
app.post('/processo/:n/andamento/:id/nome', async c => {
  // Correção de grafia do nome da movimentação: não cria movimentação, não muda data, ordem nem notificações. Fica só no log interno.
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), id = parseInt(c.req.param('id'), 10), b = await c.req.parseBody();
  const a = await db.prepare('SELECT a.id,a.seq,a.titulo,p.classe,p.numero FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE a.id=? AND p.numero=?').bind(id, n).first();
  if (!a) return falha(c, 'Movimentação não encontrada.');
  const novo = up(String(b.titulo || '').replace(/\s+/g, ' '));
  if (!novo) return falha(c, 'Informe o nome correto da movimentação.');
  if (novo === a.titulo) return volta(c, '/processo/' + n, 'O nome já estava assim. Nada foi alterado.');
  await db.prepare('UPDATE andamentos SET titulo=? WHERE id=?').bind(novo, a.id).run();
  await log(c, 'corrigiu nome de movimentação', `${a.classe} ${NUM(a.numero)}: mov. ${a.seq}: “${a.titulo}” → “${novo}”`);
  return volta(c, '/processo/' + n, `Nome da movimentação ${a.seq} corrigido.`);
});
// ---------- Autos acautelados no gabinete (galeria por processo) ----------
const domDe = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'link'; } };
const capaAuto = a => {
  const arq = /^arquivo:(\d+)$/.exec(a.url), href = arq ? '/arquivo/' + arq[1] : a.url;
  if (!arq) return html`<a class="gc-capa gc-link" href="${href}" target="_blank" rel="noopener noreferrer"><b>🔗</b><span>${domDe(a.url)}</span></a>`;
  const m = a.mime || '', ext = (/\.([A-Za-z0-9]{1,5})$/.exec(a.arq_nome || '') || [, 'ARQ'])[1].toUpperCase();
  if (m === 'application/pdf') return html`<a class="gc-capa gc-pdf" href="${href}" target="_blank" rel="noopener" data-capa="${href}"><span>PDF</span></a>`;
  if (/^image\/(jpeg|png|gif|webp)$/.test(m)) return html`<a class="gc-capa" href="${href}" target="_blank" rel="noopener"><img src="${href}" loading="lazy" alt="${a.titulo}"></a>`;
  return html`<a class="gc-capa gc-ext" href="${href}?baixar=1" rel="noopener"><b>${ext}</b><span>baixar</span></a>`;
};
const QAUTOS = "SELECT a.*, p.numero, p.classe, p.assunto, p.localizacao, m.nome AS gab, f.mime, f.nome AS arq_nome FROM autos_acautelados a JOIN processos p ON p.id=a.processo_id JOIN ministros m ON m.id=a.ministro_id LEFT JOIN arquivos f ON a.url='arquivo:'||f.id";
// A observação vale para todos os arquivos do processo: aparece uma só vez no topo do bloco (se houve observações diferentes, cada uma aparece uma vez)
const obsDe = l => [...new Set(l.map(a => a.descricao).filter(Boolean))];
// Galeria: um bloco por processo, cada arquivo/link num cartão com capa (a 1ª página, no caso de PDF)
const galeria = (itens, adm) => {
  const por = new Map(); for (const a of itens) { const k = (adm ? a.ministro_id + ':' : '') + a.processo_id; if (!por.has(k)) por.set(k, []); por.get(k).push(a); }
  return html`${[...por.values()].map(l => html`<div class="cd"><h2><a href="/processo/${l[0].numero}">${PROC(l[0])}</a>${adm ? html` <small>— gabinete: ${MIN(l[0].gab)}</small>` : ''}</h2><p class="nt">${l[0].assunto}</p>${obsDe(l).map(o => html`<p class="gobs"><b>Observação:</b> ${o}</p>`)}<div class="ga">${l.map(a => html`<div class="gc">${capaAuto(a)}<div class="gc-t">${a.titulo}</div><div class="gc-s">${quandoRp(a.criado)}</div>${adm ? html`<form method="post" action="/admin/autos/${a.id}/remover" data-confirma="Remover este item dos autos acautelados?"><button class="bs">Remover</button></form>` : ''}</div>`)}</div></div>`)}`;
};
app.get('/gabinete/autos', async c => {
  const u = c.get('u'); if (!u) return c.redirect('/login');
  if (u.admin) return c.redirect('/admin/autos');
  if (!u.ministro) return falha(c, 'Esta área é do gabinete dos ministros.');
  await garanteArquivos(c.env.DB);
  const itens = (await c.env.DB.prepare(QAUTOS + ' WHERE a.ministro_id=? ORDER BY p.numero DESC, a.id DESC').bind(u.ministro.id).all()).results;
  return pagina(c, 'Autos acautelados', 'Gabinete', itens.length ? galeria(itens, false) : html`<div class="cd"><p class="vazio">Nenhum autos acautelado no gabinete.</p></div>`, 200, { js: ['/capas.js'] });
});
app.get('/admin/autos', async c => {
  const db = c.env.DB; await garanteArquivos(db);
  const mins = (await db.prepare('SELECT id, nome FROM ministros ORDER BY nome').all()).results;
  const itens = (await db.prepare(QAUTOS + ' ORDER BY m.nome, p.numero DESC, a.id DESC').all()).results;
  return pagina(c, 'Autos acautelados', 'Administração', html`<div class="cd"><h2>Acautelar autos no gabinete</h2><p class="nt">Os arquivos e links aparecem só para o(a) ministro(a) escolhido(a), separados por processo.</p><form method="post" action="/admin/autos/novo"><div class="gr"><label>Nº do processo<input name="processo" type="number" min="1" required></label><label>Gabinete<select name="ministro"><option value="">Relator(a) do processo</option>${mins.map(m => html`<option value="${m.id}">${MIN(m.nome)}</option>`)}</select></label></div><label>Observação (opcional)<input name="descricao" maxlength="200" placeholder="Ex.: mídia apreendida, volume 2"></label><span class="fl" style="margin-top:12px">Arquivos e links</span>${ANEXOS_UI}<button class="btn" style="margin-top:12px">Acautelar</button></form></div>${itens.length ? galeria(itens, true) : html`<div class="cd"><p class="vazio">Nada acautelado ainda.</p></div>`}`, 200, { js: ['/capas.js'] });
});
app.post('/admin/autos/novo', async c => {
  const db = c.env.DB, b = await c.req.parseBody({ all: true }); await garanteArquivos(db);
  const nv = parseInt(b.processo, 10), p = nv ? await db.prepare('SELECT * FROM processos WHERE numero=?').bind(nv).first() : null;
  if (!p) return falha(c, 'Informe o número de um processo existente.');
  const mid = parseInt(b.ministro, 10) || p.relator_id;
  const m = mid ? await db.prepare('SELECT * FROM ministros WHERE id=?').bind(mid).first() : null;
  if (!m) return falha(c, 'O processo ainda não tem relator(a): escolha o gabinete.');
  const anx = await anexosDe(c, b); if (!anx.length) return falha(c, 'Anexe ao menos um arquivo ou link.');
  const desc = txt(b.descricao, 200) || null, agoraIso = agora();
  await db.batch(anx.map(([t, url]) => db.prepare('INSERT INTO autos_acautelados(ministro_id,processo_id,titulo,descricao,url,criado,por) VALUES(?,?,?,?,?,?,?)').bind(m.id, p.id, t, desc, url, agoraIso, c.get('u').nick)));
  await log(c, 'acautelou autos', `${PROC(p)} → gabinete ${m.nome}: ${anx.map(x => x[0]).join('; ')}`);
  return volta(c, '/admin/autos', `${anx.length} item(ns) acautelado(s) no gabinete ${MIN(m.nome)}.`);
});
app.post('/admin/autos/:id/remover', async c => {
  const db = c.env.DB, a = await db.prepare('SELECT a.*, p.numero, p.classe, p.localizacao FROM autos_acautelados a JOIN processos p ON p.id=a.processo_id WHERE a.id=?').bind(parseInt(c.req.param('id'), 10)).first();
  if (!a) return falha(c, 'Item não encontrado.');
  const arq = /^arquivo:(\d+)$/.exec(a.url);
  await db.batch([db.prepare('DELETE FROM autos_acautelados WHERE id=?').bind(a.id), ...(arq ? [db.prepare('DELETE FROM arquivo_partes WHERE arquivo_id=?').bind(+arq[1]), db.prepare('DELETE FROM arquivos WHERE id=?').bind(+arq[1])] : [])]);
  await log(c, 'removeu autos acautelados', `${PROC(a)}: ${a.titulo}`);
  return volta(c, '/admin/autos', 'Item removido.');
});

// ---------- Possível prevenção: distribuição feita pela administração ----------
app.get('/admin/distribuicao', async c => {
  const db = c.env.DB;
  const pend = (await db.prepare("SELECT p.* FROM processos p WHERE p.relator_id IS NULL AND p.prevencao IS NOT NULL ORDER BY p.numero").all()).results;
  const extra = String(await cfgGet(db, 'prevencao_avisar') || '');
  const ids = String(c.env.ADMIN_IDS || '').split(',').map(x => x.trim()).filter(Boolean);
  return pagina(c, 'Distribuições pendentes', 'Administração', html`<div class="cd"><h2>Processos aguardando distribuição por possível prevenção</h2>${pend.length ? html`<div class="sc"><table class="tp"><thead><tr><th>Processo</th><th>Assunto</th><th>Possível prevenção</th><th>Autuação</th><th>Ação</th></tr></thead><tbody>${pend.map(p => html`<tr><td class="tp-n"><a href="/processo/${p.numero}">${PROC(p)}</a></td><td>${p.assunto}</td><td>${p.prevencao}</td><td>${quandoRp(p.autuado_em)}</td><td><form method="post" action="/processo/${p.numero}/prevencao/reconhecer" class="acoes" style="align-items:end"><input name="prevento" type="number" min="1" required placeholder="nº do prevento" style="width:130px"><button class="btn">Reconhecer</button></form><form method="post" action="/processo/${p.numero}/prevencao/afastar" style="margin-top:4px"><button class="bs">Afastar e sortear</button></form></td></tr>`)}</tbody></table></div>` : html`<p class="vazio">Nenhum processo aguardando distribuição.</p>`}<p class="nt">Reconhecer a prevenção coloca automaticamente como relator(a) quem relata o processo prevento. Afastar a prevenção faz o sorteio normal (com a compensação de carga).</p></div>
<div class="cd"><h2>Quem é avisado</h2><p>Cada protocolo com possível prevenção gera uma mensagem direta no Discord, enviada pelo bot, aos administradores do site (${ids.length} configurado(s)) e aos IDs extras abaixo.</p><form method="post" action="/admin/distribuicao/avisos"><label>IDs extras do Discord (separados por vírgula)<input name="ids" value="${extra}" maxlength="300" placeholder="ex.: 123456789012345678, 234567890123456789"></label><button class="btn" style="margin-top:8px">Salvar</button></form></div>`, 200, { h1: 'Distribuições pendentes' });
});
app.post('/admin/distribuicao/avisos', async c => {
  const b = await c.req.parseBody(), ids = String(b.ids || '').split(/[,\s]+/).map(x => x.trim()).filter(Boolean);
  if (ids.some(x => !/^\d{17,20}$/.test(x))) return falha(c, 'Os IDs do Discord têm só números (17 a 20 dígitos).');
  await cfgSet(c.env.DB, 'prevencao_avisar', ids.join(',')).run();
  await log(c, 'alterou os avisos de prevenção', ids.join(', ') || '(nenhum extra)');
  return volta(c, '/admin/distribuicao', 'Avisos atualizados.');
});
app.post('/processo/:n/prevencao/reconhecer', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), b = await c.req.parseBody();
  const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first();
  if (!p) return falha(c, 'Processo não encontrado.');
  if (!aguardaPrev(p)) return falha(c, 'Este processo não está aguardando distribuição por prevenção.');
  const nv = parseInt(b.prevento, 10), pv = nv ? await db.prepare('SELECT p.*, m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.numero=?').bind(nv).first() : null;
  if (!pv) return falha(c, 'Informe o número de um processo existente como prevento.');
  if (pv.id === p.id) return falha(c, 'O processo não pode ser prevento de si mesmo.');
  if (!pv.relator_id) return falha(c, `O processo ${PROC(pv)} ainda não tem relator(a); distribua-o primeiro.`);
  const r = await db.prepare('UPDATE processos SET relator_id=? WHERE id=? AND relator_id IS NULL').bind(pv.relator_id, p.id).run();
  if (r.meta && r.meta.changes === 0) return falha(c, 'O processo já foi distribuído por outra pessoa.');
  await db.batch([
    mov(db, p.id, 'DISTRIBUÍDO POR PREVENÇÃO', `Relator(a): ${MIN(pv.relator)}, por prevenção ao processo ${PROC(pv)}.`, 'SISTEMA PJe'),
    ...concluiStmts(db, mov, { processoId: p.id, ministroId: pv.relator_id, urgente: !!p.liminar, resp: 'SISTEMA PJe' }),
  ]);
  await log(c, 'reconheceu prevenção', `${p.classe} ${NUM(p.numero)} → prevento ${PROC(pv)}; relator(a): ${pv.relator}`);
  return volta(c, '/processo/' + n, 'Prevenção reconhecida: o processo foi distribuído ao(à) relator(a) do prevento.');
});
app.post('/processo/:n/prevencao/afastar', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10);
  const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first();
  if (!p) return falha(c, 'Processo não encontrado.');
  if (!aguardaPrev(p)) return falha(c, 'Este processo não está aguardando distribuição por prevenção.');
  const rel = await sorteiaRelator(c);
  if (!rel) return falha(c, 'Não há ministros ativos para o sorteio.');
  const r = await db.prepare('UPDATE processos SET relator_id=? WHERE id=? AND relator_id IS NULL').bind(rel.id, p.id).run();
  if (r.meta && r.meta.changes === 0) return falha(c, 'O processo já foi distribuído por outra pessoa.');
  await db.batch([
    mov(db, p.id, 'PREVENÇÃO AFASTADA', 'A administração afastou a possível prevenção; o processo segue para sorteio.', 'SISTEMA PJe'),
    mov(db, p.id, 'DISTRIBUÍDO POR SORTEIO', 'Relator(a): ' + MIN(rel.nome) + '.', 'SISTEMA PJe'),
    ...concluiStmts(db, mov, { processoId: p.id, ministroId: rel.id, urgente: !!p.liminar, resp: 'SISTEMA PJe' }),
  ]);
  await log(c, 'afastou prevenção', `${p.classe} ${NUM(p.numero)} → sorteado: ${rel.nome}`);
  return volta(c, '/processo/' + n, 'Prevenção afastada: processo sorteado.');
});
app.post('/processo/:n/redistribuir', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), b = await c.req.parseBody();
  const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first(), m = await db.prepare('SELECT * FROM ministros WHERE id=?').bind(b.ministro).first();
  if (!p || !m) return falha(c, 'Processo ou ministro não encontrado.');
  const j = txt(b.justificativa, 300); if (!j) return falha(c, 'Informe a justificativa.');
  const cc = await abertoDe(db, p.id);   // se os autos estavam conclusos ao relator anterior, passam a estar conclusos ao novo
  await db.batch([db.prepare('UPDATE processos SET relator_id=? WHERE id=?').bind(m.id, p.id), mov(db, p.id, 'REDISTRIBUÍDO', `Novo relator(a): ${MIN(m.nome)}. Justificativa: ${j}`, 'SISTEMA PJe'), ...(cc ? [db.prepare('UPDATE conclusos SET ministro_id=? WHERE id=?').bind(m.id, cc.id), mov(db, p.id, TIT_CONCLUSOS, null, RESP_SECRETARIA)] : [])]);
  await log(c, 'redistribuiu', `${p.classe} ${NUM(p.numero)} → ${m.nome}: ${j}`); return volta(c, '/processo/' + n, 'Processo redistribuído.');
});

registraSessoes(app, { falha, volta, txt, mov, log, podeVer, agora });
registraDespacho(app, { volta, mov, log, podeVer });
registraConclusos(app, { falha, volta, log, mov, quandoRp });
registraComunicacoes(app, { volta, mov, log });
registraBot(app, { volta, log });
registraPub(app, { volta, log, falha });
registraExportar(app, { podeVer, etiquetas, perfilCom, rotulosDe, garanteArquivos });

// fetch = o site; scheduled = rede de segurança do bot de DMs (cron de 1 em 1 minuto, ver wrangler.toml)
export default { fetch: app.fetch, scheduled: (_ev, env, ctx) => { ctx.waitUntil(entregaFila(env).catch(e => console.error('bot-dm', e && e.message))); ctx.waitUntil(publica(env).catch(e => console.error('discord-pub', e && e.message))); } };
