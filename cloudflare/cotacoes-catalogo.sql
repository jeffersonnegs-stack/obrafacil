CREATE TABLE IF NOT EXISTS cotacao_produtos (
  fornecedor TEXT NOT NULL REFERENCES cotacao_fornecedores(id),
  codigo TEXT NOT NULL,
  nome TEXT NOT NULL,
  categoria TEXT NOT NULL REFERENCES cotacao_categorias(id),
  unidade TEXT NOT NULL,
  variacao TEXT NOT NULL DEFAULT '',
  foto TEXT NOT NULL DEFAULT '',
  ficha_tecnica TEXT NOT NULL DEFAULT '',
  cartela TEXT NOT NULL DEFAULT '',
  atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (fornecedor, codigo)
);
