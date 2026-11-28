# One Academy

A learning and support platform for research scholars (PhD, M.Phil and early-career researchers) in India. It organises learning around the PhD journey, from choosing a topic to the viva. It combines instructor-led courses, bundles, live sessions and human support, and positions itself as the ethical, skill-building alternative to "PhD assistance" services.

- **Requirements:** [`docs/brd-v2.txt`](docs/brd-v2.txt) (BRD v2.0). The original [`docs/brd.txt`](docs/brd.txt) is v1.0, superseded.
- **Stack:** one Next.js app plus PostgreSQL, nothing else (BRD Section 22).
- **Status:** Step 1 in progress: the full frontend, with no backend, running on sample data. See [`docs/progress.md`](docs/progress.md) and [`docs/frontend-plan.md`](docs/frontend-plan.md).

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. The gear button at the bottom-left of every page switches between demo accounts (learner, instructor, content manager, support, finance, super admin; password `Demo@12345`), resets the sample data, and opens the mock mailbox where every email and SMS lands. Nothing real is sent and nothing leaves your browser.

More: [`docs/running-locally.md`](docs/running-locally.md).

## Checks

```bash
npm run check    # lint + typecheck + unit tests + production build
npm run e2e      # browser smoke test (dev server running, Chrome installed)
```

## Repository layout

```
one-academy/
├── src/
│   ├── app/            routes: (public), (auth), (app) learner, studio, admin, dev
│   ├── components/     ui (design system), layout, catalogue
│   ├── lib/            store, services, hooks, selectors, helpers
│   ├── data/           sample data
│   └── config/         site settings, navigation
├── e2e/                browser smoke test
├── docs/               BRD, plan, progress, decisions
├── infra/              OLD stack (Docker Compose, staging); to be replaced in Step 2
└── CLAUDE.md           rules and context for Claude Code sessions
```

## Documentation

| Doc | Purpose |
|---|---|
| [`docs/progress.md`](docs/progress.md) | where the build stands and exactly how to resume |
| [`docs/frontend-plan.md`](docs/frontend-plan.md) | Step 1 plan: architecture, conventions, demo accounts, every screen by build round |
| [`docs/brd-v2.txt`](docs/brd-v2.txt) | BRD v2.0: requirements and the Next.js + PostgreSQL stack decision |
| [`docs/decisions.md`](docs/decisions.md) | dated log of decisions that change the plan |
| [`docs/running-locally.md`](docs/running-locally.md) | run, check and troubleshoot |
| [`docs/software-requirements.md`](docs/software-requirements.md) | what to install |
| [`docs/brd.txt`](docs/brd.txt) | BRD v1.0 (superseded) |
| `docs/timeline.md`, `docs/modules/`, `docs/runbooks/`, `docs/qa/`, `docs/one-academy-plan.html`, `docs/architecture.svg` | **stale:** written for the earlier Python/React stack; to be rewritten for Step 2 |

## Principles

- **Academic integrity:** the platform teaches, guides and reviews. It never writes theses, papers, synopses or analyses for scholars (BRD Section 13).
- **Accessible by default:** keyboard use, visible focus, labels on every field, 44px tap targets, 360px layouts (WCAG 2.1 AA).
- **Money and access are never guessed:** access comes only from payments or admin actions, and every admin change is audited (enforced for real in Step 2).
