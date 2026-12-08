#!/usr/bin/env bash
# Credit Paisa — build the Android APK for testing.
#
#   ./build-apk.sh https://api.yourdomain.com
#
# The build runs on Expo's servers, not on this machine, so there is no Android
# Studio and no SDK to install. You need Node 20 or newer and a free Expo
# account. It works just as well on your server as on a laptop.
set -euo pipefail
cd "$(dirname "$0")"

bold() { printf '\033[1m%s\033[0m\n' "$1"; }
die()  { printf '\033[1;31m%s\033[0m\n' "$1" >&2; exit 1; }

API="${1:-}"
PROFILE="${2:-preview}"

[ -n "$API" ] || die \
"Tell me where the app should find your API:

    ./build-apk.sh https://api.yourdomain.com

That is the API address you gave deploy.sh. Open it in a browser first — it
should answer with a small block of text, not an error."

case "$API" in
  https://*) : ;;
  http://*)  echo "Warning: http:// is not encrypted. Android blocks plain http by default, so the app will not be able to reach it." ;;
  *) die "The address must start with https:// — for example https://api.yourdomain.com" ;;
esac
API="${API%/}"

command -v node >/dev/null 2>&1 || die \
"Node is not installed. On Ubuntu or Debian:

    curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
    sudo apt-get install -y nodejs"

node -e 'process.exit(parseInt(process.versions.node) >= 20 ? 0 : 1)' || die \
"Node $(node -v) is too old for the Expo build tools. Install Node 20 or newer."

# Put the address into eas.json so the build uses it. This is the one setting
# that decides whether the APK can talk to your server.
node -e '
  const fs = require("fs");
  const file = "eas.json";
  const j = JSON.parse(fs.readFileSync(file, "utf8"));
  const [url, profile] = process.argv.slice(1);
  if (!j.build[profile]) { console.error(`No build profile called "${profile}" in eas.json`); process.exit(1); }
  j.build[profile].env = { ...(j.build[profile].env || {}), EXPO_PUBLIC_API_URL: url };
  fs.writeFileSync(file, JSON.stringify(j, null, 2) + "\n");
' "$API" "$PROFILE"

bold "The app will be built to talk to $API"
echo

if ! npx --yes eas-cli@latest whoami >/dev/null 2>&1; then
  bold "Sign in to Expo first (free account — create one at expo.dev if you have none)."
  npx --yes eas-cli@latest login
fi

echo
bold "Starting the build on Expo's servers."
echo "If it asks to create a project, say yes. If it asks to generate an Android"
echo "keystore, say yes — Expo keeps it and signs every future build with it."
echo
npx --yes eas-cli@latest build --platform android --profile "$PROFILE"

cat <<DONE

$(bold "Done.")

Expo printed a download link above, and the same link is on your builds page at
https://expo.dev. Open that link on an Android phone and it downloads the APK.

On the phone: tap the downloaded file, allow "Install unknown apps" for your
browser when Android asks, then install. Sign in with any 10-digit number — the
OTP is 123456 while demo mode is on.
DONE
