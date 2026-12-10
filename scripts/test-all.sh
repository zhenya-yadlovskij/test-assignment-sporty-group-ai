#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
REPO_ROOT="$(cd -- "$SCRIPT_DIR/.." && pwd -P)"

TEST_DATABASE_NAME='f1_betting_test'
TEST_DATABASE_CONTAINER="${TEST_DATABASE_CONTAINER:-f1-test-postgres}"
TEST_DATABASE_LABEL_KEY='com.sporty-group.local-workflow'
TEST_DATABASE_LABEL_VALUE='test-database'
POSTGRES_IMAGE='postgres:16-alpine'
TEST_DATABASE_USER="${TEST_DATABASE_USER:-f1}"
TEST_DATABASE_PASSWORD="${TEST_DATABASE_PASSWORD:-f1}"

fail() {
  printf 'test workflow: %s\n' "$*" >&2
  exit 1
}

validate_database_url() {
  local value="$1" host port
  [[ "$value" =~ ^jdbc:postgresql://(\[[0-9A-Fa-f:]+\]|[A-Za-z0-9.-]+)(:([0-9]{1,5}))?/${TEST_DATABASE_NAME}(\?.*)?$ ]] ||
    fail 'TEST_DATABASE_URL must be a PostgreSQL JDBC URL targeting exactly f1_betting_test'
  host="${BASH_REMATCH[1]}"
  port="${BASH_REMATCH[3]:-5432}"
  [[ -n "$host" ]] || fail 'TEST_DATABASE_URL must include a PostgreSQL host'
  (( 10#$port >= 1 && 10#$port <= 65535 )) ||
    fail 'TEST_DATABASE_URL port must be between 1 and 65535'
}

validate_database_user() {
  [[ "$TEST_DATABASE_USER" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]] ||
    fail 'TEST_DATABASE_USER must be a PostgreSQL identifier'
}

container_exists() {
  docker container inspect "$TEST_DATABASE_CONTAINER" >/dev/null 2>&1
}

verify_owned_container() {
  local label image running database_env user_env password_env binding
  label="$(docker inspect --format "{{index .Config.Labels \"$TEST_DATABASE_LABEL_KEY\"}}" "$TEST_DATABASE_CONTAINER")" ||
    fail "cannot inspect test PostgreSQL container $TEST_DATABASE_CONTAINER"
  image="$(docker inspect --format '{{.Config.Image}}' "$TEST_DATABASE_CONTAINER")" ||
    fail "cannot inspect test PostgreSQL image $TEST_DATABASE_CONTAINER"
  running="$(docker inspect --format '{{.State.Running}}' "$TEST_DATABASE_CONTAINER")" ||
    fail "cannot inspect test PostgreSQL state $TEST_DATABASE_CONTAINER"
  database_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$TEST_DATABASE_CONTAINER" |
    grep -Fxc "POSTGRES_DB=$TEST_DATABASE_NAME" || true)"
  user_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$TEST_DATABASE_CONTAINER" |
    grep -Fxc "POSTGRES_USER=$TEST_DATABASE_USER" || true)"
  password_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$TEST_DATABASE_CONTAINER" |
    grep -Fxc "POSTGRES_PASSWORD=$TEST_DATABASE_PASSWORD" || true)"
  [[ "$label" == "$TEST_DATABASE_LABEL_VALUE" ]] ||
    fail "container name is already in use by an unowned container: $TEST_DATABASE_CONTAINER"
  [[ "$image" == "$POSTGRES_IMAGE" ]] ||
    fail "owned test container has unexpected image: $image"
  [[ "$database_env" == 1 && "$user_env" == 1 && "$password_env" == 1 ]] ||
    fail 'owned test container database credentials/configuration do not match'
  [[ "$running" == true || "$running" == false ]] ||
    fail "cannot determine whether test PostgreSQL container is running"
  if [[ "$running" == false ]]; then
    docker start "$TEST_DATABASE_CONTAINER" >/dev/null ||
      fail "could not start retained test PostgreSQL container $TEST_DATABASE_CONTAINER"
  fi
  binding="$(docker inspect --format '{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostIp}}:{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}' "$TEST_DATABASE_CONTAINER")" ||
    fail "cannot inspect published port for test PostgreSQL container $TEST_DATABASE_CONTAINER"
  [[ "$binding" =~ ^127\.0\.0\.1:([0-9]{1,5})$ ]] ||
    fail 'owned test container must publish PostgreSQL only on a loopback host port'
  (( 10#${BASH_REMATCH[1]} >= 1 && 10#${BASH_REMATCH[1]} <= 65535 )) ||
    fail 'owned test container has an invalid mapped PostgreSQL port'
  TEST_DATABASE_PORT="${BASH_REMATCH[1]}"
}

prepare_test_database() {
  validate_database_user
  command -v docker >/dev/null 2>&1 || fail 'Docker is required when TEST_DATABASE_URL is not set'
  docker info >/dev/null 2>&1 || fail 'Docker is unavailable; refusing to run without the dedicated test database'
  [[ "$TEST_DATABASE_CONTAINER" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]] ||
    fail "invalid TEST_DATABASE_CONTAINER: $TEST_DATABASE_CONTAINER"

  if container_exists; then
    verify_owned_container
  else
    docker run --detach \
      --name "$TEST_DATABASE_CONTAINER" \
      --label "$TEST_DATABASE_LABEL_KEY=$TEST_DATABASE_LABEL_VALUE" \
      --publish '127.0.0.1::5432' \
      --env "POSTGRES_DB=$TEST_DATABASE_NAME" \
      --env "POSTGRES_USER=$TEST_DATABASE_USER" \
      --env "POSTGRES_PASSWORD=$TEST_DATABASE_PASSWORD" \
      --restart unless-stopped \
      "$POSTGRES_IMAGE" >/dev/null ||
      fail "could not provision owned test PostgreSQL container $TEST_DATABASE_CONTAINER"
    verify_owned_container
  fi

  local attempt database
  for attempt in {1..60}; do
    if docker exec "$TEST_DATABASE_CONTAINER" pg_isready -U "$TEST_DATABASE_USER" -d "$TEST_DATABASE_NAME" >/dev/null 2>&1; then
      database="$(docker exec "$TEST_DATABASE_CONTAINER" psql -U "$TEST_DATABASE_USER" -d "$TEST_DATABASE_NAME" -tAc 'SELECT current_database()' | tr -d '[:space:]')" ||
        fail 'could not verify the retained test PostgreSQL database identity'
      [[ "$database" == "$TEST_DATABASE_NAME" ]] ||
        fail "PostgreSQL connected to unexpected database '$database'; refusing to run tests"
      TEST_DATABASE_URL="jdbc:postgresql://127.0.0.1:${TEST_DATABASE_PORT}/${TEST_DATABASE_NAME}"
      export TEST_DATABASE_URL
      return 0
    fi
    sleep 1
  done
  fail "test PostgreSQL did not become ready in container $TEST_DATABASE_CONTAINER"
}

validate_database_user
if [[ -n "${TEST_DATABASE_URL:-}" ]]; then
  validate_database_url "$TEST_DATABASE_URL"
else
  prepare_test_database
fi

printf 'Running all module tests against dedicated database %s\n' "$TEST_DATABASE_NAME"
env -u DATABASE_URL \
  TEST_DATABASE_URL="$TEST_DATABASE_URL" \
  TEST_DATABASE_USER="$TEST_DATABASE_USER" \
  TEST_DATABASE_PASSWORD="$TEST_DATABASE_PASSWORD" \
  "$REPO_ROOT/gradlew" test --rerun-tasks --console=plain

backend_reports="$REPO_ROOT/backend/build/test-results/test"
mock_reports="$REPO_ROOT/mock-f1-service/build/test-results/test"
for module_reports in "$backend_reports" "$mock_reports"; do
  [[ -d "$module_reports" ]] || fail "Gradle did not produce test reports in $module_reports"
  compgen -G "$module_reports/*.xml" >/dev/null ||
    fail "Gradle did not produce JUnit XML reports in $module_reports"
done

integration_classes=(
  com.example.betting.services.SettlementPostgresTest
  com.example.betting.repositories.UserSeedPostgresTest
  com.example.betting.repositories.MarketQuotePostgresTest
  com.example.betting.services.BetPlacementPostgresTest
  com.example.betting.services.BetSettlementSafetyPostgresTest
  com.example.betting.services.BettingDurabilityPostgresTest
)
for class_name in "${integration_classes[@]}"; do
  report="$backend_reports/TEST-$class_name.xml"
  [[ -s "$report" ]] || fail "missing PostgreSQL integration report: $report"
  grep -Eq '<testsuite[^>]*tests="[1-9][0-9]*"' "$report" ||
    fail "PostgreSQL integration tests did not execute: $class_name"
  if grep -Eq '<testsuite[^>]*skipped="[1-9][0-9]*"|<skipped([[:space:]>])' "$report"; then
    fail "PostgreSQL integration tests were skipped: $class_name"
  fi
done

printf 'All module tests passed; all six PostgreSQL integration classes executed.\n'
