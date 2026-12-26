#!/usr/bin/env bash
# Build the static site and upload it to Netlify. Without --prod it becomes a
# draft on its own address, and www.samlearns.org stays as it is.
# Needs Node.js (see mise.toml) and a login: npx netlify-cli login
set -euo pipefail
cd "$(dirname "$0")/.."

npm ci
THEADOC_PUBLIC_ORIGIN=https://www.samlearns.org npm run build
npx -y netlify-cli@27 deploy --no-build --dir dist --site "${NETLIFY_SITE:-samlearns}" "$@"
