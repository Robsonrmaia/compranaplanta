#!/bin/bash
T="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$(cd "$T/../.." && pwd)"  # conexão: PGHOST/PGPORT/PGUSER (superusuário de um Postgres de teste)
R=$RAIZ/supabase/reversao
M=$RAIZ/supabase/migrations/20261212190000_compra_vendas_convites.sql
P() { psql -U "${PGUSER:-postgres}" -v ON_ERROR_STOP=1 -qAtX -d "$@" 2>&1; }
existe() { P $1 -c "select count(*) from pg_class where relname like 'compra\_%' and relkind='r'"; }
falhas=0
ok() { if [ "$2" = "$3" ]; then echo "OK $1"; else falhas=1; echo "FALHA $1: esperado [$3], veio [$4$2]"; fi; }
B() { # $1 banco, $2 confirmação, $3 contagem, $4 código da conferência prévia
  sed -e "s/^-- set local compra.confirmo_reversao_apos_uso = .*/set local compra.confirmo_reversao_apos_uso = '$2';/" \
      -e "s/^-- set local compra.vendas_esperadas = 'N';/set local compra.vendas_esperadas = '$3';/" \
      -e "s/^-- set local compra.codigo_conferencia = 'C';/set local compra.codigo_conferencia = '$4';/" $R/20261212190000_B_apos_uso.sql > "${TMPDIR:-/tmp}/cnp_b_tmp.sql"
  P $1 -f "${TMPDIR:-/tmp}/cnp_b_tmp.sql"; }
B0() { P $1 -f $R/20261212190000_B0_conferencia_previa.sql; }
codigo() { B0 $1 | sed -n 's/.*CODIGO DE CONFERENCIA: //p'; }
estado() { P $1 -c "select md5(concat((select string_agg(t::text, ',' order by t::text) from compra_vendas t), (select string_agg(t::text, ',' order by t::text) from compra_convites t), (select string_agg(t::text, ',' order by t::text) from compra_documentos t), (select string_agg(t::text, ',' order by t::text) from compra_eliminacoes t), (select string_agg(t::text, ',' order by t::text) from compra_bloqueios_legais t), (select string_agg(t::text, ',' order by t::text) from compra_retencao t), (select count(*) from storage.objects)))"; }

"$T/novo_db.sh" rv1 >/dev/null 2>&1
P rv1 -f $R/20261212190000_A_antes_de_dados_reais.sql >/dev/null
ok "R1 A em banco sem dados remove tudo" "$(existe rv1)/$(P rv1 -c "select count(*) from pg_proc where proname like 'compra\_%'")" "0/0"
P rv1 -f $M >/dev/null; ok "R1 migracao reaplica depois de A" "$(existe rv1)" 6
ok "R11 B0 em banco sem dados: LIBERADO com codigo" "$(B0 rv1 | grep -c 'LIBERADO')/$(codigo rv1 | grep -cE '^[0-9a-f]{64}$')" "1/1"

# lock_timeout: outra sessão segurando a tabela
P rv1 -c "begin; lock table compra_vendas in access share mode; select pg_sleep(8); commit;" >/dev/null &
sleep 0.5; T0=$(date +%s); OUT=$(P rv1 -f $R/20261212190000_A_antes_de_dados_reais.sql); T1=$(date +%s); wait
ok "R2 A desiste por lock_timeout sem segurar o banco" "$(echo "$OUT" | grep -c 'lock timeout')/$(( T1-T0 < 7 ))/$(existe rv1)" "1/1/6"

# banco com dados: rv3 novo + testes funcionais
"$T/novo_db.sh" rv3 >/dev/null 2>&1; P rv3 -f $T/funcional.sql >/dev/null
ok "R3 A recusa com dados" "$(P rv3 -f $R/20261212190000_A_antes_de_dados_reais.sql | grep -c 'use a reversao B')/$(existe rv3)" "1/6"
N=$(P rv3 -c "select count(*) from compra_vendas")
E0=$(estado rv3); OUT=$(B0 rv3); E1=$(estado rv3)
ok "R12 B0 com dados: lista as 4 conferencias e pede decisao/exportacao" "$(echo "$OUT" | grep -cE 'NOTICE:  [1-4]\. ')/$(echo "$OUT" | grep -c 'DECIDIR/EXPORTAR')" "4/1"
ok "R13 B0 e somente leitura: nada muda" "$([ "$E0" = "$E1" ] && echo igual)/$(echo "$OUT" | grep -ci 'error')" "igual/0"
ok "R13 B0 recusa escrita (transacao read only)" "$(sed 's/^rollback;/insert into compra_retencao (id) values (true) on conflict do nothing; rollback;/' $R/20261212190000_B0_conferencia_previa.sql | P rv3 | grep -c 'read-only transaction')" 1
ok "R4 B sem confirmacao recusa" "$(P rv3 -f $R/20261212190000_B_apos_uso.sql | grep -c 'confirmacao ausente')/$(existe rv3)" "1/6"
ok "R5 B com contagem errada recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' 999 x | grep -c 'nao confere')/$(existe rv3)" "1/6"
V=$(P rv3 -c "select id from compra_vendas where status='aguardando_cliente' limit 1")
P rv3 -c "insert into storage.objects (bucket_id, name) values ('compra-documentos', '$V/a.pdf')" >/dev/null
ok "R6 B com arquivo no bucket recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N x | grep -c 'arquivos no bucket')/$(existe rv3)" "1/6"
P rv3 -c "delete from storage.objects where bucket_id='compra-documentos'" >/dev/null
P rv3 -c "insert into compra_bloqueios_legais (venda_id, categoria, registrado_por) values ('$V', 'disputa_contratual', 'admin')" >/dev/null
ok "R14 B0 com bloqueio legal ativo: PARE e sem codigo" "$(B0 rv3 | grep -c 'PARE')/$(codigo rv3 | wc -l)" "1/0"
ok "R7 B com bloqueio legal ativo recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N x | grep -c 'bloqueio legal')/$(existe rv3)" "1/6"
P rv3 -c "update compra_bloqueios_legais set liberado_em=now(), liberado_por='admin' where liberado_em is null" >/dev/null
W=$(P rv3 -c "select id from compra_vendas where status='aguardando_cliente' and id <> '$V' limit 1")
P rv3 -c "update compra_vendas set status='cancelada' where id='$W'" -c "set role service_role" -c "select 1 from compra_preparar_eliminacao('$W','excecao_autorizada','admin','Robson','Fundamento do teste de reversao')" >/dev/null
ok "R15 B0 com eliminacao pendente: PARE e sem codigo" "$(B0 rv3 | grep -c 'PARE')/$(codigo rv3 | wc -l)" "1/0"
ok "R8 B com eliminacao pendente recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N x | grep -c 'eliminacao pendente')/$(existe rv3)" "1/6"
P rv3 -c "set role service_role" -c "select 1 from compra_concluir_eliminacao((select id from compra_eliminacoes where status='aguardando_arquivos'))" >/dev/null
ok "R16 B sem codigo de conferencia recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N '' | grep -c 'codigo de conferencia')/$(existe rv3)" "1/6"
C=$(codigo rv3)
P rv3 -c "set role service_role" -c "select 1 from compra_criar_venda_com_convite('00000000-0000-0000-0000-00000000b0b0', '11111111-1111-1111-1111-111111111111', null, 'Cliente Teste', null, teste.h('b0'), 7)" >/dev/null
N=$(P rv3 -c "select count(*) from compra_vendas")
ok "R17 B com codigo de antes de uma mudanca recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N $C | grep -c 'desatualizado')/$(existe rv3)" "1/6"
# Uma mudança por vez, sem mudar o número de vendas. Não executar DROP em caso de regressão.
mudanca() {
  local antes depois
  antes=$(codigo rv3)
  P rv3 -c "$2" >/dev/null || exit 1
  depois=$(codigo rv3)
  ok "$1" "$([[ $antes =~ ^[0-9a-f]{64}$ && $depois =~ ^[0-9a-f]{64}$ && $antes != "$depois" ]] && echo mudou)" mudou
}
ID=$(P rv3 -c "select id from compra_vendas where chave_idempotencia='00000000-0000-0000-0000-00000000b0b0'")
mudanca R18 "update compra_vendas set cliente_nome='Outro Cliente' where id='$ID'"
mudanca R19 "update compra_convites set acessos=acessos+1 where venda_id='$ID'"
mudanca R20 "update compra_retencao set fundamento='Teste de alteração'"
mudanca R21 "update compra_bloqueios_legais set referencia='Outra referência' where venda_id='$V'"
mudanca R22 "update compra_eliminacoes set solicitante='Outro solicitante' where venda_id='$W'"
P rv3 -c "insert into compra_documentos(venda_id,pessoa,tipo,caminho,mime,tamanho) values ('$ID','comprador','rg','$ID/r.pdf','application/pdf',100)" >/dev/null || exit 1
mudanca R23 "update compra_documentos set tamanho=101 where venda_id='$ID'"
# conferência com arquivos no bucket; apagar os arquivos depois não invalida o código
P rv3 -c "insert into storage.objects (bucket_id, name) values ('compra-documentos', '$V/b.pdf')" >/dev/null
C=$(codigo rv3); P rv3 -c "delete from storage.objects where bucket_id='compra-documentos'" >/dev/null
ok "R9 B confirmado com codigo valido remove tudo" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N $C | grep -c "removendo $N vendas")/$(existe rv3)" "1/0"
P rv3 -f $M >/dev/null; ok "R9 migracao reaplica depois de B" "$(existe rv3)" 6

# migração num banco sem as tabelas do CRM: falha inteira
P postgres -c "drop database if exists rv2" -c "create database rv2" >/dev/null
P rv2 -c "create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]); create table storage.objects(id uuid, bucket_id text, name text);" >/dev/null
P rv2 -f $M >/dev/null
ok "R10 migracao sem tabelas do CRM nao deixa nada pela metade" "$(existe rv2)" 0

exit "$falhas"
