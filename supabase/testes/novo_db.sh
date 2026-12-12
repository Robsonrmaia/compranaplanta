#!/bin/bash
T="$(cd "$(dirname "$0")" && pwd)"; RAIZ="$(cd "$T/../.." && pwd)"  # conexão: PGHOST/PGPORT/PGUSER (superusuário de um Postgres de teste)
# uso: novo_db.sh <nome> ; cria banco do zero com stub + helpers + migração
set -e
DB=$1; P="psql -U "${PGUSER:-postgres}" -v ON_ERROR_STOP=1 -q"
$P -d postgres -c "drop database if exists $DB" -c "create database $DB"
$P -d $DB -f $T/stub.sql
$P -d $DB -f $T/helpers.sql
$P -d $DB -f $RAIZ/supabase/migrations/20261212190000_compra_vendas_convites.sql
