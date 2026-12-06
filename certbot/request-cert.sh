#!/bin/sh
set -eu

if [ -z "${REGISTRY_DOMAIN:-}" ]; then
  echo "REGISTRY_DOMAIN is required." >&2
  exit 1
fi

certificate_dir="/etc/letsencrypt/live/${REGISTRY_DOMAIN}"
fullchain="${certificate_dir}/fullchain.pem"
privkey="${certificate_dir}/privkey.pem"

if [ -s "$fullchain" ] && [ -s "$privkey" ]; then
  renewal_config="/etc/letsencrypt/renewal/${REGISTRY_DOMAIN}.conf"
  if [ -f "$renewal_config" ]; then
    echo "Certificate for ${REGISTRY_DOMAIN} already exists; checking whether renewal is due."
    certbot renew \
      --cert-name "$REGISTRY_DOMAIN" \
      --standalone \
      --http-01-port 80 \
      --non-interactive
  else
    echo "Certificate for ${REGISTRY_DOMAIN} already exists but has no Certbot renewal configuration; using it as-is."
  fi
  exit 0
fi

if [ -z "${LETSENCRYPT_EMAIL:-}" ]; then
  echo "LETSENCRYPT_EMAIL is required when requesting a new certificate." >&2
  echo "Set it in .env before starting cert-init." >&2
  exit 1
fi

set -- \
  certonly \
  --standalone \
  --non-interactive \
  --agree-tos \
  --email "$LETSENCRYPT_EMAIL" \
  --domain "$REGISTRY_DOMAIN" \
  --cert-name "$REGISTRY_DOMAIN" \
  --preferred-challenges http \
  --http-01-port 80

case "${CERTBOT_STAGING:-false}" in
  true|TRUE|yes|YES|1)
    set -- "$@" --staging
    echo "Using the Let's Encrypt staging environment."
    ;;
esac

echo "Requesting a Let's Encrypt certificate for ${REGISTRY_DOMAIN}."
echo "The domain must resolve to this host and inbound TCP port 80 must be reachable from the internet."

certbot "$@"

if [ ! -s "$fullchain" ] || [ ! -s "$privkey" ]; then
  echo "Certbot completed, but the expected certificate files were not found in ${certificate_dir}." >&2
  exit 1
fi

echo "Certificate for ${REGISTRY_DOMAIN} is available at ${certificate_dir}."
