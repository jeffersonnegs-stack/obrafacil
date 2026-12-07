CREATE TABLE IF NOT EXISTS cotacao_cadastros_loja (
  codigo TEXT PRIMARY KEY,
  conta TEXT NOT NULL,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('loja', 'fabrica')),
  whatsapp TEXT NOT NULL,
  cidade TEXT NOT NULL,
  categorias TEXT NOT NULL CHECK (json_valid(categorias)),
  estado TEXT NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente', 'aprovado', 'recusado')),
  criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  decidido_em TEXT,
  decidido_por TEXT,
  lajes_bps INTEGER CHECK (lajes_bps BETWEEN 0 AND 10000),
  ferragens_bps INTEGER CHECK (ferragens_bps BETWEEN 0 AND 10000)
);
CREATE UNIQUE INDEX IF NOT EXISTS cotacao_cadastro_pendente_por_conta
  ON cotacao_cadastros_loja(conta) WHERE estado = 'pendente';

CREATE TRIGGER IF NOT EXISTS cotacao_ativar_cadastro_loja
AFTER UPDATE OF estado ON cotacao_cadastros_loja
WHEN OLD.estado = 'pendente' AND NEW.estado = 'aprovado'
BEGIN
  INSERT INTO cotacao_fornecedores(id, nome, tipo, ativo) VALUES(NEW.codigo, NEW.nome, NEW.tipo, 1);
  INSERT INTO cotacao_contas_fornecedores(conta, fornecedor) VALUES(NEW.conta, NEW.codigo);
  INSERT INTO cotacao_gestores_venda(conta, fornecedor) VALUES(NEW.decidido_por, NEW.codigo);
  INSERT INTO cotacao_contato_loja(fornecedor, whatsapp) VALUES(NEW.codigo, NEW.whatsapp);
  INSERT INTO cotacao_regras_comissao(fornecedor, lajes_bps, ferragens_bps)
    VALUES(NEW.codigo, NEW.lajes_bps, NEW.ferragens_bps);
  INSERT INTO cotacao_atendimento(categoria, cidade, fornecedor)
    SELECT value, NEW.cidade, NEW.codigo FROM json_each(NEW.categorias);
END;
