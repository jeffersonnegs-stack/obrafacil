ALTER TABLE cotacoes ADD COLUMN itens_json TEXT;
ALTER TABLE cotacao_destinos ADD COLUMN precos_itens_json TEXT;
ALTER TABLE cotacao_vendas ADD COLUMN itens_vendidos_json TEXT;
ALTER TABLE cotacao_produtos ADD COLUMN comissao_bps INTEGER CHECK (comissao_bps BETWEEN 0 AND 10000);
