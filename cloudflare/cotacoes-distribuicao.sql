ALTER TABLE cotacoes ADD COLUMN lote TEXT;
ALTER TABLE cotacoes ADD COLUMN observacao TEXT;
ALTER TABLE cotacoes ADD COLUMN revisao_itens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cotacao_destinos ADD COLUMN indices_itens_json TEXT;
