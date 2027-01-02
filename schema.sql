CREATE TABLE IF NOT EXISTS perfis(id INTEGER PRIMARY KEY AUTOINCREMENT, discord_id TEXT NOT NULL, nome TEXT NOT NULL, oab TEXT, npc INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_perfis_d ON perfis(discord_id);
CREATE TABLE IF NOT EXISTS ministros(id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, discord_id TEXT, tipo TEXT NOT NULL DEFAULT 'npc', status TEXT NOT NULL DEFAULT 'ativo', presidente INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS processos(id INTEGER PRIMARY KEY AUTOINCREMENT, numero INTEGER NOT NULL UNIQUE, classe TEXT NOT NULL, assunto TEXT NOT NULL, sintese TEXT, pedido TEXT, liminar INTEGER NOT NULL DEFAULT 0, sigilo TEXT NOT NULL DEFAULT 'segredo', etiquetas TEXT NOT NULL DEFAULT '', situacao TEXT NOT NULL DEFAULT 'Em andamento', localizacao TEXT NOT NULL DEFAULT 'DF', prevencao TEXT, relator_id INTEGER REFERENCES ministros(id), perfil_id INTEGER REFERENCES perfis(id), autuado_em TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS partes(id INTEGER PRIMARY KEY AUTOINCREMENT, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, polo TEXT NOT NULL, nome TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_partes_p ON partes(processo_id);
CREATE TABLE IF NOT EXISTS andamentos(id INTEGER PRIMARY KEY AUTOINCREMENT, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, seq INTEGER NOT NULL, quando TEXT NOT NULL, titulo TEXT NOT NULL, descricao TEXT, responsavel TEXT NOT NULL, conteudo TEXT);
CREATE INDEX IF NOT EXISTS ix_and_p ON andamentos(processo_id, seq);
CREATE TABLE IF NOT EXISTS anexos(id INTEGER PRIMARY KEY AUTOINCREMENT, andamento_id INTEGER NOT NULL REFERENCES andamentos(id) ON DELETE CASCADE, titulo TEXT NOT NULL, url TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_anx_a ON anexos(andamento_id);
CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY AUTOINCREMENT, quando TEXT NOT NULL, admin_id TEXT NOT NULL, acao TEXT NOT NULL, detalhes TEXT);
CREATE TABLE IF NOT EXISTS arquivos(id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, mime TEXT NOT NULL, tamanho INTEGER NOT NULL, dono TEXT NOT NULL, criado TEXT NOT NULL, completo INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS arquivo_partes(arquivo_id INTEGER NOT NULL, n INTEGER NOT NULL, dados TEXT NOT NULL, PRIMARY KEY(arquivo_id, n));
CREATE TABLE IF NOT EXISTS notif(discord_id TEXT PRIMARY KEY, ate TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ministro_fotos(ministro_id INTEGER PRIMARY KEY, mime TEXT NOT NULL, dados TEXT NOT NULL, atualizado TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessoes(id INTEGER PRIMARY KEY AUTOINCREMENT, numero INTEGER NOT NULL, ano INTEGER NOT NULL, orgao TEXT NOT NULL DEFAULT 'Plenário', inicio TEXT, fim TEXT, status TEXT NOT NULL DEFAULT 'agendada', aberta_em TEXT, encerrada_em TEXT, criado TEXT NOT NULL, composicao TEXT);
CREATE TABLE IF NOT EXISTS pauta(id INTEGER PRIMARY KEY AUTOINCREMENT, sessao_id INTEGER NOT NULL REFERENCES sessoes(id) ON DELETE CASCADE, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, ordem INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'em_julgamento', proposta TEXT, relatorio TEXT, voto TEXT, por_id INTEGER, resultado TEXT, placar TEXT, tipo TEXT NOT NULL DEFAULT 'julgamento');
CREATE INDEX IF NOT EXISTS ix_pauta_s ON pauta(sessao_id, ordem);
CREATE INDEX IF NOT EXISTS ix_pauta_p ON pauta(processo_id);
CREATE TABLE IF NOT EXISTS votos(id INTEGER PRIMARY KEY AUTOINCREMENT, pauta_id INTEGER NOT NULL REFERENCES pauta(id) ON DELETE CASCADE, ministro_id INTEGER NOT NULL, tipo TEXT NOT NULL, acompanha_id INTEGER, texto TEXT, quando TEXT NOT NULL, UNIQUE(pauta_id, ministro_id));
CREATE TABLE IF NOT EXISTS voto_anexos(id INTEGER PRIMARY KEY AUTOINCREMENT, pauta_id INTEGER NOT NULL REFERENCES pauta(id) ON DELETE CASCADE, ministro_id INTEGER NOT NULL, arquivo_id INTEGER NOT NULL, titulo TEXT NOT NULL, UNIQUE(pauta_id, ministro_id));
CREATE INDEX IF NOT EXISTS ix_vanx_a ON voto_anexos(arquivo_id);
CREATE TABLE IF NOT EXISTS liberacoes(id INTEGER PRIMARY KEY AUTOINCREMENT, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, tipo TEXT NOT NULL DEFAULT 'julgamento', status TEXT NOT NULL DEFAULT 'liberado', por_id INTEGER, quando TEXT NOT NULL, obs TEXT, encerrada_em TEXT);
CREATE INDEX IF NOT EXISTS ix_lib_p ON liberacoes(processo_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS ux_lib_ativa ON liberacoes(processo_id) WHERE status='liberado';
-- Acessos institucionais (login e senha, sem Discord), habilitações em processos, tentativas de login e configurações (pesos do sorteio)
CREATE TABLE IF NOT EXISTS institucionais(perfil_id INTEGER PRIMARY KEY REFERENCES perfis(id) ON DELETE CASCADE, funcao TEXT NOT NULL, login TEXT UNIQUE, salt TEXT, hash TEXT, ver INTEGER NOT NULL DEFAULT 1, ativo INTEGER NOT NULL DEFAULT 1, criado TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS habilitacoes(id INTEGER PRIMARY KEY AUTOINCREMENT, processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, perfil_id INTEGER NOT NULL REFERENCES perfis(id) ON DELETE CASCADE, quando TEXT NOT NULL, UNIQUE(processo_id, perfil_id));
CREATE INDEX IF NOT EXISTS ix_hab_perfil ON habilitacoes(perfil_id);
CREATE TABLE IF NOT EXISTS inst_tentativas(login TEXT PRIMARY KEY, n INTEGER NOT NULL, desde TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS config(chave TEXT PRIMARY KEY, valor TEXT NOT NULL);
-- Editor de despachos: documentos formatados publicados nos autos e rascunhos do(a) relator(a)
CREATE TABLE IF NOT EXISTS documentos(id INTEGER PRIMARY KEY AUTOINCREMENT, andamento_id INTEGER NOT NULL UNIQUE REFERENCES andamentos(id) ON DELETE CASCADE, processo_id INTEGER NOT NULL, tipo TEXT NOT NULL, estado TEXT NOT NULL, criado TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rascunhos(processo_id INTEGER NOT NULL, ministro_id INTEGER NOT NULL, tipo TEXT NOT NULL DEFAULT 'despacho', dados TEXT NOT NULL, atualizado TEXT NOT NULL, PRIMARY KEY(processo_id, ministro_id, tipo));
CREATE INDEX IF NOT EXISTS ix_doc_p ON documentos(processo_id);

-- Autos acautelados no gabinete: arquivos/links que a administração deixa para o(a) ministro(a), por processo
CREATE TABLE IF NOT EXISTS autos_acautelados(id INTEGER PRIMARY KEY AUTOINCREMENT, ministro_id INTEGER NOT NULL REFERENCES ministros(id), processo_id INTEGER NOT NULL REFERENCES processos(id) ON DELETE CASCADE, titulo TEXT NOT NULL, descricao TEXT, url TEXT NOT NULL, criado TEXT NOT NULL, por TEXT);
CREATE INDEX IF NOT EXISTS ix_autos_min ON autos_acautelados(ministro_id, processo_id);
