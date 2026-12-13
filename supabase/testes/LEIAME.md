# Testes da migração em Postgres isolado

Nunca rodar contra o Supabase. Usar um Postgres 16 descartável, com as roles `anon`, `authenticated`
e `service_role` (esta com `BYPASSRLS`, como no Supabase). `stub.sql` imita só o necessário do CRM.

```bash
export PGHOST=/caminho/do/socket PGPORT=5432 PGUSER=postgres
./novo_db.sh r1 && psql -d r1 -f funcional.sql && psql -d r1 -f privilegios.sql
./novo_db.sh r2 && ./concorrencia.sh r2     # E2 e C11 usam teste.abrir_antigo e teste.criar_antigo (versões anteriores, para controle), se criadas
./reversao.sh
```

## Recebimento em homologação local

Use um cluster PostgreSQL descartável e exclusivo em 127.0.0.1, porta 56587. O script cria uma base com nome aleatório e exclui apenas a base que criou. Requer usuário local com permissão para criar bancos e assumir as roles de teste `anon`, `authenticated` e `service_role` (esta com BYPASSRLS), extensão pgcrypto disponível e módulo Node `pg` no NODE_PATH. Execute da raiz do projeto com `node supabase/testes/recebimento.cjs`.

Duas conexões concorrem pela mesma venda. O teste cobre bloqueio nos dois sentidos, convite revogado, lote incompleto, repetição após confirmação, limpeza, permissões e reversão. A tabela local storage.objects simula o catálogo. Não há acesso ao Storage do CRM nem transferência de documentos reais.
