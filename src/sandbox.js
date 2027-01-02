// Modo de teste isolado.
// Ao entrar no modo de teste, o administrador ganha uma CÓPIA PRÓPRIA dos dados (tabelas "tt<id>_nome").
// Todas as consultas feitas durante o teste são redirecionadas para a cópia; nada toca as tabelas reais.
// Ao sair (ou ao sair do site, ou ao entrar de novo), a cópia é apagada.

// Todas as tabelas do site, na ordem em que podem ser criadas/copiadas (as "mães" antes das "filhas").
// Se o banco tiver uma tabela que não está aqui, o modo de teste se recusa a abrir (para nunca gravar de verdade).
export const TABELAS = [
  'perfis', 'ministros', 'processos', 'partes', 'andamentos', 'anexos', 'arquivos', 'arquivo_partes', 'notif',
  'ministro_fotos', 'sessoes', 'pauta', 'votos', 'voto_anexos', 'voto_docs', 'ata_pres', 'liberacoes', 'institucionais', 'habilitacoes',
  'inst_tentativas', 'config', 'documentos', 'rascunhos', 'logs', 'fila_dm', 'dm_canais', 'dm_pref', 'discord_posts', 'discord_threads', 'autos_acautelados', 'conclusos',
];
const NOMES = new Set(TABELAS);
// O que não é copiado (o conteúdo): arquivos enviados são lidos da tabela real quando não houver cópia; fotos têm rota própria
const SEM_DADOS = new Set(['logs', 'arquivo_partes', 'inst_tentativas', 'fila_dm', 'dm_canais', 'dm_pref', 'discord_posts', 'discord_threads']);   // o teste nunca publica no Discord: começa com a fila vazia
const COPIA = { ministro_fotos: "SELECT ministro_id, mime, '', atualizado FROM ministro_fotos" };
const VALIDADE_MS = 3 * 864e5;

export const prefixo = id => /^\d{1,25}$/.test(String(id)) ? `tt${id}_` : null;

const RE_PALAVRA = /\b(FROM|JOIN|INTO|UPDATE|TABLE|EXISTS|REFERENCES)(\s+)([A-Za-z_][A-Za-z0-9_]*)/gi;
const RE_QUALIF = new RegExp('\\b(' + TABELAS.join('|') + ')\\.(?=[A-Za-z_*])', 'gi');
// Troca o nome das tabelas reais pelo das tabelas de teste
export const reescreve = (sql, pref) => String(sql)
  .replace(RE_PALAVRA, (m, k, sp, n) => NOMES.has(n.toLowerCase()) ? k + sp + pref + n.toLowerCase() : m)
  .replace(RE_QUALIF, (m, n) => pref + n.toLowerCase() + '.');

// Banco "de mentira": mesma interface do D1, mas apontando para as tabelas de teste
export const bancoTeste = (db, pref) => ({
  prepare: sql => db.prepare(reescreve(sql, pref)),
  batch: lista => db.batch(lista),
  exec() { throw new Error('exec não é permitido no modo de teste'); },
  dump() { throw new Error('dump não é permitido no modo de teste'); },
});

// A cópia só vale se tiver TODAS as tabelas que o site tem hoje. Se uma atualização do site criou tabela nova depois que a cópia
// foi feita (ex.: autos acautelados, conclusos), a cópia está desatualizada: conta como inexistente e é refeita na hora.
export const existeTeste = async (db, id) => {
  const pref = prefixo(id); if (!pref) return false;
  const nomes = new Set((await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()).results.map(r => r.name));
  if (!nomes.has(pref + 'config')) return false;
  return TABELAS.every(t => !nomes.has(t) || nomes.has(pref + t));
};

// Apaga a cópia (filhas antes das mães)
export const apagaTeste = async (db, id) => {
  const pref = prefixo(id); if (!pref) return;
  await db.batch([...TABELAS].reverse().map(t => db.prepare(`DROP TABLE IF EXISTS ${pref}${t}`)));
};

// Cópias esquecidas (o administrador fechou o navegador sem sair) são apagadas depois de 3 dias
const limpaAntigas = async db => {
  const r = (await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name GLOB 'tt[0-9]*_config'").all()).results;
  for (const { name } of r) {
    const m = /^tt(\d{1,25})_config$/.exec(name); if (!m) continue;
    let cri = null; try { cri = await db.prepare(`SELECT valor FROM ${name} WHERE chave='tt_criado'`).first(); } catch { /* ignora */ }
    if (!cri || Date.now() - Date.parse(cri.valor) > VALIDADE_MS) await apagaTeste(db, m[1]);
  }
};

// Cria a cópia: estrutura (tabelas e índices) e dados atuais. Tudo em uma só transação.
export const criaTeste = async (db, id) => {
  const pref = prefixo(id); if (!pref) throw new Error('Identificação inválida para o modo de teste.');
  await (await import('./publica.js')).garantePub(db);   // garante que as tabelas da publicação no Discord existem para serem copiadas (vazias)
  const reais = (await db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table'").all()).results;
  const desconhecida = reais.find(t => !NOMES.has(t.name) && !/^(sqlite_|_cf_|d1_|tt\d+_)/.test(t.name));
  if (desconhecida) throw new Error(`O modo de teste ainda não conhece a tabela "${desconhecida.name}". Nada foi gravado.`);
  const sqlDe = new Map(reais.map(t => [t.name, t.sql]));
  await apagaTeste(db, id);
  limpaAntigas(db).catch(() => {});
  const ops = [];
  const existentes = TABELAS.filter(t => sqlDe.has(t));
  for (const t of existentes) {
    const sql = sqlDe.get(t).replace(/^\s*CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?\w+["`\]]?/i, `CREATE TABLE ${pref}${t}`);
    ops.push(db.prepare(reescreve(sql, pref)));
  }
  const idx = (await db.prepare("SELECT sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL").all()).results;
  for (const { sql } of idx) {
    const m = /^\s*CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?["`[]?(\w+)["`\]]?\s+ON\s+["`[]?(\w+)["`\]]?/i.exec(sql);
    if (!m || !NOMES.has(m[3])) continue;
    ops.push(db.prepare(`CREATE ${m[1] || ''}INDEX ${pref}${m[2]} ON ${pref}${m[3]}` + sql.slice(m[0].length)));
  }
  for (const t of existentes) if (!SEM_DADOS.has(t)) ops.push(db.prepare(`INSERT INTO ${pref}${t} ${COPIA[t] || `SELECT * FROM ${t}`}`));
  ops.push(db.prepare(`INSERT OR REPLACE INTO ${pref}config(chave,valor) VALUES('tt_criado',?)`).bind(new Date().toISOString()));
  await db.batch(ops);
  return pref;
};
