import { Hono } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { html, raw, fmt, limpa, sorteia, assina, confere } from './util.js';
import { registraSessoes, garanteSessoes, fotosMap, fotoImg, votosPendentes, pautaDoProcesso, painelPauta, quantosAptos } from './sessoes.js';
import { pagina, tag, rte, sigiloTag, MIN, NUM, RESP, respHtml, FUNCOES, CLASSES, classeInfo, nomeClasse, polosDe, POLOS_JSON, comboClasse, ico, papel, oabOk, oabNorm, oabTxt } from './layout.js';

const app = new Hono();
const arr = v => v == null ? [] : Array.isArray(v) ? v : [v];
const txt = (s, n = 300) => String(s || '').replace(/\|/g, '').trim().slice(0, n);
const up = (s, n = 120) => txt(s, n).toUpperCase();
const isAdmin = (env, id) => (env.ADMIN_IDS || '').split(',').map(x => x.trim()).filter(Boolean).includes(id);
const agora = () => new Date().toISOString();
const volta = (c, url, ok, erro) => c.redirect(url + (ok ? '?ok=' + encodeURIComponent(ok) : erro ? '?erro=' + encodeURIComponent(erro) : ''), 303);
const falha = (c, msg) => pagina(c, 'Atenção', 'Aviso', html`<div class="cd"><h2>Não foi possível concluir</h2><p>${msg}</p><button class="bs" data-back>Voltar e corrigir</button></div>`, 400);
const SITUACOES = ['Em andamento', 'Julgado', 'Arquivado', 'Suspenso'];
const STATUS = ['ativo', 'ausente', 'impedido', 'vago'];
const TITULOS_MIN = ['DESPACHO', 'DECISÃO MONOCRÁTICA', 'DECISÃO LIMINAR', 'EXTINÇÃO SEM RESOLUÇÃO DO MÉRITO', 'OUTRO'];

// Acrescenta um andamento (usar dentro de db.batch)
const mov = (db, pid, t, d, r, cont) => db.prepare('INSERT INTO andamentos(processo_id,seq,quando,titulo,descricao,responsavel,conteudo) VALUES(?,(SELECT COALESCE(MAX(seq),0)+1 FROM andamentos WHERE processo_id=?),?,?,?,?,?)').bind(pid, pid, agora(), t, d || null, r, cont || null);
const log = (c, acao, det) => c.env.DB.prepare('INSERT INTO logs(quando,admin_id,acao,detalhes) VALUES(?,?,?,?)').bind(agora(), c.get('u').id, acao, det || '').run();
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
      const f = await c.env.DB.prepare("SELECT nome FROM arquivos WHERE id=? AND dono=? AND completo=1 AND NOT EXISTS(SELECT 1 FROM anexos WHERE url='arquivo:'||arquivos.id) AND NOT EXISTS(SELECT 1 FROM voto_anexos WHERE arquivo_id=arquivos.id)").bind(+url.slice(8), c.get('u').id).first();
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
  return u.perfis.some(x => x.id === p.perfil_id);
}
const podeSigilo = (u, p) => u && (u.admin || (u.ministro && (u.ministro.id === p.relator_id || u.ministro.presidente)));
const etiquetas = p => html`${p.liminar ? tag('LIMINAR') : ''}${(p.etiquetas || '').split(',').map(x => x.trim()).filter(Boolean).map(x => tag(x.toUpperCase(), 'r'))}`;

// ---------- Notificações: movimentações dos meus processos que não fui eu quem fez ----------
const corte30 = () => new Date(Date.now() - 30 * 864e5).toISOString();
let tabNotif;
const garanteNotif = db => tabNotif ||= db.prepare('CREATE TABLE IF NOT EXISTS notif(discord_id TEXT PRIMARY KEY, ate TEXT NOT NULL)').run().catch(e => { tabNotif = null; throw e; });
function condNotif(u) {
  const ids = u.perfis.map(x => x.id), mid = u.ministro ? u.ministro.id : -1;
  if (!ids.length && mid < 0) return null;
  const meus = [...u.perfis.map(x => x.nome), ...(u.ministro ? [MIN(u.ministro.nome)] : [])];
  return { sql: `(p.relator_id=? ${ids.length ? 'OR p.perfil_id IN (' + ids.map(() => '?').join(',') + ')' : ''}) AND substr(a.responsavel,1,instr(a.responsavel||'|','|')-1) NOT IN (${meus.map(() => '?').join(',')})`, b: [mid, ...ids, ...meus] };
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
  return (await db.prepare(`SELECT a.*,p.classe,p.numero FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE ${q.sql} AND a.quando > ? ORDER BY a.quando DESC, a.id DESC LIMIT ${limite}`).bind(...q.b, corte30()).all()).results;
}
const meusProcessos = async (db, u) => {
  const ids = u.perfis.map(x => x.id), mid = u.ministro ? u.ministro.id : -1;
  return (await db.prepare(`SELECT p.*,m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.relator_id=? ${ids.length ? 'OR p.perfil_id IN (' + ids.map(() => '?').join(',') + ')' : ''} ORDER BY p.numero DESC`).bind(mid, ...ids).all()).results;
};

// ---------- Sessão, proteção e cabeçalhos ----------
app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (c.req.method === 'POST') { const o = c.req.header('origin'); if (!o || new URL(o).host !== url.host) return c.text('Requisição recusada.', 403); }
  const tok = getCookie(c, 'sid'); const s = tok && c.env.SESSION_SECRET && !url.pathname.startsWith('/foto/') ? await confere(tok, c.env.SESSION_SECRET) : null;
  let u = null;
  if (s) {
    // Quem é administrador entra como jogador comum. O modo administrativo é outro acesso (botão no menu),
    // com a identidade do Discord (sem cadastro) e sem perfil de advogado/ministro.
    const ehAdmin = isAdmin(c.env, s.id), modo = ehAdmin && !!s.adm;
    u = { id: s.id, nick: s.nome, nome: s.nome, ehAdmin, admin: modo, oab: !!s.oab, perfis: [], ministro: null, pendente: false, naoLidas: 0, teste: null };
    const como = ehAdmin && !modo && typeof s.como === 'string' ? /^(adv|min):(\d+)$/.exec(s.como) : null;
    if (como) {
      // Modo de teste: o administrador vê o site como um advogado ou ministro já cadastrado
      if (como[1] === 'adv') { const x = await c.env.DB.prepare('SELECT * FROM perfis WHERE id=?').bind(+como[2]).first(); if (x) { u.perfis = [x]; u.nome = x.nome; u.teste = { tipo: 'adv', nome: x.nome }; } }
      else { const x = await c.env.DB.prepare('SELECT * FROM ministros WHERE id=?').bind(+como[2]).first(); if (x) { u.ministro = x; u.nome = x.nome; u.teste = { tipo: 'min', nome: MIN(x.nome) }; } }
    }
    if (u.teste) { if (c.req.method === 'GET' && !/^\/(upload|arquivo\/)/.test(url.pathname)) { try { u.naoLidas = await contaNaoLidas(c.env.DB, u); } catch { u.naoLidas = 0; } } }
    else if (!modo) {
      u.perfis = (await c.env.DB.prepare('SELECT * FROM perfis WHERE discord_id=?').bind(s.id).all()).results;
      u.ministro = await c.env.DB.prepare('SELECT * FROM ministros WHERE discord_id=?').bind(s.id).first();
      // Nome exibido: o do cadastro interno (nunca o apelido do Discord, quando já houver cadastro)
      const p0 = u.perfis.find(x => !x.npc) || u.perfis[0];
      u.nome = p0 ? p0.nome : u.ministro ? u.ministro.nome : s.nome;
      // Precisa concluir o cadastro interno (nome e OAB)?
      u.pendente = u.perfis.some(x => !x.npc && !oabOk(x.oab)) || (!u.ehAdmin && !u.ministro && !u.perfis.length);
      if (!u.pendente && c.req.method === 'GET' && !/^\/(upload|arquivo\/)/.test(url.pathname)) { try { u.naoLidas = await contaNaoLidas(c.env.DB, u); } catch { u.naoLidas = 0; } }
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
app.get('/sair', c => { deleteCookie(c, 'sid', { path: '/' }); return c.redirect('/'); });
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
const tabelaProc = rows => html`<div class="sc"><table><tr><th>Processo</th><th>Assunto</th><th>Relator(a)</th><th>Autuação</th><th>Situação</th></tr>${rows.map((p, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td><a href="/processo/${p.numero}"><b>${p.classe} ${NUM(p.numero)}</b></a></td><td>${p.sigilo === 'publico' ? p.assunto : 'Conteúdo restrito'}</td><td>${MIN(p.relator)}</td><td>${fmt(p.autuado_em)}</td><td>${sigiloTag(p.sigilo)}${etiquetas(p)}${tag(p.situacao.toUpperCase(), 'b')}</td></tr>`)}</table></div>`;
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
  return pagina(c, 'Consulta processual', 'Consulta processual', html`<div class="cd"><form class="pq" method="get" action="/pesquisa" style="display:flex;flex-wrap:wrap;border:1px solid #8a998d;border-radius:6px;overflow:hidden;background:#fff"><select id="tipo" name="tipo" aria-label="Tipo de pesquisa" style="margin:0;border:0;border-right:1px solid #cfd8d1;border-radius:0;width:auto;min-width:220px">${opt('classe_numero', 'Por Classe e Número', tipo)}${opt('numero_unico', 'Por Número Único', tipo)}${opt('parte', 'Por Parte', tipo)}${opt('advogado', 'Por Advogado', tipo)}</select>${comboClasse({ valor: classe, outro: false, obrigatorio: false, id: 'cls', placeholder: 'Classe', estilo: 'min-width:300px;margin:0;border:0;border-right:1px solid #cfd8d1;border-radius:0;align-self:stretch' })}<input id="q" name="q" value="${q}" aria-label="Pesquisa" style="margin:0;border:0;border-radius:0;flex:1 1 240px;min-width:0"><button class="btn" style="border-radius:0">Pesquisar</button></form></div><div class="cd"><h2>${w.length ? 'Resultado da pesquisa' : 'Processos recentes'}</h2>${rows.length ? tabelaProc(rows) : html`<p class="vazio">Nenhum processo encontrado.</p>`}</div>`);
}
app.get('/pesquisa', pesquisa);

const tile = (ic, n, rot, href, alerta) => html`<a class="sx ${alerta ? 'al' : ''}" href="${href}">${ico(ic)}<span><b>${n}</b><small>${rot}</small></span></a>`;
const itemMov = (a, nv) => html`<div class="nf ${nv ? 'nv' : ''}"><span class="nd" aria-hidden="true"></span><div class="nx"><a href="/processo/${a.numero}"><b>${a.classe} ${NUM(a.numero)}</b></a> <span class="ev">${a.titulo}</span>${a.descricao ? html`<div>${a.descricao}</div>` : ''}<small class="fn">${fmt(a.quando)} · ${String(a.responsavel).split('|')[0]}${nv ? ' · nova' : ''}</small></div></div>`;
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
  return pagina(c, 'Notificações', 'Notificações', html`<div class="cd">${movs.length ? movs.map(a => itemMov(a, a.quando > lim)) : html`<p class="vazio">Nenhuma movimentação nos últimos 30 dias nos seus processos.</p>`}</div>`, 200, { sub: 'Movimentações dos seus processos nos últimos 30 dias. As novas aparecem destacadas.' });
});

// ---------- Processo ----------
app.get('/processo/:n', async c => {
  const db = c.env.DB, u = c.get('u'), n = parseInt(c.req.param('n'), 10);
  const p = await db.prepare('SELECT p.*,m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.numero=?').bind(n).first();
  if (!p) return pagina(c, 'Processo não encontrado', 'Processo', html`<div class="cd">Processo não encontrado.</div>`, 404);
  const ver = podeVer(u, p), titulo = `${p.classe} ${NUM(p.numero)}`;
  let lib0 = null;
  const topo = (extra = '') => html`<div class="ph"><div style="font-size:12px">${nomeClasse(p.classe).toUpperCase()} – Autuado em ${fmt(p.autuado_em)}</div><h1 style="margin:2px 0 8px;font-size:26px">${titulo}</h1>${sigiloTag(p.sigilo)}${etiquetas(p)}${tag(p.situacao.toUpperCase(), 'b')}${lib0 ? tag(lib0.tipo === 'referendo' ? 'REFERENDO DE CAUTELAR' : 'LIBERADO PARA JULGAMENTO', 'g') : ''}<div style="margin-top:8px">Relator(a): ${MIN(p.relator)}</div>${extra}</div>`;
  const OPC = { h1: '', crumb: 'Processo ' + titulo };
  if (!ver) return pagina(c, titulo, 'Processo', html`${topo()}<div class="cd"><h2>Processo em ${p.sigilo === 'absoluto' ? 'sigilo absoluto' : 'segredo de justiça'}</h2><p>O conteúdo é restrito às partes, aos advogados habilitados, à relatoria, à presidência e à administração.</p></div>`, 200, OPC);
  const partes = (await db.prepare('SELECT * FROM partes WHERE processo_id=? ORDER BY id').bind(p.id).all()).results;
  const adv = p.perfil_id ? await db.prepare('SELECT * FROM perfis WHERE id=?').bind(p.perfil_id).first() : null;
  const lista = polo => partes.filter(x => x.polo === polo).map(x => x.nome).join(' / ') || '–';
  const ands = (await db.prepare('SELECT * FROM andamentos WHERE processo_id=? ORDER BY seq DESC').bind(p.id).all()).results;
  await garanteArquivos(db);
  const anx = (await db.prepare("SELECT x.* FROM anexos x WHERE x.andamento_id IN (SELECT id FROM andamentos WHERE processo_id=?) ORDER BY x.id").bind(p.id).all()).results;
  const rot = rotulosDe(p.classe);
  const partesHtml = html`<div class="gr" style="margin-top:12px;font-size:13px">${rot.a ? html`<div><small>${rot.a.toUpperCase()}</small><br><b>${lista('autor')}</b></div>` : ''}${rot.p ? html`<div><small>${rot.p.toUpperCase()}</small><br><b>${lista('requerido')}</b></div>` : ''}<div><small>ADV.(A/S)</small><br><b>${adv ? adv.nome + (adv.oab ? ' (' + oabTxt(adv.oab) + ')' : '') : '–'}</b></div></div>`;
  const eAdm = !!(u && u.admin), vazio = raw('<td></td>');
  const linhas = ands.map((a, i) => {
    const ax = anx.filter(x => x.andamento_id === a.id);
    return html`<tr class="${i % 2 ? 'z' : ''}"><td class="sq">${ax.length ? html`<button type="button" class="tgl" data-sub="${a.id}" aria-expanded="true" aria-label="Mostrar ou ocultar os arquivos da movimentação ${a.seq}"></button>` : ''}${a.seq}</td><td>${fmt(a.quando)}</td><td><span class="ev">${a.titulo}</span><br>${a.descricao || ''}${a.conteudo ? html`<details class="mm"><summary>Ver conteúdo</summary><div class="ct">${raw(limpa(a.conteudo))}</div></details>` : ''}</td><td>${respHtml(a.responsavel)}</td>${eAdm ? html`<td class="ac"><form class="il" method="post" action="/processo/${p.numero}/andamento/${a.id}/excluir" data-confirma="Excluir a movimentação ${a.seq} (${a.titulo})? Os arquivos dela também serão apagados e as movimentações seguintes serão renumeradas."><button class="bl">Excluir</button></form></td>` : ''}</tr>${ax.map((x, j) => html`<tr class="sub" data-m="${a.id}"><td class="sq">${a.seq}.${j + 1}</td>${vazio}<td>${/^arquivo:\d+$/.test(x.url) ? html`Arquivo: <a href="/arquivo/${x.url.slice(8)}" target="_blank" rel="noopener" data-arq>${x.titulo}</a>` : html`Link: <a href="${x.url}" target="_blank" rel="noopener noreferrer">${x.titulo}</a>`}</td>${vazio}${eAdm ? vazio : ''}</tr>`)}`;
  });
  // Ferramentas por perfil
  const eRel = u && u.ministro && (u.ministro.id === p.relator_id);
  const ePart = u && u.perfis.some(x => x.id === p.perfil_id);
  const links = ANEXOS_UI;
  const sig = podeSigilo(u, p) ? html`<div class="cd"><h2>Nível de sigilo</h2><form class="il" method="post" action="/processo/${p.numero}/sigilo"><select name="nivel" aria-label="Nível de sigilo"><option value="publico" ${p.sigilo === 'publico' ? 'selected' : ''}>Público</option><option value="segredo" ${p.sigilo === 'segredo' ? 'selected' : ''}>Segredo de justiça</option><option value="absoluto" ${p.sigilo === 'absoluto' ? 'selected' : ''}>Sigilo absoluto</option></select><button class="bs">Alterar</button></form></div>` : '';
  const movForm = (u && (u.admin || eRel || ePart)) ? html`<div class="cd"><h2>${u.admin ? 'Lançar movimentação (administração)' : eRel ? 'Lançar movimentação' : 'Peticionar'}</h2><form method="post" action="/processo/${p.numero}/movimentar"><div class="bx">${u.admin ? html`<label>Atuar como (nome; vazio = SISTEMA PJe)<input name="responsavel"></label><label>Função de quem atua (ex.: Procurador-Geral da República)<input name="funcao" list="funcoes"></label><datalist id="funcoes">${FUNCOES.map(x => html`<option value="${x}"></option>`)}</datalist>` : ''}${eRel && !u.admin ? html`<label>Tipo<select name="titulo_sel">${TITULOS_MIN.map(x => html`<option>${x}</option>`)}</select></label>` : ''}<label>${eRel && !u.admin ? 'Título (se “Outro”)' : 'Título da movimentação'}<input name="titulo_livre"></label>${u.admin ? html`<label>Descrição curta<input name="descricao"></label>` : ''}</div>${rte('conteudo', 'Conteúdo')}${links}<button class="btn">Lançar</button></form></div>` : '';
  const adm = u && u.admin ? await painelAdminProcesso(db, p, partes) : '';
  let sv = '', pp = '';
  try { const r = await painelPauta(db, u, p); lib0 = r.lib; pp = r.html; } catch { pp = ''; }
  try { const pa = await pautaDoProcesso(db, p.id); if (pa.length) sv = html`<div class="cd"><h2>Sessões virtuais</h2>${pa.map(x => html`<p style="margin:0 0 6px"><a href="/sessoes/${x.sid}/item/${x.id}">Sessão Virtual ${x.numero}/${x.ano}</a> – ${x.status === 'julgado' ? 'julgado' : x.status === 'em_julgamento' ? (x.sstatus === 'aberta' ? 'em votação' : x.sstatus === 'agendada' ? 'em pauta' : 'encerrada') : x.status}</p>`)}</div>`; } catch { sv = ''; }
  return pagina(c, titulo, 'Processo', html`${topo(partesHtml)}<div class="cd"><h2>Andamentos</h2><div class="sc"><table><tr><th>Seq.</th><th>Data/hora</th><th>Movimentação</th><th>Responsável</th>${eAdm ? raw('<th>Ações</th>') : ''}</tr>${linhas}</table></div></div>${pp}${sv}${movForm}${sig}${adm}`, 200, OPC);
});
async function painelAdminProcesso(db, p, partes) {
  const mins = (await db.prepare("SELECT * FROM ministros WHERE status!='vago' ORDER BY nome").all()).results;
  const ls = polo => partes.filter(x => x.polo === polo).map(x => x.nome).join('\n');
  const rot = rotulosDe(p.classe);
  return html`<details class="cd mm"><summary>Retificar dados (administração)</summary><form method="post" action="/processo/${p.numero}/retificar" data-polos="${POLOS_JSON}" style="margin-top:12px"><div class="bx"><label>Classe${comboClasse({ valor: p.classe })}</label><label>Assunto<input name="assunto" value="${p.assunto}"></label><div data-polo-a><label><span data-lab-a>${rot.a || 'Requerente'}</span> – um por linha<textarea name="autores" rows="2">${ls('autor')}</textarea></label></div><div data-polo-p><label><span data-lab-p>${rot.p || 'Requerido'}</span> – um por linha<textarea name="requeridos" rows="2">${ls('requerido')}</textarea></label></div><label>Etiquetas (separadas por vírgula, ex.: RÉU PRESO)<input name="etiquetas" value="${p.etiquetas}"></label><label>Situação<select name="situacao">${SITUACOES.map(x => html`<option ${x === p.situacao ? 'selected' : ''}>${x}</option>`)}</select></label><label>Pedido de liminar<select name="liminar"><option value="0">Não</option><option value="1" ${p.liminar ? 'selected' : ''}>Sim</option></select></label></div>${rte('sintese', 'Síntese dos fatos', p.sintese)}${rte('pedido', 'Pedido', p.pedido)}<button class="btn">Salvar retificação</button></form></details><details class="cd mm"><summary>Redistribuir (administração)</summary><form class="il" method="post" action="/processo/${p.numero}/redistribuir" style="margin-top:12px"><select name="ministro" aria-label="Novo relator">${mins.map(m => html`<option value="${m.id}">${MIN(m.nome)}</option>`)}</select><input name="justificativa" placeholder="Justificativa" aria-label="Justificativa" required style="min-width:280px"><button class="bs">Redistribuir</button></form></details>`;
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
  const eRel = u.ministro && u.ministro.id === p.relator_id, perfil = u.perfis.find(x => x.id === p.perfil_id), livre = up(b.titulo_livre);
  let titulo, resp, desc = null;
  if (u.admin) {
    titulo = livre; desc = txt(b.descricao, 300);
    const nomeAtor = up(b.responsavel), funcao = txt(b.funcao, 60);
    if (nomeAtor && !funcao) return falha(c, 'Informe a função de quem atua (ex.: Procurador-Geral da República, Advogado, Ministro).');
    resp = nomeAtor ? RESP(nomeAtor, funcao) : 'SISTEMA PJe';
  }
  else if (eRel) { const sel = txt(b.titulo_sel, 80); titulo = sel === 'OUTRO' ? livre : sel; resp = RESP(MIN(u.ministro.nome), u.ministro.presidente ? 'Presidente do STF' : 'Ministro'); }
  else if (perfil) { titulo = livre || 'PETIÇÃO'; resp = RESP(perfil.nome, 'Advogado'); }
  else return c.text('Acesso negado.', 403);
  if (!titulo) return falha(c, 'Informe o título da movimentação.');
  const anx = await anexosDe(c, b);
  const r = { id: (await mov(db, p.id, titulo, desc, resp, limpa(b.conteudo || '')).run()).meta.last_row_id };
  const ax = salvaAnexos(db, r.id, anx); if (ax.length) await db.batch(ax);
  await logTeste(c, 'movimentou', `${p.classe} ${NUM(p.numero)}: ${titulo}`);
  if (u.admin) await log(c, 'movimentou', `${p.classe} ${NUM(p.numero)}: ${titulo} (como ${resp.replace('|', ', ')})`);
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
  const corte = new Date(Date.now() - 864e5).toISOString(), sem = "criado<? AND NOT EXISTS(SELECT 1 FROM anexos WHERE url='arquivo:'||arquivos.id) AND NOT EXISTS(SELECT 1 FROM voto_anexos WHERE arquivo_id=arquivos.id)";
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
  await garanteSessoes(db);
  return db.prepare("SELECT f.nome AS arq_nome, f.mime, f.tamanho, a.titulo AS anexo_titulo, 1 AS de_voto, p.* FROM arquivos f JOIN voto_anexos a ON a.arquivo_id=f.id JOIN pauta i ON i.id=a.pauta_id JOIN processos p ON p.id=i.processo_id WHERE f.id=? AND f.completo=1").bind(id).first();
}
app.get('/arquivo/:id', async c => {
  const u = c.get('u'), id = parseInt(c.req.param('id'), 10);
  const r = await arquivoDoProcesso(c, id);
  if (!r) return pagina(c, 'Arquivo não encontrado', 'Arquivo', html`<div class="cd">Arquivo não encontrado.</div>`, 404);
  // Voto em sessão virtual: mesma regra da tela do voto (partes, relatoria, presidência e administração, e também os demais ministros)
  if (!(podeVer(u, r) || (r.de_voto && u && (u.ministro || u.admin)))) return pagina(c, 'Acesso restrito', 'Arquivo', html`<div class="cd"><h2>Acesso restrito</h2><p>O conteúdo deste processo é restrito às partes, aos advogados habilitados, à relatoria, à presidência e à administração.</p><a class="bs" href="/processo/${r.numero}">Voltar ao processo</a></div>`, 403);
  const m = r.mime, pdf = m === 'application/pdf', n = nPartes(r.tamanho), db = c.env.DB;
  // O que o navegador sabe mostrar abre na hora; o resto é baixado.
  const inline = pdf || /^(image\/(jpeg|png|gif|webp)|text\/plain|audio\/|video\/)/.test(m);
  const ext = (/\.[A-Za-z0-9]{1,8}$/.exec(r.arq_nome) || [''])[0];
  const nomeBase = String(r.anexo_titulo || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || r.arq_nome.replace(/\.[^.]+$/, '');
  const nomeArq = ext && nomeBase.toLowerCase().endsWith(ext.toLowerCase()) ? nomeBase : nomeBase + ext;
  const ascii = nomeArq.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  let i = 0;
  const corpo = new ReadableStream({
    async pull(ctrl) {
      try {
        const x = await db.prepare('SELECT dados FROM arquivo_partes WHERE arquivo_id=? AND n=?').bind(id, i).first();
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
app.get('/protocolar', c => {
  const u = c.get('u'); if (!u) return c.redirect('/login');
  if (u.pendente) return c.redirect('/cadastro');
  if (!u.perfis.length) return falha(c, 'Apenas advogados cadastrados podem protocolar ações.');
  return pagina(c, 'Protocolo', 'Nova ação', html`<form method="post" action="/protocolar" data-polos="${POLOS_JSON}"><div class="cd"><h2>1. Dados do processo</h2><div class="gr"><label>Classe${comboClasse()}</label><label>Assunto<input name="assunto" required></label><label>Pedido de liminar<select name="liminar"><option value="0">Não</option><option value="1">Sim</option></select></label></div></div><div class="cd"><h2>2. Partes</h2><div class="bx"><div data-polo-a><label><span data-lab-a>Requerente</span><input name="autor"></label></div><div data-polo-p><label><span data-lab-p>Requerido</span><span class="fx"><input id="req"><button type="button" class="bs" id="addreq">Adicionar</button></span></label><div id="reqs" style="margin-bottom:12px"></div></div><label>Advogado(a)<select name="perfil_id">${u.perfis.map(x => html`<option value="${x.id}">${x.nome}${x.oab ? ' (' + oabTxt(x.oab) + ')' : ''}</option>`)}</select></label></div></div><div class="cd"><h2>3. Síntese dos fatos e pedido</h2>${rte('sintese', 'Síntese dos fatos')}${rte('pedido', 'Pedido')}</div><div class="cd"><h2>4. Documentos e provas</h2>${ANEXOS_UI}</div><div class="cd"><h2>5. Petição em texto (opcional)</h2>${rte('peticao', 'Petição')}<p class="nt">No processo, a petição aparece minimizada; o conteúdo abre ao clicar na movimentação.</p></div><button class="btn">Protocolar</button></form>`);
});
app.post('/protocolar', async c => {
  const u = c.get('u'), db = c.env.DB; if (!u) return c.text('Acesso negado.', 403);
  const b = await c.req.parseBody({ all: true });
  if (u.pendente) return c.redirect('/cadastro');
  const perfil = u.perfis.find(x => String(x.id) === String(b.perfil_id));
  const classe = classeDe(b);
  const assunto = txt(b.assunto, 200), rot = rotulosDe(classe);
  const autor = rot.a ? up(b.autor, 200) : '', reqs = rot.p ? arr(b.requerido).map(x => up(x, 200)).filter(Boolean) : [];
  if (!perfil) return falha(c, 'Advogado inválido.');
  if (!classe) return falha(c, 'Escolha a classe do processo.');
  if (!assunto || !txt(b.sintese, 10).replace(/<[^>]*>/g, '').trim()) return falha(c, 'Preencha o assunto e a síntese dos fatos.');
  if (rot.a && !autor) return falha(c, `Informe o polo ativo (${rot.a}).`);
  if (rot.p && !reqs.length) return falha(c, `Informe ao menos um nome no polo passivo (${rot.p}).`);
  const anx = await anexosDe(c, b);
  const mins = (await db.prepare("SELECT * FROM ministros WHERE status='ativo'").all()).results;
  const rel = mins.length ? sorteia(mins) : null;
  const sint = limpa(b.sintese), ped = limpa(b.pedido || ''), pet = limpa(b.peticao || '');
  const p = await db.prepare('INSERT INTO processos(numero,classe,assunto,sintese,pedido,liminar,sigilo,relator_id,perfil_id,autuado_em) VALUES((SELECT COALESCE(MAX(numero),0)+1 FROM processos),?,?,?,?,?,?,?,?,?) RETURNING id,numero').bind(classe, assunto, sint, ped, b.liminar === '1' ? 1 : 0, 'segredo', rel ? rel.id : null, perfil.id, agora()).first();
  const conteudo = `<p><b>Síntese dos fatos</b></p>${sint}${ped ? '<p><b>Pedido</b></p>' + ped : ''}${pet ? '<p><b>Petição</b></p>' + pet : ''}`;
  const a1 = await db.prepare('INSERT INTO andamentos(processo_id,seq,quando,titulo,descricao,responsavel,conteudo) VALUES(?,1,?,?,?,?,?) RETURNING id').bind(p.id, agora(), 'JUNTADA DE PETIÇÃO INICIAL', null, RESP(perfil.nome, 'Advogado'), conteudo).first();
  await db.batch([
    ...(autor ? [db.prepare('INSERT INTO partes(processo_id,polo,nome) VALUES(?,?,?)').bind(p.id, 'autor', autor)] : []),
    ...reqs.map(r => db.prepare('INSERT INTO partes(processo_id,polo,nome) VALUES(?,?,?)').bind(p.id, 'requerido', r)),
    ...salvaAnexos(db, a1.id, anx),
    mov(db, p.id, 'TRIAGEM CONCLUÍDA', 'Dados obrigatórios validados. Processo autuado sob segredo de justiça.', 'SISTEMA PJe'),
    rel ? mov(db, p.id, 'DISTRIBUÍDO POR SORTEIO', 'Relator(a): ' + MIN(rel.nome) + '.', 'SISTEMA PJe') : mov(db, p.id, 'AGUARDANDO DISTRIBUIÇÃO', 'Não há ministros ativos para o sorteio.', 'SISTEMA PJe'),
    ...(rel ? [mov(db, p.id, 'CONCLUSOS AO(À) RELATOR(A)', null, 'SISTEMA PJe')] : []),
  ]);
  await logTeste(c, 'protocolou', `${classe} ${NUM(p.numero)}`);
  return volta(c, '/processo/' + p.numero, `Processo ${classe} ${NUM(p.numero)} protocolado.`);
});

// ---------- Administração ----------
const adm = async (c, next) => { const u = c.get('u'); if (u && u.admin) return next(); if (u && u.teste) return falha(c, 'Saia do modo de teste (botão no menu lateral) para acessar a administração.'); if (u && u.ehAdmin) return falha(c, 'Entre no modo administrativo pelo botão “Acesso administrativo” do menu lateral.'); return c.text('Acesso restrito à administração.', 403); };
app.use('/admin', adm); app.use('/admin/*', adm); app.use('/processo/:n/retificar', adm); app.use('/processo/:n/redistribuir', adm); app.use('/processo/:n/andamento/:id/excluir', adm);
// ---------- Modo de teste: o administrador vê o site como advogado ou ministro ----------
const ADV_TESTE = 'teste-advogado';
app.get('/admin/teste', async c => {
  const db = c.env.DB;
  const perfis = (await db.prepare('SELECT * FROM perfis ORDER BY npc DESC, nome').all()).results;
  const mins = (await db.prepare('SELECT * FROM ministros ORDER BY presidente DESC, nome').all()).results;
  const temTeste = perfis.some(x => x.discord_id === ADV_TESTE);
  return pagina(c, 'Modo de teste', 'Modo de teste', html`<div class="cd"><h2>Ver como advogado</h2><p>Abre o site exatamente como o advogado escolhido o vê: menu, processos, protocolo de ação e petições.</p><form class="il" method="post" action="/admin/teste/entrar"><input type="hidden" name="tipo" value="adv"><select name="id" aria-label="Advogado">${temTeste ? '' : html`<option value="novo">Advogado de teste (criar agora)</option>`}${perfis.map(x => html`<option value="${x.id}">${x.nome}${x.oab ? ' (' + oabTxt(x.oab) + ')' : ''}${x.discord_id === ADV_TESTE ? ' – teste' : ''}</option>`)}</select><button class="btn">Entrar como advogado</button></form></div>
<div class="cd"><h2>Ver como ministro</h2><p>Abre o site como o ministro escolhido o vê: processos do gabinete, pedidos de liminar, despachos, decisões e nível de sigilo.</p>${mins.length ? html`<form class="il" method="post" action="/admin/teste/entrar"><input type="hidden" name="tipo" value="min"><select name="id" aria-label="Ministro">${mins.map(m => html`<option value="${m.id}">${MIN(m.nome)}${m.presidente ? ' (presidente)' : ''}</option>`)}</select><button class="btn">Entrar como ministro</button></form>` : html`<p class="vazio">Nenhum ministro cadastrado. Cadastre um em <a href="/admin/ministros">Ministros</a>.</p>`}</div>
<div class="cd"><p class="nt"><b>Atenção:</b> no modo de teste o que você fizer (protocolar, peticionar, lançar decisão, mudar sigilo) é gravado de verdade, em nome da pessoa escolhida, e fica no log de auditoria com a sua identidade. Para não misturar com dados reais, prefira o “Advogado de teste”.</p></div>`, 200, { sub: 'Entre como advogado ou ministro para conferir como o site aparece para eles.' });
});
app.post('/admin/teste/entrar', async c => {
  const u = c.get('u'), b = await c.req.parseBody(), db = c.env.DB;
  let tipo = b.tipo === 'min' ? 'min' : 'adv', id = parseInt(b.id, 10), nome;
  if (tipo === 'adv') {
    if (b.id === 'novo') {
      const ex = await db.prepare('SELECT * FROM perfis WHERE discord_id=?').bind(ADV_TESTE).first();
      id = ex ? ex.id : (await db.prepare("INSERT INTO perfis(discord_id,nome,oab,npc) VALUES(?,?,?,1) RETURNING id").bind(ADV_TESTE, 'ADVOGADO TESTE', '999999/2026').first()).id;
      nome = 'ADVOGADO TESTE';
    } else { const x = await db.prepare('SELECT nome FROM perfis WHERE id=?').bind(id).first(); nome = x && x.nome; }
  } else { const x = await db.prepare('SELECT nome FROM ministros WHERE id=?').bind(id).first(); nome = x && x.nome; }
  if (!nome || !Number.isFinite(id)) return falha(c, 'Pessoa não encontrada.');
  await entrar(c, u.id, u.nick, { oab: u.oab ? 1 : 0, como: tipo + ':' + id });
  await log(c, 'modo de teste', `entrou como ${tipo === 'adv' ? 'advogado' : 'ministro'}: ${nome}`);
  return c.redirect('/', 303);
});
app.post('/modo-teste/sair', async c => {
  const u = c.get('u'); if (!u || !u.ehAdmin) return c.text('Acesso negado.', 403);
  await entrar(c, u.id, u.nick, { oab: u.oab ? 1 : 0, adm: 1 });
  return c.redirect('/admin/teste', 303);
});
// Ações feitas no modo de teste ficam registradas
const logTeste = (c, acao, det) => c.get('u').teste ? log(c, 'teste: ' + acao, `${c.get('u').teste.nome} — ${det || ''}`) : null;

app.get('/admin', async c => {
  const db = c.env.DB, u = c.get('u');
  const n = await db.prepare("SELECT (SELECT COUNT(*) FROM processos) AS p, (SELECT COUNT(*) FROM processos WHERE situacao='Em andamento') AS a, (SELECT COUNT(*) FROM ministros) AS m, (SELECT COUNT(*) FROM perfis) AS v").first();
  const procs = (await db.prepare('SELECT p.*,m.nome AS relator FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id ORDER BY p.numero DESC LIMIT 20').all()).results;
  return pagina(c, 'Administração', 'Painel administrativo', html`<div class="stats">${tile('pasta', n.p, 'Processos', '/pesquisa')}${tile('relogio', n.a, 'Em andamento', '/pesquisa')}${tile('gabinete', n.m, 'Ministros', '/admin/ministros')}${tile('usuarios', n.v, 'Perfis de advogado', '/admin/advogados')}</div>
<div class="cd"><h2>Processos recentes</h2>${procs.length ? tabelaProc(procs) : html`<p class="vazio">Nenhum processo ainda.</p>`}</div>
<div class="cd"><h2>Backup</h2><p>Baixa todos os dados (processos, partes, andamentos, anexos, perfis, ministros, sessões virtuais, pautas, votos, liberações e log) num arquivo. Guarde-o em local seguro, principalmente antes de mudanças grandes. Dos arquivos enviados o backup traz só a lista (nome e tamanho); o conteúdo fica no banco de dados da Cloudflare.</p><a class="bs" href="/admin/backup">${ico('baixar')} Exportar backup</a></div>`, 200, { sub: 'Conectado como ' + u.nick + ' (Discord). Nas ações registradas no log, esta é a sua identidade administrativa.' });
});
app.get('/admin/ministros', async c => {
  const mins = (await c.env.DB.prepare('SELECT m.*,(SELECT COUNT(*) FROM processos WHERE relator_id=m.id) AS n FROM ministros m ORDER BY m.id').all()).results;
  const fotos = await fotosMap(c.env.DB);
  return pagina(c, 'Ministros', 'Ministros', html`<div class="cd"><div class="sc"><table><tr><th>Foto (só no painel de votação)</th><th>Nome</th><th>Tipo</th><th>Discord (ID)</th><th>Status</th><th>Ações</th></tr>${mins.map((m, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td><div class="pm">${fotoImg(m, fotos)}<div><label class="bs fo">${fotos.has(m.id) ? 'Trocar foto' : 'Enviar foto'}<input type="file" accept="image/*" data-foto="${m.id}" hidden></label>${fotos.has(m.id) ? html`<form class="il" method="post" action="/admin/ministros/${m.id}/foto/remover"><button class="bl">Remover foto</button></form>` : ''}<small class="fn fe" role="status"></small></div></div></td><td>${MIN(m.nome)} ${m.presidente ? tag('PRESIDENTE', 'b') : ''}</td><td>${m.tipo === 'jogador' ? 'Jogador' : 'NPC'}</td><td>${m.discord_id || '–'}</td><td><form class="il" method="post" action="/admin/ministros/${m.id}/status"><select name="status" aria-label="Status">${STATUS.map(s => html`<option ${s === m.status ? 'selected' : ''}>${s}</option>`)}</select><button class="bs">Salvar</button></form></td><td><form class="il" method="post" action="/admin/ministros/${m.id}/presidente"><button class="bl">Tornar presidente</button></form><form class="il" method="post" action="/admin/ministros/${m.id}/remover"><button class="bl">Remover</button></form></td></tr>`)}</table></div></div><div class="cd"><h2>Cadastrar ministro</h2><form class="il" method="post" action="/admin/ministros/novo"><input name="nome" placeholder="Nome" aria-label="Nome" required><input name="discord_id" placeholder="ID do Discord (jogador)" aria-label="ID do Discord"><select name="tipo" aria-label="Tipo"><option value="npc">NPC</option><option value="jogador">Jogador</option></select><button class="bs">Cadastrar ministro</button></form></div>`);
});
app.get('/admin/advogados', async c => {
  const perfis = (await c.env.DB.prepare('SELECT * FROM perfis ORDER BY id').all()).results;
  return pagina(c, 'Advogados', 'Advogados', html`<div class="cd"><div class="sc"><table><tr><th>Nome</th><th>Discord (ID)</th><th>OAB</th><th>Ações</th></tr>${perfis.map((x, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td>${x.nome} ${x.npc ? tag('TEMPORÁRIO', 'k') : ''}</td><td>${x.discord_id}</td><td colspan="2"><form class="il" method="post" action="/admin/perfis/${x.id}/editar"><input name="nome" value="${x.nome}" aria-label="Nome"><input name="oab" value="${x.oab || ''}" placeholder="Número/ano" aria-label="OAB (número/ano)" maxlength="13" style="max-width:140px"><button class="bs">Salvar</button></form><form class="il" method="post" action="/admin/perfis/${x.id}/remover"><button class="bl">Remover</button></form></td></tr>`)}</table></div></div><div class="cd"><h2>Criar advogado temporário</h2><form class="il" method="post" action="/admin/perfis/novo"><input name="discord_id" placeholder="ID do Discord do jogador" aria-label="ID do Discord" required><input name="nome" placeholder="Nome do advogado" aria-label="Nome" required><input name="oab" placeholder="OAB (número/ano)" aria-label="OAB (número/ano)" maxlength="13" style="max-width:170px"><button class="bs">Criar advogado temporário</button></form></div>`);
});
app.get('/admin/log', async c => {
  const logs = (await c.env.DB.prepare('SELECT * FROM logs ORDER BY id DESC LIMIT 100').all()).results;
  return pagina(c, 'Log de auditoria', 'Log de auditoria', html`<div class="cd"><div class="sc"><table><tr><th>Data/hora</th><th>Administrador (ID)</th><th>Ação</th><th>Detalhes</th></tr>${logs.map((l, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td>${fmt(l.quando)}</td><td>${l.admin_id}</td><td>${l.acao}</td><td>${l.detalhes}</td></tr>`)}</table></div></div>`, 200, { sub: 'Registro interno das últimas 100 ações administrativas.' });
});
app.get('/admin/backup', async c => {
  const db = c.env.DB, tabelas = ['perfis', 'ministros', 'processos', 'partes', 'andamentos', 'anexos', 'arquivos', 'logs', 'sessoes', 'pauta', 'votos', 'voto_anexos', 'liberacoes'];
  await garanteArquivos(db); await garanteSessoes(db);
  const res = await db.batch(tabelas.map(t => db.prepare('SELECT * FROM ' + t + ' ORDER BY id')));
  const dados = { sistema: 'PJe STF-RP', gerado_em: agora(), tabelas: Object.fromEntries(tabelas.map((t, i) => [t, res[i].results])) };
  await log(c, 'backup', 'Exportação de backup');
  const nome = 'pje-stf-rp-backup-' + agora().slice(0, 19).replace(/[:T]/g, '-') + '.json';
  return new Response(JSON.stringify(dados, null, 1), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + nome + '"', 'Cache-Control': 'no-store' } });
});
app.post('/admin/ministros/novo', async c => {
  const b = await c.req.parseBody(), nome = up(b.nome.replace(/^MIN\.?\s*/i, ''), 80); if (!nome) return falha(c, 'Informe o nome.');
  await c.env.DB.prepare('INSERT INTO ministros(nome,discord_id,tipo) VALUES(?,?,?)').bind(nome, txt(b.discord_id, 30) || null, b.tipo === 'jogador' ? 'jogador' : 'npc').run();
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
  await c.env.DB.prepare('DELETE FROM perfis WHERE id=?').bind(id).run(); await log(c, 'perfil removido', '#' + id); return volta(c, '/admin/advogados', 'Perfil removido.');
});
app.post('/processo/:n/retificar', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), b = await c.req.parseBody();
  const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first(); if (!p) return c.notFound();
  const linhas = s => String(s || '').split('\n').map(x => up(x, 200)).filter(Boolean);
  const classe = classeDe(b, p.classe), sit = SITUACOES.includes(b.situacao) ? b.situacao : p.situacao;
  await db.batch([
    db.prepare('UPDATE processos SET classe=?,assunto=?,sintese=?,pedido=?,liminar=?,etiquetas=?,situacao=? WHERE id=?').bind(classe, txt(b.assunto, 200) || p.assunto, limpa(b.sintese || ''), limpa(b.pedido || ''), b.liminar === '1' ? 1 : 0, txt(b.etiquetas, 200), sit, p.id),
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
app.post('/processo/:n/redistribuir', async c => {
  const db = c.env.DB, n = parseInt(c.req.param('n'), 10), b = await c.req.parseBody();
  const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first(), m = await db.prepare('SELECT * FROM ministros WHERE id=?').bind(b.ministro).first();
  if (!p || !m) return falha(c, 'Processo ou ministro não encontrado.');
  const j = txt(b.justificativa, 300); if (!j) return falha(c, 'Informe a justificativa.');
  await db.batch([db.prepare('UPDATE processos SET relator_id=? WHERE id=?').bind(m.id, p.id), mov(db, p.id, 'REDISTRIBUÍDO', `Novo relator(a): ${MIN(m.nome)}. Justificativa: ${j}`, 'SISTEMA PJe')]);
  await log(c, 'redistribuiu', `${p.classe} ${NUM(p.numero)} → ${m.nome}: ${j}`); return volta(c, '/processo/' + n, 'Processo redistribuído.');
});

registraSessoes(app, { falha, volta, txt, mov, log, podeVer, agora });

export default app;
