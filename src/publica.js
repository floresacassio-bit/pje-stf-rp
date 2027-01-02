import { tituloAto } from './titulos.js';
import { html, raw, fmtRp } from './util.js';
import { pagina, ico, NUM, MIN } from './layout.js';
import { discord, cfgGet, cfgSet, temDiscord } from './bot.js';
import { estadoOk, docHtml } from './despacho.js';
import { ehCom, estadoComOk, docComHtml } from './comdoc.js';

// ---------- Publicação automática no Discord (canal do PJe) ----------
// O site posta, pelo bot (DISCORD_BOT_TOKEN), no FÓRUM indicado em DISCORD_CANAL_PJE (wrangler.toml) o que acontece nos processos.
// Cada processo vira um POST (tópico) do fórum, criado na autuação; tudo o que acontece depois é postado dentro dele.
// O ID do tópico fica em discord_threads. (Em fórum não se manda mensagem solta no canal: só dentro de um post.)
//   1) AUTUAÇÃO ........ cria o post do processo. Se NÃO for público: título "Processo sigiloso" e uma linha neutra, sem número,
//                        classe nem partes. Quando o sigilo é levantado, o bot RENOMEIA o post e EDITA a mensagem inicial com os dados.
//   2) DISTRIBUIÇÃO .... "Relator(a): MIN. X" (com menção se o ministro tem Discord vinculado). Em processo não público fica
//                        segurada e sai quando o sigilo for levantado.
//   3) PETIÇÃO INICIAL, ATOS (despacho, decisão, acórdão, trânsito em julgado, baixa…, ver TIPO_ATO) e TODAS AS DEMAIS MOVIMENTAÇÕES
//                        (manifestações, petições juntadas, conclusos, habilitação…): a ÍNTEGRA — o texto completo
//                        (em várias mensagens, se for longo) e os anexos como ARQUIVOS do Discord (PDF abre direto), sem link para o site.
//                        Nada de processo não público.
// Trava: cada movimentação só é publicada depois de ATRASO_MS (3 min). Nesse tempo a administração pode marcar
// "Não publicar no Discord" (ou corrigir o nome) na própria movimentação. Os andamentos novos são lidos a partir de um marcador
// (config.pub_cursor), como no bot de DMs; o histórico antigo nunca é publicado. Envios com fila e nova tentativa (429/5xx).
// Toda postagem e edição fica no log de auditoria (admin "SISTEMA").

const ATRASO_MS = 3 * 60e3, MAX_TENT = 5, VALE_MS = 3 * 864e5, LOTE = 20;
const agoraIso = () => new Date().toISOString();
const DELIB = /^(DESPACHO|DECIS|EXTIN|AC[OÓ]RD|SENTEN|REFEREND|JULGADO|TR[ÂA]NSITO|BAIXA)/i;
export const TIPO_ATO = DELIB;
export const tipoDe = t => { t = String(t || ''); return /^TRIAGEM CONCLU/i.test(t) ? 'autuacao' : /^JUNTADA DE PETI[CÇ][AÃ]O INICIAL/i.test(t) ? 'peticao' : /^(DISTRIBU[IÍ]DO POR (SORTEIO|PREVEN[CÇ][AÃ]O)|REDISTRIBU[IÍ]DO)/i.test(t) ? 'distribuicao' : DELIB.test(t) ? 'ato' : t.trim() ? 'movimento' : null; };   // 'movimento': qualquer outra movimentação (manifestações, juntadas, conclusos…): o processo sai completo

let pronto;
export const garantePub = db => pronto ||= (async () => {
  await db.batch([
    db.prepare("CREATE TABLE IF NOT EXISTS discord_posts(id INTEGER PRIMARY KEY AUTOINCREMENT, tipo TEXT NOT NULL, processo_id INTEGER NOT NULL, andamento_id INTEGER NOT NULL DEFAULT 0, estado TEXT NOT NULL DEFAULT 'pend', motivo TEXT, publico INTEGER NOT NULL DEFAULT 1, dados TEXT, canal TEXT, message_id TEXT, criado TEXT NOT NULL, proximo TEXT NOT NULL, tentativas INTEGER NOT NULL DEFAULT 0, enviado TEXT, erro TEXT, feitas INTEGER NOT NULL DEFAULT 0, UNIQUE(tipo, processo_id, andamento_id))"),
    db.prepare('CREATE INDEX IF NOT EXISTS ix_dp_estado ON discord_posts(estado, proximo)'),
    db.prepare('CREATE TABLE IF NOT EXISTS discord_threads(processo_id INTEGER PRIMARY KEY, thread_id TEXT NOT NULL, forum TEXT NOT NULL, publico INTEGER NOT NULL DEFAULT 1, criado TEXT NOT NULL)'),
  ]);
  const cols = (await db.prepare('PRAGMA table_info(discord_posts)').all()).results;   // tabela criada antes desta versão: acrescenta a coluna "feitas" (partes já enviadas)
  if (!cols.some(c => c.name === 'feitas')) await db.prepare('ALTER TABLE discord_posts ADD COLUMN feitas INTEGER NOT NULL DEFAULT 0').run();
})().catch(e => { pronto = null; throw e; });

const limpa = s => String(s || '').replace(/[*_~`|>\\[\]]/g, '').replace(/\s+/g, ' ').trim();
const semHtml = s => limpa(String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'));
const corta = (s, n) => s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;

// Canal de cada tipo de evento: config 'discord_canal_<tipo>' (se existir) ou DISCORD_CANAL_PJE
export const canalDe = async (db, env, tipo) => (await cfgGet(db, 'discord_canal_' + tipo)) || (env.DISCORD_CANAL_PJE ? String(env.DISCORD_CANAL_PJE) : null);

// ---------- Mensagens ----------
// Data do registro histórico: data de RP; se o instante caiu numa pausa (sem data de RP), a data real, marcada como off-RP
const dataHist = iso => fmtRp(iso) || (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) + ' (off-RP)' : '');
const nomeTopico = it => it.publico ? `${it.classe} ${NUM(it.numero)}` : '🔒 Processo sigiloso';   // só classe e número: o assunto não vai no título do post
const autorDe = async (db, pid) => (await db.prepare("SELECT GROUP_CONCAT(nome, '; ') AS n FROM partes WHERE processo_id=? AND polo='autor'").bind(pid).first())?.n || '';

const rod = it => ({ text: it.hist ? `PJe-STF RP · registro de ${it.hist}` : 'PJe-STF RP' });
export function corpo(it) {
  const proc = `${it.classe} ${NUM(it.numero)}`, assunto = corta(limpa(it.assunto), 200);
  if (it.tipo === 'autuacao') {
    if (!it.publico) return { embeds: [{ title: '🔒 Novo processo sigiloso autuado', description: 'Os dados não são divulgados.', color: 0x546e7a, footer: rod(it) }], allowed_mentions: { parse: [] } };
    return { embeds: [{ title: `📥 Nova ${proc}`, description: `${it.autor ? `**Requerente:** ${corta(limpa(it.autor), 300)}\n` : ''}**Assunto:** ${assunto}`, color: 0x1b5e20, footer: rod(it) }], allowed_mentions: { parse: [] } };
  }
  const d = it.dados || {}, redis = /^REDISTRIBU/i.test(it.titulo || '');
  return { content: !it.hist && temDiscord(d.relDiscord) ? `<@${d.relDiscord}>` : undefined, embeds: [{ title: redis ? '🔁 Redistribuição' : '⚖️ Distribuição por sorteio', description: `**${proc}** — ${assunto}\n${d.desc ? limpa(d.desc) : 'Relator(a): ' + limpa(d.rel ? MIN(d.rel) : '–')}`, color: 0x0d47a1, footer: rod(it) }], allowed_mentions: { users: !it.hist && temDiscord(d.relDiscord) ? [String(d.relDiscord)] : [] } };
}

// ---------- Íntegra: HTML do site → texto do Discord ----------
const ENT = { nbsp: ' ', lt: '<', gt: '>', quot: '"', amp: '&', apos: "'", '#39': "'" };
const decod = t => t.replace(/&(nbsp|lt|gt|quot|amp|apos|#39);/g, (_, e) => ENT[e]).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n));
const escMd = t => t.replace(/([*_~`|\\])/g, '\\$1');
export const mdDe = h => {
  const pedacos = String(h || '').split(/(<[^>]+>)/); let out = '', href = null, rot = false, tit = null;
  const quebra = n => { out = out.replace(/[ \t]+$/, ''); if (!out) return; const m = /\n*$/.exec(out)[0].length; if (m < n) out += '\n'.repeat(n - m); };   // garante n quebras de linha antes do próximo bloco
  for (const x of pedacos) {
    if (!x) continue;
    if (x[0] !== '<') { out += escMd(decod(x)); continue; }
    const tag = (/^<\/?\s*([a-z0-9]+)/i.exec(x) || [])[1]?.toLowerCase(), fecha = x[1] === '/';
    if (/^h[1-6]$/.test(tag || '')) {
      // Título: texto em negrito, sozinho no seu parágrafo. O negrito só entra se houver texto, para títulos seguidos não se colarem.
      if (!fecha) { quebra(2); tit = out.length; }
      else if (tit !== null) {
        const t = out.slice(tit).replace(/\*\*/g, '').replace(/\s*\n\s*/g, ' ').trim();
        out = out.slice(0, tit) + (t ? `**${t}**\n\n` : ''); tit = null;
      }
    }
    else if (tag === 'b' || tag === 'strong') out += '**';
    else if (tag === 'i' || tag === 'em') out += '*';
    else if (tag === 'u') out += '__';
    else if (tag === 's' || tag === 'strike' || tag === 'del') out += '~~';
    else if (tag === 'br') out += '\n';
    else if (tag === 'img') out += '[imagem]';
    else if (tag === 'li' && !fecha) out += (!out || out.endsWith('\n') ? '' : '\n') + '• ';
    else if (tag === 'a') { if (!fecha) { href = (/href="([^"]*)"/i.exec(x) || [])[1] || null; out += href && /^https?:/i.test(href) ? '[' : ''; } else { if (href && /^https?:/i.test(href)) out += `](${href})`; href = null; } }
    else if (!fecha && (tag === 'p' || tag === 'blockquote' || tag === 'ul' || tag === 'ol' || tag === 'table')) quebra(2);
    else if (!fecha && (tag === 'div' || tag === 'tr')) quebra(1);
    else if (fecha && (tag === 'p' || tag === 'blockquote' || tag === 'ul' || tag === 'ol' || tag === 'table')) out += '\n\n';
    else if (fecha && (tag === 'div' || tag === 'tr' || tag === 'li')) out += '\n';
    else if (fecha && (tag === 'td' || tag === 'th')) out += ' | ';
    else if (tag === 'span') { if (!fecha) rot = /class="d-rot"/.test(x); else if (rot) { out += ' '; rot = false; } }   // rótulo do cabeçalho do documento ("Relator") ganha um espaço antes do valor
  }
  // negrito vazio some, mas o espaço que estava entre dois trechos em negrito fica ("**A** **B**" → "**A B**")
  return out.replace(/\*\*([ \t]*)\*\*/g, '$1').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/ \|(?=\s*(\n|$))/g, '').trim();
};
const MAX_MSG = 3800, MAX_PARTES_TEXTO = 12, MAX_ARQ = 9 * 1024 * 1024, MAX_ARQS_MSG = 10, ORCAMENTO = 40;
// Parte o texto em pedaços de até n caracteres, preferindo o fim de parágrafo
export const pedacos = (t, n = MAX_MSG) => {
  const out = []; let cur = '';
  const poe = x => { if (cur && (cur + '\n\n' + x).length > n) { out.push(cur); cur = ''; } cur = cur ? cur + '\n\n' + x : x; };
  for (const par of t.split(/\n{2,}/)) {
    if (par.length <= n) { poe(par); continue; }
    let r = par; while (r.length > n) { let k = r.lastIndexOf('\n', n); if (k < n * 0.5) k = r.lastIndexOf(' ', n); if (k < n * 0.5) k = n; poe(r.slice(0, k).trim()); r = r.slice(k).trim(); }
    if (r) poe(r);
  }
  if (cur) out.push(cur);
  return out;
};
const nomeArquivo = (titulo, nomeOrig) => {
  const ext = (/\.[A-Za-z0-9]{1,8}$/.exec(nomeOrig || '') || [''])[0];
  const base = String(titulo || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || String(nomeOrig || 'arquivo').replace(/\.[^.]+$/, '');
  return ext && base.toLowerCase().endsWith(ext.toLowerCase()) ? base : base + ext;
};

// Texto íntegro do ato: documento formatado do editor (se houver) ou o conteúdo da movimentação
async function textoDoAto(db, it) {
  if (it.andamento_id) {
    try {
      const r = await db.prepare('SELECT estado FROM documentos WHERE andamento_id=?').bind(it.andamento_id).first();
      if (r) { const js = JSON.parse(r.estado); const st = ehCom(js.tipo) ? estadoComOk(js) : estadoOk(js); if (st) return mdDe((ehCom(js.tipo) ? docComHtml(st, false) : docHtml(st, false)).s); }
    } catch { /* sem documento formatado: usa o conteúdo */ }
  }
  return mdDe(it.conteudo);
}

// Monta TODAS as mensagens de um evento (a ordem é fixa: se uma falhar no meio, o envio retoma da seguinte, sem repetir)
// Cada parte: { corpo, arquivos?: [{ id?, texto?, nome, mime, tamanho }] }
export async function montaPartes(db, it, site) {
  if (it.tipo === 'distribuicao') return [{ corpo: corpo(it) }];
  if (it.tipo === 'autuacao') return [];           // a mensagem inicial do post já é a autuação
  const proc = `${it.classe} ${NUM(it.numero)}`, assunto = corta(limpa(it.assunto), 200), peticao = it.tipo === 'peticao';
  const tit = peticao ? 'Petição inicial' : tituloAto(it.titulo), titulo = peticao ? '📑 Petição inicial' : `📄 ${tit}`, cor = peticao ? 0x1b5e20 : it.tipo === 'movimento' ? 0x37474f : 0x4a148c;
  let texto = await textoDoAto(db, it);
  const desc = mdDe(it.descricao);
  const topo = `**${proc}** — ${assunto}` + (!peticao && texto && desc ? `\n*${corta(desc.replace(/\n+/g, ' '), 300)}*` : '');
  if (!texto) texto = desc;     // movimentação só com descrição (ex.: lançada pela administração): a descrição é o texto
  const anexos = it.andamento_id ? (await db.prepare('SELECT titulo, url FROM anexos WHERE andamento_id=? ORDER BY id').bind(it.andamento_id).all()).results : [];
  const arquivos = [], avisos = [];
  for (const x of anexos) {
    const m = /^arquivo:(\d+)$/.exec(x.url);
    if (!m) { avisos.push(`🔗 ${limpa(x.titulo)}: ${x.url}`); continue; }     // link externo: segue como texto
    const f = await db.prepare('SELECT id, nome, mime, tamanho, completo FROM arquivos WHERE id=?').bind(+m[1]).first();
    if (!f || !f.completo) { avisos.push(`📎 ${limpa(x.titulo)} (arquivo indisponível)`); continue; }
    if (f.tamanho > MAX_ARQ) { avisos.push(`📎 ${limpa(x.titulo)} — arquivo de ${(f.tamanho / 1048576).toFixed(1)} MB, grande demais para o Discord${site ? ': ' + site + '/arquivo/' + f.id : ''}`); continue; }
    arquivos.push({ id: f.id, nome: nomeArquivo(x.titulo, f.nome), mime: f.mime || 'application/octet-stream', tamanho: f.tamanho });
  }
  if (avisos.length) texto = (texto ? texto + '\n\n' : '') + avisos.join('\n');
  const pe = texto ? pedacos(texto) : [];
  const partes = [];
  let lista = arquivos;      // tudo o que vai como arquivo, nesta ordem: (texto longo,) anexos na ordem da movimentação
  if (pe.length > MAX_PARTES_TEXTO) {   // texto enorme: o começo na mensagem e a íntegra num arquivo de texto
    lista = [{ texto: texto.replace(/\\([*_~`|\\])/g, '$1'), nome: nomeArquivo(it.titulo || 'texto', 'x.txt'), mime: 'text/plain; charset=utf-8', tamanho: texto.length }, ...arquivos];
    partes.push({ corpo: { embeds: [{ title: titulo, description: `${topo}\n\n${pe[0]}\n\n*… texto longo (${texto.length} caracteres): a íntegra segue no arquivo anexo.*`, color: cor, footer: rod(it) }], allowed_mentions: { parse: [] } } });
  } else if (!pe.length) partes.push({ corpo: { embeds: [{ title: titulo, description: topo, color: cor, footer: rod(it) }], allowed_mentions: { parse: [] } } });
  else pe.forEach((x, i) => partes.push({ corpo: { embeds: [{ title: i ? undefined : titulo, description: (i ? '' : topo + '\n\n') + x, color: cor, footer: { text: rod(it).text + (pe.length > 1 ? ` · ${i + 1}/${pe.length}` : '') } }], allowed_mentions: { parse: [] } } }));
  // Anexos: SEMPRE em mensagem própria, logo DEPOIS de todo o texto do ato (o Discord mostra o arquivo acima do embed quando vão na
  // mesma mensagem, o que quebra a leitura de peças textuais). A ordem é garantida porque o processo só avança depois do ato anterior
  // (SQL_RESERVA) e as partes saem em sequência. Cada mensagem de arquivos traz o nome do ato; até 10 arquivos e 9 MB por mensagem.
  const grupos = [];
  for (let i = 0; i < lista.length;) {
    const grupo = []; let tam = 0;
    while (i < lista.length && grupo.length < MAX_ARQS_MSG && (!grupo.length || tam + lista[i].tamanho <= MAX_ARQ)) { tam += lista[i].tamanho; grupo.push(lista[i++]); }
    grupos.push(grupo);
  }
  grupos.forEach((g, k) => partes.push({ corpo: { content: `📎 **Anexos — ${tit}**${grupos.length > 1 ? ` (${k + 1}/${grupos.length})` : ''}\n${g.map(f => '• ' + f.nome).join('\n')}`.slice(0, 1900), allowed_mentions: { parse: [] } }, arquivos: g }));
  return partes;
}

// Resultado de uma chamada ao Discord: { ok, id } | { falhou, erro } | { depois, erro, espera?, limite? } | { parar, erro }
const trata = r => {
  if (r.s === 200 || r.s === 201) return { ok: true, id: r.j.id };
  const cod = r.j.code, msg = `HTTP ${r.s}${cod ? ' / código ' + cod : ''}${r.j.message ? ' – ' + String(r.j.message).slice(0, 120) : ''}`;
  if (r.s === 429) return { depois: true, espera: Math.ceil((Number(r.j.retry_after) || 5) * 1000) + 500, erro: msg, limite: true };
  if (r.s === 401) return { parar: true, erro: 'Token do bot recusado pelo Discord (HTTP 401). Gere um novo token e atualize o segredo DISCORD_BOT_TOKEN.' };
  if (r.s === 403) return { falhou: true, erro: msg + ' – o bot não tem permissão no canal (precisa de Ver canal, Enviar mensagens e Incorporar links).' };
  if (r.s === 404 || r.s === 400 || r.s === 413) return { falhou: true, erro: msg };
  return { depois: true, erro: msg };
};
const chama = async (env, metodo, caminho, c) => { uso.n++; try { return trata(await discord(env, metodo, caminho, c)); } catch (e) { return { depois: true, erro: 'Falha de rede: ' + String(e.message || e).slice(0, 120) }; } };
const auditoria = (db, acao, det) => db.prepare("INSERT INTO logs(quando,admin_id,acao,detalhes) VALUES(?,?,?,?)").bind(agoraIso(), 'SISTEMA', acao, det).run();

// ---------- Envio de uma parte (mensagem, com ou sem arquivos) ----------
const API = 'https://discord.com/api/v10';
let uso = { n: 0 };     // chamadas ao Discord nesta execução (o Worker tem limite de subrequisições: ORCAMENTO)
const resposta = async r => { let j = null; try { j = await r.json(); } catch { /* sem corpo */ } return { s: r.status, j: j || {} }; };
async function bytesDoArquivo(db, id) {
  const partes = (await db.prepare('SELECT dados FROM arquivo_partes WHERE arquivo_id=? ORDER BY n').bind(id).all()).results, bin = [];
  let total = 0; for (const x of partes) { const b = atob(x.dados), u = new Uint8Array(b.length); for (let k = 0; k < b.length; k++) u[k] = b.charCodeAt(k); bin.push(u); total += u.length; }
  const out = new Uint8Array(total); let o = 0; for (const u of bin) { out.set(u, o); o += u.length; }
  return out;
}
export async function enviaParte(db, env, thread, parte) {
  uso.n++;
  if (!parte.arquivos || !parte.arquivos.length) return chama(env, 'POST', `/channels/${thread}/messages`, parte.corpo);
  try {
    const fd = new FormData();
    fd.append('payload_json', JSON.stringify({ ...parte.corpo, attachments: parte.arquivos.map((f, i) => ({ id: i, filename: f.nome })) }));
    for (let i = 0; i < parte.arquivos.length; i++) { const f = parte.arquivos[i]; fd.append(`files[${i}]`, new Blob([f.texto !== undefined ? f.texto : await bytesDoArquivo(db, f.id)], { type: f.mime }), f.nome); }
    const r = trata(await resposta(await fetch(API + `/channels/${thread}/messages`, { method: 'POST', headers: { Authorization: 'Bot ' + env.DISCORD_BOT_TOKEN, 'User-Agent': 'DiscordBot (pje-stf-rp, 1.0)' }, body: fd })));
    if (r.falhou) {   // o Discord recusou os arquivos (ex.: tamanho): avisa no post, em vez de travar o resto
      uso.n++;
      return chama(env, 'POST', `/channels/${thread}/messages`, { content: parte.arquivos.map(f => `📎 ${f.nome} — não foi possível enviar o arquivo ao Discord (${r.erro.slice(0, 80)}).`).join('\n').slice(0, 1900), allowed_mentions: { parse: [] } });
    }
    return r;
  } catch (e) { return { depois: true, erro: 'Falha de rede: ' + String(e.message || e).slice(0, 120) }; }
}

// ---------- 1) Lê os andamentos novos (com 3 min de folga) e põe na fila ----------
export async function enfileiraPub(db, env) {
  await garantePub(db);
  const max = (await db.prepare('SELECT COALESCE(MAX(id),0) AS m FROM andamentos').first()).m;
  const cur = await cfgGet(db, 'pub_cursor');
  if (cur === null || !env.DISCORD_BOT_TOKEN || !env.DISCORD_CANAL_PJE) { await cfgSet(db, 'pub_cursor', Math.max(max, Number(cur) || 0)).run(); return 0; }   // nunca publica o histórico
  const corte = new Date(Date.now() - ATRASO_MS).toISOString();
  const lote = (await db.prepare('SELECT id, processo_id, titulo, quando FROM andamentos WHERE id>? ORDER BY id LIMIT 200').bind(Number(cur)).all()).results;
  let ate = Number(cur), n = 0; const ops = [];
  for (const a of lote) {
    if (a.quando > corte) break;       // ainda na folga: a administração pode segurar
    ate = a.id;
    const tipo = tipoDe(a.titulo); if (!tipo) continue;
    const p = await db.prepare('SELECT p.sigilo, m.nome AS rel, m.discord_id AS relDiscord FROM processos p LEFT JOIN ministros m ON m.id=p.relator_id WHERE p.id=?').bind(a.processo_id).first();
    if (!p) continue;
    const pub = p.sigilo === 'publico';
    const estado = tipo === 'autuacao' ? 'pend' : pub ? 'pend' : (tipo === 'distribuicao' || tipo === 'peticao') ? 'segurado' : 'ignorado';
    const dados = tipo === 'distribuicao' ? JSON.stringify({ rel: p.rel || null, relDiscord: p.relDiscord || null }) : null;
    ops.push(db.prepare('INSERT OR IGNORE INTO discord_posts(tipo,processo_id,andamento_id,estado,motivo,publico,dados,criado,proximo) VALUES(?,?,?,?,?,?,?,?,?)').bind(tipo, a.processo_id, a.id, estado, estado === 'pend' ? null : 'sigilo', pub ? 1 : 0, dados, agoraIso(), agoraIso()));
    n++;
  }
  ops.push(cfgSet(db, 'pub_cursor', ate));
  await db.batch(ops);
  return n;
}

// ---------- 2) Sigilo mudou: renomeia o post, edita a mensagem inicial e libera a distribuição ----------
async function sincroniza(db, env, site) {
  await db.prepare("UPDATE discord_posts SET estado='pend', proximo=?, criado=?, motivo=NULL WHERE tipo IN ('distribuicao','peticao') AND estado='segurado' AND motivo='sigilo' AND processo_id IN (SELECT id FROM processos WHERE sigilo='publico')").bind(agoraIso(), agoraIso()).run();
  const rows = (await db.prepare("SELECT t.processo_id, t.thread_id, p.classe, p.numero, p.assunto, (p.sigilo='publico') AS pub FROM discord_threads t JOIN processos p ON p.id=t.processo_id WHERE t.publico <> (p.sigilo='publico') LIMIT 5").all()).results;
  for (const d of rows) {
    const it = { tipo: 'autuacao', classe: d.classe, numero: d.numero, assunto: d.assunto, autor: d.pub ? await autorDe(db, d.processo_id) : '', publico: !!d.pub };
    let r = await chama(env, 'PATCH', `/channels/${d.thread_id}`, { name: nomeTopico(it), archived: false });   // desarquiva, se preciso
    if (r.ok) r = await chama(env, 'PATCH', `/channels/${d.thread_id}/messages/${d.thread_id}`, corpo(it, site));   // a mensagem inicial tem o mesmo ID do post
    if (r.ok) { await db.prepare('UPDATE discord_threads SET publico=? WHERE processo_id=?').bind(d.pub ? 1 : 0, d.processo_id).run(); await auditoria(db, 'editou publicação no Discord', `${d.classe} ${NUM(d.numero)}: post ${d.pub ? 'passou a mostrar os dados (sigilo levantado)' : 'voltou ao aviso neutro (processo deixou de ser público)'}`); }
    else if (r.falhou) { await db.prepare('UPDATE discord_threads SET publico=? WHERE processo_id=?').bind(d.pub ? 1 : 0, d.processo_id).run(); await auditoria(db, 'falha ao editar publicação no Discord', `${d.classe} ${NUM(d.numero)}: ${r.erro}`); }
    else if (r.parar || r.limite) break;
  }
}

// Post (tópico) do processo no fórum: acha o que já existe ou cria, com a mensagem inicial de autuação (neutra se não for público)
async function garanteThread(db, env, it, pub, forum, site) {
  const t = await db.prepare('SELECT thread_id FROM discord_threads WHERE processo_id=?').bind(it.processo_id).first();
  if (t) return { ok: true, id: t.thread_id, existia: true };
  const ini = { tipo: 'autuacao', classe: it.classe, numero: it.numero, assunto: it.assunto, autor: pub ? await autorDe(db, it.processo_id) : '', publico: pub, hist: it.hist };
  const r = await chama(env, 'POST', `/channels/${forum}/threads`, { name: nomeTopico(ini), auto_archive_duration: 10080, message: corpo(ini, site) });
  if (r.ok) await db.prepare('INSERT OR REPLACE INTO discord_threads(processo_id,thread_id,forum,publico,criado) VALUES(?,?,?,?,?)').bind(it.processo_id, r.id, forum, pub ? 1 : 0, agoraIso()).run();
  return r;
}

// ---------- 3) Envia a fila ----------
// Reserva de um item (vale por 2 min). Dentro de um mesmo processo a ordem é ESTRITA: um item só é reservado quando nenhum item anterior
// do mesmo processo ainda está por publicar (nem sendo enviado por outra execução, nem esperando nova tentativa). Sem isso, duas
// execuções simultâneas (cron + envio disparado por um POST do site) mandavam itens diferentes ao mesmo post ao mesmo tempo, e os
// arquivos, mais lentos que o texto, chegavam depois do ato seguinte.
export const SQL_RESERVA = "UPDATE discord_posts SET proximo=? WHERE id=? AND estado='pend' AND proximo<=? AND NOT EXISTS (SELECT 1 FROM discord_posts e WHERE e.processo_id=discord_posts.processo_id AND e.estado='pend' AND e.id<discord_posts.id)";
export async function publica(env, site) {
  const db = env.DB; if (!db) return { enviados: 0 };
  site = site || env.SITE_URL || '';
  uso = { n: 0 };
  await enfileiraPub(db, env);
  if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CANAL_PJE) return { enviados: 0 };
  await sincroniza(db, env, site);
  const agora = agoraIso();
  const itens = (await db.prepare(`SELECT d.*, p.classe, p.numero, p.assunto, p.sigilo, p.autuado_em, a.titulo, a.descricao, a.conteudo, a.quando AS aquando FROM discord_posts d JOIN processos p ON p.id=d.processo_id LEFT JOIN andamentos a ON a.id=d.andamento_id WHERE d.estado='pend' AND d.proximo<=? ORDER BY d.id LIMIT ${LOTE}`).bind(agora).all()).results;
  let enviados = 0;
  for (const it of itens) {
    const res = await db.prepare(SQL_RESERVA).bind(new Date(Date.now() + 120e3).toISOString(), it.id, agora).run();
    if (res.meta && res.meta.changes === 0) continue;
    const marca = (estado, motivo) => db.prepare('UPDATE discord_posts SET estado=?, motivo=? WHERE id=?').bind(estado, motivo, it.id).run();
    if (uso.n >= ORCAMENTO) { await db.prepare('UPDATE discord_posts SET proximo=? WHERE id=?').bind(agoraIso(), it.id).run(); break; }
    if (it.andamento_id && !it.titulo) { await marca('ignorado', 'movimentação excluída'); continue; }
    if (Date.now() - Date.parse(it.criado) > VALE_MS) { await db.prepare("UPDATE discord_posts SET estado='falhou', erro='Publicação vencida (mais de 3 dias)' WHERE id=?").bind(it.id).run(); continue; }
    const pub = it.sigilo === 'publico';
    if (it.tipo !== 'autuacao' && !pub) { await marca(it.tipo === 'distribuicao' || it.tipo === 'peticao' ? 'segurado' : 'ignorado', 'sigilo'); continue; }      // sigilo mudou depois de entrar na fila
    const canal = await canalDe(db, env, it.tipo);
    if (!canal) { await db.prepare("UPDATE discord_posts SET estado='falhou', erro='Canal não configurado' WHERE id=?").bind(it.id).run(); continue; }
    let dados = null; try { dados = it.dados ? JSON.parse(it.dados) : null; } catch { /* sem dados */ }
    it.hist = dados && dados.hist ? dataHist(it.tipo === 'autuacao' ? it.autuado_em : it.aquando || it.autuado_em) : '';
    let r = await garanteThread(db, env, it, pub, canal, site), thread = r.id, ultima = thread, parcial = false;
    if (r.ok) {
      const partes = await montaPartes(db, { ...it, dados, publico: pub }, site);
      let i = it.feitas || 0;
      for (; i < partes.length; i++) {
        if (uso.n >= ORCAMENTO) { parcial = true; break; }        // acabou o orçamento de chamadas desta execução: continua na próxima
        r = await enviaParte(db, env, thread, partes[i]);
        if (!r.ok) break;
        ultima = r.id || ultima;
        await db.prepare('UPDATE discord_posts SET feitas=? WHERE id=?').bind(i + 1, it.id).run();
      }
      if (parcial) { await db.prepare('UPDATE discord_posts SET proximo=? WHERE id=?').bind(agoraIso(), it.id).run(); break; }
      if (r.ok) r = { ok: true, id: ultima };
    }
    if (r.ok) {
      enviados++;
      await db.prepare("UPDATE discord_posts SET estado='ok', canal=?, message_id=?, publico=?, enviado=?, erro=NULL WHERE id=?").bind(thread, r.id || null, pub ? 1 : 0, agoraIso(), it.id).run();
      await auditoria(db, 'publicou no Discord', `${it.classe} ${NUM(it.numero)}: ${it.tipo === 'autuacao' ? 'autuação (post do processo)' : it.tipo === 'distribuicao' ? 'distribuição' : it.titulo}${it.tipo === 'autuacao' && !pub ? ' (aviso neutro: processo não público)' : ''}`);
    } else if (r.falhou) await db.prepare("UPDATE discord_posts SET estado='falhou', erro=? WHERE id=?").bind(r.erro, it.id).run();
    else if (r.parar) { await db.prepare('UPDATE discord_posts SET proximo=?, erro=? WHERE id=?').bind(new Date(Date.now() + 600e3).toISOString(), r.erro, it.id).run(); await cfgSet(db, 'bot_erro', r.erro).run(); break; }
    else {
      const t = it.tentativas + (r.limite ? 0 : 1);
      if (t >= MAX_TENT) await db.prepare("UPDATE discord_posts SET estado='falhou', tentativas=?, erro=? WHERE id=?").bind(t, r.erro, it.id).run();
      else await db.prepare('UPDATE discord_posts SET tentativas=?, proximo=?, erro=? WHERE id=?').bind(t, new Date(Date.now() + (r.espera || 60e3 * 2 ** t)).toISOString(), r.erro, it.id).run();
      if (r.limite) break;
    }
  }
  await db.prepare("DELETE FROM discord_posts WHERE estado IN ('ignorado','falhou') AND criado<?").bind(new Date(Date.now() - 30 * 864e5).toISOString()).run();
  return { enviados };
}

// ---------- Importação do histórico: cria o post de TODOS os processos e põe neles a distribuição, os atos e as demais movimentações já existentes ----------
// Entra na mesma fila (mais antigo primeiro, para o processo mais novo ficar no topo do fórum). Sem menções, com o rótulo "registro de <data de RP>",
// mesmas regras de sigilo da publicação ao vivo, e sem repetir o que já foi publicado. Movimentações dos últimos 3 min ficam para a publicação ao vivo.
const HIST = '%"hist":1%';
export async function planoHistorico(db) {
  await garantePub(db);
  const ja = new Set((await db.prepare('SELECT tipo, processo_id, andamento_id FROM discord_posts').all()).results.map(x => `${x.tipo}|${x.processo_id}|${x.andamento_id}`));
  const corte = new Date(Date.now() - ATRASO_MS).toISOString();
  const procs = (await db.prepare('SELECT id, numero, sigilo FROM processos ORDER BY numero').all()).results;
  const por = new Map();
  for (const a of (await db.prepare('SELECT id, processo_id, titulo, descricao, quando FROM andamentos ORDER BY processo_id, seq').all()).results) { if (!por.has(a.processo_id)) por.set(a.processo_id, []); por.get(a.processo_id).push(a); }
  const rows = [];
  for (const p of procs) {
    const pub = p.sigilo === 'publico', lista = por.get(p.id) || [], tri = lista.find(a => tipoDe(a.titulo) === 'autuacao');
    if (tri && tri.quando > corte) continue;   // processo recém-autuado: segue o caminho normal (com a folga de 3 min)
    const novo = (tipo, aid, estado, dados) => { if (!ja.has(`${tipo}|${p.id}|${aid}`)) rows.push({ tipo, pid: p.id, aid, estado, publico: pub ? 1 : 0, dados: JSON.stringify(dados) }); };
    novo('autuacao', tri ? tri.id : 0, 'pend', { hist: 1 });
    for (const a of lista) {
      const t = tipoDe(a.titulo); if (!t || t === 'autuacao' || a.quando > corte) continue;
      if (t === 'distribuicao') novo(t, a.id, pub ? 'pend' : 'segurado', { hist: 1, desc: semHtml(a.descricao) });
      else if (t === 'peticao') novo(t, a.id, pub ? 'pend' : 'segurado', { hist: 1 });
      else if (pub) novo(t, a.id, 'pend', { hist: 1 });
    }
  }
  return rows;
}
export async function importaHistorico(db) {
  const rows = await planoHistorico(db), agora = agoraIso();
  for (let i = 0; i < rows.length; i += 40) await db.batch(rows.slice(i, i + 40).map(r => db.prepare('INSERT OR IGNORE INTO discord_posts(tipo,processo_id,andamento_id,estado,motivo,publico,dados,criado,proximo) VALUES(?,?,?,?,?,?,?,?,?)').bind(r.tipo, r.pid, r.aid, r.estado, r.estado === 'segurado' ? 'sigilo' : null, r.publico, r.dados, agora, agora)));
  return rows;
}
export const progressoHistorico = async db => (await db.prepare("SELECT COALESCE(SUM(estado='pend'),0) AS pend, COALESCE(SUM(estado='ok'),0) AS ok, COALESCE(SUM(estado='falhou'),0) AS falhou FROM discord_posts WHERE dados LIKE ?").bind(HIST).first());
// Esquece tudo o que consta como publicado (posts do fórum apagados à mão): apaga os registros de publicação e os posts guardados.
// Não mexe no Discord nem nos processos; só as travas "Não publicar" da administração são mantidas. Depois, "Importar histórico" refaz tudo.
export async function zeraPublicacoes(db) {
  await garantePub(db);
  const n = await db.prepare('SELECT COUNT(*) AS n FROM discord_posts').first(), t = await db.prepare('SELECT COUNT(*) AS n FROM discord_threads').first();
  await db.batch([db.prepare("DELETE FROM discord_posts WHERE NOT (estado='segurado' AND motivo='admin')"), db.prepare('DELETE FROM discord_threads')]);
  const resta = await db.prepare('SELECT COUNT(*) AS n FROM discord_posts').first();
  return { registros: n.n - resta.n, posts: t.n, mantidas: resta.n };
}
export const cancelaHistorico = async db => (await db.prepare("DELETE FROM discord_posts WHERE estado='pend' AND dados LIKE ?").bind(HIST).run()).meta?.changes ?? 0;

// Depois de cada POST do site, tenta publicar em segundo plano (o cron de 1 min também chama); sem efeito no modo de teste
export const pubDepois = async (c, next) => {
  await next();
  if (c.req.method !== 'POST' || !c.env.DISCORD_BOT_TOKEN || !c.env.DISCORD_CANAL_PJE) return;
  const u = c.get('u'); if (u && u.teste) return;
  const p = publica(c.env, new URL(c.req.url).origin).catch(e => console.error('discord-pub', e && e.message));
  try { c.executionCtx.waitUntil(p); } catch { await p; }
};

// ---------- Apagar o post de um processo (ao excluir o processo) ----------
// Devolve { apagou, txt, aviso }. Nunca lança: se o Discord recusar, o aviso diz o que fazer (precisa da permissão "Gerenciar posts" no fórum).
export async function apagaPostDiscord(env, db, processoId) {
  await garantePub(db);
  const t = await db.prepare('SELECT thread_id FROM discord_threads WHERE processo_id=?').bind(processoId).first();
  if (!t) return { apagou: false, txt: 'não havia post' };
  if (!env.DISCORD_BOT_TOKEN) return { apagou: false, txt: `não apagado (sem token; post ${t.thread_id})`, aviso: 'Atenção: o post do Discord não foi apagado (o bot não está ligado). Apague-o à mão no fórum.' };
  uso = { n: 0 };
  let r; try { r = await discord(env, 'DELETE', '/channels/' + t.thread_id); } catch (e) { r = { s: 0, j: {} }; }
  if (r.s === 200 || r.s === 204 || r.s === 404) return { apagou: true, txt: r.s === 404 ? 'já não existia no Discord' : 'apagado' };
  const motivo = r.s === 403 ? 'o bot não tem a permissão "Gerenciar posts" no fórum' : `erro HTTP ${r.s}`;
  return { apagou: false, txt: `NÃO apagado (${motivo}; post ${t.thread_id})`, aviso: `Atenção: o post do Discord não foi apagado (${motivo}). Apague-o à mão no fórum` + (r.s === 403 ? ' ou dê ao bot a permissão "Gerenciar posts" nele.' : '.') };
}

// ---------- Administração ----------
export const pubDoProcesso = async (db, pid) => { await garantePub(db); return new Map((await db.prepare('SELECT * FROM discord_posts WHERE processo_id=?').bind(pid).all()).results.map(x => [x.andamento_id, x])); };
// Controle mostrado na movimentação (só administração)
// Logo como a "AO VIVO" da TV: preenchido e verde = já está no Discord; vazado e preto = não está
const DC_VAZADO = raw('<svg class="ic dcv" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 12a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/><path d="M14 12a1 1 0 1 0 2 0a1 1 0 0 0-2 0"/><path d="M15.5 17c0 1 1.5 3 2 3c1.5 0 2.833-1.667 3.5-3c.667-1.667.5-5.833-1.5-11.5c-1.457-1.015-3-1.34-4.5-1.5l-.972 1.923a11.913 11.913 0 0 0-4.053 0l-.975-1.923c-1.5.16-3.043.485-4.5 1.5c-2 5.667-2.167 9.833-1.5 11.5c.667 1.333 2 3 3.5 3c.5 0 2-2 2-3"/><path d="M7 16.5c3.5 1 6.5 1 10 0"/></svg>');
export const celulaDiscord = (a, row, p) => {
  const t = tipoDe(a.titulo); if (!t) return '';
  const st = (cls, dica, logo) => html`<span class="ai ai-st ${cls}" role="img" title="${dica}" aria-label="${dica}">${logo}</span>`;
  if (row && row.estado === 'ok') return st('dc-ok', 'Publicado no Discord', raw('<span class="dc"></span>'));
  if (row && row.estado === 'falhou') return st('dc-er', 'A publicação no Discord falhou', DC_VAZADO);
  if (row && row.motivo === 'sigilo') return st('dc-off', 'Não publicado no Discord (sigilo)', DC_VAZADO);
  const f = (acao, cls, dica) => html`<form class="ai-f" method="post" action="/processo/${p.numero}/andamento/${a.id}/discord"><input type="hidden" name="acao" value="${acao}"><button class="ai ${cls}" title="${dica}" aria-label="${dica}">${DC_VAZADO}</button></form>`;
  if (row && row.estado === 'segurado') return f('liberar', 'dc-off', 'Não será publicado no Discord. Clique para publicar');
  return f('segurar', 'dc-pend', 'Ainda não está no Discord: sai 3 minutos depois da movimentação. Clique para não publicar');
};

export function registraPub(app, { volta, log, falha }) {
  app.post('/processo/:n/andamento/:id/discord', async c => {
    const db = c.env.DB, n = parseInt(c.req.param('n'), 10), id = parseInt(c.req.param('id'), 10), b = await c.req.parseBody();
    await garantePub(db);
    const a = await db.prepare('SELECT a.id,a.seq,a.titulo,a.processo_id,p.classe,p.numero,p.sigilo FROM andamentos a JOIN processos p ON p.id=a.processo_id WHERE a.id=? AND p.numero=?').bind(id, n).first();
    if (!a) return falha(c, 'Movimentação não encontrada.');
    const tipo = tipoDe(a.titulo);
    if (!tipo) return falha(c, 'Esse tipo de movimentação não é publicado no Discord.');
    const r = await db.prepare('SELECT * FROM discord_posts WHERE tipo=? AND processo_id=? AND andamento_id=?').bind(tipo, a.processo_id, a.id).first();
    if (r && r.estado === 'ok') return volta(c, '/processo/' + n, null, 'Essa movimentação já foi publicada no Discord.');
    if (b.acao === 'segurar') {
      if (r) await db.prepare("UPDATE discord_posts SET estado='segurado', motivo='admin' WHERE id=?").bind(r.id).run();
      else await db.prepare("INSERT INTO discord_posts(tipo,processo_id,andamento_id,estado,motivo,publico,criado,proximo) VALUES(?,?,?,'segurado','admin',?,?,?)").bind(tipo, a.processo_id, a.id, a.sigilo === 'publico' ? 1 : 0, agoraIso(), agoraIso()).run();
      await log(c, 'segurou publicação no Discord', `${a.classe} ${NUM(a.numero)}: mov. ${a.seq} (${a.titulo})`);
      return volta(c, '/processo/' + n, `Movimentação ${a.seq}: não será publicada no Discord.`);
    }
    if (b.acao === 'liberar') {
      if (!r || r.motivo !== 'admin') return volta(c, '/processo/' + n, null, 'Nada para liberar nessa movimentação.');
      await db.prepare("UPDATE discord_posts SET estado='pend', motivo=NULL, proximo=?, criado=? WHERE id=?").bind(agoraIso(), agoraIso(), r.id).run();
      await log(c, 'liberou publicação no Discord', `${a.classe} ${NUM(a.numero)}: mov. ${a.seq} (${a.titulo})`);
      return volta(c, '/processo/' + n, `Movimentação ${a.seq}: será publicada no Discord em instantes.`);
    }
    return falha(c, 'Ação inválida.');
  });

  app.get('/admin/discord', async c => {
    const db = c.env.DB, env = c.env; await garantePub(db);
    const canal = await canalDe(db, env, 'ato');
    const n = await db.prepare("SELECT SUM(estado='pend') AS pend, SUM(estado='ok') AS ok, SUM(estado='falhou') AS falhou, SUM(estado='segurado') AS seg, SUM(estado='ignorado') AS ign FROM discord_posts").first();
    const ult = (await db.prepare('SELECT d.*, p.classe, p.numero FROM discord_posts d JOIN processos p ON p.id=d.processo_id ORDER BY d.id DESC LIMIT 20').all()).results;
    const tipoTxt = { autuacao: 'Autuação', peticao: 'Petição inicial', distribuicao: 'Distribuição', ato: 'Ato', movimento: 'Movimentação' }, estTxt = { pend: 'Na fila', ok: 'Publicado', falhou: 'Falhou', segurado: 'Segurado', ignorado: 'Não publicado' };
    const ligado = env.DISCORD_BOT_TOKEN && canal;
    const plano = ligado ? await planoHistorico(db) : [], hist = await progressoHistorico(db);
    return pagina(c, 'Publicações no Discord', 'Publicações no Discord', html`<div class="cd"><h2>Situação</h2>
<p>${ligado ? html`<b>Ligado.</b> Fórum: <code>${canal}</code>.` : html`<b>Desligado.</b> ${env.DISCORD_BOT_TOKEN ? html`Falta a variável <code>DISCORD_CANAL_PJE</code> (ID do fórum).` : html`Falta o segredo <code>DISCORD_BOT_TOKEN</code>.`}`}</p>
<p>Fila: <b>${n.pend || 0}</b> aguardando · <b>${n.ok || 0}</b> publicadas · <b>${n.falhou || 0}</b> com falha · <b>${n.seg || 0}</b> seguradas · <b>${n.ign || 0}</b> não publicadas (sigilo ou movimentação excluída).</p>
${ligado ? html`<form class="il" method="post" action="/admin/discord/teste"><button class="bs">Testar o fórum</button></form>` : ''}</div>
<div class="cd"><h2>Como funciona</h2><p>Cada processo vira um <b>post no fórum</b>, criado na <b>autuação</b>. Dentro dele entram, sozinhos, <b>3 minutos depois</b> da movimentação: a <b>petição inicial</b>, a <b>distribuição</b>, os <b>atos</b> (despacho, decisão, acórdão, trânsito em julgado, baixa) e <b>todas as demais movimentações</b> (manifestações, petições juntadas, conclusos, habilitação…): o processo sai <b>completo</b>, desde que seja público. Cada movimentação sai <b>na íntegra</b>: o texto completo (em várias mensagens, se for longo) e os <b>anexos como arquivos</b> do Discord (o PDF abre direto), sem link para o site. Arquivo acima de 9 MB não cabe no Discord: nesse caso a mensagem avisa e indica o arquivo no site. Nesses 3 minutos você pode abrir o processo e clicar em <i>Não publicar no Discord</i> na movimentação (ou corrigir o nome). Processo que não é público vira o post <i>“Processo sigiloso”</i>, sem dados; quando o sigilo é levantado, o post é renomeado, a mensagem inicial mostra os dados e a petição inicial e a distribuição saem.</p></div>
<div class="cd"><h2>Importar o histórico para o fórum</h2>${ligado ? html`<p>Cria o post de <b>todos os processos</b> do site e coloca neles a petição inicial, a distribuição, os atos e todas as demais movimentações que já existem (na íntegra, com os anexos), do mais antigo para o mais novo. <b>Não menciona ninguém</b>, marca cada mensagem como <i>registro de &lt;data no RP&gt;</i>, respeita o sigilo (processo não público vira “Processo sigiloso”) e não repete o que já foi publicado. Pode rodar de novo sem duplicar.</p>
${plano.length ? html`<p>Falta importar: <b>${plano.filter(x => x.tipo === 'autuacao').length}</b> post(s) de processo e <b>${plano.filter(x => x.tipo !== 'autuacao').length}</b> mensagem(ns) dentro deles.</p><form class="il" method="post" action="/admin/discord/historico" data-confirma="Criar ${plano.filter(x => x.tipo === 'autuacao').length} post(s) e ${plano.filter(x => x.tipo !== 'autuacao').length} mensagem(ns) no fórum? Sem menções; o sigilo é respeitado. Leva alguns minutos."><input type="hidden" name="acao" value="importar"><button class="btn">Importar histórico</button></form>` : html`<p>Nada novo para importar.</p>`}
${(hist.pend || hist.ok || hist.falhou) ? html`<p>Importação: <b>${hist.ok}</b> publicadas · <b>${hist.pend}</b> na fila · <b>${hist.falhou}</b> com falha.${hist.pend ? html` <form class="il" method="post" action="/admin/discord/historico" data-confirma="Cancelar o que ainda está na fila da importação? O que já foi publicado continua no fórum."><input type="hidden" name="acao" value="cancelar"><button class="bl">Cancelar o que falta</button></form>` : ''}</p>` : ''}` : html`<p>Ligue a publicação primeiro (token e ID do fórum).</p>`}</div>
<div class="cd"><h2>Recomeçar do zero</h2><p>Use quando os posts do fórum foram <b>apagados à mão</b> no Discord e o site ainda acha que estão publicados. Isso faz o site <b>esquecer tudo o que consta como publicado</b>: todos os processos voltam a ficar pendentes de publicação (depois é só clicar em <i>Importar histórico</i>). <b>Não apaga nada no Discord nem nos processos</b>; só as travas <i>Não publicar no Discord</i> são mantidas.</p>
<form class="il" method="post" action="/admin/discord/zerar" data-confirma="Esquecer tudo o que consta como publicado no Discord? Os processos voltam a ficar pendentes de publicação. Nada é apagado no Discord nem no site."><button class="bl">Zerar o que consta como publicado</button></form></div>
<div class="cd"><h2>Últimas publicações</h2>${ult.length ? html`<div class="sc"><table><tr><th>Quando</th><th>Processo</th><th>Tipo</th><th>Situação</th></tr>${ult.map((x, i) => html`<tr class="${i % 2 ? 'z' : ''}"><td>${x.criado.slice(0, 16).replace('T', ' ')}</td><td>${x.classe} ${NUM(x.numero)}</td><td>${tipoTxt[x.tipo] || x.tipo}${x.publico ? '' : ' (neutra)'}</td><td>${estTxt[x.estado] || x.estado}${x.motivo ? ' (' + x.motivo + ')' : ''}${x.erro ? html`<br><small>${x.erro}</small>` : ''}</td></tr>`)}</table></div>` : html`<p>Nada publicado ainda.</p>`}</div>`);
  });

  app.post('/admin/discord/zerar', async c => {
    const db = c.env.DB, r = await zeraPublicacoes(db);
    await log(c, 'zerou o registro de publicações no Discord', `${r.registros} registro(s) e ${r.posts} post(s) esquecidos; ${r.mantidas} trava(s) mantida(s)`);
    return volta(c, '/admin/discord', `Pronto: o site esqueceu ${r.registros} publicação(ões) e ${r.posts} post(s). Tudo está pendente de publicação. Clique em "Importar histórico" para publicar de novo.`);
  });

  app.post('/admin/discord/historico', async c => {
    const db = c.env.DB, env = c.env, b = await c.req.parseBody(); await garantePub(db);
    if (!env.DISCORD_BOT_TOKEN || !env.DISCORD_CANAL_PJE) return volta(c, '/admin/discord', null, 'Falta o DISCORD_BOT_TOKEN ou a variável DISCORD_CANAL_PJE.');
    if (b.acao === 'cancelar') { const n = await cancelaHistorico(db); await log(c, 'cancelou a importação do histórico no Discord', `${n} item(ns) tirados da fila`); return volta(c, '/admin/discord', `Importação cancelada: ${n} item(ns) saíram da fila.`); }
    const rows = await importaHistorico(db);
    await log(c, 'iniciou a importação do histórico no Discord', `${rows.filter(x => x.tipo === 'autuacao').length} processo(s), ${rows.filter(x => x.tipo !== 'autuacao').length} mensagem(ns) na fila`);
    return volta(c, '/admin/discord', rows.length ? `Importação iniciada: ${rows.filter(x => x.tipo === 'autuacao').length} post(s) de processo e ${rows.filter(x => x.tipo !== 'autuacao').length} mensagem(ns) na fila. Os envios saem aos poucos; acompanhe nesta página.` : 'Nada novo para importar.');
  });

  app.post('/admin/discord/teste', async c => {
    const db = c.env.DB, env = c.env; await garantePub(db);
    const canal = await canalDe(db, env, 'ato');
    if (!env.DISCORD_BOT_TOKEN || !canal) return volta(c, '/admin/discord', null, 'Falta o DISCORD_BOT_TOKEN ou a variável DISCORD_CANAL_PJE.');
    const g = await discord(env, 'GET', '/channels/' + encodeURIComponent(canal));
    if (g.s !== 200) return volta(c, '/admin/discord', null, `O Discord não deixou o bot ver o canal ${canal} (HTTP ${g.s}). Confira o ID e se o cargo do bot tem "Ver canal" nele.`);
    if (g.j.type !== 15) return volta(c, '/admin/discord', null, `O canal ${canal} (${g.j.name || '?'}) não é um fórum (tipo ${g.j.type}). Use o ID de um canal do tipo fórum.`);
    const r = await chama(env, 'POST', `/channels/${canal}/threads`, { name: '🧪 Teste de publicação (pode apagar)', auto_archive_duration: 60, message: { embeds: [{ title: '🧪 Mensagem de teste', description: 'O PJe-STF RP consegue publicar neste fórum. Pode apagar este post.', color: 0x546e7a, footer: { text: 'PJe-STF RP' } }], allowed_mentions: { parse: [] } } });
    if (r.ok) { await log(c, 'testou a publicação no Discord', 'Post de teste criado no fórum'); return volta(c, '/admin/discord', `Funcionou: o fórum "${g.j.name}" recebeu um post de teste. Pode apagá-lo.`); }
    return volta(c, '/admin/discord', null, 'Não foi possível criar o post: ' + (r.erro || 'erro desconhecido'));
  });
}
