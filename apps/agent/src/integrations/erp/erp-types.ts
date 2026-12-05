export type StatusOS =
  | 'em_aberto'
  | 'em_processo'
  | 'em_processo_terceiros'
  | 'aguardando_autorizacao'
  | 'aguardando_peca'
  | 'concluido'
  | 'finalizado'
  | 'cancelada'
  | 'nao_aprovado'
  // Retrocompatibilidade / aliases
  | 'aberta'
  | 'em_andamento'
  | 'aguardando_pecas'
  | 'aguardando_aprovacao'
  | 'concluida';

export interface ItemProdutoOS {
  item_id: string;
  seq?: string;
  produto_id: string;
  codigo: string;
  nome: string;
  unidade: string;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
}

export interface ItemServicoOS {
  item_id: string;
  seq?: string;
  servico_id: string;
  codigo: string;
  descricao: string;
  quantidade: number;
  valor_unitario: number;
  subtotal: number;
}

export interface TotaisOS {
  numero_os: string;
  total_produtos: number;
  total_servicos: number;
  desconto: number;
  valor_total: number;
  moeda: 'BRL';
}

export interface OrdemServicoResumo {
  numero_os: string;
  cliente_nome: string;
  veiculo_equipamento?: string;
  equipamento?: string;
  modelo?: string;
  marca_equipamento?: string;
  numero_serie?: string;
  status: StatusOS;
  data_abertura: string; // ISO-8601
  dias_aberta: number;
  aguardando_produto: boolean;
  valor_total: number;
  quantidade_itens: number;
}

export interface OrdemServicoDetalhada extends OrdemServicoResumo {
  observacoes?: string;
  responsavel_tecnico?: string;
  cpf_cnpj?: string;
  endereco?: string;
  laudo_tecnico?: string;
  produtos: ItemProdutoOS[];
  servicos: ItemServicoOS[];
  totais: TotaisOS;
  atualizado_em: string;
}

export interface RawErpItem {
  seq: string;
  codigo: string;
  produtoServico: string;
  referencia: string;
  unidade: string;
  marca: string;
  valorUnitario: number;
  quantidade: number;
  desconto: number;
  valorTotal: number;
  infoAdicional: string;
  colaborador: string;
  qtdeEstoqueReservado: number;
  localEstoque: string;
}

export interface RawErpCobranca {
  formaPagamento: string;
  vencimento: string;
  valorParcela: number;
  pagamento: string;
  conta: string;
}

export interface RawErpServiceOrder {
  numero: string;
  tipo: string;
  data: string;
  cliente: string;
  totalOS: number;
  vendedor: string;
  situacao: string;
  id: string;
  codigoCliente: string;
  cpfCnpj: string;
  inscEstadual: string;
  endereco: string;
  tipoEndereco: string;
  grupo: string;
  dataFinalizacao: string;
  dataValidade: string;
  observacao: string;
  equipamento: string;
  modelo: string;
  marcaEquipamento: string;
  nSerie: string;
  acessorios: string;
  obsLaudoTecnico: string;
  observacaoInterna: string;
  totalFrete: number;
  itens: RawErpItem[];
  cobrancas: RawErpCobranca[];
}

export interface RawErpPayload {
  id: string;
  type: string;
  params: {
    start: string;
    end: string;
  };
  status: string;
  result: RawErpServiceOrder[];
}

export interface ProdutoERP {
  produto_id: string;
  codigo: string;
  nome: string;
  categoria: string;
  marca?: string;
  especificacao?: string;
  unidade: 'UN' | 'L' | 'KG' | 'KIT' | 'PAR' | 'M';
  preco_venda: number;
  estoque_atual: number;
  estoque_minimo: number;
  ativo: boolean;
}

export interface EstoqueProduto {
  produto_id: string;
  codigo: string;
  nome: string;
  unidade: string;
  estoque_disponivel: number;
  estoque_reservado: number;
  estoque_minimo: number;
  abaixo_do_minimo: boolean;
  localizacao_bancada?: string;
}

export interface ServicoERP {
  servico_id: string;
  codigo: string;
  descricao: string;
  valor_padrao: number;
  tempo_estimado_minutos?: number;
  ativo: boolean;
}

export interface FiltroOS {
  status?: StatusOS;
  aberta_ha_mais_de_dias?: number;
  aguardando_produto?: boolean;
  apenas_nao_concluidas?: boolean;
  cliente?: string;
  limite?: number;
  apenas_hoje?: boolean;
  data?: string;
  data_inicio?: string;
  data_fim?: string;
}

export interface FiltroProdutos {
  categoria?: string;
  estoque_abaixo_de?: number;
  apenas_em_estoque?: boolean;
  busca?: string;
  limite?: number;
}

export interface ItemRanking {
  id?: string;
  codigo?: string;
  nome: string;
  total_quantidade: number;
  total_ordens: number;
  total_reais: number;
}

export interface EstatisticasBancada {
  total_ordens_analisadas: number;
  valor_total_faturamento: number;
  status_contagem: Record<string, number>;
  top_produtos: ItemRanking[];
  top_servicos: ItemRanking[];
  periodo_descricao?: string;
}

export type ErpOperationName =
  | 'consultar_os'
  | 'listar_os_abertas'
  | 'listar_todas_os'
  | 'consultar_detalhes_os'
  | 'consultar_estatisticas_bancada'
  | 'listar_produtos'
  | 'buscar_produto_por_nome'
  | 'consultar_produto_por_codigo'
  | 'consultar_estoque'
  | 'listar_servicos'
  | 'buscar_servico_por_nome'
  | 'consultar_total_os'
  | 'listar_itens_os'
  | 'alterar_status_os'
  | 'adicionar_produto_os'
  | 'remover_produto_os'
  | 'adicionar_servico_os'
  | 'remover_servico_os'
  | 'editar_item_os'
  | 'buscar_cliente'
  | 'consultar_metadados_erp'
  | 'criar_os'
  | 'consultar_pedido_venda'
  | 'listar_pedidos_venda'
  | 'criar_pedido_venda'
  | 'editar_pedido_venda'
  | 'alterar_status_pedido_venda'
  | 'listar_nfe';

export interface ErpResponseMetadata {
  operation: ErpOperationName;
  mode: 'mock' | 'live';
  contractStatus: 'PENDING_CONTRACT' | 'CONFIGURED';
  httpStatus: number;
  durationMs: number;
  timestamp: string;
  idempotencyKey?: string;
  warning?: string;
  queued?: boolean;
  jobId?: string;
}

export interface ErpOperationResult<T> {
  success: boolean;
  data: T;
  metadata: ErpResponseMetadata;
}
