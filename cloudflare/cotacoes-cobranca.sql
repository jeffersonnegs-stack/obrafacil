ALTER TABLE cotacao_vendas ADD COLUMN fluxo_cobranca INTEGER NOT NULL DEFAULT 0;
ALTER TABLE cotacao_vendas ADD COLUMN forma_pagamento TEXT;
ALTER TABLE cotacao_vendas ADD COLUMN instrucao_pagamento TEXT;
ALTER TABLE cotacao_vendas ADD COLUMN pago_em TEXT;
ALTER TABLE cotacao_vendas ADD COLUMN pago_por TEXT;
ALTER TABLE cotacao_vendas ADD COLUMN encerramento TEXT;
ALTER TABLE cotacao_vendas ADD COLUMN encerrado_em TEXT;
ALTER TABLE cotacao_vendas ADD COLUMN encerrado_por TEXT;
