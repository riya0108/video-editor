#!/usr/bin/env bash
# Deploys Clipbench to an Oracle Cloud (Ubuntu) server over SSH — see DEPLOY.md. Run it again for every update.
#
#   bash scripts/oracle-deploy.sh ubuntu@SERVER_IP path/to/ssh-key
#   bash scripts/oracle-deploy.sh --stage DIR      # only prepare the files in DIR (nothing is sent)
#
# Builds the site here with Docker (it must be running) for the server's processor type, then sends the finished image
# and the settings the server needs from .env. Oracle's small free servers (1 GB) can run the site but not build it.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."

[ $# -eq 2 ] || { sed -n '4,5p' "$0" | sed 's/^# *//'; exit 1; }
[ -f .env ] || { echo ".env is missing."; exit 1; }

# Written out as names, so a new line in .env never reaches the server by accident.
SERVER_KEYS='CLOUD_DATABASE_URL|PUBLIC_SUPABASE_URL|PUBLIC_SUPABASE_PUBLISHABLE_KEY|SUPABASE_SECRET_KEY|TURNSTILE_SECRET_KEY|CLOUD_ADMIN_TOKEN|ANON_KEY_SALT|CLOUD_SIGNUP_CREDITS|CLOUD_MAX_ACTIVE_JOBS|ANTHROPIC_API_KEY|RAZORPAY_[A-Z_]+|PEXELS_API_KEY|PIXABAY_API_KEY|COVERR_API_KEY|STOCK_PROXY_SECRET'
BUILD_KEYS='PUBLIC_SUPABASE_URL|PUBLIC_SUPABASE_PUBLISHABLE_KEY|PUBLIC_TURNSTILE_SITE_KEY|PUBLIC_CONTACT_EMAIL|PUBLIC_CONTACT_PHONE|PUBLIC_OPERATOR_NAME|PUBLIC_OPERATOR_ADDRESS|PUBLIC_SUPPORT_HOURS|PUBLIC_GRIEVANCE_OFFICER'

stage() {
  mkdir -p "$1/supabase"
  rsync -a --exclude '._*' --exclude '.DS_Store' --exclude '.env*' \
    package.json package-lock.json astro.config.mjs tsconfig.json server.mjs Dockerfile .dockerignore \
    src public scripts licenses "$1/"
  cp supabase/prod-ca-2021.crt "$1/supabase/"
  mkdir -p "$1/server"
  cp deploy/oracle/compose.yml "$1/server/"
  grep -E "^(${SERVER_KEYS})=.+" .env > "$1/server/server.env"
  # Quotes around a value are for .env readers; Docker would take them as part of the value.
  grep -E "^(${BUILD_KEYS})=.+" .env | sed -E 's/^([A-Z_]+)="(.*)"$/\1=\2/' > "$1/.env"
  grep -E '^CLOUDFLARE_TUNNEL_TOKEN=.+' .env | sed 's/^CLOUDFLARE_//' > "$1/server/tunnel.env" || true
}

if [ "$1" = "--stage" ]; then stage "$2"; echo "Prepared in $2"; exit 0; fi

HOST="$1" KEY="$2"
grep -qE '^CLOUDFLARE_TUNNEL_TOKEN=.+' .env || { echo "Add CLOUDFLARE_TUNNEL_TOKEN to .env first (DEPLOY.md, step 3)."; exit 1; }
docker info >/dev/null 2>&1 || { echo "Start Docker Desktop first."; exit 1; }
chmod 600 "$KEY" 2>/dev/null || true
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30)
dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
stage "$dir"

echo "== Preparing the server"
"${SSH[@]}" "$HOST" 'bash -s' < deploy/oracle/setup-server.sh
case "$("${SSH[@]}" "$HOST" uname -m)" in
  x86_64) platform=linux/amd64 ;;
  aarch64) platform=linux/arm64 ;;
  *) echo "Unknown server processor type."; exit 1 ;;
esac

echo "== Building for $platform (the first build takes a while)"
args=()
while IFS= read -r line; do args+=(--build-arg "$line"); done < "$dir/.env"
docker buildx build --platform "$platform" "${args[@]}" -t clipbench --load "$dir"

echo "== Sending Clipbench"
docker save clipbench | gzip -1 | "${SSH[@]}" "$HOST" 'gunzip | sudo docker load'
rsync -az --delete -e "ssh -i \"$KEY\"" "$dir/server/" "$HOST:clipbench/"

echo "== Starting"
"${SSH[@]}" "$HOST" 'cd clipbench && sudo docker compose up -d --wait --remove-orphans && sudo docker image prune -f >/dev/null && sudo docker compose ps'
echo "Done."
