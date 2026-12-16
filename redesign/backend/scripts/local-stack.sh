#!/bin/sh
# Runs the whole connected test site on one machine: a throwaway PostgreSQL, the sample catalogue, and the API serving both sites.
#   sh scripts/local-stack.sh start    # then open http://localhost:8787 (store) and http://localhost:8787/admin/
#   sh scripts/local-stack.sh stop
# Build the connected sites first:  (cd ../app && npm run build:connected)
set -e
HERE=$(cd "$(dirname "$0")/.." && pwd)
D=${PRIME_STACK_DIR:-/tmp/prime-stack}; PORT=5545; APP_PORT=${PORT_APP:-8787}
BIN=$(ls -d /usr/lib/postgresql/*/bin | tail -1)
cd "$HERE"
case "${1:-start}" in
  start)
    [ -d "$HERE/../app/dist-connected/store" ] || { echo "Build first: (cd ../app && npm run build:connected)"; exit 1; }
    mkdir -p "$D"; chown postgres "$D"
    if [ ! -d "$D/data" ]; then
      su postgres -c "$BIN/initdb -D $D/data -A trust >/dev/null"
    fi
    su postgres -c "$BIN/pg_ctl -D $D/data -o '-p $PORT -k $D' -l $D/log start >/dev/null" || true
    sleep 2
    URL="postgres://postgres@localhost:$PORT/prime?host=$D"
    if ! psql -h "$D" -p $PORT -U postgres -lqt | cut -d'|' -f1 | grep -qw prime; then
      psql -h "$D" -p $PORT -U postgres -q -c "create database prime"
      psql -h "$D" -p $PORT -U postgres -d prime -q -v ON_ERROR_STOP=1 -f db/schema.sql
      psql -h "$D" -p $PORT -U postgres -d prime -q -v ON_ERROR_STOP=1 -f db/seed-reference.sql
      DATABASE_URL="$URL" SEED_DEMO=1 DEMO_STAFF_PASSWORD="${DEMO_STAFF_PASSWORD:-test-password-123}" node --experimental-strip-types --no-warnings scripts/seed-demo.ts
    fi
    DATABASE_URL="$URL" CODE_PEPPER="local-dev-pepper-not-secret" TEST_MODE=1 PORT=$APP_PORT \
      STORE_DIR="$HERE/../app/dist-connected/store" ADMIN_DIR="$HERE/../app/dist-connected/admin" \
      nohup node --experimental-strip-types --no-warnings src/server.ts > "$D/app.log" 2>&1 &
    echo $! > "$D/app.pid"
    sleep 2
    echo "Store: http://localhost:$APP_PORT   Admin: http://localhost:$APP_PORT/admin/   (staff: owner@test.local / staff@test.local)"
    ;;
  stop)
    [ -f "$D/app.pid" ] && kill "$(cat "$D/app.pid")" 2>/dev/null || true
    su postgres -c "$BIN/pg_ctl -D $D/data stop >/dev/null" 2>/dev/null || true
    ;;
esac
