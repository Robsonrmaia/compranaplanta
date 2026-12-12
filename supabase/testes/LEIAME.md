# Testes da migração em Postgres isolado

Nunca rodar contra o Supabase. Usar um Postgres 16 descartável, com as roles `anon`, `authenticated`
e `service_role` (esta com `BYPASSRLS`, como no Supabase). `stub.sql` imita só o necessário do CRM.

```bash
export PGHOST=/caminho/do/socket PGPORT=5432 PGUSER=postgres
./novo_db.sh r1 && psql -d r1 -f funcional.sql && psql -d r1 -f privilegios.sql
./novo_db.sh r2 && ./concorrencia.sh r2     # E2 e C11 usam teste.abrir_antigo e teste.criar_antigo (versões anteriores, para controle), se criadas
./reversao.sh
```
