#!/bin/sh
# Usage: restore.sh <file.dump>   (PGHOST, PGUSER, PGDATABASE, PGPASSWORD select the target)
# Refuses a database that already has tables, so it can never overwrite live data.
set -eu
file=${1:?usage: restore.sh <file.dump>}
tables=$(psql -Atc "select count(*) from pg_tables where schemaname = 'public'")
if [ "$tables" != "0" ]; then
  echo "Refusing to restore: the target database is not empty ($tables tables)." >&2
  exit 1
fi
# Roles are not part of a dump; the migrations expect this one.
psql -v ON_ERROR_STOP=1 -qc "DO \$\$ BEGIN CREATE ROLE rune_app NOLOGIN; EXCEPTION WHEN duplicate_object THEN NULL; END \$\$; GRANT rune_app TO CURRENT_USER;"
pg_restore --no-owner --exit-on-error --single-transaction --dbname="$PGDATABASE" "$file"
echo "restore complete"
