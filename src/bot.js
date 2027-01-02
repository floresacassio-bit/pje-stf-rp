import { html } from './util.js';
import { garanteConclusos } from './conclusos.js';
import { pagina, ico, NUM, MIN } from './layout.js';

// ---------- Bot do Discord: avisos por mensagem direta (DM) ----------
// • Ministro (relator): recebe uma DM quando um processo é CONCLUSO a ele(a).
// • Advogados do processo (quem protocolou e os habilitados): recebem uma DM quando sai despacho/decisão.
// Funciona sem bot ligado 24h: o Worker chama a API REST do Discord. Os andamentos novos são lidos a partir de um
// marcador (config.bot_cursor), o que cobre todos os lugares do site que lançam movimentações. Os envios ficam numa
// fila (fila_dm) com novas tentativas; a fila é esvaziada logo após cada POST e, por segurança, a cada minuto (cron).
// O token do bot é o segredo DISCORD_BOT_TOKEN (wrangler secret put DISCORD_BOT_TOKEN). Sem ele, nada é enviado.

const API = 'https://discord.com/api/v10';
const TIT_CONCLUSO = 'CONCLUSOS AO(À) RELATOR(A)';
// Atos do relator que avisam os advogados. Edite aqui para incluir/retirar tipos.
export const TIT_DESPACHO = ['DESPACHO', 'DECISÃO MONOCRÁTICA', 'DECISÃO LIMINAR', 'EXTINÇÃO SEM RESOLUÇÃO DO MÉRITO'];
const MAX_TENT = 5, VALE_MS = 3 * 864e5, LOTE = 25;
const SNOW = /^\d{1,25}$/;                       // só IDs reais do Discord (ignora "inst:…", "teste-advogado")
export const temDiscord = id => SNOW.test(String(id || ''));
const agoraIso = () => new Date().toISOString();

let prontoBot;
export const garanteBot = db => prontoBot ||= db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS fila_dm(id INTEGER PRIMARY KEY AUTOINCREMENT, discord_id TEXT NOT NULL, tipo TEXT NOT NULL, processo_id INTEGER NOT NULL, andamento_id INTEGER NOT NULL, criado TEXT NOT NULL, proximo TEXT NOT NULL, tentativas INTEGER NOT NULL DEFAULT 0, estado TEXT NOT NULL DEFAULT \'pend\', enviado TEXT, erro TEXT, UNIQUE(andamento_id, discord_id))'),
  db.prepare('CREATE TABLE IF NOT EXISTS dm_canais(discord_id TEXT PRIMARY KEY, canal TEXT NOT NULL)'),
  db.prepare('CREATE TABLE IF NOT EXISTS dm_pref(discord_id TEXT PRIMARY KEY, ativo INTEGER NOT NULL DEFAULT 1)'),
]).catch(e => { prontoBot = null; throw e; });

export const cfgGet = async (db, k) => (await db.prepare('SELECT valor FROM config WHERE chave=?').bind(k).first())?.valor ?? null;
export const cfgSet = (db, k, v) => db.prepare('INSERT INTO config(chave,valor) VALUES(?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor').bind(k, String(v));

export async function discord(env, metodo, caminho, corpo) {
  const r = await fetch(API + caminho, { method: metodo, headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'Content-Type': 'application/json', 'User-Agent': 'DiscordBot (pje-stf-rp, 1.0)' }, body: corpo ? JSON.stringify(corpo) : undefined });
  let j = null; try { j = await r.json(); } catch { /* sem corpo */ }
  return { s: r.status, j: j || {} };
}

// ---------- 1) Lê os andamentos novos e põe os avisos na fila ----------
export async function enfileira(db, env) {
  await garanteBot(db);
  const max = (await db.prepare('SELECT COALESCE(MAX(id),0) AS m FROM andamentos').first()).m;
  const cur = await cfgGet(db, 'bot_cursor');
  // Primeira vez, ou bot ainda sem token: só posiciona o marcador (nunca envia o histórico antigo)
  if (cur === null || !env.DISCORD_BOT_TOKEN) { await cfgSet(db, 'bot_cursor', Math.max(max, Number(cur) || 0)).run(); return 0; }
  const ate = Math.min(max, Number(cur) + 500);
  if (ate <= Number(cur)) return 0;
  const novos = (await db.prepare(`SELECT id, processo_id, titulo, quando FROM andamentos WHERE id>? AND id<=? AND (titulo LIKE 'CONCLUSO%' OR titulo IN (${TIT_DESPACHO.map(() => '?').join(',')})) ORDER BY id`).bind(Number(cur), ate, ...TIT_DESPACHO).all()).results;
  const ops = [];
  for (const a of novos) {
    const p = await db.prepare('SELECT p.perfil_id, m.discord_id AS rel FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.id=?').bind(a.processo_id).first();
    if (!p) continue;
    const dest = new Map();   // discord_id -> tipo
    if (/^CONCLUSO/.test(a.titulo)) { if (temDiscord(p.rel)) dest.set(String(p.rel), 'concluso'); }
    else {
      const adv = (await db.prepare('SELECT DISTINCT pf.discord_id FROM perfis pf WHERE pf.id=? OR pf.id IN (SELECT perfil_id FROM habilitacoes WHERE processo_id=?)').bind(p.perfil_id ?? 0, a.processo_id).all()).results;
      for (const x of adv) if (temDiscord(x.discord_id) && String(x.discord_id) !== String(p.rel)) dest.set(String(x.discord_id), 'despacho');
    }
    for (const [id, tipo] of dest) ops.push(db.prepare('INSERT OR IGNORE INTO fila_dm(discord_id,tipo,processo_id,andamento_id,criado,proximo) VALUES(?,?,?,?,?,?)').bind(id, tipo, a.processo_id, a.id, a.quando, agoraIso()));
  }
  ops.push(cfgSet(db, 'bot_cursor', ate));
  await db.batch(ops);
  return novos.length;
}

// ---------- 2) Monta e envia as mensagens ----------
const limpaMd = s => String(s || '').replace(/[*_~`|>\\[\]]/g, '').replace(/\s+/g, ' ').trim();
const capital = t => { const x = String(t || '').toLowerCase(); return x.charAt(0).toUpperCase() + x.slice(1); };
export function mensagem(item, site) {
  const proc = `${item.classe} ${NUM(item.numero)}`;
  const url = site ? `${site}/processo/${item.numero}` : undefined;
  const assunto = limpaMd(item.assunto).slice(0, 160);
  if (item.tipo === 'prevencao') return { embeds: [{ title: '🔗 Possível prevenção: distribuição pendente', description: `**${proc}** — ${assunto}\nA parte marcou possível prevenção${item.prev && item.prev !== 'Sem processo indicado' ? ' (' + limpaMd(item.prev).slice(0, 120) + ')' : ''}. O processo **não foi sorteado** e aguarda a sua análise: reconheça a prevenção (vai para o relator do prevento) ou afaste-a (sorteio).`, url: site ? `${site}/admin/distribuicao` : undefined, color: 0xe65100, footer: { text: 'PJe-STF RP' } }] };
  if (item.tipo === 'concluso') {
    const urg = !!item.urg, obs = limpaMd(item.obs).slice(0, 200);
    return { embeds: [{ title: urg ? '🚨 Autos conclusos — URGENTE' : '⚖️ Autos conclusos a Vossa Excelência', description: `**${proc}** — ${assunto}\nA Secretaria Judiciária fez os autos conclusos para a sua decisão.${urg ? '\n**Tramitação urgente.**' : ''}${obs ? `\nObservação: ${obs}` : ''}`, url: site ? `${site}/gabinete/conclusos` : undefined, color: urg ? 0xb71c1c : 0x1b5e20, footer: { text: 'PJe-STF RP · Secretaria Judiciária' } }] };
  }
  return { embeds: [{ title: `📄 Novo(a) ${capital(item.titulo).toLowerCase()} no seu processo`, description: `**${proc}** — ${assunto}\n${item.rel ? limpaMd(MIN(item.rel)) : 'O(a) relator(a)'} publicou ${/^DESPACHO/.test(item.titulo) ? 'um despacho' : 'uma ' + capital(item.titulo).toLowerCase()} nos autos.`, url, color: 0x1b5e20, footer: { text: 'PJe-STF RP' } }] };
}

async function canalDm(db, env, id) {
  const c = await db.prepare('SELECT canal FROM dm_canais WHERE discord_id=?').bind(id).first();
  if (c) return { canal: c.canal };
  const r = await discord(env, 'POST', '/users/@me/channels', { recipient_id: id });
  if (r.s === 200 && r.j.id) { await db.prepare('INSERT OR REPLACE INTO dm_canais(discord_id,canal) VALUES(?,?)').bind(id, r.j.id).run(); return { canal: r.j.id }; }
  return { r };
}

// Resultado de uma tentativa: { ok } | { falhou, erro } (definitivo) | { depois, erro, espera? } (tenta de novo) | { parar, erro }
async function envia(db, env, item, site) {
  const cv = await canalDm(db, env, item.discord_id);
  let r = cv.r;
  if (cv.canal) {
    r = await discord(env, 'POST', `/channels/${cv.canal}/messages`, item.corpo || mensagem(item, site));
    if (r.s === 200) return { ok: true };
    if (r.s === 404) await db.prepare('DELETE FROM dm_canais WHERE discord_id=?').bind(item.discord_id).run();
  }
  const cod = r.j.code, msg = `HTTP ${r.s}${cod ? ' / código ' + cod : ''}${r.j.message ? ' – ' + String(r.j.message).slice(0, 120) : ''}`;
  if (r.s === 429) return { depois: true, espera: Math.ceil((Number(r.j.retry_after) || 5) * 1000) + 500, erro: msg, limite: true };
  if (r.s === 401) return { parar: true, erro: 'Token do bot recusado pelo Discord (HTTP 401). Gere um novo token e atualize o segredo DISCORD_BOT_TOKEN.' };
  if (cod === 50007) return { falhou: true, erro: 'A pessoa não aceita DMs de membros do servidor (ou não divide servidor com o bot). ' + msg };
  if (r.s === 400 || r.s === 403 || cod === 10013) return { falhou: true, erro: msg };
  return { depois: true, erro: msg };
}

export async function entregaFila(env, site) {
  if (!env.DB) return { enviados: 0 };
  const db = env.DB;
  site = site || env.SITE_URL || '';
  await enfileira(db, env);      // sem token só posiciona o marcador (ver enfileira)
  if (!env.DISCORD_BOT_TOKEN) return { enviados: 0 };
  await garanteConclusos(db);    // a consulta da fila usa a tabela de conclusos (o cron pode rodar antes de qualquer visita ao site)
  let enviados = 0;
  const agora = agoraIso();
  const itens = (await db.prepare(`SELECT f.*, p.classe, p.numero, p.assunto, a.titulo, a.descricao AS obs, (SELECT urgente FROM conclusos WHERE processo_id=p.id ORDER BY id DESC LIMIT 1) AS urg, p.prevencao AS prev, m.nome AS rel FROM fila_dm f JOIN processos p ON p.id=f.processo_id JOIN andamentos a ON a.id=f.andamento_id LEFT JOIN ministros m ON m.id=p.relator_id WHERE f.estado='pend' AND f.proximo<=? ORDER BY f.id LIMIT ${LOTE}`).bind(agora).all()).results;
  for (const it of itens) {
    // reserva o item (se outra execução pegou antes, pula)
    const res = await db.prepare("UPDATE fila_dm SET proximo=? WHERE id=? AND estado='pend' AND proximo<=?").bind(new Date(Date.now() + 120e3).toISOString(), it.id, agora).run();
    if (res.meta && res.meta.changes === 0) continue;
    if (Date.now() - Date.parse(it.criado) > VALE_MS) { await db.prepare("UPDATE fila_dm SET estado='falhou', erro='Aviso vencido (mais de 3 dias)' WHERE id=?").bind(it.id).run(); continue; }
    const pref = await db.prepare('SELECT ativo FROM dm_pref WHERE discord_id=?').bind(it.discord_id).first();
    if (pref && !pref.ativo) { await db.prepare("UPDATE fila_dm SET estado='ignorado', erro='Pessoa desativou os avisos' WHERE id=?").bind(it.id).run(); continue; }
    let r;
    try { r = await envia(db, env, it, site); } catch (e) { r = { depois: true, erro: 'Falha de rede: ' + String(e.message || e).slice(0, 120) }; }
    if (r.ok) { enviados++; await db.prepare("UPDATE fila_dm SET estado='ok', enviado=?, erro=NULL WHERE id=?").bind(agoraIso(), it.id).run(); }
    else if (r.falhou) await db.prepare("UPDATE fila_dm SET estado='falhou', erro=? WHERE id=?").bind(r.erro, it.id).run();
    else if (r.parar) { await db.prepare('UPDATE fila_dm SET proximo=?, erro=? WHERE id=?').bind(new Date(Date.now() + 600e3).toISOString(), r.erro, it.id).run(); await cfgSet(db, 'bot_erro', r.erro).run(); break; }
    else {
      const t = it.tentativas + (r.limite ? 0 : 1);
      if (t >= MAX_TENT) await db.prepare("UPDATE fila_dm SET estado='falhou', tentativas=?, erro=? WHERE id=?").bind(t, r.erro, it.id).run();
      else await db.prepare('UPDATE fila_dm SET tentativas=?, proximo=?, erro=? WHERE id=?').bind(t, new Date(Date.now() + (r.espera || 60e3 * 2 ** t)).toISOString(), r.erro, it.id).run();
      if (r.limite) break;     // limite de envio do Discord: espera e continua na próxima rodada
    }
  }
  await db.prepare("DELETE FROM fila_dm WHERE estado<>'pend' AND criado<?").bind(new Date(Date.now() - 14 * 864e5).toISOString()).run();
  return { enviados };
}

// Depois de cada POST bem-sucedido, esvazia a fila em segundo plano (fora do modo de teste, que usa cópias do banco)
export const botDepois = async (c, next) => {
  await next();
  if (c.req.method !== 'POST' || !c.env.DISCORD_BOT_TOKEN) return;
  const u = c.get('u'); if (u && u.teste) return;
  const p = entregaFila(c.env, new URL(c.req.url).origin).catch(e => console.error('bot-dm', e && e.message));
  try { c.executionCtx.waitUntil(p); } catch { await p; }
};

// ---------- 3) Preferência de cada pessoa + página da administração ----------
export async function cardDm(c) {
  const u = c.get('u'), env = c.env;
  if (!u || !env.DISCORD_BOT_TOKEN || !temDiscord(u.id) || u.teste) return '';
  await garanteBot(env.DB);
  const pref = await env.DB.prepare('SELECT ativo FROM dm_pref WHERE discord_id=?').bind(u.id).first();
  const on = !pref || !!pref.ativo;
  const quando = u.ministro ? 'quando um processo for concluso a você' : 'quando sair despacho ou decisão nos seus processos';
  return html`<div class="cd dm"><h2>${ico('sino')} Avisos por mensagem no Discord</h2><p>${on ? html`O bot vai te mandar uma mensagem direta ${quando}.` : html`Os avisos por mensagem direta estão <b>desativados</b>.`} Para receber, deixe ligada a opção do Discord <i>Configurações do servidor › Permitir mensagens diretas de membros do servidor</i>.</p><form method="post" action="/notificacoes/discord"><input type="hidden" name="ativo" value="${on ? '0' : '1'}"><button class="bs">${on ? 'Desativar avisos no Discord' : 'Ativar avisos no Discord'}</button></form></div>`;
}

export function registraBot(app, { volta, log }) {
  app.post('/notificacoes/discord', async c => {
    const u = c.get('u');
    if (!u || u.pendente || !temDiscord(u.id)) return c.text('Acesso negado.', 403);
    if (u.teste) return volta(c, '/notificacoes', null, 'No modo de teste não há avisos no Discord.');
    const b = await c.req.parseBody();
    await garanteBot(c.env.DB);
    await c.env.DB.prepare('INSERT INTO dm_pref(discord_id,ativo) VALUES(?,?) ON CONFLICT(discord_id) DO UPDATE SET ativo=excluded.ativo').bind(u.id, b.ativo === '1' ? 1 : 0).run();
    return volta(c, '/notificacoes', b.ativo === '1' ? 'Avisos no Discord ativados.' : 'Avisos no Discord desativados.');
  });

  // Tela da administração. extra.resultado = cartão com o resultado de um envio; extra.form = valores a manter no formulário
  const telaBot = async (c, extra = {}) => {
    const db = c.env.DB, env = c.env, f = extra.form || {};
    await garanteBot(db);
    let bot = null, erroBot = '';
    if (env.DISCORD_BOT_TOKEN) { try { const r = await discord(env, 'GET', '/users/@me'); if (r.s === 200) bot = r.j; else erroBot = r.s === 401 ? 'O Discord recusou o token (HTTP 401).' : 'Resposta inesperada do Discord (HTTP ' + r.s + ').'; } catch (e) { erroBot = 'Sem conexão com o Discord.'; } }
    // Diagnóstico: em quais servidores o bot está e se quem está vendo a página é membro do servidor do site
    let diag = null;
    if (bot) {
      try {
        const g = await discord(env, 'GET', '/users/@me/guilds');
        const lista = g.s === 200 && Array.isArray(g.j) ? g.j : null;
        const alvo = String(env.DISCORD_GUILD_ID || '');
        const noAlvo = lista ? lista.some(x => String(x.id) === alvo) : null;
        let membro = null;
        if (noAlvo && temDiscord(c.get('u').id)) { const m = await discord(env, 'GET', `/guilds/${alvo}/members/${c.get('u').id}`); membro = m.s === 200 ? true : m.s === 404 ? false : null; }
        diag = { lista, alvo, noAlvo, membro, appId: bot.id };
      } catch (e) { diag = null; }
    }
    const n = await db.prepare("SELECT SUM(estado='pend') AS pend, SUM(estado='ok') AS ok, SUM(estado='falhou') AS falhou, SUM(estado='ignorado') AS ign FROM fila_dm").first();
    const ult = (await db.prepare("SELECT f.*, p.classe, p.numero FROM fila_dm f JOIN processos p ON p.id=f.processo_id ORDER BY f.id DESC LIMIT 15").all()).results;
    const estado = !env.DISCORD_BOT_TOKEN ? html`<p class="nt"><b>Bot desligado.</b> Falta o segredo <code>DISCORD_BOT_TOKEN</code>. Veja o passo a passo abaixo.</p>` : bot ? html`<p><b>Bot conectado:</b> ${bot.username}${bot.discriminator && bot.discriminator !== '0' ? '#' + bot.discriminator : ''}.${env.SITE_URL ? '' : html` <b>Atenção:</b> falta a variável <code>SITE_URL</code> (o link do processo só vai nas mensagens enviadas logo após uma ação no site).`}</p>` : html`<p class="nt"><b>Problema com o bot.</b> ${erroBot}</p>`;
    const tipoTxt = { concluso: 'Concluso ao relator', despacho: 'Despacho/decisão' }, estTxt = { pend: 'Na fila', ok: 'Enviado', falhou: 'Falhou', ignorado: 'Desativado pela pessoa' };
    return pagina(c, 'Bot do Discord', 'Bot do Discord', html`${extra.resultado || ''}<div class="cd"><h2>Situação</h2>${estado}
<p>Fila: <b>${n.pend || 0}</b> aguardando · <b>${n.ok || 0}</b> enviadas · <b>${n.falhou || 0}</b> com falha · <b>${n.ign || 0}</b> ignoradas (pessoa desativou).</p>
${env.DISCORD_BOT_TOKEN ? html`<form class="il" method="post" action="/admin/bot/teste"><button class="bs">Enviar uma DM de teste para mim</button></form>` : ''}<p><a href="/admin/discord">Publicações automáticas no canal do PJe →</a></p></div>
${env.DISCORD_BOT_TOKEN ? html`<div class="cd"><h2>Enviar mensagem personalizada</h2>
<p>Manda uma DM do bot para quem você quiser, pelo ID do Discord. Para achar o ID: no Discord, ligue o <i>Modo desenvolvedor</i> (Configurações › Avançado), clique com o botão direito na pessoa e escolha <i>Copiar ID do usuário</i>. A pessoa precisa estar no servidor e aceitar mensagens diretas. Vale o que você escrever; quem recebe não vê quem enviou.</p>
<form method="post" action="/admin/bot/enviar"><div class="bx"><label>ID(s) do Discord (até 10, separados por espaço ou vírgula)<input name="ids" required maxlength="400" inputmode="numeric" autocomplete="off" value="${f.ids || ''}" placeholder="ex.: 123456789012345678"></label>
<label>Título (opcional)<input name="titulo" maxlength="100" value="${f.titulo || ''}" placeholder="Mensagem da administração"></label>
<label>Mensagem<textarea name="texto" required maxlength="1800" rows="6" placeholder="Escreva aqui…">${f.texto || ''}</textarea></label></div>
<button class="btn">Enviar mensagem</button></form></div>` : ''}
${diag ? html`<div class="cd"><h2>Diagnóstico do servidor</h2>
<p>${diag.noAlvo === true ? html`<b>✔ O bot está no servidor do site</b> (ID ${diag.alvo}).` : diag.noAlvo === false ? html`<b>✘ O bot NÃO está no servidor do site</b> (ID ${diag.alvo}). Adicione o bot a esse servidor com o link do passo 2 abaixo, usando o aplicativo <b>${bot.username}</b> (ID do aplicativo: <code>${diag.appId}</code>).` : html`Não foi possível ler os servidores do bot.`}</p>
${diag.membro === true ? html`<p><b>✔ Sua conta está nesse servidor.</b></p>` : diag.membro === false ? html`<p><b>✘ Sua conta não aparece como membro desse servidor.</b> A DM de teste só chega a quem está nele.</p>` : ''}
<p>Servidores onde o bot está: ${diag.lista ? (diag.lista.length ? diag.lista.map(x => html`<b>${x.name}</b> (${x.id})`).reduce((r, x, i) => i ? html`${r}; ${x}` : x, '') : html`<b>nenhum</b>`) : 'desconhecido'}.</p></div>` : ''}
<div class="cd"><h2>Quem recebe</h2><p><b>Ministro(a) relator(a)</b> — uma mensagem direta quando o processo é <b>concluso</b> a ele(a) (só ministros jogadores, com o ID do Discord cadastrado). <b>Advogados</b> — uma mensagem direta quando sai <b>despacho ou decisão</b> (${TIT_DESPACHO.map(x => capital(x)).join(', ')}) em processo em que protocolaram ou foram habilitados (precisam ter Discord vinculado; logins institucionais sem Discord não recebem). A mensagem não traz o conteúdo do ato, só o aviso e o link do processo. Cada pessoa pode desativar em <a href="/notificacoes">Notificações</a>.</p></div>
<div class="cd"><h2>Últimos avisos</h2>${ult.length ? html`<div class="sc"><table><tr><th>Quando</th><th>Processo</th><th>Tipo</th><th>Discord (ID)</th><th>Situação</th></tr>${ult.map((x, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td>${x.criado.slice(0, 16).replace('T', ' ')}</td><td>${x.classe} ${NUM(x.numero)}</td><td>${tipoTxt[x.tipo] || x.tipo}</td><td>${x.discord_id}</td><td>${estTxt[x.estado] || x.estado}${x.erro ? html`<br><small>${x.erro}</small>` : ''}</td></tr>`)}</table></div>` : html`<p class="vazio">Nenhum aviso ainda.</p>`}</div>
<div class="cd"><h2>Como ligar o bot</h2><ol><li>Em <a href="https://discord.com/developers/applications" target="_blank" rel="noopener">discord.com/developers/applications</a>, abra o aplicativo do site (ou crie um) e, em <b>Bot</b>, clique em <b>Reset Token</b> e copie o token.</li><li>Em <b>OAuth2 › URL Generator</b>, marque o escopo <code>bot</code> (sem nenhuma permissão) e abra o link gerado para <b>adicionar o bot ao servidor do ALRP</b>. É isso que permite ele mandar DM aos membros.</li><li>No computador, na pasta do projeto: <code>npx wrangler secret put DISCORD_BOT_TOKEN</code> e cole o token.</li><li>Rode <code>npm run deploy</code>. Volte aqui e use o botão de DM de teste.</li></ol></div>`, 200, { sub: 'Avisos por mensagem direta para ministros e advogados.' });
  };
  app.get('/admin/bot', c => telaBot(c));

  app.post('/admin/bot/teste', async c => {
    const u = c.get('u'), env = c.env;
    if (!env.DISCORD_BOT_TOKEN) return volta(c, '/admin/bot', null, 'O segredo DISCORD_BOT_TOKEN ainda não foi configurado.');
    if (!temDiscord(u.id)) return volta(c, '/admin/bot', null, 'Seu acesso não tem um ID do Discord.');
    await garanteBot(env.DB);
    const r = await envia(env.DB, env, { discord_id: u.id, tipo: 'concluso', classe: 'ADPF', numero: 0, assunto: 'Mensagem de teste do bot do PJe-STF RP' }, new URL(c.req.url).origin);
    if (r.ok) { await log(c, 'testou o bot do Discord', 'DM de teste enviada'); return volta(c, '/admin/bot', 'DM de teste enviada. Confira suas mensagens no Discord.'); }
    return volta(c, '/admin/bot', null, 'Não foi possível enviar: ' + (r.erro || 'erro desconhecido'));
  });

  // Mensagem personalizada da administração para um ou mais jogadores (pelo ID do Discord)
  app.post('/admin/bot/enviar', async c => {
    const env = c.env, db = env.DB;
    if (!env.DISCORD_BOT_TOKEN) return volta(c, '/admin/bot', null, 'O segredo DISCORD_BOT_TOKEN ainda não foi configurado.');
    await garanteBot(db);
    const b = await c.req.parseBody();
    const ids = [...new Set(String(b.ids || '').split(/[\s,;]+/).filter(Boolean))];
    const titulo = String(b.titulo || '').replace(/\s+/g, ' ').trim().slice(0, 100) || '📢 Mensagem da administração';
    const texto = String(b.texto || '').replace(/\r\n/g, '\n').trim().slice(0, 1800);
    const form = { ids: String(b.ids || '').slice(0, 400), titulo: String(b.titulo || '').slice(0, 100), texto };
    const erro = m => telaBot(c, { resultado: html`<div class="msg er" role="alert">${m}</div>`, form });
    if (!ids.length) return erro('Informe o ID do Discord de quem vai receber.');
    const ruins = ids.filter(x => !/^\d{15,25}$/.test(x));
    if (ruins.length) return erro('ID inválido: ' + ruins.slice(0, 3).join(', ') + '. O ID do Discord só tem números (17 a 19 dígitos).');
    if (ids.length > 10) return erro('Envie para no máximo 10 pessoas por vez.');
    if (!texto) return erro('Escreva a mensagem.');
    const corpo = { embeds: [{ title: titulo, description: texto, color: 0x1b5e20, footer: { text: 'PJe-STF RP · Mensagem da administração' } }], allowed_mentions: { parse: [] } };
    const res = [];
    let parou = false;
    for (const id of ids) {
      const nome = (await db.prepare('SELECT nome FROM perfis WHERE discord_id=? UNION ALL SELECT nome FROM ministros WHERE discord_id=? LIMIT 1').bind(id, id).first())?.nome || '';
      if (parou) { res.push({ id, nome, erro: 'Não enviada: o Discord pediu para esperar. Tente de novo em instantes.' }); continue; }
      let r; try { r = await envia(db, env, { discord_id: id, corpo }, ''); } catch (e) { r = { erro: 'Sem conexão com o Discord.' }; }
      if (r.limite || r.parar) parou = true;
      res.push({ id, nome, ok: !!r.ok, erro: r.erro });
    }
    const ok = res.filter(x => x.ok).length;
    await log(c, 'enviou DM personalizada', `${ok}/${res.length} (${res.map(x => x.id).join(' ')}): ${titulo} – ${texto.slice(0, 120)}`);
    const falhas = res.filter(x => !x.ok);
    const resultado = html`<div class="cd"><h2>${ok === res.length ? '✔ Mensagem enviada' : ok ? 'Mensagem enviada em parte' : '✘ Mensagem não enviada'}</h2>
<ul>${res.map(x => html`<li>${x.ok ? '✔' : '✘'} <b>${x.nome || 'Sem cadastro no site'}</b> (${x.id})${x.ok ? '' : html` — ${x.erro}`}</li>`)}</ul></div>`;
    return telaBot(c, { resultado, form: falhas.length ? { ids: falhas.map(x => x.id).join(' '), titulo: form.titulo, texto } : {} });
  });
}

// Aviso aos administradores (ADMIN_IDS + ids extras em config "prevencao_avisar") de que há processo com possível prevenção aguardando distribuição
export async function avisaPrevencao(db, env, processoId, andamentoId) {
  await garanteBot(db);
  const extra = String(await cfgGet(db, 'prevencao_avisar') || '');
  const ids = [...new Set(`${env.ADMIN_IDS || ''},${extra}`.split(/[,\s]+/).map(x => x.trim()).filter(temDiscord))];
  if (!ids.length) return 0;
  await db.batch(ids.map(id => db.prepare('INSERT OR IGNORE INTO fila_dm(discord_id,tipo,processo_id,andamento_id,criado,proximo) VALUES(?,?,?,?,?,?)').bind(id, 'prevencao', processoId, andamentoId, agoraIso(), agoraIso())));
  return ids.length;
}
