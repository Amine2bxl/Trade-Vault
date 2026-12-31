#!/usr/bin/env bash
#
# Exécute les tests SQL de TradeVault contre un vrai Postgres.
#
# POURQUOI UN RUNNER SÉPARÉ. Les garanties de facturation et de quota les plus
# importantes sont portées par du SQL : un verrou de ligne, un `on conflict …
# where`, un déclencheur `before insert`. Les vérifier depuis TypeScript avec un
# client simulé ne prouverait que la forme des appels, pas leur comportement
# sous concurrence - donc rien de ce qui compte.
#
# Deux modes :
#   • une base existante        : PGHOST/PGPORT/PGUSER/PGDATABASE (ou DATABASE_URL)
#   • un cluster jetable local  : sans variables, le script en démarre un
#
# Sortie non nulle au premier échec. Silencieux quand tout passe, sauf le
# récapitulatif final.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

MIGRATION="supabase/migrations/20260829090000_billing_and_quota_hardening.sql"
BROKER_MIGRATION="supabase/migrations/20261008120000_broker_sync.sql"
OWN_CLUSTER=0
CLUSTER_DIR=""

find_pg_bin() {
  # `pg_ctl` n'est pas toujours dans le PATH sur Debian/Ubuntu : il vit sous
  # /usr/lib/postgresql/<version>/bin.
  if command -v pg_ctl >/dev/null 2>&1; then
    dirname "$(command -v pg_ctl)"
    return 0
  fi
  local candidate
  candidate=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)
  [ -n "$candidate" ] && echo "$candidate"
}

start_local_cluster() {
  local bin PORT
  bin=$(find_pg_bin)
  if [ -z "$bin" ]; then
    echo "Aucun Postgres disponible : ni variables de connexion, ni binaires locaux." >&2
    echo "Installer postgresql, ou exporter PGHOST/PGPORT/PGUSER/PGDATABASE." >&2
    exit 2
  fi

  CLUSTER_DIR="${TMPDIR:-/tmp}/tradevault-pgtest-$$"
  OWN_CLUSTER=1
  # Un port libre plutôt qu'un port fixe : un cluster déjà lancé sur la machine
  # ferait échouer le démarrage avec un message que personne ne relie à ça.
  PORT=${TV_TEST_PGPORT:-0}
  if [ "$PORT" = "0" ]; then
    PORT=$(python3 -c "import socket;s=socket.socket();s.bind((\"127.0.0.1\",0));print(s.getsockname()[1]);s.close()" 2>/dev/null || echo 55432)
  fi
  rm -rf "$CLUSTER_DIR"
  mkdir -p "$CLUSTER_DIR"

  # `initdb` refuse de tourner en root : on bascule sur l'utilisateur `postgres`
  # quand il existe, ce qui est le cas des images Debian/Ubuntu et de la CI.
  if [ "$(id -u)" = "0" ] && id postgres >/dev/null 2>&1; then
    chown postgres:postgres "$CLUSTER_DIR"
    su postgres -c "$bin/initdb -D $CLUSTER_DIR -U postgres --auth=trust -E UTF8" >/dev/null
    su postgres -c "$bin/pg_ctl -D $CLUSTER_DIR -o '-p $PORT -k $CLUSTER_DIR' -l $CLUSTER_DIR/log start" >/dev/null
  else
    "$bin/initdb" -D "$CLUSTER_DIR" -U postgres --auth=trust -E UTF8 >/dev/null
    "$bin/pg_ctl" -D "$CLUSTER_DIR" -o "-p $PORT -k $CLUSTER_DIR" -l "$CLUSTER_DIR/log" start >/dev/null
  fi

  export PGHOST="$CLUSTER_DIR" PGPORT="$PORT" PGUSER=postgres PGDATABASE=tradevault_test
  # Laisser au serveur le temps d'accepter les connexions.
  for _ in $(seq 1 30); do
    "$bin/pg_isready" -h "$PGHOST" -p "$PGPORT" >/dev/null 2>&1 && break
    sleep 0.3
  done
  psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d postgres -q \
    -c "drop database if exists $PGDATABASE;" -c "create database $PGDATABASE;"
}

stop_local_cluster() {
  if [ "$OWN_CLUSTER" = "1" ] && [ -n "$CLUSTER_DIR" ]; then
    local bin
    bin=$(find_pg_bin)
    if [ "$(id -u)" = "0" ] && id postgres >/dev/null 2>&1; then
      su postgres -c "$bin/pg_ctl -D $CLUSTER_DIR stop -m immediate" >/dev/null 2>&1 || true
    else
      "$bin/pg_ctl" -D "$CLUSTER_DIR" stop -m immediate >/dev/null 2>&1 || true
    fi
    rm -rf "$CLUSTER_DIR"
  fi
}
trap stop_local_cluster EXIT

if [ -z "${DATABASE_URL:-}" ] && [ -z "${PGDATABASE:-}" ]; then
  start_local_cluster
fi

# Deux façons de désigner la base : une URL complète, ou les variables PG*.
# `psql` lit les PG* tout seul, donc le cas courant ne demande aucun argument -
# et c'est ce chemin que prend la CI, avec son conteneur de service.
CONN="${DATABASE_URL:-}"
psql_run() {
  if [ -n "$CONN" ]; then
    psql "$CONN" -v ON_ERROR_STOP=1 -q "$@"
  else
    psql -v ON_ERROR_STOP=1 -q "$@"
  fi
}

echo "→ socle de test"
psql_run -f tests/sql/harness.sql
echo "→ migration $MIGRATION"
# Le filtrage des NOTICE passait par un tube suivi de `|| true` : le code de
# sortie observé était alors celui de `grep`, donc une migration EN ERREUR
# passait pour un succès. On capture la sortie, on vérifie le code de `psql`,
# et on n'affiche les NOTICE que si tout va bien.
MIGRATION_LOG=$(mktemp)
if ! psql_run -f "$MIGRATION" >"$MIGRATION_LOG" 2>&1; then
  grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
  rm -f "$MIGRATION_LOG"
  echo "ÉCHEC : la migration ne s'applique pas." >&2
  exit 1
fi
rm -f "$MIGRATION_LOG"
echo "→ assertions de facturation et de quota"
psql_run -f tests/sql/billing.sql
echo "→ transfert indépendant de broker_sync"
psql_run -f supabase/migrations/20261016221756_account_transfer_schema.sql
psql_run -f supabase/migrations/20261016221756_account_transfer_schema.sql
psql_run -f tests/sql/account-transfer.sql
echo "→ migration $BROKER_MIGRATION"
MIGRATION_LOG=$(mktemp)
if ! psql_run -f "$BROKER_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
  grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
  rm -f "$MIGRATION_LOG"
  echo "ÉCHEC : la migration broker_sync ne s'applique pas." >&2
  exit 1
fi
# Rejouée : une migration additive doit pouvoir repasser sans erreur.
if ! psql_run -f "$BROKER_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
  grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
  rm -f "$MIGRATION_LOG"
  echo "ÉCHEC : la migration broker_sync ne se rejoue pas." >&2
  exit 1
fi
rm -f "$MIGRATION_LOG"
echo "→ assertions synchro broker et recalibrage Pro"
psql_run -f tests/sql/broker.sql
LIVE_MIGRATION="supabase/migrations/20261019120000_live_sync_all_tables.sql"
echo "→ migration $LIVE_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  MIGRATION_LOG=$(mktemp)
  if ! psql_run -f "$LIVE_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
    grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
    rm -f "$MIGRATION_LOG"
    echo "ÉCHEC : la migration live_sync ne s'applique pas (passe $passe)." >&2
    exit 1
  fi
  rm -f "$MIGRATION_LOG"
done
echo "→ assertions synchro live"
psql_run -f tests/sql/live-sync.sql
INTEGRITY_MIGRATION="supabase/migrations/20261028140000_data_integrity_provenance.sql"
echo "→ migration $INTEGRITY_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  MIGRATION_LOG=$(mktemp)
  if ! psql_run -f "$INTEGRITY_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
    grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
    rm -f "$MIGRATION_LOG"
    echo "ÉCHEC : la migration data_integrity ne s'applique pas (passe $passe)." >&2
    exit 1
  fi
  rm -f "$MIGRATION_LOG"
done
echo "→ assertions intégrité des données (RLS A/B, insert-only, rejeu, conflits)"
psql_run -f tests/sql/data-integrity.sql
NOTEBOOK_MIGRATION="supabase/migrations/20261030160000_research_notebook.sql"
echo "→ migration $NOTEBOOK_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  MIGRATION_LOG=$(mktemp)
  if ! psql_run -f "$NOTEBOOK_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
    grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
    rm -f "$MIGRATION_LOG"
    echo "ÉCHEC : la migration research_notebook ne s'applique pas (passe $passe)." >&2
    exit 1
  fi
  rm -f "$MIGRATION_LOG"
done
echo "→ assertions Research Notebook (RLS A/B, protocole figé, résultats ajoutés)"
psql_run -f tests/sql/research-notebook.sql
EXPERIMENT_MIGRATION="supabase/migrations/20261030200000_progress_experiments.sql"
echo "→ migration $EXPERIMENT_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  MIGRATION_LOG=$(mktemp)
  if ! psql_run -f "$EXPERIMENT_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
    grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
    rm -f "$MIGRATION_LOG"
    echo "ÉCHEC : la migration progress_experiments ne s'applique pas (passe $passe)." >&2
    exit 1
  fi
  rm -f "$MIGRATION_LOG"
done
echo "→ assertions expériences de progression (RLS A/B, protocole figé, clôture définitive)"
psql_run -f tests/sql/progress-experiments.sql
TENANT_MIGRATION="supabase/migrations/20261030220000_restrict_cross_tenant_functions.sql"
echo "→ migration $TENANT_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  MIGRATION_LOG=$(mktemp)
  if ! psql_run -f "$TENANT_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
    grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
    rm -f "$MIGRATION_LOG"
    echo "ÉCHEC : la migration restrict_cross_tenant_functions ne s'applique pas (passe $passe)." >&2
    exit 1
  fi
  rm -f "$MIGRATION_LOG"
done
echo "→ assertions fonctions privilégiées (lecture limitée à soi, anon exclu)"
psql_run -f tests/sql/tenant-functions.sql
echo "→ migration supabase/migrations/20261101120000_lifetime_license.sql"
psql_run -f supabase/migrations/20261101120000_lifetime_license.sql
psql_run -f tests/sql/lifetime.sql
echo "LIFETIME OK - licence à vie posée, jamais rétrogradée, conversion des abonnés"
PLATFORM_MIGRATION="supabase/migrations/20261129120000_backtest_platforms.sql"
echo "→ migration $PLATFORM_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  MIGRATION_LOG=$(mktemp)
  if ! psql_run -f "$PLATFORM_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
    grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
    rm -f "$MIGRATION_LOG"
    echo "ÉCHEC : la migration backtest_platforms ne s'applique pas (passe $passe)." >&2
    exit 1
  fi
  rm -f "$MIGRATION_LOG"
done
ANY_SITE_MIGRATION="supabase/migrations/20261129150000_backtest_any_site.sql"
echo "→ migration $ANY_SITE_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  MIGRATION_LOG=$(mktemp)
  if ! psql_run -f "$ANY_SITE_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
    grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
    rm -f "$MIGRATION_LOG"
    echo "ÉCHEC : la migration backtest_any_site ne s'applique pas (passe $passe)." >&2
    exit 1
  fi
  rm -f "$MIGRATION_LOG"
done
echo "→ assertions plateformes de backtest (RLS A/B, révisions, clôture unique, jugement intact)"
psql_run -f tests/sql/platforms.sql
CRON_MIGRATION="supabase/migrations/20261222120000_cron_runs.sql"
echo "→ migration $CRON_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  MIGRATION_LOG=$(mktemp)
  if ! psql_run -f "$CRON_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
    grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
    rm -f "$MIGRATION_LOG"
    echo "ÉCHEC : la migration cron_runs ne s'applique pas (passe $passe)." >&2
    exit 1
  fi
  rm -f "$MIGRATION_LOG"
done
echo "→ assertions trace des tâches planifiées (invisible aux clients)"
psql_run -f tests/sql/cron-runs.sql
HARDENING_MIGRATION="supabase/migrations/20261223090000_access_hardening.sql"
echo "→ migration $HARDENING_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  MIGRATION_LOG=$(mktemp)
  if ! psql_run -f "$HARDENING_MIGRATION" >"$MIGRATION_LOG" 2>&1; then
    grep -v "^NOTICE:" "$MIGRATION_LOG" >&2 || true
    rm -f "$MIGRATION_LOG"
    echo "ÉCHEC : la migration access_hardening ne s'applique pas (passe $passe)." >&2
    exit 1
  fi
  rm -f "$MIGRATION_LOG"
done
echo "→ assertions droits, propriété des comptes et quota"
psql_run -f tests/sql/access-hardening.sql
EXAMPLES_MIGRATION="supabase/migrations/20261223150000_example_trades_quota.sql"
echo "→ migration $EXAMPLES_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  psql_run -c "set client_min_messages = warning" -f "$EXAMPLES_MIGRATION"
done
echo "→ assertions quota et trades d'exemple"
psql_run -f tests/sql/example-trades.sql
ACTIVATION_MIGRATION="supabase/migrations/20261223180000_activation_cohorts.sql"
echo "→ migration $ACTIVATION_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  psql_run -c "set client_min_messages = warning" -f "$ACTIVATION_MIGRATION"
done
echo "→ assertions mesure d'activation (nombres seulement, rôle de service seul)"
psql_run -f tests/sql/activation-cohorts.sql
UNLIMITED_MIGRATION="supabase/migrations/20261228120000_unlimited_free_trades.sql"
echo "→ migration $UNLIMITED_MIGRATION (appliquée deux fois)"
for passe in 1 2; do
  psql_run -c "set client_min_messages = warning" -f "$UNLIMITED_MIGRATION"
done
echo "→ assertions offre gratuite (trades sans plafond, un seul compte)"
psql_run -f tests/sql/unlimited-trades.sql
echo "→ concurrence (deux sessions simultanées)"
if [ -n "$CONN" ]; then
  PSQL_ARGS="$CONN" bash tests/sql/concurrency.sh
else
  PSQL_ARGS="-h ${PGHOST} -p ${PGPORT} -U ${PGUSER} -d ${PGDATABASE}" bash tests/sql/concurrency.sh
fi

echo
echo "SQL: tout est vert."
