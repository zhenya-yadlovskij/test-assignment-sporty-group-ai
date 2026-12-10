#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
# shellcheck source=local-workflow-common.sh
source "$SCRIPT_DIR/local-workflow-common.sh"

workflow_init
workflow_validate_configuration
workflow_require_tools

if [[ "$LOCAL_POSTGRES_DB" == f1_betting && "$LOCAL_POSTGRES_CONTAINER" != f1-local-postgres ]]; then
  workflow_fail "refusing to use f1_betting outside the default workflow-owned container"
fi

STARTED_SERVICES=()

cleanup_started_services() {
  local exit_status="$1" service pid_file pid jar port upstream
  (( exit_status == 0 )) && return 0
  for service in "${STARTED_SERVICES[@]}"; do
    pid_file="$WORKFLOW_STATE_DIR/$service.pid"
    [[ -f "$pid_file" ]] || continue
    pid="$(cat -- "$pid_file" 2>/dev/null || true)"
    case "$service" in
      mock-f1)
        jar="$WORKFLOW_ROOT/mock-f1-service/build/libs/mock-f1-service.jar"
        port="$MOCK_F1_PORT"
        upstream=''
        ;;
      backend)
        jar="$WORKFLOW_ROOT/backend/build/libs/backend.jar"
        port="$BACKEND_PORT"
        upstream="http://127.0.0.1:$MOCK_F1_PORT"
        ;;
      *) continue ;;
    esac
    if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null; then
      workflow_stop_service_process "$service" "$pid" "$jar" "$port" "$upstream" ||
        printf 'local workflow: could not safely stop newly started %s process %s\n' "$service" "$pid" >&2
    else
      workflow_service_pid "$service" "$jar" "$port" "$upstream" >/dev/null 2>&1 || true
    fi
  done
}
trap 'cleanup_started_services "$?"' EXIT

workflow_prepare_state

java_version_output="$(java -version 2>&1)"
if ! grep -Eq '(^|[[:space:]])(openjdk|java) version "25([.]|")|(^|[[:space:]])openjdk 25([.]|[[:space:]])' <<<"$java_version_output"; then
  workflow_fail "Java 25 is required; found: $java_version_output"
fi

if workflow_port_is_open "$LOCAL_POSTGRES_PORT" && ! workflow_container_exists; then
  workflow_fail "PostgreSQL port $LOCAL_POSTGRES_PORT is already in use by an unowned process"
fi

"$WORKFLOW_ROOT/gradlew" :backend:bootJar :mock-f1-service:bootJar --console=plain

if workflow_container_exists; then
  workflow_verify_container
  container_running="$(docker inspect --format '{{.State.Running}}' "$LOCAL_POSTGRES_CONTAINER")"
  if [[ "$container_running" == false ]]; then
    docker start "$LOCAL_POSTGRES_CONTAINER" >/dev/null
  fi
else
  if workflow_port_is_open "$LOCAL_POSTGRES_PORT"; then
    workflow_fail "PostgreSQL loopback port $LOCAL_POSTGRES_PORT is occupied; refusing to use an unrelated database"
  fi
  docker run --detach \
    --name "$LOCAL_POSTGRES_CONTAINER" \
    --label "$WORKFLOW_LABEL_KEY=$WORKFLOW_LABEL_VALUE" \
    --publish "127.0.0.1:${LOCAL_POSTGRES_PORT}:5432" \
    --env "POSTGRES_DB=$LOCAL_POSTGRES_DB" \
    --env "POSTGRES_USER=$DATABASE_USER" \
    --env "POSTGRES_PASSWORD=$DATABASE_PASSWORD" \
    --restart unless-stopped \
    "$POSTGRES_IMAGE"
  workflow_verify_container
fi

workflow_wait_for_postgres

start_service() {
  local service="$1" jar="$2" port="$3" upstream="$4" url="$5"
  local pid logfile pid_file owner_file
  if pid="$(workflow_service_pid "$service" "$jar" "$port" "$upstream")"; then
    workflow_wait_for_service "$service" "$pid" "$jar" "$port" "$upstream" "$url"
    printf 'Reusing owned %s service (pid %s) at %s\n' "$service" "$pid" "$url"
    return 0
  fi
  if workflow_port_is_open "$port"; then
    workflow_fail "$service port $port is already in use by an unowned process; refusing to kill or adopt it"
  fi

  logfile="$WORKFLOW_STATE_DIR/$service.log"
  pid_file="$WORKFLOW_STATE_DIR/$service.pid"
  owner_file="$WORKFLOW_STATE_DIR/$service.owner"
  case "$service" in
    mock-f1)
      nohup setsid env "MOCK_F1_PORT=$MOCK_F1_PORT" \
        java -jar "$jar" >"$logfile" 2>&1 </dev/null &
      ;;
    backend)
      nohup setsid env \
        "BACKEND_PORT=$BACKEND_PORT" \
        "DATABASE_URL=$DATABASE_URL" \
        "DATABASE_USER=$DATABASE_USER" \
        "DATABASE_PASSWORD=$DATABASE_PASSWORD" \
        "F1_SERVICE_URL=$upstream" \
        java -jar "$jar" >"$logfile" 2>&1 </dev/null &
      ;;
    *) workflow_fail "unknown service: $service" ;;
  esac
  pid=$!
  workflow_atomic_write "$owner_file" \
    "$(workflow_service_owner_contents "$service" "$pid" "$jar" "$port" "$upstream")"
  workflow_atomic_write "$pid_file" "$pid"
  STARTED_SERVICES+=("$service")

  if ! workflow_wait_for_service "$service" "$pid" "$jar" "$port" "$upstream" "$url"; then
    printf 'local workflow: %s failed to start; last log lines:\n' "$service" >&2
    tail -n 40 "$logfile" >&2 || true
    return 1
  fi
  printf 'Started owned %s service (pid %s) at %s\n' "$service" "$pid" "$url"
}

start_service \
  mock-f1 \
  "$WORKFLOW_ROOT/mock-f1-service/build/libs/mock-f1-service.jar" \
  "$MOCK_F1_PORT" '' \
  "http://127.0.0.1:$MOCK_F1_PORT/api/sessions"
start_service \
  backend \
  "$WORKFLOW_ROOT/backend/build/libs/backend.jar" \
  "$BACKEND_PORT" "http://127.0.0.1:$MOCK_F1_PORT" \
  "http://127.0.0.1:$BACKEND_PORT/api/events"

printf 'PostgreSQL is ready in owned container %s on 127.0.0.1:%s (database %s).\n' \
  "$LOCAL_POSTGRES_CONTAINER" "$LOCAL_POSTGRES_PORT" "$LOCAL_POSTGRES_DB"
printf 'Local services remain running. State and logs: %s\n' "$WORKFLOW_STATE_DIR"
