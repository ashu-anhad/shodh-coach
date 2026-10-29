# Software Requirements: Local Development

What a developer needs on their machine, and which accounts are needed, to build and run One Academy locally. Written for macOS (Apple Silicon or Intel). Linux works the same with the equivalent package manager.

Last checked: 30 October 2026

## Summary

| Category | Items |
|---|---|
| Needed for day 1 | Homebrew, Git, Make, Xcode command line tools, Node.js LTS, Docker runtime (OrbStack or Docker Desktop), uv + Python 3.12, Pango, cloudflared, AWS CLI, GitHub CLI |
| Needed later | Playwright browsers (week 3), k6 (week 3), Terraform (week 4) |
| Optional | psql, a database GUI, VS Code extensions |
| Accounts | GitHub, AWS, Mux, Google Cloud (OAuth), Razorpay (test mode), Sentry |

## 1. Needed for day 1

| Software | Version | Why it's needed | Install (macOS) |
|---|---|---|---|
| Homebrew | latest | installs everything else | see [brew.sh](https://brew.sh) |
| Xcode command line tools | latest | compilers, Git and Make on macOS | `xcode-select --install` |
| Git | 2.40+ | version control | included with Xcode tools, or `brew install git` |
| Make | 3.81+ | runs project commands (`make dev`, `make test`) | included with Xcode tools |
| Node.js | current LTS (22 or 24) | React app, build tooling, API client generation | `brew install node` (or `nvm`/`fnm` if you switch versions) |
| npm | comes with Node | JavaScript packages | with Node |
| Docker runtime | latest | runs PostgreSQL 16, Redis 7 and Mailpit locally | `brew install --cask orbstack` (recommended: lighter on Mac) or `brew install --cask docker` |
| uv | latest | Python package and environment manager; also installs Python itself | `brew install uv` |
| Python | 3.12 | FastAPI backend and Celery workers | `uv python install 3.12` (no separate Python install needed) |
| Pango | latest | system library WeasyPrint uses to render invoice and certificate PDFs | `brew install pango` |
| cloudflared | latest | public HTTPS URL for localhost, so Mux, Razorpay and Google can reach webhooks and callbacks on your machine | `brew install cloudflared` |
| AWS CLI | v2 | access to the S3 dev bucket now; SES and deployment later | `brew install awscli` |
| GitHub CLI | latest | create the repo, open PRs, run workflows | `brew install gh` |

**Install everything for day 1:**

```bash
xcode-select --install          # skip if already installed
brew install node uv pango cloudflared awscli gh
brew install --cask orbstack    # or: brew install --cask docker
uv python install 3.12
```

**Verify:**

```bash
git --version && make --version | head -1
node --version && npm --version
docker --version && docker compose version
uv --version && uv python find 3.12
cloudflared --version && aws --version && gh --version | head -1
brew list pango >/dev/null && echo "pango ok"
```

## 2. Needed later in the build

| Software | Needed from | Why | Install |
|---|---|---|---|
| Playwright browsers | week 3 | end-to-end tests of the critical journeys | `npx playwright install` (inside `web/`) |
| k6 | week 3 | load test at 500 concurrent users | `brew install k6` |
| Terraform | week 4 | production infrastructure on AWS | `brew install terraform` |

## 3. Optional

| Software | Why | Install |
|---|---|---|
| psql | PostgreSQL command line for inspecting data | `brew install libpq`, then add `$(brew --prefix libpq)/bin` to your PATH |
| TablePlus or DBeaver | browse tables visually | `brew install --cask tableplus` or `brew install --cask dbeaver-community` |
| VS Code extensions | Python, Ruff, ESLint, Prettier, Tailwind CSS IntelliSense, Docker | from the Extensions panel |

## 4. Services that run in Docker

You don't install these directly. `make dev` starts them with Docker Compose (`infra/docker-compose.yml`).

| Service | Image | Port | Purpose |
|---|---|---|---|
| PostgreSQL | `postgres:16` | 5432 | main database |
| Redis | `redis:7` | 6379 | sessions, cache, rate limits, Celery broker |
| Mailpit | `axllent/mailpit` | 1025 (SMTP), 8025 (web UI) | catches every email sent locally |
| MinIO | `minio/minio` | 9000 (S3 API), 9001 (web console) | S3-compatible storage for uploads, invoices and certificates locally |
| ClamAV (optional locally) | `clamav/clamav` | 3310 | malware scanning of uploads; can be skipped locally with `SCAN_UPLOADS=false` |

The API, Celery worker, Celery beat and the React dev server run natively for fast reloads.

| Local URL | What |
|---|---|
| http://localhost:5173 | web app (Vite dev server; proxies `/api` to the API) |
| http://localhost:8000/docs | API documentation (OpenAPI) |
| http://localhost:8025 | Mailpit inbox |

## 5. Accounts

| Account | Needed from | What to set up | Environment variables |
|---|---|---|---|
| GitHub | day 1 | repository, Actions enabled | none locally |
| AWS | staging (week 1–3) | the staging S3 bucket and SES (week 2); local development uses MinIO instead (section 6) | `AWS_REGION`, `S3_PRIVATE_BUCKET`, `S3_ENDPOINT_URL` (MinIO locally), AWS profile or keys in `~/.aws` (never in the repo) |
| Mux | day 4 | free development environment; API access token; signing key; webhook pointing at your tunnel URL | `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`, `MUX_SIGNING_KEY_ID`, `MUX_SIGNING_PRIVATE_KEY`, `MUX_WEBHOOK_SECRET` |
| Google Cloud | day 2 | OAuth client (Web application) with redirect URI `http://localhost:5173/api/auth/google/callback` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| Razorpay | week 3 | test-mode keys (available before KYC approval); test webhook to your tunnel or staging | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (locally `PAYMENT_PROVIDER=mock` until then) |
| Sentry | optional locally | project for API and one for web | `SENTRY_DSN` |

All variables are listed in `api/.env.example` (created in Module 00). Copy it to `api/.env` and fill in your own values. `.env` files are git-ignored.

## 6. File storage during local development

**Decided (30 Oct 2026): MinIO in Docker.** It runs with the other local services, needs no AWS account and works offline. The API points its S3 client at `S3_ENDPOINT_URL=http://localhost:9000`; staging and production use real S3 with the variable left empty. Because MinIO differs from S3 in small ways (bucket policies, some presigned POST details), test uploads on staging before launch.

MinIO console: http://localhost:9001 (root user and password from `infra/docker-compose.yml`, local only).

## 7. Receiving webhooks locally

Mux (video ready), Razorpay (payments, from week 3) and SES events need to reach your machine. Use a Cloudflare quick tunnel:

```bash
cloudflared tunnel --url http://localhost:5173
```

It prints a public `https://<random>.trycloudflare.com` URL. Put `<url>/api/webhooks/mux` (and later `/api/webhooks/payments/razorpay`) in each provider's dashboard. The URL changes each run. For a stable URL, create a named tunnel on your own domain.

Until Razorpay arrives, payments need no tunnel: the mock provider sends its webhook from inside the app.

## 8. Troubleshooting

| Problem | Fix |
|---|---|
| `docker: command not found` after installing OrbStack/Docker Desktop | open the app once so it finishes setup and adds the CLI |
| Port 5432 or 6379 already in use | another PostgreSQL or Redis is running: `brew services stop postgresql` / `brew services stop redis`, or change the port in `infra/docker-compose.yml` |
| WeasyPrint error mentioning `pango` or `gobject` | `brew install pango`; on Apple Silicon also set `export DYLD_FALLBACK_LIBRARY_PATH=/opt/homebrew/lib` in your shell profile |
| uv picks the wrong Python | `uv python pin 3.12` inside `api/` |
| Google login fails locally | the redirect URI in Google Cloud must match exactly, including the port |
| Mux video stays "processing" locally | the Mux webhook can't reach you: start the tunnel and update the webhook URL in the Mux dashboard |
| Emails don't arrive | locally they never leave your machine; open Mailpit at http://localhost:8025 |
