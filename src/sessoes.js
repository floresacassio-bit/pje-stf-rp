import { baixaStmt } from './conclusos.js';
import { html, raw, fmt, limpa } from './util.js';
import { registraAta } from './ata.js';
import { registraVotos, folhaVoto, podeVoto, votosFormatados } from './votos.js';
import { pagina, voltar, tag, rte, MIN, NUM, RESP, funcaoMin, ico, AVATAR, CLIPE } from './layout.js';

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
const SQL_LIB = "CREATE TABLE IF NOT EXISTS liberacoes(id INTEGER PRIMARY KEY AUTOINCREMENT, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, tipo TEXT NOT NULL DEFAULT 'julgamento', status TEXT NOT NULL DEFAULT 'liberado', por_id INTEGER, quando TEXT NOT NULL, obs TEXT, encerrada_em TEXT)";
export const garanteSessoes = db => tab ||= db.batch([
  db.prepare('CREATE TABLE IF NOT EXISTS ministro_fotos(ministro_id INTEGER PRIMARY KEY, mime TEXT NOT NULL, dados TEXT NOT NULL, atualizado TEXT NOT NULL)'),
  db.prepare("CREATE TABLE IF NOT EXISTS sessoes(id INTEGER PRIMARY KEY AUTOINCREMENT, numero INTEGER NOT NULL, ano INTEGER NOT NULL, orgao TEXT NOT NULL DEFAULT 'Plenário', inicio TEXT, fim TEXT, status TEXT NOT NULL DEFAULT 'agendada', aberta_em TEXT, encerrada_em TEXT, criado TEXT NOT NULL, composicao TEXT)"),
  db.prepare("CREATE TABLE IF NOT EXISTS pauta(id INTEGER PRIMARY KEY AUTOINCREMENT, sessao_id INTEGER NOT NULL REFERENCES sessoes(id) ON DELETE CASCADE, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, ordem INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'em_julgamento', proposta TEXT, relatorio TEXT, voto TEXT, por_id INTEGER, resultado TEXT, placar TEXT, tipo TEXT NOT NULL DEFAULT 'julgamento')"),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_pauta_s ON pauta(sessao_id, ordem)'),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_pauta_p ON pauta(processo_id)'),
  db.prepare('CREATE TABLE IF NOT EXISTS votos(id INTEGER PRIMARY KEY AUTOINCREMENT, pauta_id INTEGER NOT NULL REFERENCES pauta(id) ON DELETE CASCADE, ministro_id INTEGER NOT NULL, tipo TEXT NOT NULL, acompanha_id INTEGER, texto TEXT, quando TEXT NOT NULL, UNIQUE(pauta_id, ministro_id))'),
  // Voto formatado em arquivo (PDF etc.): um por ministro em cada item da pauta (o do relator fica com o id do relator).
  // O arquivo em si fica em "arquivos"/"arquivo_partes", o mesmo envio usado nas movimentações.
  db.prepare('CREATE TABLE IF NOT EXISTS arquivos(id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, mime TEXT NOT NULL, tamanho INTEGER NOT NULL, dono TEXT NOT NULL, criado TEXT NOT NULL, completo INTEGER NOT NULL DEFAULT 0)'),
  db.prepare('CREATE TABLE IF NOT EXISTS arquivo_partes(arquivo_id INTEGER NOT NULL, n INTEGER NOT NULL, dados TEXT NOT NULL, PRIMARY KEY(arquivo_id, n))'),
  db.prepare('CREATE TABLE IF NOT EXISTS voto_anexos(id INTEGER PRIMARY KEY AUTOINCREMENT, pauta_id INTEGER NOT NULL REFERENCES pauta(id) ON DELETE CASCADE, ministro_id INTEGER NOT NULL, arquivo_id INTEGER NOT NULL, titulo TEXT NOT NULL, UNIQUE(pauta_id, ministro_id))'),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_vanx_a ON voto_anexos(arquivo_id)'),
  // Voto redigido no editor do site (documento formatado no padrão dos votos do STF): um por ministro em cada item da pauta
  db.prepare('CREATE TABLE IF NOT EXISTS voto_docs(pauta_id INTEGER NOT NULL REFERENCES pauta(id) ON DELETE CASCADE, ministro_id INTEGER NOT NULL, estado TEXT NOT NULL, atualizado TEXT NOT NULL, PRIMARY KEY(pauta_id, ministro_id))'),
  // Determinações da Presidência registradas na ata (acréscimos, nunca editados nem apagados: só "tornados sem efeito")
  db.prepare('CREATE TABLE IF NOT EXISTS ata_pres(id INTEGER PRIMARY KEY AUTOINCREMENT, sessao_id INTEGER NOT NULL REFERENCES sessoes(id) ON DELETE CASCADE, pauta_id INTEGER, tipo TEXT NOT NULL, texto TEXT NOT NULL, autor_id INTEGER NOT NULL, autor_nome TEXT NOT NULL, quando TEXT NOT NULL, anulada_em TEXT, anulada_por TEXT, anulada_motivo TEXT)'),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_atapres_s ON ata_pres(sessao_id, id)'),
  db.prepare(SQL_LIB),
  db.prepare('CREATE INDEX IF NOT EXISTS ix_lib_p ON liberacoes(processo_id, status)'),
  db.prepare("CREATE UNIQUE INDEX IF NOT EXISTS ux_lib_ativa ON liberacoes(processo_id) WHERE status='liberado'"),
]).then(async () => {
  // Bancos criados antes desta versão: a pauta ganha a coluna "tipo" (julgamento ou referendo)
  const tem = async () => (await db.prepare('PRAGMA table_info(pauta)').all()).results.some(x => x.name === 'tipo');
  // A ata congela a composição do órgão no encerramento da sessão
  const temComp = async () => (await db.prepare('PRAGMA table_info(sessoes)').all()).results.some(x => x.name === 'composicao');
  if (!(await temComp())) { try { await db.prepare('ALTER TABLE sessoes ADD COLUMN composicao TEXT').run(); } catch (e) { if (!(await temComp())) throw e; } }
  if (!(await tem())) { try { await db.prepare("ALTER TABLE pauta ADD COLUMN tipo TEXT NOT NULL DEFAULT 'julgamento'").run(); } catch (e) { if (!(await tem())) throw e; } }
  // Movimentações antigas do sistema que ainda trazem remissão a artigo: tira só a remissão (idempotente; pode ser removido depois)
  try {
    const EXPR = [['; art. 21, § 4º, e art. 83, I)', ')'], [' (art. 21, § 4º, e art. 83, I)', ''], [' (art. 21, § 1º)', ''], [' (art. 21, § 5º, e art. 73, I)', ''], [' (art. 21, § 6º)', ''], [' (art. 19, VIII)', ''], [' (art. 72)', ''], [' (art. 83, I e § 2º)', ''], [' (art. 83, § 2º, e art. 85, parágrafo único)', ''], [' (art. 83, I)', ''], [' (art. 85, I)', ''], [' (art. 85, II)', '']];
    await db.prepare("UPDATE andamentos SET descricao=" + EXPR.reduce(e => `REPLACE(${e},?,?)`, 'descricao') + " WHERE descricao LIKE '%art. %'").bind(...EXPR.flat()).run();
  } catch (e) { /* a limpeza é opcional */ }
  // Votos e relatórios gravados como o texto "null" (erro antigo do editor com o campo vazio): voltam a ficar vazios
  try {
    await db.batch([db.prepare("UPDATE pauta SET relatorio='' WHERE TRIM(relatorio)='null'"), db.prepare("UPDATE pauta SET voto='' WHERE TRIM(voto)='null'"), db.prepare("UPDATE votos SET texto='' WHERE TRIM(texto)='null'")]);
  } catch (e) { /* a limpeza é opcional */ }
}).catch(e => { tab = null; throw e; });

// ---------- Voto formatado em arquivo (o "voto de fato", em contraste com o resumo em texto) ----------
// Os anexos são carregados em lote e consultados por "pauta_id:ministro_id".
const chaveAnx = (pautaId, ministroId) => pautaId + ':' + ministroId;
const anexosDe = async (db, onde, ...b) => new Map((await db.prepare(`SELECT * FROM voto_anexos WHERE ${onde}`).bind(...b).all()).results.map(x => [chaveAnx(x.pauta_id, x.ministro_id), x]));
const hrefAnexo = x => `/arquivo/${x.arquivo_id}`;
// Botão verde (ícone de arquivo + nome), como os das movimentações do processo: o relatório e o voto abrem em página própria, para ler com calma.
// Voto só em arquivo (sem texto): o botão abre o arquivo direto.
const btnLeitura = (href, nome) => html`<a class="bdoc" href="${href}">${ico('arq')}<span>${nome}</span></a>`;
// O botão sempre abre a página do voto, onde o texto e o arquivo anexado já aparecem abertos (sem ir de página em página).
const btnVoto = (href, ax) => html`<a class="bdoc" href="${href}">${ico('arq')}<span>Voto</span>${ax ? html`<span class="chip" title="Voto formatado anexado">${CLIPE}Anexo</span>` : ''}</a>`;
// Texto de verdade? (vazio, só tags/espaços ou o "null" de gravações antigas contam como sem texto)
const temT = t => !!t && String(t).trim() !== 'null' && !!String(t).replace(/<[^>]*>|&nbsp;|&#160;/g, '').trim();
// Arquivo do voto aberto na própria página: PDF em páginas (leitor.js), imagem direto; outro formato só com o link
const anexoAberto = (x, arq) => {
  const url = hrefAnexo(x), t = !arq ? 'ausente' : arq.mime === 'application/pdf' ? 'pdf' : /^image\/(jpeg|png|gif|webp)$/.test(arq.mime) ? 'img' : 'outro';
  const corpo = t === 'pdf' ? html`<div class="vx-leitor" data-leitor="${url}"><p class="xs-a">Carregando o voto…</p></div><noscript><p class="xs-a">Este arquivo só abre aqui com o JavaScript ligado. <a href="${url}">Abrir o PDF</a></p></noscript>`
    : t === 'img' ? html`<img class="xp-img" src="${url}" alt="${x.titulo}">`
    : t === 'outro' ? html`<p class="xs-a">Este arquivo está em um formato que não abre na página. <a href="${url}">Baixar o arquivo</a></p>` : html`<p class="xs-a">Arquivo indisponível.</p>`;
  return { pdf: t === 'pdf', bloco: html`<section class="anx-ab" aria-label="Voto anexado"><p class="anx">${CLIPE}<span>Anexo:</span><b>${x.titulo}</b>${t !== 'ausente' ? html` <a class="bs xp-bx" href="${url}?baixar=1" download>${ico('baixar')}Baixar o voto</a> <a href="${url}" target="_blank" rel="noopener" data-arq>Abrir em outra guia</a>` : ''}</p>${corpo}</section>` };
};
// Selo pequeno com o clipe, para ver de relance que o voto tem arquivo anexado
const seloAnexo = x => html`<a class="chip" href="${hrefAnexo(x)}" target="_blank" rel="noopener" data-arq title="Voto anexado: ${x.titulo}">${CLIPE}Anexo</a>`;
// Campo dos formulários: escolher o arquivo do voto (envio em partes feito pelo app.js) e, se já houver, manter/trocar/remover
const campoAnexo = (idc, atual) => html`<div class="anx-f"><span class="fl">${CLIPE} Voto formatado em arquivo (opcional)</span>${atual ? html`<p class="anx">${CLIPE}<span>Anexo atual:</span><a href="${hrefAnexo(atual)}" target="_blank" rel="noopener" data-arq>${atual.titulo}</a><label class="op"><input type="checkbox" name="remover_anexo" value="1">Remover o anexo</label></p>` : ''}<div id="${idc}"></div><p><button type="button" class="bs" data-addfile="#${idc}" data-uno>${atual ? 'Trocar o arquivo' : 'Anexar arquivo'}</button></p><p class="nt">PDF, imagem ou texto, até 10 MB. Anexe o voto já formatado e fundamentado; o resumo continua aparecendo no painel, agora com o selo de anexo.</p></div>`;
// Arquivo enviado nesta requisição (campos anexo_titulo / anexo_url): precisa ser do próprio usuário, estar completo e ainda não ter sido usado
async function arquivoNovo(c, b) {
  const um = v => Array.isArray(v) ? v[v.length - 1] : v;
  const m = /^arquivo:(\d+)$/.exec(String(um(b.anexo_url) || '').trim()); if (!m) return null;
  const f = await c.env.DB.prepare("SELECT id, nome FROM arquivos WHERE id=? AND dono=? AND completo=1 AND NOT EXISTS(SELECT 1 FROM anexos WHERE url='arquivo:'||arquivos.id) AND NOT EXISTS(SELECT 1 FROM autos_acautelados WHERE url='arquivo:'||arquivos.id) AND NOT EXISTS(SELECT 1 FROM voto_anexos WHERE arquivo_id=arquivos.id)").bind(+m[1], c.get('u').id).first();
  return f ? { id: f.id, titulo: String(um(b.anexo_titulo) || '').replace(/\|/g, '').trim().slice(0, 120) || f.nome.replace(/\.[^.]+$/, '') } : null;
}
// Comandos (para db.batch) que gravam, trocam ou removem o anexo de um voto. Apaga o arquivo antigo junto.
async function opsAnexo(db, pautaId, ministroId, novo, remover) {
  if (!novo && !remover) return [];
  const antigo = await db.prepare('SELECT arquivo_id FROM voto_anexos WHERE pauta_id=? AND ministro_id=?').bind(pautaId, ministroId).first(), ops = [];
  if (antigo) ops.push(db.prepare('DELETE FROM arquivo_partes WHERE arquivo_id=?').bind(antigo.arquivo_id), db.prepare('DELETE FROM arquivos WHERE id=?').bind(antigo.arquivo_id), db.prepare('DELETE FROM voto_anexos WHERE pauta_id=? AND ministro_id=?').bind(pautaId, ministroId));
  if (novo) ops.push(db.prepare('INSERT INTO voto_anexos(pauta_id,ministro_id,arquivo_id,titulo) VALUES(?,?,?,?)').bind(pautaId, ministroId, novo.id, novo.titulo));
  return ops;
}
// Apaga todos os anexos (e os arquivos) dos itens de pauta que casam com a condição, antes de apagar os itens
const apagaAnexosDe = (db, onde, ...b) => [
  db.prepare(`DELETE FROM arquivo_partes WHERE arquivo_id IN (SELECT arquivo_id FROM voto_anexos WHERE ${onde})`).bind(...b),
  db.prepare(`DELETE FROM arquivos WHERE id IN (SELECT arquivo_id FROM voto_anexos WHERE ${onde})`).bind(...b),
  db.prepare(`DELETE FROM voto_anexos WHERE ${onde}`).bind(...b),
];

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
// Quórum: na declaração de constitucionalidade ou inconstitucionalidade
// em controle abstrato e na ratificação de cautelar nessas ações, a maioria é a ABSOLUTA dos membros do Tribunal
// (3 de 5), mesmo que haja ministros impedidos. Nos demais casos vale a maioria dos votos dos presentes.
const ABSTRATO = ['ADI', 'ADC', 'ADO', 'ADPF'];
const PENAL = ['AP', 'RCO', 'RvC', 'HC']; // empate favorece o réu/paciente
export function quorumDe(it, membros) {
  if (!ABSTRATO.includes(it.classe)) return null;
  return { exigido: Math.floor(membros / 2) + 1, ref: 'maioria absoluta' };
}
export function placar(it, votos, ministros) {
  const rel = it.relator_id, voto = new Map(votos.map(v => [v.ministro_id, v]));
  let a = 0, d = 0, imp = 0, pend = 0;
  for (const m of ministros) {
    if (!(m.status === 'ativo' || m.id === rel || voto.has(m.id))) continue;
    if (m.id === rel) { if (it.proposta) a++; else pend++; continue; }
    const v = voto.get(m.id);
    if (!v) pend++; else if (COM_RELATOR.includes(v.tipo)) a++; else if (DIVERGENCIA.includes(v.tipo)) d++; else imp++;
  }
  const aptos = a + d + pend, q = quorumDe(it, ministros.length), simples = Math.floor(aptos / 2) + 1;
  const maioria = q ? Math.max(simples, q.exigido) : simples;
  const formada = a >= maioria ? 'relator' : d >= maioria ? 'divergencia' : null;
  return { a, d, imp, pend, aptos, maioria, formada, quorum: q ? q.ref : null, semMaioria: !!q && !formada && pend === 0 };
}
const placarDe = (it, votos, ministros) => it.placar ? JSON.parse(it.placar) : placar(it, votos, ministros);
const barra = p => { const t = Math.max(1, p.a + p.d + p.imp + p.pend); return html`<div class="pl" role="img" aria-label="Com o relator ${p.a}, divergência ${p.d}, impedidos ${p.imp}, aguardando ${p.pend}"><i class="a" style="width:${p.a / t * 100}%"></i><i class="d" style="width:${p.d / t * 100}%"></i><i class="x" style="width:${p.imp / t * 100}%"></i></div>`; };
const RESULT = { relator: 'Relator(a) acompanhado(a)', divergencia: 'Prevaleceu a divergência', empate: 'Empate', adiado: 'Sem voto do(a) relator(a)', sem_quorum: 'Maioria exigida não alcançada', aguardando: 'Maioria exigida ainda não formada' };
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

// ---------- Liberação pelo relator ----------
// Cabe ao relator "pedir dia para julgamento". A presidência dirige a pauta, mas só pode incluir em pauta
// o que o relator já liberou. Na cautelar concedida ad referendum, o relator a submete ao Plenário,
// e a presidência a inclui com prioridade.
const VISTA_PGR = ['ADI', 'ADC', 'ADO', 'ADPF', 'AP', 'Inq', 'ACO', 'CC', 'CAt', 'HC', 'MS', 'HD', 'MI', 'Ext', 'RvC', 'AR', 'RCO', 'RVM', 'IF', 'DPP', 'DAP', 'IPres', 'InsF', 'LCE', 'VFL', 'Rcl', 'PSV', 'RO', 'AO'];
export const vistaTxt = cl => {
  if (['ADI', 'ADC', 'ADPF'].includes(cl)) return 'Confirmo que as informações foram prestadas, que o Advogado-Geral da União e o Procurador-Geral da República foram ouvidos (ou a vista foi dispensada) e que o relatório foi lançado com cópia aos demais ministros.';
  if (cl === 'ADO') return 'Confirmo que as informações foram prestadas, que o Procurador-Geral da República foi ouvido (ou a vista foi dispensada) e que o relatório foi lançado com cópia aos demais ministros.';
  return VISTA_PGR.includes(cl) ? 'Confirmo que o Procurador-Geral da República já foi ouvido ou que a vista foi dispensada.' : null;
};
const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const diasAte = s => s ? Math.round((Date.parse(s) - Date.parse(hoje())) / 864e5) : null;
export const liberacaoAtiva = (db, pid) => db.prepare("SELECT l.*, m.nome AS por FROM liberacoes l LEFT JOIN ministros m ON m.id=l.por_id WHERE l.processo_id=? AND l.status='liberado'").bind(pid).first();
// Quem pode liberar: o próprio relator (ativo), a administração e, para relator NPC, a presidência
export const podeLiberar = (u, rel) => !!u && !!rel && !!(u.admin || (u.ministro && u.ministro.id === rel.id && u.ministro.status === 'ativo') || (gere(u) && rel.tipo === 'npc'));
const temCautelar = async (db, p, rel) => !!(await db.prepare("SELECT 1 FROM andamentos WHERE processo_id=? AND (titulo LIKE '%LIMINAR%' OR titulo LIKE '%CAUTELAR%') AND responsavel LIKE '%'||?||'%' LIMIT 1").bind(p.id, rel.nome).first());
const SQL_APTOS = "FROM liberacoes l JOIN processos p ON p.id=l.processo_id LEFT JOIN ministros m ON m.id=p.relator_id WHERE l.status='liberado' AND NOT EXISTS(SELECT 1 FROM pauta i JOIN sessoes x ON x.id=i.sessao_id WHERE i.processo_id=l.processo_id AND x.status!='encerrada' AND i.status!='retirado')";
// Processos liberados pelos relatores que ainda não estão em pauta (referendos primeiro)
export const aptosParaPauta = async db => { await garanteSessoes(db); return (await db.prepare(`SELECT l.*, p.numero, p.classe, p.assunto, p.sigilo, p.perfil_id, p.relator_id, m.nome AS relator ${SQL_APTOS} ORDER BY (l.tipo='referendo') DESC, l.quando`).all()).results; };
export const quantosAptos = async db => { await garanteSessoes(db); return (await db.prepare(`SELECT COUNT(*) AS n ${SQL_APTOS}`).first()).n; };
const natTag = t => t === 'referendo' ? tag('REFERENDO DE MEDIDA CAUTELAR', 'b') : tag('LIBERADO PARA JULGAMENTO', 'g');

// Painel "Julgamento no Plenário" da página do processo
export async function painelPauta(db, u, p) {
  await garanteSessoes(db);
  if (!p.relator_id) return { lib: null, html: '' };
  const rel = await db.prepare('SELECT * FROM ministros WHERE id=?').bind(p.relator_id).first();
  const lib = await liberacaoAtiva(db, p.id), pode = podeLiberar(u, rel), andamento = p.situacao === 'Em andamento';
  const pauta = lib ? await db.prepare("SELECT i.id, i.status, s.id AS sid, s.numero, s.ano, s.status AS sstatus FROM pauta i JOIN sessoes s ON s.id=i.sessao_id WHERE i.processo_id=? AND s.status!='encerrada' AND i.status!='retirado'").bind(p.id).first() : null;
  let corpo;
  if (lib) {
    corpo = html`<p style="margin:0 0 8px">${natTag(lib.tipo)} <small class="fn">Liberado por ${MIN(rel && rel.nome)} em ${fmt(lib.quando)}.</small></p>${lib.obs ? html`<p style="margin:0 0 8px"><b>Observação do(a) relator(a):</b> ${lib.obs}</p>` : ''}<p style="margin:0">${pauta ? html`Em pauta: <a href="/sessoes/${pauta.sid}/item/${pauta.id}">Sessão Virtual ${pauta.numero}/${pauta.ano}</a>.` : 'Aguardando a inclusão em pauta pela presidência.'}</p>`;
    if (pode && !(pauta && pauta.sstatus === 'aberta')) corpo = html`${corpo}<form method="post" action="/processo/${p.numero}/liberacao/retirar" style="margin-top:12px" data-confirma="Retirar a liberação? ${pauta ? 'O processo também sai da pauta da sessão agendada.' : 'A presidência não poderá mais incluí-lo em pauta.'}"><button class="bs">Retirar a liberação</button></form>`;
  } else {
    corpo = html`<p style="margin:0">${tag('AGUARDANDO LIBERAÇÃO DO(A) RELATOR(A)', 'k')}</p><p class="nt" style="margin:8px 0 0">A presidência dirige a pauta, mas só pode incluir em pauta o processo que o(a) relator(a) liberou para julgamento.</p>`;
    if (pode && andamento) {
      const cautelar = await temCautelar(db, p, rel), chk = vistaTxt(p.classe);
      corpo = html`${corpo}<form method="post" action="/processo/${p.numero}/liberar" style="margin-top:14px"><label>O que o(a) relator(a) pede<select name="tipo"><option value="julgamento">Liberar o feito para julgamento do Plenário (pedir dia)</option><option value="referendo" ${cautelar ? '' : raw('disabled')}>Submeter a medida cautelar a referendo do Plenário${cautelar ? '' : ' – lance antes a decisão liminar'}</option></select></label>${chk ? html`<label class="op" style="margin-bottom:12px"><input type="checkbox" name="confirmo" value="1">${chk}</label>` : ''}<label>Observação para a presidência (opcional)<input name="obs" maxlength="300" placeholder="Ex.: peço inclusão na próxima sessão"></label><button class="btn">Liberar para a pauta</button></form><p class="nt" style="margin:12px 0 0">O referendo da cautelar concedida pelo(a) relator(a) é incluído em pauta com prioridade. ${chk ? 'A confirmação acima é exigida só para o julgamento de mérito.' : ''}</p>`;
    } else if (pode && !andamento) corpo = html`${corpo}<p class="nt" style="margin:8px 0 0">O processo não está “Em andamento”; a liberação só é possível para processos em andamento.</p>`;
  }
  return { lib, html: html`<div class="cd"><h2>${ico('sessao')} Julgamento no Plenário</h2>${corpo}</div>` };
}

export function registraSessoes(app, d) {
  const { falha, volta, txt, mov, log, podeVer, agora } = d;
  const aud = (c, acao, det, forca) => { const u = c.get('u'); return (u.admin || u.teste || forca) ? log(c, (u.teste ? 'teste: ' : '') + acao, (u.teste ? u.teste.nome + ' — ' : '') + det) : null; };
  const ator = u => u.admin ? 'SISTEMA PJe' : u.ministro ? RESP(MIN(u.ministro.nome), u.ministro.presidente ? 'Presidente do STF' : 'Ministro') : 'SISTEMA PJe';
  const ministrosTodos = async db => (await db.prepare('SELECT * FROM ministros ORDER BY id').all()).results;
  const verItem = (u, p) => podeVer(u, p) || !!(u && (u.ministro || u.admin));
  // Tabela dos processos liberados pelos relatores. Com sid, cada linha tem o botão de incluir em pauta.
  const tabelaAptos = (rows, u, sid, s) => rows.length ? html`<div class="sc"><table class="tp"><thead><tr><th>Processo</th><th>Relator(a)</th><th>Natureza</th><th>Liberado em</th><th>Observação do(a) relator(a)</th>${sid ? raw('<th></th>') : ''}</tr></thead><tbody>${rows.map(r => html`<tr><td class="tp-n"><a href="/processo/${r.numero}">${r.classe} ${NUM(r.numero)}</a><br><small class="fn">${podeVer(u, r) ? r.assunto : 'Conteúdo restrito'}</small></td><td data-l="Relator(a)">${MIN(r.relator)}</td><td data-l="Natureza">${natTag(r.tipo)}</td><td data-l="Liberado em">${fmt(r.quando)}</td><td class="tp-a" data-l="Observação">${r.obs || html`<span class="vazio">–</span>`}</td>${sid ? html`<td><form class="il" method="post" action="/sessoes/${sid}/pautar"><input type="hidden" name="numero" value="${r.numero}"><button class="bs">Incluir em pauta</button></form></td>` : ''}</tr>`)}</tbody></table></div>` : html`<p class="vazio">Nenhum processo liberado pelos relatores aguardando pauta.</p>`;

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

  // ----- liberação pelo relator -----
  const atorRel = rel => RESP(MIN(rel.nome), funcaoMin(rel, rel.id));   // o relator, no próprio processo
  const carregaProc = async (c, n) => {
    const db = c.env.DB; await garanteSessoes(db);
    const p = await db.prepare('SELECT * FROM processos WHERE numero=?').bind(n).first();
    return { p, rel: p && p.relator_id ? await db.prepare('SELECT * FROM ministros WHERE id=?').bind(p.relator_id).first() : null };
  };
  app.post('/processo/:n/liberar', async c => {
    const u = c.get('u'), db = c.env.DB; if (!u) return c.text('Acesso negado.', 403);
    const n = parseInt(c.req.param('n'), 10), { p, rel } = await carregaProc(c, n);
    if (!p) return falha(c, 'Processo não encontrado.');
    if (!podeLiberar(u, rel)) return c.text('Acesso negado.', 403);
    if (p.situacao !== 'Em andamento') return falha(c, 'Só é possível liberar para julgamento um processo em andamento.');
    if (await liberacaoAtiva(db, p.id)) return falha(c, 'Este processo já está liberado para julgamento.');
    const b = await c.req.parseBody(), tipo = b.tipo === 'referendo' ? 'referendo' : 'julgamento', obs = txt(b.obs, 300), ref = tipo === 'referendo';
    if (ref && !(await temCautelar(db, p, rel))) return falha(c, 'Para submeter uma cautelar a referendo, lance antes a decisão liminar do(a) relator(a) nas movimentações do processo.');
    if (!ref && vistaTxt(p.classe) && !b.confirmo) return falha(c, 'Para liberar o processo para julgamento, confirme que as vistas e manifestações exigidas foram cumpridas ou dispensadas.');
    try {
      await db.batch([
        db.prepare('INSERT INTO liberacoes(processo_id,tipo,por_id,quando,obs) VALUES(?,?,?,?,?)').bind(p.id, tipo, rel.id, agora(), obs || null),
        mov(db, p.id, ref ? 'MEDIDA CAUTELAR SUBMETIDA A REFERENDO DO PLENÁRIO' : 'LIBERADO PARA JULGAMENTO PELO PLENÁRIO',
          (ref ? 'O(A) relator(a) submeteu a medida cautelar ao referendo do Plenário. A presidência a incluirá em pauta com prioridade.' : 'O(A) relator(a) pediu dia para julgamento. O processo está apto a ser incluído em pauta pela presidência.')
          + (obs ? ' Observação: ' + obs : '') + (u.ministro && u.ministro.id === rel.id ? '' : ' Lançado em nome do(a) relator(a).'), atorRel(rel)),
        baixaStmt(db, p.id, 'relator'),   // liberou para julgamento: saem dos conclusos
      ]);
    } catch { return falha(c, 'Este processo já está liberado para julgamento.'); }
    await aud(c, ref ? 'submeteu a referendo' : 'liberou para julgamento', `${p.classe} ${NUM(p.numero)} (relator(a) ${MIN(rel.nome)})`, !(u.ministro && u.ministro.id === rel.id));
    return volta(c, '/processo/' + n, ref ? 'Cautelar submetida a referendo. A presidência já pode incluí-la em pauta.' : 'Processo liberado para julgamento. A presidência já pode incluí-lo em pauta.');
  });
  app.post('/processo/:n/liberacao/retirar', async c => {
    const u = c.get('u'), db = c.env.DB; if (!u) return c.text('Acesso negado.', 403);
    const n = parseInt(c.req.param('n'), 10), { p, rel } = await carregaProc(c, n);
    if (!p) return falha(c, 'Processo não encontrado.');
    if (!podeLiberar(u, rel)) return c.text('Acesso negado.', 403);
    const lib = await liberacaoAtiva(db, p.id); if (!lib) return falha(c, 'Este processo não está liberado.');
    const it = await db.prepare("SELECT i.id, i.sessao_id, s.status AS sstatus, s.numero, s.ano FROM pauta i JOIN sessoes s ON s.id=i.sessao_id WHERE i.processo_id=? AND s.status!='encerrada' AND i.status!='retirado'").bind(p.id).first();
    if (it && it.sstatus === 'aberta') return falha(c, 'A sessão já está aberta para votação. Peça à presidência que retire o processo de pauta.');
    await db.batch([
      ...(it ? [...apagaAnexosDe(db, 'pauta_id=?', it.id), db.prepare('DELETE FROM pauta WHERE id=?').bind(it.id), mov(db, p.id, 'RETIRADO DE PAUTA DE SESSÃO VIRTUAL', `Sessão Virtual ${it.numero}/${it.ano}: liberação retirada pelo(a) relator(a).`, atorRel(rel))] : []),
      db.prepare("UPDATE liberacoes SET status='retirado', encerrada_em=? WHERE id=?").bind(agora(), lib.id),
      mov(db, p.id, 'LIBERAÇÃO PARA JULGAMENTO RETIRADA', 'O(A) relator(a) retirou a liberação do processo para pauta.' + (u.ministro && u.ministro.id === rel.id ? '' : ' Lançado em nome do(a) relator(a).'), atorRel(rel)),
    ]);
    await aud(c, 'retirou a liberação', `${p.classe} ${NUM(p.numero)}`, !(u.ministro && u.ministro.id === rel.id));
    return volta(c, '/processo/' + n, 'Liberação retirada.');
  });

  // ----- lista de sessões -----
  app.get('/sessoes', async c => {
    const u = c.get('u'), db = c.env.DB; await garanteSessoes(db);
    const ss = (await db.prepare('SELECT s.*, (SELECT COUNT(*) FROM pauta WHERE sessao_id=s.id) AS itens FROM sessoes s ORDER BY s.ano DESC, s.numero DESC').all()).results;
    const nova = gere(u) ? html`<div class="cd"><h2>Nova sessão virtual</h2><form method="post" action="/sessoes/nova"><div class="gr"><label>Órgão julgador<select name="orgao">${ORGAOS.map(x => html`<option>${x}</option>`)}</select></label><label>Início<input type="date" name="inicio"></label><label>Previsão de término<input type="date" name="fim"></label></div><button class="btn">Criar sessão</button></form><p class="nt" style="margin:12px 0 0">Depois de criar, inclua os processos em pauta. A votação só começa quando a sessão for aberta.</p></div>` : '';
    const tabela = ss.length ? html`<div class="sc"><table class="tp"><thead><tr><th>Sessão</th><th>Órgão julgador</th><th>Início</th><th>Previsão de término</th><th>Processos</th><th>Situação</th></tr></thead><tbody>${ss.map(s => html`<tr><td class="tp-n"><a href="/sessoes/${s.id}">${nomeSessao(s)}</a></td><td data-l="Órgão julgador">${s.orgao}</td><td data-l="Início">${dia(s.inicio)}</td><td data-l="Previsão de término">${dia(s.fim)}</td><td data-l="Processos">${s.itens}</td><td class="tp-s">${tag(...STSESSAO[s.status])}</td></tr>`)}</tbody></table></div>` : html`<p class="vazio">Nenhuma sessão virtual ainda.</p>`;
    const aptos = gere(u) ? html`<div class="cd"><h2>Liberados pelos relatores, aguardando pauta</h2>${tabelaAptos(await aptosParaPauta(db), u)}<p class="nt" style="margin:12px 0 0">Para incluir em pauta, abra uma sessão agendada. Os referendos de cautelar vêm primeiro.</p></div>` : '';
    return pagina(c, 'Sessões virtuais', 'Sessões virtuais', html`${nova}${aptos}<div class="cd"><h2>${ico('sessao')} Sessões</h2>${tabela}</div>`, 200, { sub: 'Painel eletrônico de votação das sessões virtuais.' });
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
    const itens = (await db.prepare('SELECT i.*, p.numero, p.classe, p.assunto, p.sigilo, p.relator_id, p.perfil_id FROM pauta i JOIN processos p ON p.id=i.processo_id WHERE i.sessao_id=? ORDER BY (i.tipo=\'referendo\') DESC, i.ordem').bind(s.id).all()).results;
    const votos = (await db.prepare('SELECT v.* FROM votos v JOIN pauta i ON i.id=v.pauta_id WHERE i.sessao_id=?').bind(s.id).all()).results;
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m]));
    const anx = await anexosDe(db, 'pauta_id IN (SELECT id FROM pauta WHERE sessao_id=?)', s.id);
    const g = gere(u), aberta = s.status === 'aberta', enc = s.status === 'encerrada';
    const aptos = g && !enc ? await aptosParaPauta(db) : [];
    const linhas = itens.map((it, i) => {
      const ver = verItem(u, it), p = placarDe(it, votos.filter(v => v.pauta_id === it.id && mapa.has(v.ministro_id)), ms), ax = anx.get(chaveAnx(it.id, it.relator_id));
      return html`<tr><td class="sq" data-l="Ordem">${i + 1}</td><td class="tp-a"><a href="/sessoes/${s.id}/item/${it.id}">${it.classe} ${NUM(it.numero)}</a> ${it.tipo === 'referendo' ? tag('REFERENDO', 'b') : ''}<br><small class="fn">${it.sigilo === 'publico' || ver ? it.assunto : 'Conteúdo restrito'}</small></td><td data-l="Relator(a)">${MIN((mapa.get(it.relator_id) || {}).nome)}</td><td class="tp-a" data-l="Proposta">${ver ? html`${it.proposta || html`<span class="vazio">Aguardando o voto do(a) relator(a)</span>`}${ax ? html`<br>${seloAnexo(ax)}` : ''}` : html`<span class="vazio">Conteúdo restrito</span>`}</td><td data-l="Placar">${ver ? html`<b>${p.a} × ${p.d}</b>${p.imp ? html` <small class="fn">(${p.imp} impedido(s))</small>` : ''}${barra(p)}${it.status === 'em_julgamento' && p.formada ? html`<small class="fn">Maioria formada</small>` : ''}` : '–'}</td><td class="tp-s">${situacao(it, mapa)}${it.resultado ? html`<br><small class="fn">${RESULT[it.resultado] || ''}</small>` : ''}</td></tr>`;
    });
    const tabela = itens.length ? html`<div class="sc"><table class="tp"><thead><tr><th>Ordem</th><th>Processo</th><th>Relator(a)</th><th>Proposta do(a) relator(a)</th><th>Placar</th><th>Situação</th></tr></thead><tbody>${linhas}</tbody></table></div>` : html`<p class="vazio">Nenhum processo em pauta.</p>`;
    const gestao = g && !enc ? html`<div class="cd"><h2>Presidência</h2><div class="acoes">${!aberta ? html`<form method="post" action="/sessoes/${s.id}/abrir"><button class="btn">Abrir sessão para votação</button></form>` : html`<form method="post" action="/sessoes/${s.id}/encerrar" data-confirma="Encerrar a sessão? O resultado de cada item será proclamado e registrado nas movimentações dos processos."><button class="btn">Encerrar sessão e proclamar resultados</button></form>`}${s.status === 'agendada' ? html`<form method="post" action="/sessoes/${s.id}/excluir" data-confirma="Excluir esta sessão agendada e tirar os processos da pauta?"><button class="bs">Excluir sessão</button></form>` : ''}</div>
<h2 style="margin-top:20px">Incluir processo em pauta</h2><p class="nt">Só podem ser pautados os processos que o(a) relator(a) liberou para julgamento. Os referendos de cautelar têm prioridade. O processo incluído com menos de cinco dias de antecedência fica registrado como “em mesa”.</p>${tabelaAptos(aptos, u, s.id, s)}<details class="mm" style="margin-top:12px"><summary>Incluir pelo número do processo</summary><form class="il" method="post" action="/sessoes/${s.id}/pautar" style="margin-top:12px"><input name="numero" inputmode="numeric" placeholder="Nº do processo (ex.: 01)" aria-label="Número do processo" required style="min-width:240px"><button class="bs">Incluir em pauta</button></form></details>
<details class="mm" style="margin-top:16px"><summary>Alterar órgão e datas</summary><form method="post" action="/sessoes/${s.id}/editar" style="margin-top:12px"><div class="gr"><label>Órgão julgador<select name="orgao">${ORGAOS.map(x => html`<option ${x === s.orgao ? 'selected' : ''}>${x}</option>`)}</select></label><label>Início<input type="date" name="inicio" value="${s.inicio || ''}"></label><label>Previsão de término<input type="date" name="fim" value="${s.fim || ''}"></label></div><button class="bs">Salvar</button></form></details></div>` : '';
    return pagina(c, nomeSessao(s), nomeSessao(s), html`<div class="sv-h"><div><dl class="kv"><dt>Órgão Julgador:</dt><dd>${s.orgao}</dd><dt>Lista:</dt><dd>${s.numero}-${s.ano}</dd><dt>Data início:</dt><dd>${dia(s.inicio)}</dd><dt>Data prevista fim:</dt><dd>${dia(s.fim)}</dd>${enc ? html`<dt>Encerrada em:</dt><dd>${fmt(s.encerrada_em)}</dd>` : ''}<dt>Situação:</dt><dd>${tag(...STSESSAO[s.status])}</dd></dl></div></div><div class="acoes" style="margin:0 0 14px"><a class="bs" href="/sessoes/${s.id}/ata">${ico('arq')} Ata da sessão${enc ? '' : ' (provisória)'}</a></div>${gestao}<div class="cd"><h2>${ico('sessao')} Pauta</h2>${tabela}</div>`, 200, { crumb: html`<a href="/sessoes">Sessões virtuais</a> › ${nomeSessao(s)}`, h1: nomeSessao(s) });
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
    if (p.situacao !== 'Em andamento') return falha(c, 'Só é possível pautar processo em andamento.');
    const lib = await liberacaoAtiva(db, p.id);
    if (!lib) return falha(c, `${p.classe} ${NUM(p.numero)} ainda não foi liberado pelo(a) relator(a) para julgamento. Só depois de liberado pelo(a) relator(a) a presidência pode incluí-lo em pauta.`);
    if (await db.prepare('SELECT 1 FROM pauta WHERE sessao_id=? AND processo_id=?').bind(s.id, p.id).first()) return falha(c, 'Este processo já está nesta sessão.');
    if (await db.prepare("SELECT 1 FROM pauta i JOIN sessoes x ON x.id=i.sessao_id WHERE i.processo_id=? AND x.status!='encerrada' AND i.status!='retirado'").bind(p.id).first()) return falha(c, 'Este processo já está em pauta em outra sessão que ainda não foi encerrada.');
    const ref = lib.tipo === 'referendo', dias = diasAte(s.inicio), mesa = !ref && dias !== null && dias < 5;
    await db.batch([
      db.prepare('INSERT INTO pauta(sessao_id,processo_id,ordem,tipo) VALUES(?,?,(SELECT COALESCE(MAX(ordem),0)+1 FROM pauta WHERE sessao_id=?),?)').bind(s.id, p.id, s.id, lib.tipo),
      mov(db, p.id, ref ? 'INCLUÍDO EM PAUTA DE SESSÃO VIRTUAL PARA REFERENDO' : 'INCLUÍDO EM PAUTA DE SESSÃO VIRTUAL', `${nomeSessao(s)} – ${s.orgao}. Início: ${dia(s.inicio)}. Previsão de término: ${dia(s.fim)}.${ref ? ' Referendo de medida cautelar, com prioridade na pauta.' : ''}${mesa ? ' Incluído em mesa: a pauta tem menos de cinco dias de antecedência.' : ''}`, ator(u)),
    ]);
    await aud(c, 'incluiu em pauta', `${p.classe} ${NUM(p.numero)} → ${nomeSessao(s)}${ref ? ' (referendo)' : ''}${mesa ? ' (em mesa)' : ''}`);
    return volta(c, '/sessoes/' + s.id, `${p.classe} ${NUM(p.numero)} incluído em pauta${ref ? ' para referendo, com prioridade' : mesa ? ' em mesa (menos de cinco dias de antecedência)' : ''}.`);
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
      ...apagaAnexosDe(db, 'pauta_id IN (SELECT id FROM pauta WHERE sessao_id=?)', s.id),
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
    const itens = (await db.prepare("SELECT i.*, p.numero, p.classe, p.relator_id FROM pauta i JOIN processos p ON p.id=i.processo_id WHERE i.sessao_id=? AND i.status='em_julgamento' ORDER BY (i.tipo='referendo') DESC, i.ordem").bind(s.id).all()).results;
    const votos = (await db.prepare('SELECT v.* FROM votos v JOIN pauta i ON i.id=v.pauta_id WHERE i.sessao_id=? ORDER BY v.id').bind(s.id).all()).results;
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m]));
    const ops = [];
    const consome = pid => db.prepare("UPDATE liberacoes SET status='julgado', encerrada_em=? WHERE processo_id=? AND status='liberado'").bind(agora(), pid);
    for (const it of itens) {
      const vs = votos.filter(v => v.pauta_id === it.id && mapa.has(v.ministro_id));
      if (!it.proposta) {
        ops.push(db.prepare("UPDATE pauta SET status='adiado', resultado='adiado' WHERE id=?").bind(it.id), mov(db, it.processo_id, 'JULGAMENTO EM SESSÃO VIRTUAL NÃO CONCLUÍDO', `${nomeSessao(s)}: o(a) relator(a) não apresentou proposta de voto; o processo saiu do julgamento e continua liberado para nova pauta.`, 'SISTEMA PJe'));
        continue;
      }
      const p = placar(it, vs, ms), ref = it.tipo === 'referendo', q = quorumDe(it, ms.length), penal = PENAL.includes(it.classe);
      const abre = vs.find(v => v.tipo === 'diverjo'), rel = mapa.get(it.relator_id), nome = MIN(rel && rel.nome);
      const unan = p.d === 0 ? 'por unanimidade' : 'por maioria';
      let res, status = 'julgado', titulo = ref ? 'REFERENDO DE MEDIDA CAUTELAR CONCLUÍDO EM SESSÃO VIRTUAL' : 'JULGAMENTO EM SESSÃO VIRTUAL CONCLUÍDO', texto;
      if (q) res = p.formada || (p.pend > 0 ? 'aguardando' : 'sem_quorum');
      else res = p.a > p.d ? 'relator' : p.d > p.a ? 'divergencia' : 'empate';
      if (res === 'relator') texto = ref ? `Medida cautelar referendada ${unan} (${p.a} × ${p.d}). ${it.proposta}` : `${it.proposta} Relator(a) ${nome} acompanhado(a) ${unan} (${p.a} × ${p.d}).`;
      else if (res === 'divergencia') texto = ref ? `Medida cautelar não referendada: vencido(a) o(a) relator(a) ${nome}; prevaleceu a divergência inaugurada por ${MIN(abre && mapa.get(abre.ministro_id).nome)} (${p.d} × ${p.a}). Cessa a eficácia da medida a partir desta decisão, preservados os atos praticados.`
        : `Vencido(a) o(a) relator(a) ${nome}. Prevaleceu a divergência inaugurada por ${MIN(abre && mapa.get(abre.ministro_id).nome)} (${p.d} × ${p.a}).`;
      else if (res === 'sem_quorum') { titulo = ref ? 'MEDIDA CAUTELAR NÃO REFERENDADA EM SESSÃO VIRTUAL' : 'JULGAMENTO EM SESSÃO VIRTUAL CONCLUÍDO SEM MAIORIA ABSOLUTA'; texto = ref ? `Todos os ministros desimpedidos votaram e não se formou a maioria absoluta de ${p.maioria} votos exigida para ratificar a cautelar (${p.a} × ${p.d}). Não ratificada, cessa a eficácia da medida a partir desta decisão.` : `Todos os ministros desimpedidos votaram e não se formou a maioria absoluta de ${p.maioria} votos exigida (${p.a} × ${p.d}). Proclama-se a não declaração, sem eficácia vinculante, e a norma permanece em vigor.`; }
      else if (res === 'aguardando') { status = 'adiado'; titulo = 'JULGAMENTO EM SESSÃO VIRTUAL ADIADO'; texto = `${nomeSessao(s)} – ${s.orgao}: a maioria absoluta de ${p.maioria} votos exigida não foi alcançada (${p.a} × ${p.d}) e ainda há ministros sem voto. O julgamento aguarda a composição plena e o processo continua liberado para nova pauta.`; }
      else if (penal) texto = `Empate na votação (${p.a} × ${p.d}). Proclama-se a decisão mais favorável ao réu ou ao paciente.`;
      else { status = 'adiado'; titulo = 'JULGAMENTO EM SESSÃO VIRTUAL ADIADO POR EMPATE'; texto = `Empate na votação (${p.a} × ${p.d}). O julgamento fica adiado para a sessão ordinária seguinte, convocados os ministros ausentes; o processo continua liberado para nova pauta.`; }
      ops.push(db.prepare('UPDATE pauta SET status=?, resultado=?, placar=? WHERE id=?').bind(status, res, JSON.stringify(p), it.id), mov(db, it.processo_id, titulo, `${nomeSessao(s)} – ${s.orgao}. ${txt(texto, 600)}`, 'SISTEMA PJe'));
      if (status === 'julgado') ops.push(consome(it.processo_id));
    }
    const comp = ms.filter(m => m.status === 'ativo' || votos.some(v => v.ministro_id === m.id) || itens.some(i => i.relator_id === m.id)).map(m => ({ id: m.id, nome: m.nome, presidente: m.presidente ? 1 : 0 }));
    ops.push(db.prepare("UPDATE sessoes SET status='encerrada', encerrada_em=?, composicao=? WHERE id=?").bind(agora(), JSON.stringify(comp), s.id));
    await db.batch(ops);
    await aud(c, 'sessão virtual encerrada', nomeSessao(s));
    return volta(c, '/sessoes/' + s.id, 'Sessão encerrada. Resultados registrados nos processos; a ata da sessão já está disponível.');
  });

  // ----- painel de um item da pauta -----
  const carregaItem = async (db, sid, pid) => {
    const s = await sessao(db, sid); if (!s) return {};
    const it = await db.prepare('SELECT i.*, p.numero, p.classe, p.assunto, p.sigilo, p.relator_id, p.perfil_id FROM pauta i JOIN processos p ON p.id=i.processo_id WHERE i.id=? AND i.sessao_id=?').bind(pid, sid).first();
    return { s, it };
  };
  // ----- relatório e voto em página própria (como um arquivo) -----
  const leitura = async (c, qual) => {
    const u = c.get('u'), db = c.env.DB; await garanteSessoes(db);
    const mid = qual === 'relatorio' ? null : parseInt(c.req.param('mid'), 10);
    const { s, it } = await carregaItem(db, parseInt(c.req.param('sid'), 10), parseInt(c.req.param('pid'), 10));
    if (!it || (qual !== 'relatorio' && !Number.isInteger(mid))) return pagina(c, 'Item não encontrado', 'Sessões virtuais', html`<div class="cd">Item não encontrado.</div>`, 404);
    const titulo = `${it.classe} ${NUM(it.numero)}`, volta = `/sessoes/${s.id}/item/${it.id}`;
    const crumb = (fim) => html`<a href="/sessoes">Sessões virtuais</a> › <a href="/sessoes/${s.id}">${nomeSessao(s)}</a> › <a href="${volta}">${titulo}</a> › ${fim}`;
    if (!verItem(u, it)) return pagina(c, titulo, titulo, html`<div class="cd"><h2>Conteúdo restrito</h2><p>Este processo tramita sob segredo de justiça. Os votos só podem ser vistos pelos ministros, pelas partes e pela administração.</p></div>`, 403, { crumb: crumb('restrito'), h1: titulo });
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m])), fotos = await fotosMap(db);
    const doRelator = qual === 'relatorio' || mid === it.relator_id;
    const autor = mapa.get(doRelator ? it.relator_id : mid);
    const v = doRelator ? null : await db.prepare('SELECT * FROM votos WHERE pauta_id=? AND ministro_id=?').bind(it.id, mid).first();
    const ax = autor && qual !== 'relatorio' ? (await anexosDe(db, 'pauta_id=? AND ministro_id=?', it.id, autor.id)).get(chaveAnx(it.id, autor.id)) : null;
    const textoBruto = qual === 'relatorio' ? it.relatorio : doRelator ? it.voto : v && v.texto, texto = temT(textoBruto) ? textoBruto : '';
    const doc = autor && qual !== 'relatorio' ? await db.prepare('SELECT estado, atualizado FROM voto_docs WHERE pauta_id=? AND ministro_id=?').bind(it.id, autor.id).first() : null;
    if (!autor || (!doRelator && !v) || !(texto || ax || doc)) return pagina(c, 'Não encontrado', 'Sessões virtuais', html`<div class="cd">Este ${qual === 'relatorio' ? 'relatório' : 'voto'} não existe ou ainda não foi publicado. <a href="${volta}">Voltar ao julgamento</a></div>`, 404, { crumb: crumb('não encontrado'), h1: titulo });
    const nome = qual === 'relatorio' ? 'Relatório' : doRelator ? 'Voto do(a) relator(a)' : 'Voto';
    if (doc) {
      // Voto redigido no editor: folha no padrão dos votos do STF, para ler e imprimir / salvar em PDF
      const editar = podeVoto(u, s, it, autor, gere(u)) ? html`<a class="bs" href="${volta}/voto/${autor.id}/editor">Editar voto formatado</a>` : '';
      const barra = html`<div class="eb-acoes no-print">${voltar(volta, 'Voltar ao julgamento')}<span class="sp"></span><span class="eb-st">${nome} · ${MIN(autor.nome)}${v ? ' · ' + ROT[v.tipo] : ''} · ${fmt(doc.atualizado)}</span>${editar}<button type="button" class="btn" data-print>Imprimir / salvar em PDF</button></div><p class="nt no-print">Para gerar o PDF: clique em “Imprimir / salvar em PDF”, escolha “Salvar como PDF” e desmarque “Cabeçalhos e rodapés”.</p>`;
      const folha = folhaVoto(it, doc.estado, barra);
      if (folha) return pagina(c, `${nome} – ${titulo}`, nome, folha, 200, { crumb: crumb(nome.toLowerCase()), h1: '', css: ['/editor.css'], js: ['/editor.js'], wide: true });
    }
    const arqAx = ax ? await db.prepare('SELECT nome, mime FROM arquivos WHERE id=?').bind(ax.arquivo_id).first() : null, aberto = ax ? anexoAberto(ax, arqAx) : null;
    const corpo = html`<div class="sv-h">${fotoImg(autor, fotos)}<div class="sv-b"><h2 class="sv-t">${nome}</h2><dl class="kv"><dt>Ministro(a):</dt><dd>${MIN(autor.nome)}</dd>${v ? html`<dt>Voto:</dt><dd>${ROT[v.tipo]}${v.tipo === 'acompanho_div' && mapa.get(v.acompanha_id) ? html` – ${MIN(mapa.get(v.acompanha_id).nome)}` : ''}</dd>` : ''}${doRelator && it.proposta ? html`<dt>Proposta:</dt><dd>${it.proposta}</dd>` : ''}<dt>Processo:</dt><dd><a href="/processo/${it.numero}">${titulo}</a></dd><dt>Órgão Julgador:</dt><dd>${s.orgao}</dd><dt>Lista:</dt><dd>${s.numero}-${s.ano}</dd></dl></div></div>
${texto ? html`<article class="leitura">${raw(limpa(texto))}</article>` : ''}${aberto ? aberto.bloco : ''}<p style="margin-top:16px">${voltar(volta, 'Voltar ao julgamento')}</p>`;
    return pagina(c, `${nome} – ${titulo}`, nome, corpo, 200, { crumb: crumb(nome.toLowerCase()), h1: '', ...(aberto && aberto.pdf ? { js: ['/leitor.js'] } : {}) });
  };
  app.get('/sessoes/:sid/item/:pid/relatorio', c => leitura(c, 'relatorio'));
  app.get('/sessoes/:sid/item/:pid/voto/:mid', c => leitura(c, 'voto'));
  app.get('/sessoes/:sid/item/:pid', async c => {
    const u = c.get('u'), db = c.env.DB; await garanteSessoes(db);
    const { s, it } = await carregaItem(db, parseInt(c.req.param('sid'), 10), parseInt(c.req.param('pid'), 10));
    if (!it) return pagina(c, 'Item não encontrado', 'Sessões virtuais', html`<div class="cd">Item não encontrado.</div>`, 404);
    const titulo = `${it.classe} ${NUM(it.numero)}`, crumb = html`<a href="/sessoes">Sessões virtuais</a> › <a href="/sessoes/${s.id}">${nomeSessao(s)}</a> › ${titulo}`;
    const ms = await ministrosTodos(db), mapa = new Map(ms.map(m => [m.id, m])), fotos = await fotosMap(db);
    const rel = mapa.get(it.relator_id);
    if (!verItem(u, it)) return pagina(c, titulo, titulo, html`<div class="sv-h"><div class="sv-b"><dl class="kv"><dt>Processo:</dt><dd>${titulo}</dd><dt>Órgão Julgador:</dt><dd>${s.orgao}</dd><dt>Lista:</dt><dd>${s.numero}-${s.ano}</dd></dl></div></div><div class="cd"><h2>Conteúdo restrito</h2><p>Este processo tramita sob segredo de justiça. Os votos só podem ser vistos pelos ministros, pelas partes e pela administração.</p></div>`, 200, { crumb, h1: titulo });
    const votos = (await db.prepare('SELECT * FROM votos WHERE pauta_id=? ORDER BY id').bind(it.id).all()).results.filter(v => mapa.has(v.ministro_id));
    const anx = await anexosDe(db, 'pauta_id=?', it.id), anxDe = mid => anx.get(chaveAnx(it.id, mid)), docs = await votosFormatados(db, it.id);
    const p = placarDe(it, votos, ms), votoDe = new Map(votos.map(v => [v.ministro_id, v]));
    const g = gere(u), sAberta = s.status === 'aberta', emJulg = it.status === 'em_julgamento';
    const aberto = sAberta && emJulg && !!it.proposta;
    const eu = u && u.ministro && u.ministro.status === 'ativo' && u.ministro.id !== it.relator_id ? u.ministro : null;
    const npcs = g ? ms.filter(m => m.tipo === 'npc' && m.status === 'ativo' && m.id !== it.relator_id) : [];
    const podeRelatar = !!u && s.status !== 'encerrada' && ['em_julgamento', 'vista', 'destacado', 'adiado'].includes(it.status) && (u.admin || (u.ministro && u.ministro.id === it.relator_id) || (g && rel && rel.tipo === 'npc'));
    const divs = votos.filter(v => v.tipo === 'diverjo');

    // Caixas de votos
    const linha = (m, v) => { const ax = anxDe(m.id); return html`<div class="pm ${v && v.tipo === 'diverjo' ? 'dvx' : ''}">${fotoImg(m, fotos)}<div class="pt"><div class="nm">${MIN(m.nome)}</div>${v && v.tipo === 'acompanho_div' ? html`<small class="fn">Acompanha: ${MIN((mapa.get(v.acompanha_id) || {}).nome)}</small>` : ''}${v && (temT(v.texto) || ax || docs.has(m.id)) ? html`<div class="vbtn">${btnVoto(`/sessoes/${s.id}/item/${it.id}/voto/${m.id}`, ax)}</div>` : ''}</div></div>`; };
    const caixa = (tipo, titulo, cls, vazio) => {
      const l = votos.filter(v => v.tipo === tipo);
      if (!l.length && !vazio) return '';
      return html`<div class="pn-b ${cls}"><h3>${titulo}</h3>${l.length ? l.map(v => linha(mapa.get(v.ministro_id), v)) : html`<p class="vazio">Nenhum voto.</p>`}</div>`;
    };
    const impl = votos.filter(v => v.tipo === 'impedido' || v.tipo === 'suspeito');
    const aguardando = ms.filter(m => m.id !== it.relator_id && m.status === 'ativo' && !votoDe.has(m.id));
    const axRel = rel ? anxDe(rel.id) : null;
    const relatorBox = html`<div class="pn-b rl"><h3>Relator(a)</h3>${rel ? html`<div class="pm">${fotoImg(rel, fotos)}<div class="pt"><div class="nm">${MIN(rel.nome)}</div></div></div>` : ''}${it.proposta ? html`<div class="rl-d">${temT(it.relatorio) ? btnLeitura(`/sessoes/${s.id}/item/${it.id}/relatorio`, 'Relatório') : ''}${temT(it.voto) || axRel || docs.has(it.relator_id) ? btnVoto(`/sessoes/${s.id}/item/${it.id}/voto/${it.relator_id}`, axRel) : ''}</div>` : html`<p class="vazio">O(A) relator(a) ainda não publicou a proposta de voto.</p>`}</div>`;
    const proposta = it.proposta ? html`<h2 class="sv-t">${it.proposta}</h2>` : html`<h2 class="sv-t vazio">Aguardando o voto do(a) relator(a)</h2>`;
    const topo = html`<div class="sv-h">${rel ? fotoImg(rel, fotos) : ''}<div class="sv-b">${proposta}<dl class="kv"><dt>Relator(a):</dt><dd>${MIN(rel && rel.nome)}</dd><dt>Órgão Julgador:</dt><dd>${s.orgao}</dd><dt>Lista:</dt><dd>${s.numero}-${s.ano}</dd><dt>Processo:</dt><dd><a href="/processo/${it.numero}">${titulo}</a></dd><dt>Data início:</dt><dd>${dia(s.inicio)}</dd><dt>Data prevista fim:</dt><dd>${dia(s.fim)}</dd>${it.tipo === 'referendo' ? html`<dt>Natureza:</dt><dd>${tag('REFERENDO DE MEDIDA CAUTELAR', 'b')}</dd>` : ''}<dt>Situação:</dt><dd>${situacao(it, mapa)}</dd></dl></div></div>`;
    const placarHtml = html`<div class="cd"><h2>Placar</h2><div class="pc"><div class="pc1 a"><b>${p.a}</b><small>Com o(a) relator(a)</small></div><div class="pc1 d"><b>${p.d}</b><small>Divergência</small></div><div class="pc1"><b>${p.imp}</b><small>Impedidos/suspeitos</small></div><div class="pc1"><b>${p.pend}</b><small>Aguardando</small></div></div>${barra(p)}<p class="nt" style="margin:10px 0 0">${it.resultado ? html`<b>${RESULT[it.resultado]}</b> (${p.a} × ${p.d}).` : p.formada === 'relator' ? html`<b>Maioria formada com o(a) relator(a)</b> (${p.maioria} de ${p.aptos} votos necessários).` : p.formada === 'divergencia' ? html`<b>Maioria formada pela divergência</b> (${p.maioria} de ${p.aptos} votos necessários).` : html`Maioria: ${p.maioria} de ${p.aptos} votos. Ainda não formada.`}${p.quorum ? html` <small class="fn">Quórum exigido: maioria absoluta dos membros do Tribunal, ${p.maioria} votos, mesmo que haja impedidos.</small>` : ''}</p></div>`;

    // Formulários
    const votoForm = (m, atual, npc) => html`<form method="post" action="/sessoes/${s.id}/item/${it.id}/voto" data-voto>${npc ? html`<label>Votar em nome de (ministro NPC)<select name="ministro_id" required><option value="">Escolha…</option>${npcs.map(x => html`<option value="${x.id}" >${MIN(x.nome)}${votoDe.has(x.id) ? ' (já votou)' : ''}</option>`)}</select></label>` : ''}<fieldset class="ops"><legend class="fl">Voto</legend>${Object.entries(ROT).map(([k, t]) => html`<label class="op"><input type="radio" name="tipo" value="${k}" ${atual && atual.tipo === k ? 'checked' : ''} ${k === 'acompanho_div' && !divs.length ? 'disabled' : ''} required>${t}${k === 'acompanho_div' && !divs.length ? html` <small class="fn">(ainda não há divergência)</small>` : ''}</label>`)}</fieldset><div data-div><label>Acompanhar a divergência de<select name="acompanha_id"><option value="">Escolha…</option>${divs.filter(v => !m || v.ministro_id !== m.id).map(v => html`<option value="${v.ministro_id}" ${atual && atual.acompanha_id === v.ministro_id ? 'selected' : ''}>${MIN(mapa.get(v.ministro_id).nome)}</option>`)}</select></label></div>${rte('texto', 'Voto ou justificativa (opcional; para divergir, escreva aqui ou anexe o voto em arquivo)', atual ? atual.texto : '')}${campoAnexo(npc ? 'anx-npc' : 'anx-meu', !npc && m ? anxDe(m.id) : null)}<button class="btn">${atual ? 'Alterar voto' : 'Registrar voto'}</button></form>`;
    let votar = '';
    if (u && u.ministro && u.ministro.id === it.relator_id && sAberta && emJulg) votar = html`<div class="cd"><p class="nt" style="margin:0">Você é o(a) relator(a): o seu voto é a proposta acima.</p></div>`;
    else if (aberto && (eu || npcs.length)) {
      const meu = eu ? votoDe.get(eu.id) : null;
      votar = html`${eu ? html`<div class="cd"><h2>Seu voto – ${MIN(eu.nome)}</h2>${votoForm(eu, meu, false)}<div class="acoes" style="margin-top:12px"><a class="bs" href="/sessoes/${s.id}/item/${it.id}/voto/${eu.id}/editor" title="Escrever o voto no editor, com formatação no padrão dos votos do STF">${docs.has(eu.id) ? 'Editar' : 'Redigir'} voto formatado</a>${meu ? html`<form method="post" action="/sessoes/${s.id}/item/${it.id}/voto/remover"><button class="bs">Retirar meu voto</button></form>` : ''}<form method="post" action="/sessoes/${s.id}/item/${it.id}/vista" data-confirma="Pedir vista suspende o julgamento deste processo na sessão. Confirmar?"><button class="bs">Pedir vista</button></form><form method="post" action="/sessoes/${s.id}/item/${it.id}/destaque" data-confirma="Destacar retira o processo do julgamento virtual. Confirmar?"><button class="bs">Destacar</button></form></div></div>` : ''}${npcs.length ? html`<div class="cd"><h2>Votar por ministro NPC (presidência/administração)</h2>${votoForm(null, null, true)}<form method="get" action="/sessoes/${s.id}/item/${it.id}/editor-voto" class="acoes" style="margin-top:12px;align-items:flex-end"><label>Redigir voto formatado de<select name="ministro_id" required><option value="">Escolha…</option>${npcs.map(x => html`<option value="${x.id}">${MIN(x.nome)}${docs.has(x.id) ? ' (já tem voto formatado)' : ''}</option>`)}</select></label><button class="bs">Abrir editor</button></form></div>` : ''}`;
    } else if (u && u.ministro && !aberto && s.status !== 'encerrada') {
      votar = html`<div class="cd"><p class="nt" style="margin:0">${!emJulg ? 'Este item não está em julgamento.' : !it.proposta ? 'A votação deste item começa quando o(a) relator(a) publicar a proposta de voto.' : 'A sessão ainda não foi aberta para votação.'}</p></div>`;
    }
    const relEd = podeRelatar && rel ? html`<div class="cd"><h2>Voto do(a) relator(a)</h2><p class="nt" style="margin:0 0 10px">Redija o relatório e o voto no editor, com a formatação dos votos do STF (classe e partes, versalete verdadeiro, parágrafos recuados), e publique junto com a proposta.</p><a class="btn" href="/sessoes/${s.id}/item/${it.id}/voto/${rel.id}/editor">${docs.has(rel.id) ? 'Editar' : 'Redigir'} voto formatado</a></div>` : '';
    const relForm = podeRelatar ? html`${relEd}<details class="cd mm"${!it.proposta ? raw(' open') : ''}><summary>${it.proposta ? 'Editar proposta de voto do(a) relator(a)' : 'Publicar proposta de voto do(a) relator(a)'}</summary><form method="post" action="/sessoes/${s.id}/item/${it.id}/proposta" style="margin-top:12px"><label>Proposta (resumo do voto, ex.: “Julgo improcedente a presente ação direta de inconstitucionalidade.”)<input name="proposta" required maxlength="300" value="${it.proposta || ''}"></label><p class="nt">O resumo aparece no painel e na pauta. Se quiser, escreva o voto no campo “Voto” abaixo ou anexe o voto formatado em arquivo.</p>${rte('relatorio', 'Relatório', it.relatorio)}${rte('voto', 'Voto', it.voto)}${campoAnexo('anx-rel', axRel)}<button class="btn">${it.proposta ? 'Salvar proposta' : 'Publicar proposta'}</button></form></details>` : '';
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

  registraAta(app, { gere, ministrosTodos, verItem, nomeSessao, garanteSessoes, placarDe, ROT, STSESSAO, tag, falha, volta, log, agora });
  registraVotos(app, { carregaItem, ministrosTodos, gere, aud, nomeSessao, garanteSessoes, volta, podeVer });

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
    const novo = await arquivoNovo(c, b), ax = await opsAnexo(db, it.id, it.relator_id, novo, !!b.remover_anexo);
    await db.batch([db.prepare('UPDATE pauta SET proposta=?, relatorio=?, voto=? WHERE id=?').bind(proposta, limpa(b.relatorio || ''), limpa(b.voto || ''), it.id), ...ax]);
    await aud(c, 'proposta do relator', `${it.classe} ${NUM(it.numero)}${novo ? ' (com voto anexado)' : ''}`, !(u.ministro && u.ministro.id === it.relator_id));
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
      const novo = await arquivoNovo(c, b), remover = !!b.remover_anexo;
      const temAnexo = !!novo || (!remover && !!(await db.prepare('SELECT 1 FROM voto_anexos WHERE pauta_id=? AND ministro_id=?').bind(it.id, m.id).first()));
      if (tipo === 'diverjo' && vazio && !temAnexo) return falha(c, 'Para divergir, escreva o seu voto (a fundamentação da divergência) ou anexe o voto em arquivo.');
      if (tipo === 'acompanho_div') {
        acompanha = parseInt(b.acompanha_id, 10);
        if (!votos.some(v => v.tipo === 'diverjo' && v.ministro_id === acompanha && v.ministro_id !== m.id)) return falha(c, 'Escolha qual divergência você acompanha.');
      }
      const antes = votos.find(v => v.ministro_id === m.id);
      if (antes && antes.tipo === 'diverjo' && tipo !== 'diverjo' && votos.some(v => v.tipo === 'acompanho_div' && v.acompanha_id === m.id)) return falha(c, 'Há ministros que acompanham essa divergência. Ela não pode ser retirada agora.');
      const ax = await opsAnexo(db, it.id, m.id, novo, remover);
      // Se o voto muda de tipo ou ganha texto/anexo novo, o documento formatado antigo deixa de valer
      if ((antes && antes.tipo !== tipo) || !vazio || novo) ax.push(db.prepare('DELETE FROM voto_docs WHERE pauta_id=? AND ministro_id=?').bind(it.id, m.id));
      await db.batch([db.prepare('INSERT INTO votos(pauta_id,ministro_id,tipo,acompanha_id,texto,quando) VALUES(?,?,?,?,?,?) ON CONFLICT(pauta_id,ministro_id) DO UPDATE SET tipo=excluded.tipo,acompanha_id=excluded.acompanha_id,texto=excluded.texto,quando=excluded.quando').bind(it.id, m.id, tipo, acompanha, texto, agora()), ...ax]);
      await aud(c, 'voto', `${it.classe} ${NUM(it.numero)}: ${MIN(m.nome)} – ${ROT[tipo]}${novo ? ' (com voto anexado)' : ''}`, porNpc);
      return volta(c, `/sessoes/${s.id}/item/${it.id}`, 'Voto registrado.');
    });

  agir('voto/remover', ({ u, s, it }) => !u.ministro ? nega : s.status !== 'aberta' || it.status !== 'em_julgamento' ? 'A sessão não está aberta para votação.' : null,
    async (c, { u, db, s, it }) => {
      const votos = (await db.prepare('SELECT * FROM votos WHERE pauta_id=?').bind(it.id).all()).results;
      if (votos.some(v => v.tipo === 'acompanho_div' && v.acompanha_id === u.ministro.id)) return falha(c, 'Há ministros que acompanham a sua divergência. O voto não pode ser retirado agora.');
      await db.batch([...(await opsAnexo(db, it.id, u.ministro.id, null, true)), db.prepare('DELETE FROM voto_docs WHERE pauta_id=? AND ministro_id=?').bind(it.id, u.ministro.id), db.prepare('DELETE FROM votos WHERE pauta_id=? AND ministro_id=?').bind(it.id, u.ministro.id)]);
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
