#!/usr/bin/env bash
set -euo pipefail

if [[ "${REGISTRY_UPDATE_REEXECUTED:-}" == '1' ]]; then
  script_dir="${REGISTRY_UPDATE_PROJECT_DIR:-}"
  if [[ -z "$script_dir" ]]; then
    printf 'error: REGISTRY_UPDATE_PROJECT_DIR is missing\n' >&2
    exit 1
  fi
else
  script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
  script_path="$script_dir/$(basename -- "${BASH_SOURCE[0]}")"
fi
cd -- "$script_dir"

if [[ "${REGISTRY_UPDATE_REEXECUTED:-}" != '1' ]]; then
  script_copy="$(mktemp /tmp/docker-registry-update.XXXXXX)"
  cp "$script_path" "$script_copy"
  chmod 700 "$script_copy"
  export REGISTRY_UPDATE_REEXECUTED=1
  export REGISTRY_UPDATE_PROJECT_DIR="$script_dir"
  export REGISTRY_UPDATE_SCRIPT_COPY="$script_copy"
  exec bash "$script_copy" "$@"
fi

cleanup_script_copy() {
  if [[ "${REGISTRY_UPDATE_SCRIPT_COPY:-}" == "$0" ]]; then
    rm -f "$REGISTRY_UPDATE_SCRIPT_COPY"
  fi
}
trap cleanup_script_copy EXIT

error() {
  printf 'error: %s\n' "$1" >&2
  exit 1
}

warning() {
  printf 'warning: %s\n' "$1" >&2
}

info() {
  printf '%s\n' "$1"
}

env_value() {
  local key="$1"
  awk -v key="$key" '
    index($0, key "=") == 1 {
      print substr($0, length(key) + 2)
      exit
    }
  ' .env 2>/dev/null
}

trim() {
  printf '%s' "$1" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'
}

validate_https_port() {
  local port="$1"
  [[ "$port" =~ ^[0-9]{1,5}$ ]] && (( 10#$port >= 1 && 10#$port <= 65535 && 10#$port != 80 ))
}

require_running_service() {
  local service="$1"
  local container=""
  local status=""

  container="$(docker compose ps --all -q "$service" 2>/dev/null | head -n 1)"
  [[ -n "$container" ]] || error "service '$service' does not have a container"

  status="$(docker inspect -f '{{.State.Status}}' "$container" 2>/dev/null || true)"
  [[ "$status" == 'running' ]] || error "service '$service' is '$status', not running"
}

command -v git >/dev/null 2>&1 || error 'git is required'
command -v docker >/dev/null 2>&1 || error 'docker is required'
docker compose version >/dev/null 2>&1 || error 'docker compose is required'
command -v curl >/dev/null 2>&1 || error 'curl is required'

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || error 'this directory is not a Git working tree'
git remote get-url origin >/dev/null 2>&1 || error "Git remote 'origin' is required"

[[ -f .env ]] || error '.env is missing; run setup.sh before updating'
[[ -f auth/nginx.htpasswd ]] || error 'auth/nginx.htpasswd is missing; run setup.sh before updating'
[[ -f auth/nginx-push.htpasswd ]] || error 'auth/nginx-push.htpasswd is missing; run setup.sh before updating'
[[ -d registry/data ]] || error 'registry/data is missing; run setup.sh before updating'

https_port="$(trim "$(env_value REGISTRY_HTTPS_PORT)")"
[[ -n "$https_port" ]] || https_port='443'
validate_https_port "$https_port" || error "invalid REGISTRY_HTTPS_PORT '$https_port' in .env; use TCP port 1-65535 except 80"
https_port=$((10#$https_port))

branch="$(git symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
[[ -n "$branch" ]] || error 'cannot update from a detached HEAD; check out a branch first'

info 'Docker Registry update'
info "Branch: $branch"
info "HTTPS port: $https_port"
info 'Protected state such as .env, auth files, and registry data will not be modified.'
info 'Certificates are only updated by Certbot when renewal is due.'
info ''

if ! git diff --quiet || ! git diff --cached --quiet; then
  warning 'local tracked changes are present'
  git status --short
  if ! read -r -p "Type 'yes' to continue without discarding those changes: " change_confirmation; then
    error 'confirmation is required when local tracked changes are present'
  fi
  [[ "$change_confirmation" == 'yes' ]] || error 'update cancelled because local tracked changes are present'
fi

untracked_files="$(git ls-files --others --exclude-standard)"
if [[ -n "$untracked_files" ]]; then
  warning 'untracked files are present; the source update will stop if upstream needs to write one of those paths'
fi

info 'Fetching latest source...'
git fetch --prune origin

before_revision="$(git rev-parse HEAD)"
info 'Fast-forwarding source...'
git pull --ff-only
after_revision="$(git rev-parse HEAD)"

if [[ "$before_revision" == "$after_revision" ]]; then
  info 'Source is already up to date.'
else
  info "Source updated from ${before_revision:0:12} to ${after_revision:0:12}."
fi

info ''
info 'Pulling external service images...'
docker compose pull cert-init registry registry-stats

info ''
info 'Checking certificate renewal...'
docker compose up --force-recreate cert-init

info ''
info 'Rebuilding and restarting services...'
docker compose up -d --build

info ''
info 'Restarting nginx to load any renewed certificate...'
docker compose restart nginx

info ''
info 'Validating services...'
require_running_service registry
require_running_service registry-stats
require_running_service nginx

cert_container="$(docker compose ps --all -q cert-init 2>/dev/null | head -n 1)"
[[ -n "$cert_container" ]] || error "service 'cert-init' does not have a container"
cert_status="$(docker inspect -f '{{.State.Status}}' "$cert_container" 2>/dev/null || true)"
cert_exit_code="$(docker inspect -f '{{.State.ExitCode}}' "$cert_container" 2>/dev/null || true)"
[[ "$cert_status" == 'exited' && "$cert_exit_code" == '0' ]] || error "cert-init status is '$cert_status' with exit code '$cert_exit_code'"

info ''
docker compose ps --all

nginx_published_endpoint="$(docker compose port nginx 443 2>/dev/null | head -n 1 || true)"
nginx_published_endpoint="$(trim "$nginx_published_endpoint")"
nginx_published_port="${nginx_published_endpoint##*:}"
[[ "$nginx_published_port" == "$https_port" ]] || error "nginx publishes host port '$nginx_published_port', but REGISTRY_HTTPS_PORT is '$https_port'"

domain="$(trim "$(env_value REGISTRY_DOMAIN)")"
if [[ -n "$domain" ]]; then
  registry_origin="https://$domain"
  if (( https_port != 443 )); then
    registry_origin="$registry_origin:$https_port"
  fi

  info ''
  info "Checking HTTPS endpoint $registry_origin/v2/ ..."
  if http_status="$(curl -sS -o /dev/null -w '%{http_code}' --connect-timeout 10 --max-time 20 "$registry_origin/v2/" 2>/dev/null)"; then
    if [[ "$http_status" == '401' ]]; then
      info 'HTTPS endpoint is reachable and correctly requires authentication.'
    else
      warning "HTTPS endpoint returned HTTP $http_status; expected HTTP 401 without credentials"
    fi
  else
    warning 'HTTPS endpoint could not be reached from this machine; verify DNS, firewall rules, and container logs'
  fi
else
  warning 'REGISTRY_DOMAIN is not set in .env; skipping HTTPS endpoint check'
fi

info ''
info 'Update complete.'
info 'If warnings appeared, inspect logs with: docker compose logs --tail=50 cert-init registry registry-stats nginx'
