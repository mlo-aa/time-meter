#!/bin/sh
# Arma `.deploy/` con el formato Build Output de Vercel: allá no se instala ni se compila nada.
set -eu
cd "$(dirname "$0")/.."
out=.deploy/.vercel/output
rm -rf "$out"
mkdir -p "$out/static" "$out/functions/api.func"
npm run web:build
cp web/public/index.html web/public/app.js web/public/*.svg "$out/static/"
cp -R web/public/fonts "$out/static/"
node_modules/.bin/esbuild web/vercel.ts --bundle --platform=node --format=esm --target=node22 '--external:@modelcontextprotocol/sdk/*' \
  --outfile="$out/functions/api.func/index.mjs" \
  --banner:js='import { createRequire } from "node:module"; const require = createRequire(import.meta.url);'
cat > "$out/functions/api.func/.vc-config.json" <<'JSON'
{ "runtime": "nodejs24.x", "handler": "index.mjs", "launcherType": "Nodejs", "shouldAddHelpers": false, "maxDuration": 60 }
JSON
cat > "$out/config.json" <<'JSON'
{ "version": 3, "routes": [{ "src": "/time/(.*)", "dest": "/api?__path=$1" }, { "handle": "filesystem" }] }
JSON
