#!/bin/sh
# Starts a throwaway PostgreSQL, loads the schema and reference data, runs the database tests, and cleans up.
# Needs the PostgreSQL 16 server binaries and the `postgres` OS user (present in this environment).
set -e
D=${TMPDIR:-/tmp}/primepg; PORT=5544
rm -rf "$D"; mkdir -p "$D"; chown postgres "$D"
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
su postgres -c "$BIN/initdb -D $D/data -A trust >/dev/null && $BIN/pg_ctl -D $D/data -o '-p $PORT -k $D' -l $D/log start >/dev/null"
trap 'su postgres -c "$BIN/pg_ctl -D $D/data stop >/dev/null" || true; rm -rf "$D"' EXIT
sleep 2
psql -h "$D" -p $PORT -U postgres -q -c "create database t"
psql -h "$D" -p $PORT -U postgres -d t -q -v ON_ERROR_STOP=1 -f db/schema.sql
psql -h "$D" -p $PORT -U postgres -d t -q -v ON_ERROR_STOP=1 -f db/seed-reference.sql
DATABASE_URL="postgres://postgres@localhost:$PORT/t?host=$D" node --experimental-strip-types --no-warnings --test-concurrency=1 --test "test/db/*.test.ts"
