#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

HTPASSWD_IMAGE="${HTPASSWD_IMAGE:-httpd:2.4.71-alpine}"
READ_USER="${REGISTRY_READ_USER:-readonly}"
PUSH_USER="${REGISTRY_PUSH_USER:-publisher}"
MIN_PASSWORD_LENGTH="${MIN_PASSWORD_LENGTH:-12}"
DEFAULT_HTTPS_PORT="${REGISTRY_HTTPS_PORT:-443}"
PASSWORD_VALUE=""

error() {
  printf 'error: %s\n' "$1" >&2
  exit 1
}

trim() {
  printf '%s' "$1" | sed 's/^[[:space:]]*//;s/[[:space:]]*$//'
}

validate_username() {
  [[ "$1" =~ ^[A-Za-z0-9._-]+$ ]]
}

validate_domain() {
  local domain="$1"
  local pattern='^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$'
  [[ ${#domain} -le 253 && "$domain" =~ $pattern ]]
}

validate_email() {
  local email="$1"
  local pattern='^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  [[ "$email" =~ $pattern ]]
}

validate_https_port() {
  local port="$1"
  [[ "$port" =~ ^[0-9]{1,5}$ ]] && (( 10#$port >= 1 && 10#$port <= 65535 && 10#$port != 80 ))
}

password_bytes() {
  LC_ALL=C printf '%s' "$1" | wc -c | tr -d ' '
}

read_password_twice() {
  local label="$1"
  local password=""
  local confirmation=""
  local bytes=0

  while true; do
    IFS= read -r -s -p "$label: " password
    printf '\n'
    IFS= read -r -s -p "Confirm $label: " confirmation
    printf '\n'

    if [[ "$password" != "$confirmation" ]]; then
      printf 'Passwords do not match. Try again.\n' >&2
      continue
    fi

    bytes="$(password_bytes "$password")"
    if (( bytes < MIN_PASSWORD_LENGTH )); then
      printf 'Password must be at least %s bytes. Try again.\n' "$MIN_PASSWORD_LENGTH" >&2
      continue
    fi

    if (( bytes > 72 )); then
      printf 'Password must be at most 72 bytes because bcrypt truncates longer passwords. Try again.\n' >&2
      continue
    fi

    break
  done

  PASSWORD_VALUE="$password"
}

write_htpasswd_entry() {
  local username="$1"
  local password="$2"

  printf '%s\n' "$password" | docker run --rm -i --entrypoint htpasswd "$HTPASSWD_IMAGE" -Bni "$username"
}

upsert_env() {
  local key="$1"
  local value="$2"
  local file=".env"
  local temporary
  temporary="$(mktemp)"

  touch "$file"
  awk -v key="$key" -v value="$value" '
    BEGIN { replaced = 0 }
    index($0, key "=") == 1 {
      print key "=" value
      replaced = 1
      next
    }
    { print }
    END {
      if (!replaced) {
        print key "=" value
      }
    }
  ' "$file" > "$temporary"
  mv "$temporary" "$file"
}

command -v docker >/dev/null 2>&1 || error 'docker is required'
docker compose version >/dev/null 2>&1 || error 'docker compose is required'
validate_username "$READ_USER" || error "invalid read username '$READ_USER'; use letters, numbers, dot, underscore, or dash"
validate_username "$PUSH_USER" || error "invalid push username '$PUSH_USER'; use letters, numbers, dot, underscore, or dash"
[[ "$READ_USER" != "$PUSH_USER" ]] || error 'read and push usernames must be different'
[[ "$MIN_PASSWORD_LENGTH" =~ ^[0-9]+$ ]] || error 'MIN_PASSWORD_LENGTH must be numeric'
validate_https_port "$DEFAULT_HTTPS_PORT" || error "invalid REGISTRY_HTTPS_PORT '$DEFAULT_HTTPS_PORT'; use TCP port 1-65535 except 80"

printf 'Docker Registry setup\n'
printf 'Read username:  %s\n' "$READ_USER"
printf 'Push username:  %s\n\n' "$PUSH_USER"
printf 'Override usernames with REGISTRY_READ_USER and REGISTRY_PUSH_USER before running this script.\n\n'

while true; do
  read -r -p 'Domain name (for example registry.example.com): ' domain
  domain="$(trim "$domain" | tr '[:upper:]' '[:lower:]')"
  if validate_domain "$domain"; then
    break
  fi
  printf 'Enter a valid public DNS domain name.\n' >&2
done

while true; do
  read -r -p "Let's Encrypt email address: " email
  email="$(trim "$email")"
  if validate_email "$email"; then
    break
  fi
  printf 'Enter a valid email address.\n' >&2
done

while true; do
  read -r -p "HTTPS port [$DEFAULT_HTTPS_PORT]: " https_port
  https_port="$(trim "$https_port")"
  [[ -n "$https_port" ]] || https_port="$DEFAULT_HTTPS_PORT"
  if validate_https_port "$https_port"; then
    break
  fi
  printf 'Enter a TCP port from 1 through 65535. Port 80 is reserved for certificate issuance and renewal.\n' >&2
done
https_port=$((10#$https_port))

read_password_twice "password for read-only user '$READ_USER'"
READ_PASSWORD="$PASSWORD_VALUE"
read_password_twice "password for push user '$PUSH_USER'"
PUSH_PASSWORD="$PASSWORD_VALUE"
unset PASSWORD_VALUE

mkdir -p auth registry/data

if [[ -e auth/nginx.htpasswd || -e auth/nginx-push.htpasswd ]]; then
  printf '\nExisting authentication files will be replaced:\n'
  printf '  auth/nginx.htpasswd\n'
  printf '  auth/nginx-push.htpasswd\n'
  read -r -p "Type 'yes' to replace them: " replace_confirmation
  [[ "$replace_confirmation" == 'yes' ]] || error 'setup cancelled before replacing existing authentication files'
fi

printf '\nWriting registry credentials with bcrypt htpasswd entries...\n'
write_htpasswd_entry "$READ_USER" "$READ_PASSWORD" > auth/nginx.htpasswd
write_htpasswd_entry "$PUSH_USER" "$PUSH_PASSWORD" >> auth/nginx.htpasswd
# Write requests must pass both nginx authentication files. Keep the push user in
# nginx.htpasswd for read access and also add them to nginx-push.htpasswd.
write_htpasswd_entry "$PUSH_USER" "$PUSH_PASSWORD" > auth/nginx-push.htpasswd
chmod 644 auth/nginx.htpasswd auth/nginx-push.htpasswd
unset READ_PASSWORD PUSH_PASSWORD

registry_origin="https://$domain"
if (( https_port != 443 )); then
  registry_origin="$registry_origin:$https_port"
fi

printf 'Writing environment configuration to .env...\n'
upsert_env REGISTRY_DOMAIN "$domain"
upsert_env LETSENCRYPT_EMAIL "$email"
upsert_env REGISTRY_HTTPS_PORT "$https_port"
upsert_env VITE_DEV_REGISTRY_ORIGIN "$registry_origin"
if ! grep -q '^CERTBOT_STAGING=' .env 2>/dev/null; then
  upsert_env CERTBOT_STAGING false
fi
chmod 600 .env

printf '\nStarting Docker Compose for %s\n' "$registry_origin"
printf 'Certbot requires the domain to resolve here and inbound TCP port 80 to be reachable during issuance.\n\n'
REGISTRY_DOMAIN="$domain" LETSENCRYPT_EMAIL="$email" REGISTRY_HTTPS_PORT="$https_port" docker compose up -d --build

printf '\nSetup complete. Registry endpoint: %s\n' "$registry_origin"
printf 'Read-only login: %s\n' "$READ_USER"
printf 'Push/delete login: %s\n' "$PUSH_USER"
