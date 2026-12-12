\set ON_ERROR_STOP 1
set client_min_messages = notice;
\set L1 '''11111111-1111-1111-1111-111111111111'''
\set L2 '''22222222-2222-2222-2222-222222222222'''
\set U1 '''aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'''
\set U2 '''bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'''
set role service_role;

-- ===== Idempotência (item 2) =====
create temp table r (k text primary key, venda uuid, expira timestamptz, reuso boolean);
insert into r select 'i1', * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000001', :L1, :U1, 'Ana Souza', '5573999990001', teste.h('t1'), 7);
select teste.ok((select not reuso and expira is not null from r where k='i1'), 'I1 venda nova com convite');
select teste.ok((select empreendimento_nome = 'Residencial Mar Azul' and unidade_rotulo = '101 · 2 quartos' from compra_vendas where chave_idempotencia='00000000-0000-0000-0000-000000000001'), 'I1 nome e unidade calculados no SQL');
insert into r select 'i2', * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000001', :L1, :U1, 'Ana Souza', '5573999990001', teste.h('t1-repete'), 7);
select teste.ok((select r2.venda = r1.venda and r2.reuso and r2.expira = r1.expira from r r1, r r2 where r1.k='i1' and r2.k='i2'), 'I2 repeticao devolve a mesma venda e a validade do convite atual');
select teste.ok((select count(*) = 1 and bool_and(revogado_em is null and token_hash = teste.h('t1')) from compra_convites where venda_id = (select venda from r where k='i1')), 'I2 repeticao nao cria nem revoga convite (link entregue continua valendo)');
select teste.ok(not exists (select 1 from compra_convites where token_hash = teste.h('t1-repete')), 'I2 hash da repeticao nao foi gravado');
select teste.ok((select count(*) from compra_abrir_convite(teste.h('t1'))) = 1, 'I2 link original ainda abre');
-- repetição depois de cancelar: continua cancelado
select compra_cancelar_convites((select venda from r where k='i1'));
insert into r select 'i3', * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000001', :L1, :U1, 'Ana Souza', '5573999990001', teste.h('t1-depois-cancelar'), 7);
select teste.ok((select reuso and expira is null from r where k='i3'), 'I3 repeticao apos cancelamento devolve a venda sem convite');
select teste.ok(not exists (select 1 from compra_convites where venda_id=(select venda from r where k='i1') and revogado_em is null), 'I3 convite cancelado nao foi reativado');
-- recuperação explícita pelo administrador
select teste.ok((select count(*) from compra_criar_convite((select venda from r where k='i1'), teste.h('t1-novo'), 7)) = 1, 'I4 admin gera novo link explicitamente');
insert into r select 'i4', * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000001', :L1, :U1, 'Ana Souza', '5573999990001', teste.h('t1-atrasada'), 7);
select teste.ok((select reuso from r where k='i4') and (select count(*) from compra_abrir_convite(teste.h('t1-novo'))) = 1, 'I4 repeticao atrasada nao derruba o link novo');
select teste.espera_erro($$select * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', null, 'Ana Souza', '5573999990001', teste.h('x'), 7)$$, 'CN002', 'I5 mesma chave com outros dados');
select teste.espera_erro($$select * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Ana Souza', null, teste.h('x9'), 7)$$, 'CN001', 'I6 unidade de outro empreendimento');
select teste.ok(not exists (select 1 from compra_vendas where chave_idempotencia='00000000-0000-0000-0000-000000000009'), 'I6 sem venda orfa');
select teste.espera_erro($$select * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000008', '33333333-3333-3333-3333-333333333333', null, 'Ana Souza', null, teste.h('x8'), 7)$$, 'P0002', 'I7 empreendimento inexistente');
select teste.espera_erro($$select * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', null, 'A', null, teste.h('x7'), 7)$$, '22023', 'I8 parametros invalidos');
select teste.espera_erro($$select * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', null, 'Bia Lima', null, teste.h('t1-novo'), 7)$$, '23505', 'I9 hash duplicado');
select teste.ok(not exists (select 1 from compra_vendas where chave_idempotencia='00000000-0000-0000-0000-000000000006'), 'I9 falha no convite nao deixa venda orfa');
insert into r select 'i10', * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000005', :L2, null, 'Caio Reis', null, teste.h('t5'), 3);
select teste.ok((select empreendimento_nome='outro' from compra_vendas where id=(select venda from r where k='i10')), 'I10 nome nao textual cai no slug');

-- ===== Abrir convite (item 3, regressão) =====
select teste.ok((select acessos = 1 from compra_convites where token_hash = teste.h('t1-novo')), 'A1 abrir conta acesso uma vez');
select teste.ok((select count(*) from compra_abrir_convite(teste.h('t1'))) = 0, 'A2 convite revogado nao abre');
select teste.ok((select count(*) from compra_abrir_convite('xyz')) = 0, 'A3 hash malformado vazio');
reset role;
update compra_convites set expira_em = now() - interval '1 second', criado_em = now() - interval '1 day' where token_hash = teste.h('t5');
set role service_role;
select teste.ok((select count(*) from compra_abrir_convite(teste.h('t5'))) = 0 and (select acessos = 0 from compra_convites where token_hash = teste.h('t5')), 'A4 convite expirado nao abre nem conta');

-- ===== Encerramento e barreiras =====
insert into r select 'e1', * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000010', :L1, null, 'Duda Melo', null, teste.h('t10'), 7);
update compra_vendas set status = 'concluida' where id = (select venda from r where k='e1');
select teste.ok(not exists (select 1 from compra_convites where venda_id=(select venda from r where k='e1') and revogado_em is null), 'F1 venda concluida revoga convites');
select teste.espera_erro(format('select * from compra_criar_convite(%L, teste.h(''z''), 7)', (select venda from r where k='e1')), '55000', 'F2 sem novo link para venda encerrada');
select teste.espera_erro(format('insert into compra_convites (venda_id, token_hash, expira_em) values (%L, teste.h(''zz''), now() + interval ''1 day'')', (select venda from r where k='e1')), '55000', 'F3 gatilho barra convite direto em venda encerrada');
insert into r select 'e1b', * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000010', :L1, null, 'Duda Melo', null, teste.h('t10b'), 7);
select teste.ok((select reuso and expira is null from r where k='e1b'), 'F4 repeticao apos encerrar devolve a venda sem convite');

-- ===== Eliminação (itens 4 a 7) =====
\set V '(select venda from r where k=''e1'')'
select teste.espera_erro(format('select * from compra_preparar_eliminacao(%L, ''pedido_do_titular'', ''admin'')', (select venda from r where k='i1')), 'CN005', 'L1 venda aberta recusada');
select teste.espera_erro(format('select * from compra_preparar_eliminacao(%L, ''pedido_do_titular'', ''admin'')', :V), 'CN003', 'L2 sem prazo aprovado recusa');
select teste.espera_erro(format('select * from compra_preparar_eliminacao(%L, ''motivo livre'', ''admin'')', :V), '22023', 'L3 motivo fora das categorias');
select teste.espera_erro(format('select * from compra_preparar_eliminacao(%L, ''excecao_autorizada'', ''admin'')', :V), '22023', 'L4 excecao sem fundamento');
select teste.espera_erro(format('select * from compra_preparar_eliminacao(%L, ''pedido_do_titular'', ''admin'', ''Robson'', null)', :V), '22023', 'L5 excecao sem fundamento (metade)');
-- bloqueio legal impede começar
insert into compra_bloqueios_legais (venda_id, categoria, referencia, registrado_por) values (:V, 'disputa_contratual', 'caso interno 1', 'admin');
select teste.espera_erro(format('select * from compra_preparar_eliminacao(%L, ''excecao_autorizada'', ''admin'', ''Robson'', ''Pedido do titular com exceção aprovada'')', :V), 'CN004', 'L6 bloqueio legal impede preparar');
update compra_bloqueios_legais set liberado_em = now(), liberado_por = 'admin' where venda_id = :V;
-- documento e arquivo antes de começar
insert into compra_documentos (venda_id, pessoa, tipo, caminho, mime, tamanho) select :V, 'comprador', 'rg', (select venda from r where k='e1')::text || '/rg.pdf', 'application/pdf', 100;
reset role;
insert into storage.objects (bucket_id, name) values ('compra-documentos', (select venda from r where k='e1')::text || '/rg.pdf'), ('compra-documentos', (select venda from r where k='e1')::text || '/orfao.pdf');
set role service_role;
create temp table p (k text primary key, id uuid, caminhos text[], status text, docs integer);
insert into p select 'p1', * from compra_preparar_eliminacao(:V, 'excecao_autorizada', 'admin', 'Robson', 'Pedido do titular com exceção aprovada');
select teste.ok((select status = 'aguardando_arquivos' and caminhos = array[(select venda from r where k='e1')::text || '/rg.pdf'] from p where k='p1'), 'L7 preparar com excecao registra pedido e devolve caminhos');
select teste.ok((select eliminacao_iniciada_em is not null from compra_vendas where id=:V), 'L8 venda marcada com eliminacao em andamento');
insert into p select 'p2', * from compra_preparar_eliminacao(:V, 'pedido_do_titular', 'admin');
select teste.ok((select a.id = b.id from p a, p b where a.k='p1' and b.k='p2'), 'L9 repetir preparar reaproveita o pedido (excecao guardada)');
-- barreiras com eliminação pendente
select teste.espera_erro(format('update compra_vendas set status = ''em_analise'' where id = %L', :V), '55000', 'L10 nao reabre venda em eliminacao');
select teste.espera_erro(format('insert into compra_documentos (venda_id, pessoa, tipo, caminho, mime, tamanho) values (%L, ''comprador'', ''cpf'', %L, ''application/pdf'', 10)', :V, (select venda from r where k='e1')::text || '/novo.pdf'), '55000', 'L11 nao inclui documento durante eliminacao');
select teste.espera_erro(format('select * from compra_criar_convite(%L, teste.h(''w''), 7)', :V), '55000', 'L12 nao emite convite durante eliminacao');
-- bloqueio criado depois de preparar
insert into compra_bloqueios_legais (venda_id, categoria, registrado_por) values (:V, 'obrigacao_de_conservacao', 'admin');
select teste.espera_erro(format('select * from compra_concluir_eliminacao(%L)', (select id from p where k='p1')), 'CN004', 'L13 bloqueio legal revalidado ao concluir');
update compra_bloqueios_legais set liberado_em = now(), liberado_por = 'admin' where venda_id = :V and liberado_em is null;
select teste.espera_erro(format('select * from compra_concluir_eliminacao(%L)', (select id from p where k='p1')), 'CN006', 'L14 arquivos no Storage impedem concluir');
reset role;
delete from storage.objects where name like (select venda from r where k='e1')::text || '/%';
set role service_role;
create temp table c (k text primary key, docs integer, ja boolean);
insert into c select 'c1', * from compra_concluir_eliminacao((select id from p where k='p1'));
select teste.ok((select docs = 1 and not ja from c where k='c1'), 'L15 conclui e conta documentos removidos');
select teste.ok((select cliente_nome = 'Titular removido' and cliente_whatsapp is null and dados = '{}' and dados_removidos_em is not null from compra_vendas where id=:V), 'L16 dados pessoais removidos');
select teste.ok((select caminhos = '{}' and status = 'concluida' from compra_eliminacoes where id=(select id from p where k='p1')), 'L17 caminhos limpos no registro');
select teste.ok(not exists (select 1 from compra_documentos where venda_id=:V), 'L18 registros de documentos apagados');
insert into c select 'c2', * from compra_concluir_eliminacao((select id from p where k='p1'));
select teste.ok((select docs = 1 and ja from c where k='c2'), 'L19 concluir de novo devolve o resultado anterior');
insert into p select 'p3', * from compra_preparar_eliminacao(:V, 'pedido_do_titular', 'admin');
select teste.ok((select id = (select id from p where k='p1') and status = 'concluida' and docs = 1 from p where k='p3'), 'L20 preparar apos concluir devolve o pedido concluido');
select teste.espera_erro(format('update compra_vendas set cliente_nome = ''Ana'' where id = %L', :V), '55000', 'L21 nao reintroduz dado pessoal');
select teste.espera_erro($$select * from compra_concluir_eliminacao('99999999-9999-9999-9999-999999999999')$$, 'P0002', 'L22 pedido inexistente');

-- prazo aprovado e cumprido, sem exceção; aprovação retirada no meio
insert into r select 'e2', * from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000020', :L1, null, 'Eva Dias', null, teste.h('t20'), 7);
update compra_vendas set status = 'cancelada' where id = (select venda from r where k='e2');
update compra_retencao set dias_apos_cancelamento = 30, aprovado_por = 'Robson', aprovado_em = now(), fundamento = 'teste';
select teste.espera_erro(format('select * from compra_preparar_eliminacao(%L, ''prazo_de_retencao'', ''admin'')', (select venda from r where k='e2')), 'CN003', 'L23 prazo aprovado ainda nao cumprido');
select teste.ok(not exists (select 1 from compra_vendas_elegiveis_eliminacao()), 'L24 nada elegivel antes do prazo');
reset role;
update compra_vendas set encerrada_em = now() - interval '31 days' where id = (select venda from r where k='e2');
set role service_role;
select teste.ok((select count(*) = 1 from compra_vendas_elegiveis_eliminacao()), 'L25 venda elegivel apos o prazo');
insert into p select 'p4', * from compra_preparar_eliminacao((select venda from r where k='e2'), 'prazo_de_retencao', 'admin');
update compra_retencao set aprovado_por = null, aprovado_em = null;
select teste.espera_erro(format('select * from compra_concluir_eliminacao(%L)', (select id from p where k='p4')), 'CN003', 'L26 aprovacao retirada e revalidada ao concluir');
update compra_retencao set aprovado_por = 'Robson', aprovado_em = now();
select teste.ok((select not ja from compra_concluir_eliminacao((select id from p where k='p4')) x(docs, ja)), 'L27 conclui sem excecao com prazo cumprido');
update compra_retencao set dias_apos_cancelamento = null, aprovado_por = null, aprovado_em = null, fundamento = null;
reset role;
