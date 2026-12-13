import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { receber, validarFicha, type Anexo } from '../lib/server/recebimento.js';
import { fichaVazia } from '../src/convite/tipos.js';

process.env.COMPRA_CONVITE_SECRET = 'segredo-ficticio-exclusivo-dos-testes'.repeat(2);
function entrada() {
  const ficha = fichaVazia();
  ficha.estadoCivil = 'solteiro';
  ficha.titular.nome = 'Pessoa Teste';
  ficha.titular.cpf = '529.982.247-25';
  const arquivo = new Blob(['%PDF-1.7\n' + '0'.repeat(60)], { type:'application/pdf' });
  const anexos: Anexo[] = [{pessoa:'comprador',tipo:'rg',arquivo},{pessoa:'comprador',tipo:'comprovante_residencia',arquivo}];
  return { token:'a'.repeat(43), codigo:'12345678', confirmado:true, ficha, anexos };
}
function banco(falha = '') {
  const eventos: string[] = [];
  const venda = randomUUID();
  const itens = [1,2].map(() => ({ caminho: venda + '/' + randomUUID() + '.pdf' }));
  const db = {
    rpc(nome:string, args:any) {
      if (nome === 'compra_reservar_envio') {
        eventos.push('reserva');
        assert.ok(!JSON.stringify(args).includes('Pessoa Teste'));
        return {data: falha === 'inativo' ? null : {venda,itens}};
      }
      const acao = args.p_acao;
      eventos.push(acao);
      if (acao === 'confirmar') {
        if (falha === 'resposta') throw Error();
        return {data: falha ? 'indisponivel' : 'recebido'};
      }
      if (acao === 'cancelar') return {data: falha === 'resposta' ? 'recebido' : 'limpar'};
      return {data:'liberado'};
    },
    storage:{from(bucket:string) {
      assert.equal(bucket,'compra-documentos');
      return {
        upload(path:string, bytes:ArrayBuffer, op:any) {
          assert.equal(op.upsert,false);
          assert.ok(bytes.byteLength);
          eventos.push('upload');
          return falha === 'storage' ? {error:true} : {data:{path}};
        },
        remove(paths:string[]) {
          assert.deepEqual(paths,itens.map(i=>i.caminho));
          eventos.push('remover');
          return {error:falha === 'limpeza'};
        },
      };
    }},
  };
  return {db:db as any,eventos};
}
const limpo = async () => 'limpo' as const;

test('só recebe após inspeção de todos os arquivos', async () => {
  const {db,eventos} = banco();
  assert.equal(await receber(db,entrada(),async()=>{eventos.push('inspecao');return 'limpo';}),'recebido');
  assert.deepEqual(eventos,['reserva','inspecao','inspecao','upload','upload','confirmar']);
});
test('recusa ou indisponibilidade do inspetor impede armazenamento', async () => {
  for (const laudo of ['recusado','indisponivel'] as const) {
    const {db,eventos} = banco();
    assert.equal(await receber(db,entrada(),async()=>laudo),laudo);
    assert.deepEqual(eventos,['reserva','cancelar','liberar']);
  }
});
test('recusa na confirmação remove apenas o lote reservado',async()=>{
  const {db,eventos} = banco('revogado');
  assert.equal(await receber(db,entrada(),limpo),'indisponivel');
  assert.deepEqual(eventos.slice(-3),['cancelar','remover','liberar']);
});
test('confirmação perdida depois do commit preserva os documentos',async()=>{
  const {db,eventos} = banco('resposta');
  assert.equal(await receber(db,entrada(),limpo),'recebido');
  assert.deepEqual(eventos.slice(-2),['confirmar','cancelar']);
  assert.ok(!eventos.includes('remover'));
});
test('gravação incerta ou remoção incompleta mantém a reserva',async()=>{
  for (const motivo of ['storage','limpeza']) {
    const {db,eventos} = banco(motivo);
    assert.equal(await receber(db,entrada(),limpo),'pendente');
    assert.ok(!eventos.includes('liberar'));
  }
});
test('convite inativo impede gravação', async()=>{
  const {db,eventos} = banco('inativo');
  assert.equal(await receber(db,entrada(),limpo),'indisponivel');
  assert.deepEqual(eventos,['reserva']);
});
test('recusa lote incompleto, CPF inválido, campos extras e ausência de confirmação',async()=>{
  const {db,eventos} = banco();
  const e=entrada();
  for (const ruim of [{...e,anexos:e.anexos.slice(1)},{...e,confirmado:false},{...e,ficha:{...e.ficha,extra:true}}])
    assert.equal(await receber(db,ruim,limpo),'invalido');
  e.ficha.titular.cpf='11111111111';
  assert.equal(await receber(db,e,limpo),'invalido');
  assert.deepEqual(eventos,[]);
});
test('remove dados residuais do cônjuge ao mudar estado civil',()=>{
  const {ficha}=entrada();
  ficha.conjuge.nome='Outra Pessoa';
  ficha.regimeBens='Comunhão';
  assert.deepEqual(validarFicha(ficha),entrada().ficha);
});
test('sem configuração do inspetor o fluxo padrão não grava arquivos',async()=>{
  delete process.env.COMPRA_INSPECAO_ORIGIN;
  delete process.env.COMPRA_INSPECAO_SECRET;
  const {db,eventos}=banco();
  assert.equal(await receber(db,entrada()),'indisponivel');
  assert.deepEqual(eventos,['reserva','cancelar','liberar']);
});
