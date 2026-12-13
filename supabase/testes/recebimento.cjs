// Banco efêmero, local e exclusivo. Executar em um cluster de testes com as três roles do stub.
const { Client } = require('pg');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const sql = p => require('node:fs').readFileSync(__dirname + '/' + p + '.sql','utf8');
const db = 'teste_compra_' + randomUUID().replaceAll('-','');
const client = database => new Client({host:'127.0.0.1',port:56587,database,ssl:false});
const admin = client('postgres'), a = client(db), b = client(db);
async function unico(conn, cmd, args) {
  const r = await conn.query(cmd,args);
  return Object.values(r.rows[0])[0];
}
async function testar() {
  await a.connect();
  await b.connect();
  await a.query(sql('stub'));
  await a.query('alter table storage.objects add column metadata jsonb');
  await a.query(sql('../migrations/20261212190000_compra_vendas_convites'));
  await a.query(sql('../propostas/recebimento'));
  for (const role of ['anon','authenticated']) {
    assert.equal(await unico(a, "select bool_or(has_function_privilege($1,oid,'execute')) from pg_proc where proname in ('compra_reservar_envio','compra_resolver_envio')",[role]),false);
  }
  await a.query('set role service_role');
  await b.query("set role service_role; set lock_timeout='250ms'");
  const item = {tipo:'rg',pessoa:'comprador',mime:'image/png',tamanho:128};
  const ficha = {titular:{nome:'Teste Local'}};
  for (const caso of ['reserva','cancelado','recebido','encerramento']) {
    const hash = require('node:crypto').createHash('sha256').update(caso).digest('hex');
    const chave = randomUUID();
    const v = await unico(a,"insert into compra_vendas(chave_idempotencia,empreendimento_nome,cliente_nome) values(gen_random_uuid(),'Teste','Teste Local') returning id");
    await a.query("insert into compra_convites(venda_id,token_hash,expira_em) values($1,$2,now()+interval '1 day')",[v,hash]);
    const reserva = (conn, itens=[item]) => unico(conn,'select compra_reservar_envio($1,$2,$3)',[hash,chave,JSON.stringify(itens)]);
    const resolver = (acao, dados=ficha) => unico(b,'select compra_resolver_envio($1,$2,$3,$4,$5)',[v,chave,acao,hash,dados]);
    const encerrar = conn => conn.query("update compra_vendas set status='cancelada' where id=$1",[v]);
    if (caso==='encerramento') {
      await a.query('begin');
      await encerrar(a);
      await assert.rejects(reserva(b),{code:'55P03'});
      await a.query('commit');
      const pedido = await unico(a,"select eliminacao_id from compra_preparar_eliminacao($1,'excecao_autorizada','teste','teste','simulacao local')",[v]);
      assert.equal(await reserva(b),null);
      await a.query('select * from compra_concluir_eliminacao($1)',[pedido]);
      assert.equal(await reserva(b),null);
      continue;
    }
    await assert.rejects(reserva(b,Array(7).fill(item)),{code:'22023'});
    await a.query('begin');
    const r = await reserva(a);
    assert.equal(r.venda,v);
    await assert.rejects(encerrar(b),{code:'55P03'});
    await a.query('commit');
    await assert.rejects(encerrar(b),{code:'23514'});
    await assert.rejects(b.query("select * from compra_preparar_eliminacao($1,'excecao_autorizada','teste','teste','simulacao local')",[v]),{code:'CN005'});
    assert.equal(await reserva(b),null);
    assert.equal(await resolver('confirmar'),'incompleto');
    const caminho = r.itens[0].caminho;
    await a.query("insert into storage.objects(bucket_id,name,metadata) values('compra-documentos',$1,$2)",[caminho,{size:128,mimetype:'image/png'}]);
    if (caso==='reserva') {
      await a.query('reset role');
      await assert.rejects(a.query(sql('../propostas/desfazer_recebimento')), /envios pendentes/);
      await a.query('rollback');
      const avisos=[];
      a.on('notice',n=>avisos.push(n.message));
      await a.query(sql('../reversao/20261212190000_B0_conferencia_previa'));
      assert.ok(avisos.some(msg=>msg.includes('PARE')));
      assert.ok(!avisos.some(msg=>msg.includes('CODIGO DE CONFERENCIA')));
      for (const versao of ['A_antes_de_dados_reais','B_apos_uso']) {
        await assert.rejects(a.query(sql('../reversao/20261212190000_'+versao)), /Desfaca a proposta/);
        await a.query('rollback');
      }
      await a.query('set role service_role');
    }
    if (caso==='recebido') {
      assert.equal(await resolver('confirmar'),'recebido');
      assert.equal(await resolver('cancelar'),'recebido');
      assert.equal(await resolver('confirmar',{titular:{nome:'Alterado'}}),'recebido');
      assert.equal(await unico(a,"select dados->'ficha'->'titular'->>'nome' from compra_vendas where id=$1",[v]),'Teste Local');
      assert.equal(await unico(a,'select count(*)::int from compra_documentos where venda_id=$1',[v]),1);
      continue;
    }
    if (caso==='cancelado') {
      await a.query('select compra_cancelar_convites($1)',[v]);
      assert.equal(await resolver('confirmar'),'indisponivel');
    }
    assert.equal(await resolver('cancelar'),'limpar');
    assert.equal(await resolver('confirmar'),'indisponivel');
    assert.equal(await resolver('liberar'),'pendente');
    await a.query('delete from storage.objects where name=$1',[caminho]);
    assert.equal(await resolver('liberar'),'liberado');
    await encerrar(b);
  }
  await a.query('reset role');
  await a.query(sql('../propostas/desfazer_recebimento'));
  assert.equal(await unico(a,"select count(*)::int from compra_vendas where status='enviada' and dados ? 'ficha'"),1);
  console.log('OK concorrência, exclusão, revogação, reenvio, compensação, permissões e reversão');
}
(async()=>{
  await admin.connect();
  try {
    await admin.query('create database '+db);
    try { await testar(); }
    finally {
      await Promise.all([a.end(),b.end()]);
      await admin.query('drop database '+db);
    }
  } finally { await admin.end(); }
})().catch(e=>{console.error(e.message,e.code,e.where);process.exitCode=1});
