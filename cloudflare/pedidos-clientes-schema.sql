CREATE TABLE IF NOT EXISTS fornecedores_pedidos (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('loja', 'fabrica'))
);
CREATE TABLE IF NOT EXISTS contas_fornecedores_pedidos (
  fornecedor_id TEXT NOT NULL REFERENCES fornecedores_pedidos(id),
  conta_google TEXT NOT NULL,
  PRIMARY KEY (fornecedor_id, conta_google)
);

CREATE TABLE IF NOT EXISTS pedidos_clientes (
  codigo TEXT PRIMARY KEY,
  conta_google TEXT NOT NULL,
  fornecedor_id TEXT NOT NULL REFERENCES fornecedores_pedidos(id),
  materiais TEXT NOT NULL,
  resposta TEXT,
  versao_resposta TEXT,
  versao_lida TEXT,
  atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((resposta IS NULL AND versao_resposta IS NULL) OR
         (resposta IS NOT NULL AND versao_resposta IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_pedidos_clientes_conta
  ON pedidos_clientes (conta_google, atualizado_em DESC);

CREATE TABLE IF NOT EXISTS aparelhos_pedidos (
  token TEXT PRIMARY KEY,
  conta_google TEXT NOT NULL,
  atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_aparelhos_pedidos_conta
  ON aparelhos_pedidos (conta_google);

CREATE TABLE IF NOT EXISTS fila_avisos_pedidos (
  codigo TEXT NOT NULL REFERENCES pedidos_clientes(codigo),
  versao TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  processado_em TEXT,
  tentar_apos TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  reserva TEXT,
  PRIMARY KEY (codigo, versao)
);
CREATE INDEX IF NOT EXISTS idx_fila_avisos_pedidos_pendentes
  ON fila_avisos_pedidos (tentar_apos, criado_em) WHERE processado_em IS NULL;
