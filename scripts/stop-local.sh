#!/usr/bin/env bash
set -Eeuo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
# shellcheck source=local-workflow-common.sh
source "$SCRIPT_DIR/local-workflow-common.sh"

explicit_container="${LOCAL_POSTGRES_CONTAINER+x}"
explicit_database="${LOCAL_POSTGRES_DB+x}"
explicit_postgres_port="${LOCAL_POSTGRES_PORT+x}"
explicit_backend_port="${BACKEND_PORT+x}"
explicit_mock_port="${MOCK_F1_PORT+x}"
explicit_database_url="${DATABASE_URL+x}"
explicit_database_user="${DATABASE_USER+x}"

workflow_init
owner_file="$WORKFLOW_STATE_DIR/workflow.owner"
if [[ ! -f "$owner_file" ]]; then
  printf 'No owned local workflow state found at %s; nothing to stop.\n' "$WORKFLOW_STATE_DIR"
  exit 0
fi

saved_root=''
saved_container=''
saved_database=''
saved_database_user=''
saved_postgres_port=''
saved_backend_port=''
saved_mock_port=''
saved_database_url=''
while IFS= read -r line || [[ -n "$line" ]]; do
  case "$line" in
    root=*) saved_root="${line#root=}" ;;
    container=*) saved_container="${line#container=}" ;;
    database=*) saved_database="${line#database=}" ;;
    database_user=*) saved_database_user="${line#database_user=}" ;;
    postgres_port=*) saved_postgres_port="${line#postgres_port=}" ;;
    backend_port=*) saved_backend_port="${line#backend_port=}" ;;
    mock_port=*) saved_mock_port="${line#mock_port=}" ;;
    database_url=*) saved_database_url="${line#database_url=}" ;;
  esac
done <"$owner_file"
[[ "$saved_root" == "$WORKFLOW_ROOT" ]] ||
  workflow_fail "state directory belongs to a different repository: $WORKFLOW_STATE_DIR"

[[ -n "$explicit_container" ]] || LOCAL_POSTGRES_CONTAINER="$saved_container"
[[ -n "$explicit_database" ]] || LOCAL_POSTGRES_DB="$saved_database"
[[ -n "$explicit_database_user" ]] || DATABASE_USER="$saved_database_user"
[[ -n "$explicit_postgres_port" ]] || LOCAL_POSTGRES_PORT="$saved_postgres_port"
[[ -n "$explicit_backend_port" ]] || BACKEND_PORT="$saved_backend_port"
[[ -n "$explicit_mock_port" ]] || MOCK_F1_PORT="$saved_mock_port"
[[ -n "$explicit_database_url" ]] || DATABASE_URL="$saved_database_url"
workflow_validate_configuration

[[ "$(cat -- "$owner_file")" == "$(workflow_state_owner_contents)" ]] ||
  workflow_fail "state owner record does not match the requested workflow configuration"
workflow_require_tools

stop_service() {
  local service="$1" jar="$2" port="$3" upstream="$4"
  local pid_file="$WORKFLOW_STATE_DIR/$service.pid"
  local owner_record="$WORKFLOW_STATE_DIR/$service.owner"
  local pid expected_owner actual_owner
  if [[ ! -e "$pid_file" ]]; then
    [[ ! -e "$owner_record" ]] || workflow_fail "$service owner record exists without its PID; refusing to guess ownership"
    return 0
  fi
  [[ -f "$pid_file" && ! -L "$pid_file" ]] || workflow_fail "unsafe PID file for $service"
  pid="$(cat -- "$pid_file")"
  [[ "$pid" =~ ^[0-9]+$ ]] || workflow_fail "invalid PID in $pid_file"
  expected_owner="$(workflow_service_owner_contents "$service" "$pid" "$jar" "$port" "$upstream")"
  [[ -f "$owner_record" && ! -L "$owner_record" ]] || workflow_fail "missing owner record for $service"
  actual_owner="$(cat -- "$owner_record")"
  [[ "$actual_owner" == "$expected_owner" ]] ||
    workflow_fail "$service PID owner record does not match the requested workflow"
  if kill -0 "$pid" 2>/dev/null; then
    workflow_stop_service_process "$service" "$pid" "$jar" "$port" "$upstream"
    printf 'Stopped owned %s service (pid %s).\n' "$service" "$pid"
  else
    rm -f -- "$pid_file" "$owner_record"
  fi
}

stop_service backend \
  "$WORKFLOW_ROOT/backend/build/libs/backend.jar" \
  "$BACKEND_PORT" "http://127.0.0.1:$MOCK_F1_PORT"
stop_service mock-f1 \
  "$WORKFLOW_ROOT/mock-f1-service/build/libs/mock-f1-service.jar" \
  "$MOCK_F1_PORT" ''

if workflow_container_exists; then
  workflow_verify_container
  container_running="$(docker inspect --format '{{.State.Running}}' "$LOCAL_POSTGRES_CONTAINER")"
  if [[ "$container_running" == true ]]; then
    docker stop "$LOCAL_POSTGRES_CONTAINER" >/dev/null
    printf 'Stopped owned PostgreSQL container %s. Data was retained.\n' "$LOCAL_POSTGRES_CONTAINER"
  else
    printf 'Owned PostgreSQL container %s is already stopped. Data was retained.\n' "$LOCAL_POSTGRES_CONTAINER"
  fi
else
  printf 'Owned PostgreSQL container %s is absent. No database was removed.\n' "$LOCAL_POSTGRES_CONTAINER"
fi
