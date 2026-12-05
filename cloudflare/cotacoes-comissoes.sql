CREATE TABLE IF NOT EXISTS cotacao_gestores_venda (
  fornecedor TEXT NOT NULL REFERENCES cotacao_fornecedores(id),
  conta TEXT NOT NULL,
  PRIMARY KEY (fornecedor, conta)
);

CREATE TABLE IF NOT EXISTS cotacao_regras_comissao (
  fornecedor TEXT PRIMARY KEY REFERENCES cotacao_fornecedores(id),
  lajes_bps INTEGER NOT NULL CHECK (lajes_bps BETWEEN 0 AND 10000),
  ferragens_bps INTEGER NOT NULL CHECK (ferragens_bps BETWEEN 0 AND 10000)
);

CREATE TABLE IF NOT EXISTS cotacao_vendas (
  codigo TEXT NOT NULL,
  fornecedor TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sinalizada' CHECK (status IN ('sinalizada','confirmada','recebida')),
  lajes_centavos INTEGER,
  ferragens_centavos INTEGER,
  frete_centavos INTEGER,
  lajes_bps INTEGER,
  ferragens_bps INTEGER,
  comissao_centavos INTEGER,
  sinalizada_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  confirmada_em TEXT,
  recebida_em TEXT,
  PRIMARY KEY (codigo, fornecedor),
  FOREIGN KEY (codigo, fornecedor) REFERENCES cotacao_destinos(codigo, fornecedor)
);
