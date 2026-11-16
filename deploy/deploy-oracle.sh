#!/usr/bin/env bash
# From your Mac:  deploy/deploy-oracle.sh <the VM's public IP> [your.domain.com]
# Copies the game to the Oracle VM and (re)starts it behind https. Run it again after any change to update the game.
# Needs: the VM from docs/HOSTING.md (Ubuntu, SSH key ~/.ssh/oracle_free, VCN ingress for ports 80 and 443). Changes nothing on your Mac.
set -euo pipefail
IP="${1:?usage: deploy/deploy-oracle.sh <public IP> [domain]}"
DOMAIN="${2:-${IP//./-}.sslip.io}"
KEY="${FOURFOLD_SSH_KEY:-$HOME/.ssh/oracle_free}"
SSH=(ssh -i "$KEY" -o StrictHostKeyChecking=accept-new "ubuntu@$IP")
cd "$(dirname "$0")/.."
echo "== copying the game to $IP"
rsync -az --delete -e "ssh -i $KEY -o StrictHostKeyChecking=accept-new" \
  --exclude node_modules --exclude .git --exclude .worker --exclude .serena --exclude dist --exclude certs --exclude assets-src --exclude docs --exclude '*.bak*' \
  ./ "ubuntu@$IP:fourfold/"
echo "== preparing the VM (firewall, Docker)"
"${SSH[@]}" 'bash fourfold/deploy/oracle-prep.sh'
echo "== building and starting"
"${SSH[@]}" "cd fourfold && sudo DOMAIN='$DOMAIN' docker compose -f deploy/docker-compose.prod.yml up -d --build"
echo "== waiting for https"
for i in $(seq 1 30); do
  if curl -fsS "https://$DOMAIN/healthz" >/dev/null 2>&1; then echo; echo "UP: https://$DOMAIN   (send this link to your friends)"; exit 0; fi
  printf .; sleep 4
done
echo; echo "Not answering yet. Check: the VCN Security List allows TCP 80 and 443 from 0.0.0.0/0; then  ssh ubuntu@$IP 'sudo docker compose -f fourfold/deploy/docker-compose.prod.yml logs --tail 50'"
exit 1
