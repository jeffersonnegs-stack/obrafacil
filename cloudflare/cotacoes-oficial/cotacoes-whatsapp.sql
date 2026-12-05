CREATE TABLE IF NOT EXISTS cotacao_whatsapp (
  fornecedor TEXT PRIMARY KEY REFERENCES cotacao_fornecedores(id),
  numero TEXT NOT NULL CHECK (length(numero) = 13 AND numero LIKE '55%' AND numero NOT GLOB '*[^0-9]*')
);
