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

## Checks

```bash
npm run check   # lint + typecheck + unit tests + production build
npm run e2e     # browser smoke test: needs `npm run dev` running and Google Chrome installed
```

Set `CHROME_PATH` if Chrome is not at `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. A failing e2e run writes screenshots to `test-results/`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Page shows old sample data after an update | the seed version changed; use **Reset sample data**, or clear site data |
| Port 3000 busy | stop the other process, or run `PORT=3001 npm run dev` |
| A page loads blank for a second | the app is loading your saved data; this is expected on first paint |
| `npm run e2e` cannot find Chrome | set `CHROME_PATH` |
