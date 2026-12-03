CREATE TABLE IF NOT EXISTS pedidos_clientes (
  codigo TEXT PRIMARY KEY,
  conta_google TEXT NOT NULL,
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
