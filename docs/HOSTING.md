# Hosting FOURFOLD

FOURFOLD is a single-process Node.js application requiring an always-on instance to maintain real-time state in memory. Fly.io is the recommended host because it supports persistent connections and offers predictable low costs for a single machine.

| Option | Cost | Always on? | Best for |
| :--- | :--- | :--- | :--- |
| Oracle Always Free | Free | Yes | Free always-on play (see below) |
| Fly.io | ~$2.19–$3.69/mo + egress | Yes | Production play |
| Render | Free tier / Paid | No (spins down) | Demo only |
| Railway | $5/mo + usage | Yes | Simple deploys |
| Koyeb | Free (512 MB, 0.1 vCPU) | Limits apply | Hobby testing |
| Cloudflare Tunnel | Free | No (local machine) | Immediate testing |

## Oracle Cloud Always Free (free, always on)
You already have the groundwork: an SSH key (`~/.ssh/oracle_free`) and a boot script (`06 - AI Setup/Oracle Free Server/` in the vault). The game needs very little: one small VM is plenty. GitHub Pages and similar static hosts cannot run it, because the game needs a live server (Socket.IO), so a VM like this is the right kind of host.

1. **Make the VM** (once). Sign up at signup.cloud.oracle.com, then Compute > Instances > Create: Canonical **Ubuntu 24.04**, shape **VM.Standard.A1.Flex** (2 OCPU, 12 GB is more than enough; if A1 is "out of capacity", the free `VM.Standard.E2.1.Micro` also runs this game), paste `~/.ssh/oracle_free.pub` as the SSH key, boot script optional. Note its **public IP**.
2. **Open the cloud firewall** (once, the step everyone forgets). Networking > Virtual cloud networks > your VCN > Security Lists > Default > Add Ingress Rules: source `0.0.0.0/0`, TCP, destination ports **80** and **443** (two rules, or `80,443`). Without this nothing reaches the VM.
3. **Deploy** from your Mac, in the game folder:
   ```bash
   deploy/deploy-oracle.sh <the public IP>
   ```
   It copies the game, opens the VM's own firewall (Oracle has two), installs Docker if missing, starts the game behind Caddy and waits until it answers. It prints the link, `https://<ip-with-dashes>.sslip.io` (a free name that points at your IP, so you need no domain; a real https certificate comes automatically). Send that link to your friend.
4. **Your own domain** (optional): point an A record at the IP and run `deploy/deploy-oracle.sh <ip> play.yourname.com`.
5. **Update** after changes: run the same command again. **Look at it**: `ssh -i ~/.ssh/oracle_free ubuntu@<ip> 'sudo docker compose -f fourfold/deploy/docker-compose.prod.yml logs --tail 50'`.

What the deployment sets: the game runs with `NO_HTTPS=1` (Caddy provides https), `TRUST_PROXY=1` (so the cap of 24 connections per visitor address sees the real visitor: it believes only the last `x-forwarded-for` entry, the one Caddy appends; behind a Cloudflare Tunnel the value is `cloudflare`, which reads `cf-connecting-ip`; with it unset, headers are ignored), one container only (rooms live in memory). Oracle's free outbound traffic (10 TB a month) is far more than a six-player room uses. An idle free VM can be reclaimed if its CPU stays near zero for a week: a game that gets played is fine; keep an eye on the account email.

Not tested here: the deploy scripts were checked for syntax and the Docker + Caddy stack was run and played through locally (https and a websocket join through Caddy), but no real Oracle account was used, so step 1 and 2 are yours.

## Play from your own Mac right now (Cloudflare tunnel)
`deploy/share-now.sh` starts the game and a free tunnel in one go and prints the `https://....trycloudflare.com` link; install once with `brew install cloudflared`. The game runs on your Mac: it stops when the script stops or the Mac sleeps (the script holds it awake). The link is new each time.

## Fly.io
This is the recommended option for reliable multiplayer sessions. The repository has a ready `fly.toml` (one always-on machine, port 3000, `NO_HTTPS=1`, health check on `/healthz`).
1. Install `flyctl` and sign in (`fly auth login`).
2. In the repository root run `fly launch --no-deploy`, keep the existing `fly.toml`, pick an app name and the region closest to your players (latency matters for a fighting game).
3. Run `fly deploy --ha=false`. The game keeps every room in memory, so it must run as exactly one machine; check with `fly status` (or `fly scale count 1`).
4. Open the address Fly prints. Egress costs $0.02/GB in North America and Europe.

## Render
Fastest: the repo has a `render.yaml` Blueprint (free plan, Docker, `NO_HTTPS=1`, health check `/healthz`). In the Render dashboard choose New > Blueprint, pick this repository, Apply. It sleeps after 15 idle minutes and wakes on the next visit (about a minute; rooms are lost). A free uptime monitor pinging `/healthz` every 10 minutes keeps it awake (750 free hours a month cover 24/7 for one service). `TRUST_PROXY` is left unset there, so the 24-connection cap covers the whole room server.

Use this only for demonstration, not for active gameplay.
1. Create a new Docker web service.
2. Connect your GitHub repository.
3. Set the environment variable `NO_HTTPS=1`.
4. Set the health check path to `/healthz`.
5. Be aware that free services spin down after 15 minutes of inactivity, causing cold starts on the next visit.

## Railway
This option provides a simple deployment interface.
1. Subscribe to the Hobby plan ($5/month plus metered usage).
2. Connect your GitHub repository.
3. Railway will build and deploy the Dockerfile automatically.
4. Ensure the service remains active to avoid state loss.

## Koyeb
This is suitable for hobby projects, not production.
1. Create a new instance.
2. Select the free tier (512 MB RAM, 0.1 vCPU).
3. Choose a region (Frankfurt or Washington D.C.).
4. Deploy the Docker image.
5. Note that this is not intended for production workloads.

## Cloudflare Quick Tunnel
Use this to play immediately from your local Mac.
1. Run `npm start` to launch the game locally.
2. Run `cloudflared tunnel --url http://localhost:3000`.
3. Copy the temporary HTTPS address printed to the console.
4. Share this address with players.
5. Keep your Mac awake and online; the address changes every time the tunnel restarts.

## Before you go public
*   Set the environment variable `NO_HTTPS=1` on any hosted platform. The platform provides real HTTPS, which browsers require for voice chat microphones.
*   Run only one instance. The game state lives in memory; horizontal scaling or serverless functions are not supported.
*   Choose a region near your players. Latency matters for a fighting game.
*   Voice chat uses WebRTC with public STUN servers. Players behind strict NATs may not hear each other without a TURN server, which is not set up.
*   Share the room link from the lobby's invite. A visitor without a code gets a private room automatically; the invite link is simply the page address.
*   Monitor bandwidth. Expect about 0.8 Mbps per player and about 2 GB per hour for a full six-player room.
*   Do not use Vercel, Netlify, or other serverless/static hosts. They do not support long-lived Socket.IO servers.

_Drafted by the local Qwen3.8-27B model from facts checked on 2026-11-15 (prices from the providers' pages that day), then edited by Claude. Prices change: check before you pay._
