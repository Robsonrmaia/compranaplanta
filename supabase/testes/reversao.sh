#!/bin/bash
T="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$(cd "$T/../.." && pwd)"  # conexão: PGHOST/PGPORT/PGUSER (superusuário de um Postgres de teste)
R=$RAIZ/supabase/reversao
M=$RAIZ/supabase/migrations/20261212190000_compra_vendas_convites.sql
P() { psql -U "${PGUSER:-postgres}" -v ON_ERROR_STOP=1 -qAtX -d "$@" 2>&1; }
existe() { P $1 -c "select count(*) from pg_class where relname like 'compra\_%' and relkind='r'"; }
ok() { if [ "$2" = "$3" ]; then echo "OK $1"; else echo "FALHA $1: esperado [$3], veio [$4$2]"; fi; }
B() { # $1 banco, $2 confirmação, $3 contagem
  sed -e "s/^-- set local compra.confirmo_reversao_apos_uso = .*/set local compra.confirmo_reversao_apos_uso = '$2';/" \
      -e "s/^-- set local compra.vendas_esperadas = 'N';/set local compra.vendas_esperadas = '$3';/" $R/20261212190000_B_apos_uso.sql > "${TMPDIR:-/tmp}/cnp_b_tmp.sql"
  P $1 -f "${TMPDIR:-/tmp}/cnp_b_tmp.sql"; }

"$T/novo_db.sh" rv1 >/dev/null 2>&1
P rv1 -f $R/20261212190000_A_antes_de_dados_reais.sql >/dev/null
ok "R1 A em banco sem dados remove tudo" "$(existe rv1)/$(P rv1 -c "select count(*) from pg_proc where proname like 'compra\_%'")" "0/0"
P rv1 -f $M >/dev/null; ok "R1 migracao reaplica depois de A" "$(existe rv1)" 6

# lock_timeout: outra sessão segurando a tabela
P rv1 -c "begin; lock table compra_vendas in access share mode; select pg_sleep(8); commit;" >/dev/null &
sleep 0.5; T0=$(date +%s); OUT=$(P rv1 -f $R/20261212190000_A_antes_de_dados_reais.sql); T1=$(date +%s); wait
ok "R2 A desiste por lock_timeout sem segurar o banco" "$(echo "$OUT" | grep -c 'lock timeout')/$(( T1-T0 < 7 ))/$(existe rv1)" "1/1/6"

# banco com dados: rv3 novo + testes funcionais
"$T/novo_db.sh" rv3 >/dev/null 2>&1; P rv3 -f $T/funcional.sql >/dev/null
ok "R3 A recusa com dados" "$(P rv3 -f $R/20261212190000_A_antes_de_dados_reais.sql | grep -c 'use a reversao B')/$(existe rv3)" "1/6"
N=$(P rv3 -c "select count(*) from compra_vendas")
ok "R4 B sem confirmacao recusa" "$(P rv3 -f $R/20261212190000_B_apos_uso.sql | grep -c 'confirmacao ausente')/$(existe rv3)" "1/6"
ok "R5 B com contagem errada recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' 999 | grep -c 'nao confere')/$(existe rv3)" "1/6"
V=$(P rv3 -c "select id from compra_vendas where status='aguardando_cliente' limit 1")
P rv3 -c "insert into storage.objects (bucket_id, name) values ('compra-documentos', '$V/a.pdf')" >/dev/null
ok "R6 B com arquivo no bucket recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N | grep -c 'arquivos no bucket')/$(existe rv3)" "1/6"
P rv3 -c "delete from storage.objects where bucket_id='compra-documentos'" >/dev/null
P rv3 -c "insert into compra_bloqueios_legais (venda_id, categoria, registrado_por) values ('$V', 'disputa_contratual', 'admin')" >/dev/null
ok "R7 B com bloqueio legal ativo recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N | grep -c 'bloqueio legal')/$(existe rv3)" "1/6"
P rv3 -c "update compra_bloqueios_legais set liberado_em=now(), liberado_por='admin' where liberado_em is null" >/dev/null
W=$(P rv3 -c "select id from compra_vendas where status='aguardando_cliente' and id <> '$V' limit 1")
P rv3 -c "update compra_vendas set status='cancelada' where id='$W'" -c "set role service_role" -c "select 1 from compra_preparar_eliminacao('$W','excecao_autorizada','admin','Robson','Fundamento do teste de reversao')" >/dev/null
ok "R8 B com eliminacao pendente recusa" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N | grep -c 'eliminacao pendente')/$(existe rv3)" "1/6"
P rv3 -c "set role service_role" -c "select 1 from compra_concluir_eliminacao((select id from compra_eliminacoes where status='aguardando_arquivos'))" >/dev/null
ok "R9 B confirmado remove tudo" "$(B rv3 'APAGAR DADOS DO COMPRA NA PLANTA' $N | grep -c "removendo $N vendas")/$(existe rv3)" "1/0"
P rv3 -f $M >/dev/null; ok "R9 migracao reaplica depois de B" "$(existe rv3)" 6

# migração num banco sem as tabelas do CRM: falha inteira
P postgres -c "drop database if exists rv2" -c "create database rv2" >/dev/null
P rv2 -c "create schema storage; create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]); create table storage.objects(id uuid, bucket_id text, name text);" >/dev/null
P rv2 -f $M >/dev/null
ok "R10 migracao sem tabelas do CRM nao deixa nada pela metade" "$(existe rv2)" 0
