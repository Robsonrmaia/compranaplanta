import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eliminarDadosDaVenda } from '../lib/server/eliminacao.js';

const V = '44444444-4444-4444-4444-444444444444';

/** Imita o banco e o Storage: o pedido conclui uma única vez e guarda o resultado. */
function fakeSupabase(opcoes: { erroRemover?: boolean; preparoErro?: any; concluirErro?: any; sobra?: boolean } = {}) {
  const passos: string[] = [];
  let falharRemover = opcoes.erroRemover === true;
  let arquivos = [`${V}/a.pdf`, `${V}/orfao.pdf`];
  let concluida: number | null = null;
  return {
    passos,
    rpc(nome: string, args: any) {
      passos.push(nome);
      if (nome === 'compra_preparar_eliminacao') {
        if (opcoes.preparoErro) return Promise.resolve({ data: null, error: opcoes.preparoErro });
        if (concluida !== null) return Promise.resolve({ data: [{ eliminacao_id: 'e1', caminhos: [], status: 'concluida', documentos_removidos: concluida }], error: null });
        return Promise.resolve({ data: [{ eliminacao_id: 'e1', caminhos: [`${V}/a.pdf`, 'outra-venda/x.pdf'], status: 'aguardando_arquivos', documentos_removidos: null }], error: null });
      }
      if (nome === 'compra_concluir_eliminacao') {
        assert.equal(args.p_eliminacao_id, 'e1');
        if (opcoes.concluirErro) return Promise.resolve({ data: null, error: opcoes.concluirErro });
        if (concluida !== null) return Promise.resolve({ data: [{ documentos_removidos: concluida, ja_concluida: true }], error: null });
        if (arquivos.length || opcoes.sobra) return Promise.resolve({ data: null, error: { code: 'CN006' } });
        concluida = 1;
        return Promise.resolve({ data: [{ documentos_removidos: 1, ja_concluida: false }], error: null });
      }
      throw new Error(nome);
    },
    storage: {
      from: () => ({
        list: async (pasta: string) => { passos.push(`list:${pasta}`); return { data: arquivos.map((a) => ({ name: a.split('/')[1] })), error: null }; },
        remove: async (lista: string[]) => {
          passos.push(`remove:${[...lista].sort().join(',')}`);
          if (falharRemover) {
            // Simula queda no meio: o primeiro arquivo sai, o resto fica.
            falharRemover = false;
            arquivos = arquivos.slice(1);
            return { data: null, error: { message: 'falhou' } };
          }
          arquivos = arquivos.filter((a) => !lista.includes(a));
          return { data: lista.map((name) => ({ name })), error: null };
        },
      }),
    },
  };
}

test('eliminação: prepara, apaga arquivos registrados e órfãos da venda, depois conclui', async () => {
  const s = fakeSupabase();
  const r = await eliminarDadosDaVenda(s, V, 'pedido_do_titular', 'admin', { autorizadaPor: 'Robson', fundamento: 'Fundamento registrado' });
  assert.deepEqual(r, { eliminacaoId: 'e1', arquivosApagados: 2, documentosRemovidos: 1, jaConcluida: false });
  assert.deepEqual(s.passos, ['compra_preparar_eliminacao', `list:${V}`, `remove:${V}/a.pdf,${V}/orfao.pdf`, 'compra_concluir_eliminacao']);
});

test('resposta perdida depois de concluir: repetir devolve o resultado anterior sem apagar nada', async () => {
  const s = fakeSupabase();
  await eliminarDadosDaVenda(s, V, 'prazo_de_retencao', 'admin');
  s.passos.length = 0;
  const r = await eliminarDadosDaVenda(s, V, 'prazo_de_retencao', 'admin');
  assert.deepEqual(r, { eliminacaoId: 'e1', arquivosApagados: 0, documentosRemovidos: 1, jaConcluida: true });
  assert.deepEqual(s.passos, ['compra_preparar_eliminacao']);
});

test('pedido parcialmente executado: a nova tentativa apaga o que sobrou e conclui', async () => {
  const s = fakeSupabase({ erroRemover: true });
  await assert.rejects(eliminarDadosDaVenda(s, V, 'prazo_de_retencao', 'admin'), (e: any) => e.codigo === 'falha');
  assert.equal(s.passos.includes('compra_concluir_eliminacao'), false);
  s.passos.length = 0;
  const r = await eliminarDadosDaVenda(s, V, 'prazo_de_retencao', 'admin');
  assert.deepEqual(r, { eliminacaoId: 'e1', arquivosApagados: 2, documentosRemovidos: 1, jaConcluida: false });
  assert.deepEqual(s.passos, ['compra_preparar_eliminacao', `list:${V}`, `remove:${V}/a.pdf,${V}/orfao.pdf`, 'compra_concluir_eliminacao']);
});

test('códigos de erro distintos para cada recusa do banco', async () => {
  const casos: [string, string][] = [
    ['CN003', 'retencao_nao_cumprida'], ['CN004', 'bloqueio_legal'], ['CN005', 'venda_incompativel'],
    ['P0002', 'pedido_inexistente'], ['22023', 'invalido'], ['XX000', 'falha'],
  ];
  for (const [code, codigo] of casos) {
    await assert.rejects(eliminarDadosDaVenda(fakeSupabase({ preparoErro: { code } }), V, 'prazo_de_retencao', 'admin'), (e: any) => e.codigo === codigo);
  }
  await assert.rejects(eliminarDadosDaVenda(fakeSupabase({ sobra: true }), V, 'prazo_de_retencao', 'admin'), (e: any) => e.codigo === 'arquivos_restantes');
  await assert.rejects(eliminarDadosDaVenda(fakeSupabase({ concluirErro: { code: 'CN004' } }), V, 'prazo_de_retencao', 'admin'), (e: any) => e.codigo === 'bloqueio_legal');
});

test('id ou motivo inválido: recusa sem tocar no banco', async () => {
  const s = fakeSupabase();
  await assert.rejects(eliminarDadosDaVenda(s, 'x', 'prazo_de_retencao', 'admin'), (e: any) => e.codigo === 'invalido');
  await assert.rejects(eliminarDadosDaVenda(s, V, 'qualquer' as any, 'admin'), (e: any) => e.codigo === 'invalido');
  assert.equal(s.passos.length, 0);
});
