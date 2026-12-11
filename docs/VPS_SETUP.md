# Deploy Shorts Studio on a VPS

This setup uses Node.js, systemd, and Nginx on Ubuntu 24.04. Nginx serves **https://ytstudios.aaryavtech.online** and forwards to Next.js at **127.0.0.1:3101**. Port 3101 was selected from the VPS listener list. The deploy script checks that the port is available before the first deployment.

## 1. Prepare the VPS

Point the domain's DNS A record to the VPS. Add an AAAA record only if the VPS serves this site over IPv6. Make sure the existing reverse proxy can accept traffic on ports 80 and 443.

Use Node.js 22 or newer. If the VPS already has a compatible version under `/usr/local/bin` or `/usr/bin`, reuse it. Install these Ubuntu packages. If the VPS already uses Nginx and manages HTTPS, reuse that setup.

```bash
sudo apt update
sudo apt install git curl openssl iproute2 util-linux xz-utils nginx gettext-base certbot python3-certbot-nginx
sudo apt install libnss3 libdbus-1-3 libatk1.0-0 libasound2t64 libxrandr2 \
  libxkbcommon-dev libxfixes3 libxcomposite1 libxdamage1 libgbm-dev libcups2 \
  libcairo2 libpango-1.0-0 libatk-bridge2.0-0 fonts-liberation fonts-noto-color-emoji
```

On a different Linux distribution, use the matching package list for Chrome Headless Shell. [Remotion Linux dependencies](https://www.remotion.dev/docs/miscellaneous/linux-dependencies)

If your other projects use an older Node.js, download the official Linux Node 22 binary for your architecture and verify its checksum using the release's signed checksums. Install the extracted runtime under `/opt/yt-ai-studio-node`. Both the deploy script and the systemd units look there first. [Node.js 22 Linux release files](https://nodejs.org/download/release/latest-v22.x/)

```bash
sudo install -d -m 0755 /opt/yt-ai-studio-node
sudo tar -xJf /path/to/downloaded-node-linux.tar.xz --strip-components=1 -C /opt/yt-ai-studio-node
/opt/yt-ai-studio-node/bin/node --version
```

Create a dedicated service account and directories, then clone the GitHub repository.

```bash
sudo useradd --system --user-group --create-home --home-dir /srv/yt-ai-studio --shell /usr/sbin/nologin ytstudio
sudo install -d -o ytstudio -g ytstudio -m 0750 /srv/yt-ai-studio/releases
sudo install -d -o ytstudio -g ytstudio -m 0700 /srv/yt-ai-studio/shared \
  /srv/yt-ai-studio/shared/music /srv/yt-ai-studio/shared/videos /srv/yt-ai-studio/shared/thumbnails
sudo -u ytstudio -H git clone https://github.com/chirag-singh-07/yt-ai-studio.git /srv/yt-ai-studio/repo
```

For a private repository, add a read-only GitHub deploy key for the `ytstudio` account and use `git@github.com:chirag-singh-07/yt-ai-studio.git` as the clone URL. Use a branch on GitHub that contains the full app and the deployment files.

## 2. Configure the app and database

```bash
cd /srv/yt-ai-studio/repo
sudo install -o ytstudio -g ytstudio -m 0600 deploy/vps.env.example /srv/yt-ai-studio/shared/studio.env
sudoedit /srv/yt-ai-studio/shared/studio.env
```

- Keep `PORT=3101` for this VPS. The worker uses the same port through loopback. Check current availability with `ss -ltn 'sport = :3101'`. If copying an existing configuration, remove the old `AUTOMATION_APP_URL` entry so the worker can use port 3101.
- Fill in the PostgreSQL, admin, NVIDIA, and Google OAuth values. Generate a separate secret for each secret field with `openssl rand -hex 32`. When reusing the current database, keep the existing `SESSION_SECRET` if you want to preserve the encrypted Google connection and resumable session credentials.
- In the Google Cloud OAuth web client, add `https://ytstudios.aaryavtech.online/api/youtube/callback` under **Authorized redirect URIs**. Use that exact HTTPS URL for `GOOGLE_REDIRECT_URI`. [Google web-server OAuth setup](https://developers.google.com/identity/protocols/oauth2/web-server)
- Copy your MP3s to `/srv/yt-ai-studio/shared/music` and make them readable by `ytstudio`. The shared directory also keeps newly rendered MP4s between releases.

The deploy script compares the configured database with the release's Prisma schema before switching the app. Point it at the current PostgreSQL database to keep your topics, uploads, and schedule. Finish active runs and renders on the old host and stop its worker before moving automation to the VPS. An upload still waiting for a Windows-local MP4 needs to finish there before the move.

For a brand-new, empty database, initialize the schema once. Run the following from `/srv/yt-ai-studio/repo` after setting `DATABASE_URL`.

```bash
sudo -u ytstudio -H ln -s /srv/yt-ai-studio/shared/studio.env .env
sudo -u ytstudio -H env PATH="/opt/yt-ai-studio-node/bin:/usr/local/bin:/usr/bin:/bin" npm ci --include=dev --include=optional
sudo -u ytstudio -H env PATH="/opt/yt-ai-studio-node/bin:/usr/local/bin:/usr/bin:/bin" ./node_modules/.bin/prisma db push --skip-generate
```

For an existing database that needs a schema update, back it up and review the differences before applying changes. The checked-in Topic Library migration builds on an existing schema. For a database with a complete Prisma migration history, use your normal `prisma migrate deploy` process before deploying code that needs new migrations. [Prisma baselining](https://www.prisma.io/docs/orm/v6/prisma-migrate/workflows/baselining)

## 3. Install the services and deploy

From `/srv/yt-ai-studio/repo`, install the two systemd units.

```bash
sudo install -m 0644 deploy/yt-ai-studio.service deploy/yt-ai-studio-worker.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo visudo -f /etc/sudoers.d/yt-ai-studio
```

Add this rule so the build account can manage just the two Shorts Studio services during deploys.

```sudoers
ytstudio ALL=(root) NOPASSWD: /usr/bin/systemctl stop yt-ai-studio.service, /usr/bin/systemctl restart yt-ai-studio.service, /usr/bin/systemctl stop yt-ai-studio-worker.service, /usr/bin/systemctl restart yt-ai-studio-worker.service
```

Run the first deployment and enable both services at boot.

```bash
sudo -u ytstudio -H bash ./deploy.sh
sudo systemctl enable yt-ai-studio.service yt-ai-studio-worker.service
```

`deploy.sh` fetches the selected branch from `origin`, builds a release, and switches `current` after the build and database checks pass. It verifies that the new app answers on the chosen port before restarting the upload worker. If the app fails to start, the script restores the previous release. The script stops the cutover when it finds an active render or publishing step. Wait for that work to finish before retrying.

## 4. Configure the domain and HTTPS

Use the following from `/srv/yt-ai-studio/repo`. Keep the Nginx upstream port equal to `PORT` in `shared/studio.env`. Use a different site filename if your VPS has already assigned this one.

```bash
PORT=3101 envsubst '${PORT}' < deploy/nginx.conf.template \
  | sudo tee /etc/nginx/sites-available/ytstudios.aaryavtech.online > /dev/null
sudo ln -s /etc/nginx/sites-available/ytstudios.aaryavtech.online \
  /etc/nginx/sites-enabled/ytstudios.aaryavtech.online
sudo nginx -t
sudo systemctl reload nginx
sudo certbot --nginx -d ytstudios.aaryavtech.online --redirect
```

If this host already has a virtual host and certificate for the domain, update the existing site's upstream port and keep its TLS configuration. The template keeps the worker's tick endpoint on loopback. [Next.js self-hosting](https://nextjs.org/docs/app/guides/self-hosting) · [Ubuntu HTTPS setup](https://ubuntu.com/os/docs/latest/how-to/security/certificates/obtain-tls-certificates/)

Sign in at [ytstudios.aaryavtech.online](https://ytstudios.aaryavtech.online). Confirm the worker is online, connect YouTube if needed, and run a private test. Use **Enable automation** when you're ready for 08:00 and 20:00 IST uploads.

## Updates and troubleshooting

After pushing changes to GitHub, run this on the VPS. To deploy another branch, place its name after `deploy.sh`.

```bash
cd /srv/yt-ai-studio/repo
sudo -u ytstudio -H bash ./deploy.sh
sudo systemctl status yt-ai-studio.service yt-ai-studio-worker.service
sudo journalctl -u yt-ai-studio.service -u yt-ai-studio-worker.service -n 100
```

- When deployment tooling changes, fast-forward the VPS clone with `sudo -u ytstudio -H git pull --ff-only`. Reinstall any updated unit files and reload systemd before deploying.
- To change ports later, set the new `PORT` in `shared/studio.env`, run `deploy.sh`, then change the existing Nginx `proxy_pass` port, run `sudo nginx -t`, and reload Nginx. The public URL and Google OAuth callback are still on HTTPS.
- Keep the active release and a known working previous release. Old builds under `releases/` can use substantial disk space. The `shared/` directory contains the production settings, music, and rendered videos.
