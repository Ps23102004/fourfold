#!/usr/bin/env bash
# Runs ON the Oracle VM (Ubuntu), once; safe to run again. Opens the machine's own firewall for web traffic and makes sure Docker is there.
# (Oracle has TWO firewalls: the cloud one, the VCN Security List, which you open in the web console, and this one inside Ubuntu.)
set -euo pipefail
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sudo sh; sudo usermod -aG docker "$USER"; fi
for p in 80 443; do
  sudo iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 5 -p tcp --dport "$p" -j ACCEPT
done
sudo iptables -C INPUT -p udp --dport 443 -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 5 -p udp --dport 443 -j ACCEPT
if command -v netfilter-persistent >/dev/null; then sudo netfilter-persistent save >/dev/null; else sudo apt-get install -y iptables-persistent >/dev/null && sudo netfilter-persistent save >/dev/null; fi
echo "prepared"
