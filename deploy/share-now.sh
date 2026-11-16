#!/usr/bin/env bash
# From your Mac, nothing to sign up for:  deploy/share-now.sh
# Starts the game here and opens a free Cloudflare tunnel; prints a https://....trycloudflare.com link to send to friends anywhere.
# The game runs on THIS computer: keep it awake and online while you play. The link changes every time you run this; Ctrl+C stops sharing.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v cloudflared >/dev/null || { echo "install it once:  brew install cloudflared"; exit 1; }
PORT="${PORT:-3077}"
NO_HTTPS=1 TRUST_PROXY=cloudflare PORT="$PORT" node server.js >/tmp/fourfold-share.log 2>&1 &
GAME=$!
trap 'kill $GAME 2>/dev/null' EXIT
for i in $(seq 1 40); do curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && break; sleep .25; done
echo "Game is up on this computer. Opening the tunnel; the link appears below (look for trycloudflare.com):"
caffeinate -i cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:$PORT"
