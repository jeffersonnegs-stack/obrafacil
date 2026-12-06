CREATE TABLE IF NOT EXISTS cotacao_contato_loja (
  fornecedor TEXT PRIMARY KEY REFERENCES cotacao_fornecedores(id),
  whatsapp TEXT NOT NULL
);
