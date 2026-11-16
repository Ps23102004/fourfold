# Hosting FOURFOLD

FOURFOLD is a single-process Node.js application requiring an always-on instance to maintain real-time state in memory. Fly.io is the recommended host because it supports persistent connections and offers predictable low costs for a single machine.

| Option | Cost | Always on? | Best for |
| :--- | :--- | :--- | :--- |
| Fly.io | ~$2.19–$3.69/mo + egress | Yes | Production play |
| Render | Free tier / Paid | No (spins down) | Demo only |
| Railway | $5/mo + usage | Yes | Simple deploys |
| Koyeb | Free (512 MB, 0.1 vCPU) | Limits apply | Hobby testing |
| Cloudflare Tunnel | Free | No (local machine) | Immediate testing |

## Fly.io
This is the recommended option for reliable multiplayer sessions. The repository has a ready `fly.toml` (one always-on machine, port 3000, `NO_HTTPS=1`, health check on `/healthz`).
1. Install `flyctl` and sign in (`fly auth login`).
2. In the repository root run `fly launch --no-deploy`, keep the existing `fly.toml`, pick an app name and the region closest to your players (latency matters for a fighting game).
3. Run `fly deploy --ha=false`. The game keeps every room in memory, so it must run as exactly one machine; check with `fly status` (or `fly scale count 1`).
4. Open the address Fly prints. Egress costs $0.02/GB in North America and Europe.

## Render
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
