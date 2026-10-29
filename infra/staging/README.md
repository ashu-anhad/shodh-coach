# Staging server

One EC2 host running `docker-compose.yml` from this folder: Postgres, Redis, the API (uvicorn), Celery worker and beat, and Caddy. Caddy serves the built web app, proxies `/api/*` and `/docs` to the API, handles TLS, and keeps everything except `/api/health` and `/api/webhooks/*` behind basic auth until launch.

Every successful CI run on `main` triggers `.github/workflows/deploy-staging.yml`. It builds the API image and pushes it to GHCR, builds the web app, uploads the compose file, Caddyfile and `web/build/client`, runs `alembic upgrade head`, restarts the stack and smoke-tests `/api/health`.

## One-time setup (founder)

1. **Instance.** Launch a `t3.medium` in ap-south-1 with Ubuntu LTS and a 30 GB gp3 disk. Attach an Elastic IP. Security group: 80 and 443 from anywhere, 22 from your IP only. GitHub-hosted runners deploy over SSH, so either allow GitHub's published Actions IP ranges on 22 or use a self-hosted runner.
2. **Instance role** with S3 access to the staging private bucket and SES send rights. Leave `S3_ENDPOINT_URL` empty on staging.
3. **DNS.** Point `staging.<domain>` (A record) at the Elastic IP.
4. **Docker.** Install Docker Engine and the compose plugin. Create a `deploy` user in the `docker` group and add the deploy public key to its `~/.ssh/authorized_keys`.
5. **Directory.** `sudo install -d -o deploy -g deploy /opt/one-academy`.
6. **Secrets.** Copy `.env.example` to `/opt/one-academy/.env`, fill it in, then `chmod 600` it (owner `deploy`). Generate the basic-auth hash with `docker run --rm caddy:2 caddy hash-password` and wrap it in single quotes.
7. **GitHub.** Create an environment called `staging` with:
   - secrets `STAGING_HOST` (Elastic IP or hostname), `STAGING_USER` (`deploy`), `STAGING_SSH_KEY` (private key), `STAGING_KNOWN_HOSTS` (output of `ssh-keyscan <host>`)
   - variable `STAGING_DOMAIN` (e.g. `staging.example.com`)
8. **First deploy.** Push to `main` or run the "Deploy staging" workflow by hand. Then check `https://staging.<domain>/api/health`.
9. **Sentry.** Set `SENTRY_DSN` in `.env` and run `docker compose up -d`. Then send a test error with `docker compose run --rm api python -m app.cli sentry-test` and confirm it appears in Sentry with `environment=staging`.

## Day to day

```bash
cd /opt/one-academy
docker compose ps
docker compose logs -f api worker
docker compose run --rm api alembic current
```

Production does not use this setup. Module 13 builds it with Terraform on ECS.
