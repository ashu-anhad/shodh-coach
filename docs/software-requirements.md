# Software requirements

For Step 1 (the frontend, no backend) you need only:

| Software | Version | Why | Install (macOS) |
|---|---|---|---|
| Node.js | 22 or newer (24 works) | runs Next.js and the tests | `brew install node` |
| npm | comes with Node | installs packages | with Node |
| Google Chrome | current | the browser smoke test (`npm run e2e`) and your own testing | https://www.google.com/chrome |
| Git | any recent | version control | included with Xcode command line tools |

No Docker, Python, database, cache or cloud account is needed yet.

## Needed later (Step 2: the backend)

| Software or account | Why |
|---|---|
| PostgreSQL 16 | the only data store (BRD Section 22). Run locally with Docker or a managed instance |
| Docker | optional, for a local Postgres |
| Mux account | video upload and signed playback |
| Razorpay account (test keys) | payments; live keys after KYC |
| Email provider account | transactional email |
| Google Cloud OAuth client | "Sign in with Google" |
| Hosting account (India region) | the app container and managed PostgreSQL |
