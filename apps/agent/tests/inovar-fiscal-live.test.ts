import { describe, it, expect, vi } from 'vitest';
import { ErpClient } from '../src/integrations/erp/erp-client.ts';
import { ErpSqliteStore } from '../src/database/erp-sqlite-store.ts';
import { InovarFiscalMcpClient } from '../src/integrations/erp/inovar-fiscal-mcp-client.ts';

function makeSseResponse(payload: unknown): Response {
  const body = `event: message\ndata: ${JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: {
      content: [{ type: 'text', text: JSON.stringify(payload) }],
    },
  })}\n\n`;
  return new Response(body, {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
}

describe('Integração Live InovarFiscal via MCP', () => {
  it('faz cache-through via MCP get_service_order quando a OS não está no SQLite', async () => {
    const store = new ErpSqliteStore(':memory:');
    store.reset();

    const mockOrder = {
      numero: '9981',
      data: '03/12/2026',
      cliente: 'Cliente Real Inovar',
      totalOS: 150,
      vendedor: 'Tecnico 01',
      situacao: 'Em aberto',
      equipamento: 'Notebook Dell',
      itens: [
        {
          seq: '1',
          codigo: '1091',
          produtoServico: 'FORMATACAO DESKTOP',
          unidade: 'UN',
          valorUnitario: 150,
          quantidade: 1,
          valorTotal: 150,
        },
      ],
      cobrancas: [],
    };

    const fetchMock = vi.fn().mockResolvedValueOnce(makeSseResponse(mockOrder));
    const mcpClient = new InovarFiscalMcpClient({
      mcpUrl: 'https://inovarfiscal.hneemias.cloud/mcp',
      apiKey: 'test-key',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const client = new ErpClient({
      mode: 'live',
      mockStore: store,
      mcpClient,
    });

    const res = await client.consultarOS('9981');
    expect(res.success).toBe(true);
    expect(res.data.numero_os).toBe('9981');
    expect(res.data.cliente_nome).toBe('Cliente Real Inovar');
    expect(res.data.valor_total).toBe(150);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Segunda consulta vem direto do cache SQLite (0 chamadas extras)
    const resCached = await client.consultarDetalhesOS('9981');
    expect(resCached.data.servicos[0]?.seq).toBe('1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('envia edit_service_order via MCP ao adicionar serviço na OS e atualiza cache local', async () => {
    const store = new ErpSqliteStore(':memory:');
    store.reset();

    const updatedOrder = {
      numero: '9982',
      data: '03/12/2026',
      cliente: 'Empresa Teste',
      totalOS: 120,
      situacao: 'Em aberto',
      itens: [
        {
          seq: '1',
          codigo: '1091',
          produtoServico: 'FORMATACAO DESKTOP',
          unidade: 'UN',
          valorUnitario: 120,
          quantidade: 1,
          valorTotal: 120,
        },
      ],
      cobrancas: [],
    };

    const fetchMock = vi.fn().mockResolvedValueOnce(makeSseResponse({ order: updatedOrder }));
    const mcpClient = new InovarFiscalMcpClient({
      mcpUrl: 'https://inovarfiscal.hneemias.cloud/mcp',
      apiKey: 'test-key',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const client = new ErpClient({
      mode: 'live',
      mockStore: store,
      mcpClient,
    });

    const res = await client.adicionarServicoOS('9982', 'SRV-1091', 1, 120);
    expect(res.success).toBe(true);
    expect(res.data.item_adicionado.codigo).toBe('1091');
    expect(res.data.totais.valor_total).toBe(120);

    const reqInit = fetchMock.mock.calls[0]![1] as RequestInit;
    const sentBody = JSON.parse(String(reqInit.body));
    expect(sentBody.method).toBe('tools/call');
    expect(sentBody.params.name).toBe('edit_service_order');
    expect(sentBody.params.arguments).toEqual({
      numero: '9982',
      adicionarItens: [{ codigo: '1091', quantidade: 1, valorUnitario: 120 }],
    });
  });

  it('bloqueia alteração de preço unitário em produto no modo live conforme regra do InovarFiscal', async () => {
    const store = new ErpSqliteStore(':memory:');
    store.reset();
    store.ingestRawOrders([
      {
        numero: '9983',
        data: '03/12/2026',
        cliente: 'Cliente Produto',
        totalOS: 60,
        situacao: 'Em aberto',
        itens: [
          {
            seq: '1',
            codigo: '544-PT',
            produtoServico: 'Refil de Tinta Epson 544 Preto Original',
            unidade: 'UN',
            valorUnitario: 60,
            quantidade: 1,
            valorTotal: 60,
          },
        ],
        cobrancas: [],
      },
    ]);

    const mcpClient = new InovarFiscalMcpClient({
      mcpUrl: 'https://inovarfiscal.hneemias.cloud/mcp',
      apiKey: 'test-key',
      fetchImpl: vi.fn() as unknown as typeof fetch,
    });

    const client = new ErpClient({
      mode: 'live',
      mockStore: store,
      mcpClient,
    });

    await expect(
      client.editarItemOS('9983', '544-PT', { novoValorUnitario: 45 }),
    ).rejects.toThrow(/não é permitido alterar o valor unitário de produtos/i);
  });
});
