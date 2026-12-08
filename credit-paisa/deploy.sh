#!/usr/bin/env bash
# Credit Paisa — put the whole thing on a server, with HTTPS, in one command.
#
#   ./deploy.sh
#
# Run it on the server, from inside this folder. The first run asks for your
# three addresses and an email, writes .env, and starts everything. Every run
# after that just rebuilds and restarts — no questions.
set -euo pipefail

cd "$(dirname "$0")"
ENV_FILE=.env
COMPOSE="docker compose -f docker-compose.prod.yml"

bold() { printf '\033[1m%s\033[0m\n' "$1"; }
die()  { printf '\033[1;31m%s\033[0m\n' "$1" >&2; exit 1; }

# ---------------------------------------------------------------- checks
command -v docker >/dev/null 2>&1 || die \
"Docker is not installed. On Ubuntu or Debian:

    curl -fsSL https://get.docker.com | sudo sh
    sudo usermod -aG docker \$USER

Then log out, log back in, and run this script again."

docker compose version >/dev/null 2>&1 || die \
"This Docker is too old — it has no 'docker compose' command. Reinstall it with:

    curl -fsSL https://get.docker.com | sudo sh"

docker info >/dev/null 2>&1 || die \
"Docker is installed but not running, or your user cannot reach it. Try:

    sudo systemctl start docker
    sudo usermod -aG docker \$USER   # then log out and back in"

secret() { openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'; }

# ---------------------------------------------------------------- first run
if [ ! -f "$ENV_FILE" ]; then
  bold "Setting up Credit Paisa for the first time."
  echo
  echo "You need three addresses pointing at this server, and a DNS A record for"
  echo "each one. If your domain is creditpaisa.in, the usual choice is:"
  echo
  echo "    app.creditpaisa.in      the customer app"
  echo "    admin.creditpaisa.in    the staff console"
  echo "    api.creditpaisa.in      the API, and what the Android app talks to"
  echo
  echo "Add those three A records at your domain provider first, each pointing at"
  echo "this server's public IP. Then carry on here."
  echo

  read -r -p "Customer app address  (e.g. app.creditpaisa.in)   : " APP_DOMAIN
  read -r -p "Staff console address (e.g. admin.creditpaisa.in) : " ADMIN_DOMAIN
  read -r -p "API address           (e.g. api.creditpaisa.in)   : " API_DOMAIN
  read -r -p "Your email (for the HTTPS certificate notices)    : " ACME_EMAIL

  for v in "$APP_DOMAIN" "$ADMIN_DOMAIN" "$API_DOMAIN" "$ACME_EMAIL"; do
    [ -n "$v" ] || die "All four answers are needed. Run the script again."
  done
  case "$APP_DOMAIN$ADMIN_DOMAIN$API_DOMAIN" in
    *http*|*/*) die "Just the name, with no https:// and no slash. For example: app.creditpaisa.in" ;;
  esac
  [ "$APP_DOMAIN" != "$ADMIN_DOMAIN" ] && [ "$APP_DOMAIN" != "$API_DOMAIN" ] && [ "$ADMIN_DOMAIN" != "$API_DOMAIN" ] \
    || die "The three addresses must be different from each other."

  cat > "$ENV_FILE" <<ENV
# Written by deploy.sh. Keep this file private — it holds the keys.

APP_DOMAIN=$APP_DOMAIN
ADMIN_DOMAIN=$ADMIN_DOMAIN
API_DOMAIN=$API_DOMAIN
ACME_EMAIL=$ACME_EMAIL

# Generated once. Changing JWT_SECRET signs everyone out; changing SECRETS_KEY
# makes every API key saved in the console unreadable. Back this file up.
POSTGRES_PASSWORD=$(secret)
JWT_SECRET=$(secret)
SECRETS_KEY=$(secret)
POSTBACK_SECRET=$(secret)

# Demo mode. Both must become false before a real customer uses this:
#   SEED_DEMO_DATA  the demo lenders, demo staff and ~190 synthetic customers
#   OTP_DEV_MODE    the OTP is always 123456 and no SMS is sent
SEED_DEMO_DATA=true
OTP_DEV_MODE=true

# Optional: Saathi answers with Claude when this is set, and with the built-in
# rules engine when it is not. Both work; Claude is better.
ANTHROPIC_API_KEY=
ENV
  chmod 600 "$ENV_FILE"
  echo
  bold "Wrote .env. Your keys are in there — keep a copy somewhere safe."
  echo
fi

# shellcheck disable=SC1090
set -a; . "./$ENV_FILE"; set +a

# ---------------------------------------------------------------- build & run
bold "Building. The first time takes 5–10 minutes; after that it is quick."
$COMPOSE build
bold "Starting."
$COMPOSE up -d

echo
printf 'Waiting for the API to answer'
up=no
for _ in $(seq 1 40); do
  if $COMPOSE exec -T backend python -c \
      "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8000/health')" >/dev/null 2>&1; then
    up=yes
    break
  fi
  printf '.'
  sleep 3
done
echo
if [ "$up" = no ]; then
  printf '\033[1;31m%s\033[0m\n' "The API has not answered in two minutes. Something is wrong — see what it says with:"
  echo "    $COMPOSE logs backend"
  echo
fi

cat <<DONE

$(bold "Credit Paisa is running.")

  Customer app    https://$APP_DOMAIN
  Staff console   https://$ADMIN_DOMAIN
  API             https://$API_DOMAIN      (its documentation: /docs)

  Sign in to the console with   admin@creditpaisa.example / Demo@12345
  In the app, any 10-digit number works and the OTP is always 123456.

The HTTPS certificates are fetched on the first request to each address, which
takes a few seconds. If a browser says the certificate is wrong, the DNS record
for that name is probably not pointing here yet — check it and reload.

Everyday commands, all from this folder:

  ./deploy.sh                                      update after a code change
  docker compose -f docker-compose.prod.yml logs -f backend     watch the API
  docker compose -f docker-compose.prod.yml ps                  what is running
  docker compose -f docker-compose.prod.yml down                stop everything

$(bold "Before a real customer uses this"), set SEED_DEMO_DATA=false and
OTP_DEV_MODE=false in .env, change the demo password in the console under
Staff & roles, and run ./deploy.sh again. docs/going-live.md has the full list.
DONE
