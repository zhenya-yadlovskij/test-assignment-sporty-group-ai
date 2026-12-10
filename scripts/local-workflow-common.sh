#!/usr/bin/env bash

workflow_fail() {
  printf 'local workflow: %s\n' "$*" >&2
  return 1
}

workflow_init() {
  WORKFLOW_ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)"
  LOCAL_POSTGRES_CONTAINER="${LOCAL_POSTGRES_CONTAINER:-f1-local-postgres}"
  LOCAL_POSTGRES_DB="${LOCAL_POSTGRES_DB:-f1_betting}"
  LOCAL_POSTGRES_PORT="${LOCAL_POSTGRES_PORT:-5432}"
  DATABASE_USER="${DATABASE_USER:-f1}"
  DATABASE_PASSWORD="${DATABASE_PASSWORD:-f1}"
  BACKEND_PORT="${BACKEND_PORT:-8080}"
  MOCK_F1_PORT="${MOCK_F1_PORT:-8081}"
  DATABASE_URL="${DATABASE_URL:-jdbc:postgresql://127.0.0.1:${LOCAL_POSTGRES_PORT}/${LOCAL_POSTGRES_DB}}"
  WORKFLOW_LABEL_KEY='com.sporty-group.local-workflow'
  WORKFLOW_LABEL_VALUE='start-local'
  POSTGRES_IMAGE='postgres:16-alpine'

  if [[ -n "${LOCAL_WORKFLOW_STATE_DIR:-}" ]]; then
    WORKFLOW_STATE_DIR="$LOCAL_WORKFLOW_STATE_DIR"
  elif [[ "$LOCAL_POSTGRES_CONTAINER" == f1-startup-acceptance-* ]]; then
    WORKFLOW_STATE_DIR="${HOME:?HOME must be set}/.local/state/f1-local-workflow/$LOCAL_POSTGRES_CONTAINER"
  else
    WORKFLOW_STATE_DIR="${HOME:?HOME must be set}/.local/state/f1-local-workflow"
  fi
}

workflow_validate_configuration() {
  [[ "$LOCAL_POSTGRES_CONTAINER" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]] ||
    workflow_fail "invalid LOCAL_POSTGRES_CONTAINER: $LOCAL_POSTGRES_CONTAINER"
  [[ "$LOCAL_POSTGRES_DB" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]] ||
    workflow_fail "invalid LOCAL_POSTGRES_DB: $LOCAL_POSTGRES_DB"
  [[ "$DATABASE_USER" =~ ^[a-zA-Z_][a-zA-Z0-9_]*$ ]] ||
    workflow_fail "invalid DATABASE_USER: $DATABASE_USER"
  for port_name in LOCAL_POSTGRES_PORT BACKEND_PORT MOCK_F1_PORT; do
    port_value="${!port_name}"
    [[ "$port_value" =~ ^[0-9]{1,5}$ ]] ||
      workflow_fail "$port_name must be a TCP port from 1 to 65535: $port_value"
    (( 10#$port_value >= 1 && 10#$port_value <= 65535 )) ||
      workflow_fail "$port_name must be a TCP port from 1 to 65535: $port_value"
  done
  [[ "$LOCAL_POSTGRES_PORT" != "$BACKEND_PORT" &&
     "$LOCAL_POSTGRES_PORT" != "$MOCK_F1_PORT" &&
     "$BACKEND_PORT" != "$MOCK_F1_PORT" ]] ||
    workflow_fail "PostgreSQL, backend, and mock service ports must be distinct"

  EXPECTED_DATABASE_URL="jdbc:postgresql://127.0.0.1:${LOCAL_POSTGRES_PORT}/${LOCAL_POSTGRES_DB}"
  [[ "$DATABASE_URL" == "$EXPECTED_DATABASE_URL" ]] ||
    workflow_fail "DATABASE_URL must target this workflow's loopback PostgreSQL port and LOCAL_POSTGRES_DB; refusing '$DATABASE_URL'"
  [[ "$LOCAL_POSTGRES_DB" != f1_betting || "$LOCAL_POSTGRES_CONTAINER" == f1-local-postgres ]] ||
    workflow_fail "the f1_betting database may only be used by the default owned container f1-local-postgres"
}

workflow_prepare_state() {
  umask 077
  mkdir -p -- "$WORKFLOW_STATE_DIR"
  WORKFLOW_STATE_DIR="$(cd -- "$WORKFLOW_STATE_DIR" && pwd -P)"
  WORKFLOW_STATE_OWNER="$WORKFLOW_STATE_DIR/workflow.owner"
  expected="$(workflow_state_owner_contents)"
  if [[ -L "$WORKFLOW_STATE_OWNER" ]]; then
    workflow_fail "state owner record must not be a symlink: $WORKFLOW_STATE_OWNER"
  elif [[ -e "$WORKFLOW_STATE_OWNER" ]]; then
    actual="$(cat -- "$WORKFLOW_STATE_OWNER")"
    [[ "$actual" == "$expected" ]] ||
      workflow_fail "state directory belongs to a different workflow configuration: $WORKFLOW_STATE_DIR"
  else
    shopt -s nullglob dotglob
    entries=("$WORKFLOW_STATE_DIR"/*)
    shopt -u nullglob dotglob
    ((${#entries[@]} == 0)) ||
      workflow_fail "refusing to adopt a non-empty state directory without an owner record: $WORKFLOW_STATE_DIR"
    workflow_atomic_write "$WORKFLOW_STATE_OWNER" "$expected"
  fi
}

workflow_state_owner_contents() {
  printf '%s\n' \
    'version=1' \
    "root=$WORKFLOW_ROOT" \
    "container=$LOCAL_POSTGRES_CONTAINER" \
    "label=$WORKFLOW_LABEL_KEY=$WORKFLOW_LABEL_VALUE" \
    "database=$LOCAL_POSTGRES_DB" \
    "database_user=$DATABASE_USER" \
    "postgres_port=$LOCAL_POSTGRES_PORT" \
    "backend_port=$BACKEND_PORT" \
    "mock_port=$MOCK_F1_PORT" \
    "database_url=$DATABASE_URL"
}

workflow_atomic_write() {
  local destination="$1"
  local contents="$2"
  local temporary="${destination}.tmp.$$"
  printf '%s\n' "$contents" >"$temporary"
  mv -f -- "$temporary" "$destination"
}

workflow_require_tools() {
  local tool
  for tool in java docker curl ps grep id nohup setsid tail sleep tr; do
    command -v "$tool" >/dev/null 2>&1 || workflow_fail "required command not found on PATH: $tool"
  done
  [[ -x "$WORKFLOW_ROOT/gradlew" ]] || workflow_fail "Gradle wrapper is not executable: $WORKFLOW_ROOT/gradlew"
}

workflow_container_exists() {
  docker container inspect "$LOCAL_POSTGRES_CONTAINER" >/dev/null 2>&1
}

workflow_verify_container() {
  local label image running database_env user_env port_binding
  label="$(docker inspect --format "{{index .Config.Labels \"$WORKFLOW_LABEL_KEY\"}}" "$LOCAL_POSTGRES_CONTAINER")" ||
    workflow_fail "cannot inspect PostgreSQL container $LOCAL_POSTGRES_CONTAINER"
  image="$(docker inspect --format '{{.Config.Image}}' "$LOCAL_POSTGRES_CONTAINER")" ||
    workflow_fail "cannot inspect PostgreSQL image for $LOCAL_POSTGRES_CONTAINER"
  running="$(docker inspect --format '{{.State.Running}}' "$LOCAL_POSTGRES_CONTAINER")" ||
    workflow_fail "cannot inspect PostgreSQL state for $LOCAL_POSTGRES_CONTAINER"
  database_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$LOCAL_POSTGRES_CONTAINER" |
    grep -Fxc "POSTGRES_DB=$LOCAL_POSTGRES_DB" || true)"
  user_env="$(docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$LOCAL_POSTGRES_CONTAINER" |
    grep -Fxc "POSTGRES_USER=$DATABASE_USER" || true)"
  port_binding="$(docker inspect --format '{{(index (index .HostConfig.PortBindings "5432/tcp") 0).HostIp}}:{{(index (index .HostConfig.PortBindings "5432/tcp") 0).HostPort}}' "$LOCAL_POSTGRES_CONTAINER")" ||
    workflow_fail "cannot inspect published PostgreSQL port for $LOCAL_POSTGRES_CONTAINER"

  [[ "$label" == "$WORKFLOW_LABEL_VALUE" ]] ||
    workflow_fail "container name is already in use by an unowned container: $LOCAL_POSTGRES_CONTAINER"
  [[ "$image" == "$POSTGRES_IMAGE" ]] ||
    workflow_fail "owned container has unexpected image '$image': $LOCAL_POSTGRES_CONTAINER"
  [[ "$database_env" == 1 && "$user_env" == 1 ]] ||
    workflow_fail "owned container database/user configuration does not match the requested workflow"
  [[ "$port_binding" == "127.0.0.1:$LOCAL_POSTGRES_PORT" ]] ||
    workflow_fail "owned container port mapping does not match 127.0.0.1:$LOCAL_POSTGRES_PORT"
  [[ "$running" == true || "$running" == false ]] ||
    workflow_fail "could not determine whether PostgreSQL container is running: $LOCAL_POSTGRES_CONTAINER"
}

workflow_wait_for_postgres() {
  local attempt
  for attempt in {1..60}; do
    if docker exec "$LOCAL_POSTGRES_CONTAINER" pg_isready -U "$DATABASE_USER" -d "$LOCAL_POSTGRES_DB" >/dev/null 2>&1; then
      docker exec "$LOCAL_POSTGRES_CONTAINER" psql -U "$DATABASE_USER" -d "$LOCAL_POSTGRES_DB" -tAc 'SELECT 1' >/dev/null ||
        workflow_fail "PostgreSQL is accepting connections but database $LOCAL_POSTGRES_DB is unavailable"
      return 0
    fi
    sleep 1
  done
  workflow_fail "PostgreSQL did not become ready in container $LOCAL_POSTGRES_CONTAINER"
}

workflow_service_owner_contents() {
  local service="$1" pid="$2" jar="$3" port="$4" upstream="$5"
  printf '%s\n' \
    "service=$service" \
    "pid=$pid" \
    "jar=$jar" \
    "port=$port" \
    "upstream=$upstream" \
    "root=$WORKFLOW_ROOT" \
    "container=$LOCAL_POSTGRES_CONTAINER" \
    "database=$LOCAL_POSTGRES_DB" \
    "database_url=$DATABASE_URL"
}

workflow_verify_owned_pid() {
  local service="$1" pid="$2" jar="$3" port="$4" upstream="$5"
  local actual_owner actual_uid command_line expected_owner
  [[ "$pid" =~ ^[0-9]+$ ]] || workflow_fail "invalid $service PID record"
  kill -0 "$pid" 2>/dev/null || workflow_fail "$service process $pid is not running"
  expected_owner="$(workflow_service_owner_contents "$service" "$pid" "$jar" "$port" "$upstream")"
  [[ -f "$WORKFLOW_STATE_DIR/$service.owner" && ! -L "$WORKFLOW_STATE_DIR/$service.owner" ]] ||
    workflow_fail "missing or unsafe owner record for $service"
  actual_owner="$(cat -- "$WORKFLOW_STATE_DIR/$service.owner")"
  [[ "$actual_owner" == "$expected_owner" ]] ||
    workflow_fail "$service PID owner record does not match the current workflow"
  actual_uid="$(ps -o uid= -p "$pid" | tr -d '[:space:]')"
  [[ "$actual_uid" == "$(id -u)" ]] || workflow_fail "$service PID $pid belongs to another user"
  command_line="$(ps -o args= -p "$pid")"
  [[ "$command_line" == *"-jar $jar"* ]] ||
    workflow_fail "$service PID $pid is not running the expected jar $jar"
}

workflow_service_pid() {
  local service="$1" jar="$2" port="$3" upstream="$4"
  local pid_file="$WORKFLOW_STATE_DIR/$service.pid"
  local owner_file="$WORKFLOW_STATE_DIR/$service.owner"
  local pid expected_owner actual_owner
  if [[ ! -e "$pid_file" ]]; then
    [[ ! -e "$owner_file" ]] || workflow_fail "owner record exists without PID for $service; refusing to adopt it"
    return 1
  fi
  [[ -f "$pid_file" && ! -L "$pid_file" ]] || workflow_fail "unsafe PID file for $service"
  pid="$(cat -- "$pid_file")"
  [[ "$pid" =~ ^[0-9]+$ ]] || workflow_fail "invalid PID in $pid_file"
  expected_owner="$(workflow_service_owner_contents "$service" "$pid" "$jar" "$port" "$upstream")"
  [[ -f "$owner_file" && ! -L "$owner_file" ]] || workflow_fail "missing owner record for $service"
  actual_owner="$(cat -- "$owner_file")"
  [[ "$actual_owner" == "$expected_owner" ]] ||
    workflow_fail "$service process record does not match expected jar, port, or database configuration"
  if kill -0 "$pid" 2>/dev/null; then
    workflow_verify_owned_pid "$service" "$pid" "$jar" "$port" "$upstream"
    printf '%s\n' "$pid"
    return 0
  fi
  rm -f -- "$pid_file" "$owner_file"
  return 1
}

workflow_port_is_open() {
  (exec 3<>"/dev/tcp/127.0.0.1/$1") >/dev/null 2>&1
}

workflow_http_status() {
  curl --silent --show-error --output /dev/null --max-time 2 --write-out '%{http_code}' "$1" 2>/dev/null || true
}

workflow_wait_for_service() {
  local service="$1" pid="$2" jar="$3" port="$4" upstream="$5" url="$6"
  local attempt status
  for attempt in {1..60}; do
    workflow_verify_owned_pid "$service" "$pid" "$jar" "$port" "$upstream" || return 1
    status="$(workflow_http_status "$url")"
    [[ "$status" == 200 ]] && return 0
    sleep 1
  done
  workflow_fail "$service did not become ready at $url; see $WORKFLOW_STATE_DIR/$service.log"
}

workflow_stop_service_process() {
  local service="$1" pid="$2" jar="$3" port="$4" upstream="$5"
  local attempt
  workflow_verify_owned_pid "$service" "$pid" "$jar" "$port" "$upstream"
  kill -TERM "$pid"
  for attempt in {1..20}; do
    if ! kill -0 "$pid" 2>/dev/null; then
      rm -f -- "$WORKFLOW_STATE_DIR/$service.pid" "$WORKFLOW_STATE_DIR/$service.owner"
      return 0
    fi
    sleep 1
  done
  workflow_verify_owned_pid "$service" "$pid" "$jar" "$port" "$upstream"
  kill -KILL "$pid"
  for attempt in {1..5}; do
    if ! kill -0 "$pid" 2>/dev/null; then
      rm -f -- "$WORKFLOW_STATE_DIR/$service.pid" "$WORKFLOW_STATE_DIR/$service.owner"
      return 0
    fi
    sleep 1
  done
  workflow_fail "$service process $pid did not stop"
}
