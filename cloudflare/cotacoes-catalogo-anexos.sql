CREATE TABLE IF NOT EXISTS cotacao_catalogo_arquivos (
  id TEXT PRIMARY KEY,
  fornecedor TEXT NOT NULL REFERENCES cotacao_fornecedores(id),
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL,
  conteudo TEXT NOT NULL,
  produtos_json TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_catalogo_arquivos_fornecedor ON cotacao_catalogo_arquivos(fornecedor, criado_em DESC);
CREATE TABLE IF NOT EXISTS cotacao_duvidas_fornecedor (
  id TEXT PRIMARY KEY,
  fornecedor TEXT NOT NULL REFERENCES cotacao_fornecedores(id),
  conta TEXT NOT NULL,
  pergunta TEXT NOT NULL,
  resposta TEXT,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  respondido_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_duvidas_fornecedor ON cotacao_duvidas_fornecedor(fornecedor, criado_em DESC);
