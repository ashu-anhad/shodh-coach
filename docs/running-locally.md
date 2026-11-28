# Running the app locally

The app is one Next.js project. There is no database or backend to start in Step 1.

## Start

```bash
npm install     # first time only
npm run dev     # http://localhost:3000
```

Use `localhost`, not `127.0.0.1`.

## What you can do

| Where | What |
|---|---|
| Gear button, bottom-left of every page | switch demo account, reset sample data, open the mock mailbox |
| http://localhost:3000/dev/mailbox | every email and SMS the app would send (verification links, password resets, OTP codes) |
| http://localhost:3000/login | log in; the "Prototype" section lists demo accounts (password `Demo@12345`) |

Your changes (signing up, buying, progress) are saved in this browser only. Use **Reset sample data** to start over, or clear the site's data in the browser.

## API mode with the in-memory database

To run against the real backend without Supabase:

```bash
NEXT_PUBLIC_MODE=api DATABASE_URL=pglite://memory PGLITE_SEED=sample npm run dev
```

`PGLITE_SEED=sample` loads the demo accounts and courses (password `Demo@12345`), so the admin and studio screens have data; leave it out for an empty database. Data is lost when the server stops. Video uses the mock provider: an uploaded video is "ready" at once and plays in the stand-in player. Set `VIDEO_PROVIDER=mux` and the Mux settings in `.env.example` to use Mux.

## Checks

```bash
npm run check   # lint + typecheck + unit tests + production build
npm run e2e     # browser smoke test: needs `npm run dev` running and Google Chrome installed
npm run e2e:api # browser test of API mode (starts its own server on port 3100 with the in-memory database)
BASE=http://localhost:3000 npm run e2e:audit   # CSP violations and accessibility (WCAG 2.1 AA) on 29 pages
```

Google sign-in in API mode: without `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` the button opens the development account chooser; with them it goes to Google (add `http://localhost:3000/api/auth/google/callback` as a redirect URI on the OAuth client).

Set `CHROME_PATH` if Chrome is not at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. A failing e2e run writes screenshots to `test-results/`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Page shows old sample data after an update | the seed version changed; use **Reset sample data**, or clear site data |
| Port 3000 busy | stop the other process, or run `PORT=3001 npm run dev` |
| A page loads blank for a second | the app is loading your saved data; this is expected on first paint |
| `npm run e2e` cannot find Chrome | set `CHROME_PATH` |
