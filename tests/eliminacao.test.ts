import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eliminarDadosDaVenda } from '../lib/server/eliminacao.js';

const V = '44444444-4444-4444-4444-444444444444';

function fakeSupabase(opcoes: { sobra?: boolean; erroRemover?: boolean; preparoErro?: any } = {}) {
  const passos: string[] = [];
  let arquivos = [`${V}/a.pdf`, `${V}/orfao.pdf`];
  return {
    passos,
    rpc(nome: string, args: any) {
      passos.push(nome);
      if (nome === 'compra_preparar_eliminacao') {
        if (opcoes.preparoErro) return Promise.resolve({ data: null, error: opcoes.preparoErro });
        return Promise.resolve({ data: [{ eliminacao_id: 'e1', caminhos: [`${V}/a.pdf`, 'outra-venda/x.pdf'] }], error: null });
      }
      if (nome === 'compra_concluir_eliminacao') {
        assert.equal(args.p_eliminacao_id, 'e1');
        return Promise.resolve(arquivos.length || opcoes.sobra ? { data: null, error: { code: '55000' } } : { data: 1, error: null });
      }
      throw new Error(nome);
    },
    storage: {
      from: () => ({
        list: async (pasta: string) => { passos.push(`list:${pasta}`); return { data: [{ name: 'a.pdf' }, { name: 'orfao.pdf' }], error: null }; },
        remove: async (lista: string[]) => {
          passos.push(`remove:${lista.sort().join(',')}`);
          if (opcoes.erroRemover) return { data: null, error: { message: 'falhou' } };
          arquivos = arquivos.filter((a) => !lista.includes(a));
          return { data: lista.map((name) => ({ name })), error: null };
        },
      }),
    },
  };
}

test('eliminação: prepara, apaga arquivos registrados e órfãos da venda, depois conclui', async () => {
  const s = fakeSupabase();
  const r = await eliminarDadosDaVenda(s, V, 'Pedido do titular', 'admin');
  assert.deepEqual(r, { eliminacaoId: 'e1', arquivosApagados: 2, documentosRemovidos: 1 });
  assert.deepEqual(s.passos, ['compra_preparar_eliminacao', `list:${V}`, `remove:${V}/a.pdf,${V}/orfao.pdf`, 'compra_concluir_eliminacao']);
});

test('falha ao apagar arquivos: não conclui (nada é anonimizado nem perde registro)', async () => {
  const s = fakeSupabase({ erroRemover: true });
  await assert.rejects(eliminarDadosDaVenda(s, V, 'Pedido do titular', 'admin'), (e: any) => e.codigo === 'falha');
  assert.equal(s.passos.includes('compra_concluir_eliminacao'), false);
});

test('banco acusa arquivo restante: recusa com código próprio', async () => {
  const s = fakeSupabase({ sobra: true });
  await assert.rejects(eliminarDadosDaVenda(s, V, 'Pedido do titular', 'admin'), (e: any) => e.codigo === 'arquivos_restantes');
});

test('venda aberta e id inválido são recusados', async () => {
  await assert.rejects(eliminarDadosDaVenda(fakeSupabase({ preparoErro: { code: '55000' } }), V, 'Pedido', 'admin'), (e: any) => e.codigo === 'venda_aberta');
  await assert.rejects(eliminarDadosDaVenda(fakeSupabase(), 'x', 'Pedido', 'admin'), (e: any) => e.codigo === 'invalido');
});
