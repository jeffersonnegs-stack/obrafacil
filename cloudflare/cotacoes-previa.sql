CREATE TABLE IF NOT EXISTS cotacao_categorias (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0, 1))
);

CREATE TABLE IF NOT EXISTS cotacao_fornecedores (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('loja', 'fabrica')),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1))
);

CREATE TABLE IF NOT EXISTS cotacao_atendimento (
  categoria TEXT NOT NULL REFERENCES cotacao_categorias(id),
  cidade TEXT NOT NULL,
  fornecedor TEXT NOT NULL REFERENCES cotacao_fornecedores(id),
  PRIMARY KEY (categoria, cidade, fornecedor)
);

CREATE TABLE IF NOT EXISTS cotacao_contas_fornecedores (
  conta TEXT NOT NULL,
  fornecedor TEXT NOT NULL REFERENCES cotacao_fornecedores(id),
  PRIMARY KEY (conta, fornecedor)
);

CREATE TABLE IF NOT EXISTS cotacoes (
  codigo TEXT PRIMARY KEY,
  conta TEXT NOT NULL,
  categoria TEXT NOT NULL REFERENCES cotacao_categorias(id),
  cidade TEXT NOT NULL,
  materiais TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cotacoes_conta ON cotacoes (conta, criado_em DESC);

CREATE TABLE IF NOT EXISTS cotacao_destinos (
  codigo TEXT NOT NULL REFERENCES cotacoes(codigo),
  fornecedor TEXT NOT NULL REFERENCES cotacao_fornecedores(id),
  preco_centavos INTEGER CHECK (preco_centavos > 0),
  frete_centavos INTEGER CHECK (frete_centavos >= 0),
  prazo_dias INTEGER CHECK (prazo_dias >= 0),
  versao INTEGER NOT NULL DEFAULT 0,
  lida INTEGER NOT NULL DEFAULT 0 CHECK (lida BETWEEN 0 AND versao),
  PRIMARY KEY (codigo, fornecedor)
);
CREATE INDEX IF NOT EXISTS idx_cotacao_destinos_fornecedor ON cotacao_destinos (fornecedor, codigo);

CREATE TABLE IF NOT EXISTS cotacao_fila_avisos (
  codigo TEXT NOT NULL,
  fornecedor TEXT NOT NULL,
  versao INTEGER NOT NULL,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processado_em TEXT,
  PRIMARY KEY (codigo, fornecedor, versao),
  FOREIGN KEY (codigo, fornecedor) REFERENCES cotacao_destinos(codigo, fornecedor)
);

CREATE TRIGGER IF NOT EXISTS cotacao_enfileirar_resposta
AFTER UPDATE OF versao ON cotacao_destinos
WHEN NEW.versao > OLD.versao
BEGIN
  INSERT INTO cotacao_fila_avisos (codigo, fornecedor, versao)
  VALUES (NEW.codigo, NEW.fornecedor, NEW.versao);
END;

INSERT OR IGNORE INTO cotacao_categorias (id, nome) VALUES ('lajes', 'Lajes');
INSERT OR IGNORE INTO cotacao_categorias (id, nome) VALUES
  ('eletrica', 'Elétrica'),
  ('hidraulica', 'Hidráulica'),
  ('paisagismo', 'Paisagismo'),
  ('material-construcao', 'Material de construção'),
  ('construcao', 'Construção'),
  ('pintura', 'Pintura'),
  ('reforma', 'Reforma');

CREATE TABLE IF NOT EXISTS cotacao_aparelhos (
  token TEXT PRIMARY KEY,
  conta TEXT NOT NULL,
  atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cotacao_aparelhos_conta ON cotacao_aparelhos (conta);

CREATE TABLE IF NOT EXISTS cotacao_entregas (
  codigo TEXT NOT NULL,
  fornecedor TEXT NOT NULL,
  versao INTEGER NOT NULL,
  token TEXT NOT NULL,
  PRIMARY KEY (codigo, fornecedor, versao, token),
  FOREIGN KEY (codigo, fornecedor, versao) REFERENCES cotacao_fila_avisos(codigo, fornecedor, versao)
);
