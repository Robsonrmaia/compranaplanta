#!/bin/bash
T="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$(cd "$T/../.." && pwd)"  # conexão: PGHOST/PGPORT/PGUSER (superusuário de um Postgres de teste)
# Testes de concorrência em sessões separadas (service_role). Banco r3 já com a migração.
DB=${1:-r3}
Q() { psql -U "${PGUSER:-postgres}" -d $DB -qAtX -c "set role service_role" -c "$1" 2>&1 | grep -v '^SET$'; }
QP() { psql -U "${PGUSER:-postgres}" -d $DB -qAtX -c "$1" 2>&1; }
L1=11111111-1111-1111-1111-111111111111
nova() { Q "select venda_id from compra_criar_venda_com_convite('$1', '$L1', null, 'Cliente Teste', null, teste.h('$2'), 7)"; }
ok() { if [ "$2" = "$3" ]; then echo "OK $1"; else echo "FALHA $1: esperado [$3], veio [$2]"; fi; }

# E1: convite expira enquanto abrir espera a trava da venda
V=$(nova 00000000-0000-0000-0000-0000000000e1 e1)
QP "update compra_convites set criado_em = now() - interval '1 hour', expira_em = clock_timestamp() + interval '1.5 seconds' where token_hash = teste.h('e1')" >/dev/null
Q "begin; select 1 from compra_vendas where id='$V' for update; select pg_sleep(3); commit;" >/dev/null &
sleep 0.4
R=$(Q "select count(*) from compra_abrir_convite(teste.h('e1'))"); wait
ok "E1 convite que expira durante a espera da trava nao abre" "$R" 0
ok "E1 e nao conta acesso" "$(Q "select acessos from compra_convites where token_hash = teste.h('e1')")" 0
# Mesmo cenário com a função da rodada anterior (now()): demonstra o problema corrigido
V=$(nova 00000000-0000-0000-0000-0000000000e2 e2)
QP "update compra_convites set criado_em = now() - interval '1 hour', expira_em = clock_timestamp() + interval '1.5 seconds' where token_hash = teste.h('e2')" >/dev/null
Q "begin; select 1 from compra_vendas where id='$V' for update; select pg_sleep(3); commit;" >/dev/null &
sleep 0.4
R=$(Q "select count(*) from teste.abrir_antigo(teste.h('e2'))"); wait
ok "E2 (controle) versao anterior abria o convite ja expirado" "$R" 1

# C1: mesma chave em paralelo (resposta perdida + clique duplo)
K=00000000-0000-0000-0000-0000000000c1
Q "begin; select reaproveitada from compra_criar_venda_com_convite('$K', '$L1', null, 'Cliente Teste', null, teste.h('c1a'), 7); select pg_sleep(2); commit;" > "${TMPDIR:-/tmp}/cnp_c1a.out" &
sleep 0.4
RB=$(Q "select reaproveitada from compra_criar_venda_com_convite('$K', '$L1', null, 'Cliente Teste', null, teste.h('c1b'), 7)"); wait
ok "C1 primeira cria" "$(head -1 "${TMPDIR:-/tmp}/cnp_c1a.out")" f
ok "C1 segunda reaproveita" "$RB" t
ok "C1 uma venda, um convite aberto, o da primeira" "$(Q "select count(distinct v.id)||'/'||count(c.id)||'/'||bool_and(c.token_hash = teste.h('c1a')) from compra_vendas v join compra_convites c on c.venda_id = v.id and c.revogado_em is null where v.chave_idempotencia = '$K'")" "1/1/true"

# C2: renovar lento x cancelar
V=$(nova 00000000-0000-0000-0000-0000000000c2 c2)
Q "begin; select 1 from compra_criar_convite('$V', teste.h('c2n'), 7); select pg_sleep(2); commit;" >/dev/null &
sleep 0.4; Q "select compra_cancelar_convites('$V')" >/dev/null; wait
ok "C2 renovar lento x cancelar: nenhum aberto" "$(Q "select count(*) from compra_convites where venda_id='$V' and revogado_em is null")" 0
# C3: cancelar lento x renovar
Q "begin; select compra_cancelar_convites('$V'); select pg_sleep(2); commit;" >/dev/null &
sleep 0.4; Q "select 1 from compra_criar_convite('$V', teste.h('c3n'), 7)" >/dev/null; wait
ok "C3 cancelar lento x renovar: um aberto, o novo" "$(Q "select count(*)||'/'||bool_and(token_hash=teste.h('c3n')) from compra_convites where venda_id='$V' and revogado_em is null")" "1/true"
# C4: abrir durante cancelamento
Q "begin; select compra_cancelar_convites('$V'); select pg_sleep(2); commit;" >/dev/null &
sleep 0.4; R=$(Q "select count(*) from compra_abrir_convite(teste.h('c3n'))"); wait
ok "C4 abrir durante cancelamento: nada e sem acesso" "$R/$(Q "select acessos from compra_convites where token_hash=teste.h('c3n')")" "0/0"

# C5: 120 chamadas misturadas na mesma venda
V=$(nova 00000000-0000-0000-0000-0000000000c5 c5)
: > "${TMPDIR:-/tmp}/cnp_c5.err"
for i in $(seq 1 40); do
  Q "select 1 from compra_criar_convite('$V', teste.h('c5-$i'), 7)" >>"${TMPDIR:-/tmp}/cnp_c5.err" &
  Q "select compra_cancelar_convites('$V')" >>"${TMPDIR:-/tmp}/cnp_c5.err" &
  Q "select count(*) from compra_abrir_convite(teste.h('c5-$((i-1))'))" >>"${TMPDIR:-/tmp}/cnp_c5.err" &
done; wait
ok "C5 sem erro nem impasse" "$(grep -ci 'error\|deadlock' "${TMPDIR:-/tmp}/cnp_c5.err")" 0
ok "C5 no maximo um aberto" "$(Q "select count(*) <= 1 from compra_convites where venda_id='$V' and revogado_em is null")" t

# C6/C7: eliminação em andamento x documento novo e reabertura
V=$(nova 00000000-0000-0000-0000-0000000000c6 c6)
Q "update compra_vendas set status='concluida' where id='$V'" >/dev/null
Q "begin; select 1 from compra_preparar_eliminacao('$V', 'excecao_autorizada', 'admin', 'Robson', 'Fundamento de teste com tamanho'); select pg_sleep(2); commit;" >/dev/null &
sleep 0.4
R6=$(Q "select teste.espera_erro(format('insert into compra_documentos (venda_id, pessoa, tipo, caminho, mime, tamanho) values (%L, ''comprador'', ''rg'', %L, ''application/pdf'', 10)', '$V', '$V/x.pdf'), '55000', 'c6')" | grep -c OK)
wait
ok "C6 documento inserido durante preparar espera e e recusado" "$R6/$(Q "select count(*) from compra_documentos where venda_id='$V'")" "1/0"
ok "C7 reabrir apos preparar e recusado" "$(Q "select teste.espera_erro(format('update compra_vendas set status=''em_analise'' where id=%L', '$V'), '55000', 'c7')" 2>&1 | grep -c OK)" 1
# C8: concluir duas vezes em paralelo (resposta perdida)
E=$(Q "select eliminacao_id from compra_preparar_eliminacao('$V', 'pedido_do_titular', 'admin')")
Q "begin; select ja_concluida from compra_concluir_eliminacao('$E'); select pg_sleep(2); commit;" > "${TMPDIR:-/tmp}/cnp_c8a.out" &
sleep 0.4; RB=$(Q "select ja_concluida from compra_concluir_eliminacao('$E')"); wait
ok "C8 primeira conclui, segunda devolve o resultado" "$(head -1 "${TMPDIR:-/tmp}/cnp_c8a.out")/$RB" "f/t"

# C9-C11: criação de venda x exclusão do empreendimento (no CRM, unidades saem em cascata).
# Quem exclui trava o empreendimento e depois as unidades; a criação trava na mesma ordem.
emp() { QP "insert into lancamentos (id, slug, ficha) values ('$1', 'teste-exclusao', '{}'); insert into lancamento_unidades (id, lancamento_id, unidade) values ('$2', '$1', '901')" >/dev/null; }
L9=99999999-0000-0000-0000-000000000009; U9=99999999-0000-0000-0000-0000000000a9
emp $L9 $U9
QP "begin; select 1 from lancamentos where id='$L9' for update; select pg_sleep(2); delete from lancamentos where id='$L9'; commit;" > "${TMPDIR:-/tmp}/cnp_c9.out" &
sleep 0.4
R9=$(Q "select teste.espera_erro(format('select compra_criar_venda_com_convite(%L, %L, %L, ''Cliente Teste'', null, teste.h(''c9''), 7)', '00000000-0000-0000-0000-0000000000c9', '$L9', '$U9'), 'P0002', 'c9')" | grep -c OK); wait
ok "C9 exclusao em andamento: criacao espera e recusa (P0002), sem impasse" "$R9/$(grep -ci deadlock "${TMPDIR:-/tmp}/cnp_c9.out")/$(Q "select count(*) from compra_vendas where chave_idempotencia='00000000-0000-0000-0000-0000000000c9'")" "1/0/0"
ok "C9 empreendimento e unidade excluidos" "$(QP "select count(*) from lancamentos where id='$L9'")/$(QP "select count(*) from lancamento_unidades where id='$U9'")" "0/0"

# C10: criação em andamento: a exclusão espera e termina depois, sem impasse
L10=99999999-0000-0000-0000-000000000010; U10=99999999-0000-0000-0000-0000000000a0
emp $L10 $U10
Q "begin; select reaproveitada from compra_criar_venda_com_convite('00000000-0000-0000-0000-000000000c10', '$L10', '$U10', 'Cliente Teste', null, teste.h('c10'), 7); select pg_sleep(2); commit;" > "${TMPDIR:-/tmp}/cnp_c10.out" &
sleep 0.4
D10=$(QP "delete from lancamentos where id='$L10'"); wait
ok "C10 criacao conclui, exclusao espera e conclui, sem impasse" "$(head -1 "${TMPDIR:-/tmp}/cnp_c10.out")/$(echo "$D10" | grep -ci 'deadlock\|error')/$(QP "select count(*) from lancamentos where id='$L10'")" "f/0/0"
ok "C10 venda fica sem vinculo (set null), nada orfao" "$(QP "select (lancamento_id is null and unidade_id is null)::text from compra_vendas where chave_idempotencia='00000000-0000-0000-0000-000000000c10'")" true

# C11 (controle): a versão anterior (sem FOR KEY SHARE) entra em impasse com a exclusão
if [ "$(QP "select count(*) from pg_proc where proname='criar_antigo'")" = 1 ]; then
  L11=99999999-0000-0000-0000-000000000011; U11=99999999-0000-0000-0000-0000000000b1
  emp $L11 $U11
  QP "begin; select 1 from lancamentos where id='$L11' for update; select pg_sleep(1.5); delete from lancamentos where id='$L11'; commit;" > "${TMPDIR:-/tmp}/cnp_c11.out" &
  sleep 0.4
  R11=$(Q "select 1 from teste.criar_antigo('00000000-0000-0000-0000-000000000c11', '$L11', '$U11', 'Cliente Teste', null, teste.h('c11'), 7)"); wait
  ok "C11 (controle) versao anterior entra em impasse" "$(( $(echo "$R11" | grep -ci deadlock) + $(grep -ci deadlock "${TMPDIR:-/tmp}/cnp_c11.out") ))" 1
fi
