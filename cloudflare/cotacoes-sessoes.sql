CREATE TABLE IF NOT EXISTS cotacao_sessoes (
  codigo_hash TEXT PRIMARY KEY,
  conta TEXT NOT NULL,
  expira_em INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cotacao_sessoes_expiracao ON cotacao_sessoes(expira_em);
