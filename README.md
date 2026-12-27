# Tailboard (Team Ops)

Tailboard is a field-service management app for companies that send people out to fix things: a job board and calendar, job sheets with checklists and photos, shifts, stock and equipment, sign-off, an inbox and an audit trail. It is a complete product built on [Pluggie](https://pluggie.app): one `pluggie.yaml`, two functions and one Cloudflare Worker.

![The job board](web/static/img/shot-board-light.webp)

**Live:** https://team-ops.partners-0a6.workers.dev. Choose "Try the demo" to walk in as a manager or a technician. Every visitor gets a private sample company that is deleted within a day.

## Run it on your laptop

You need Node 22 or later. Nothing else: the local server answers from an in-memory stand-in for Pluggie, with accounts and the demo working.

```bash
npm ci && npm --prefix web ci
npm run dev            # http://localhost:8791
```

[QUICKSTART.md](QUICKSTART.md) shows how to run it on your own Pluggie project.

## What runs where

| Need | Pluggie service |
|---|---|
| Companies, members, invitations, sites, jobs, shifts, stock, equipment, requests, activity | Content: eleven private collections with workflows |
| Every rule: who may see, move, approve or change what | Functions: `team-ops-api` |
| Sign-up, sign-in and sessions | Auth |
| Photos on a job | Media |
| The inbox | Notify |
| Clearing old sample companies and flagging late jobs | Jobs, running `team-ops-tidy` |

The Worker draws the pages. It holds one project token as a secret, passes the visitor's own session to the function, and never sends the token to the browser. The pages work without JavaScript; with it, changes show at once and are rolled back if the server refuses them.

## Roles

| Role | May |
|---|---|
| Manager | do everything, including the team, the audit trail and approving any amount |
| Dispatcher | plan all jobs and shifts, edit customers and stock, approve purchases up to £250, never their own requests |
| Technician | see and work on their own jobs, use stock, ask for approval |

The function reads the role from the member's record on every call. A new account belongs to no company until it opens one or accepts an invitation, so it sees nobody else's data. `test/web.test.ts` proves it.

## Layout

| Path | |
|---|---|
| `pluggie.yaml` | the backend: collections, workflows, functions, the job and the message templates |
| `core/` | the rules, as typed actions; every interface calls these |
| `functions/` | the two functions: thin wrappers around `core/` |
| `web/` | the Worker: pages, styles, the small browser script |
| `src/` | applying `pluggie.yaml`, building the web client, the local server |
| `test/` | tests of the rules and of the whole site against the stand-in |

## Checks

```bash
npm run check          # build, lint, types, tests
```

What Pluggie cannot do yet, and how this app copes, is in [GAPS.md](GAPS.md).

## Licence

MIT. The fonts are Big Shoulders Display and Atkinson Hyperlegible Next and Mono, under the SIL Open Font License. The illustrations are drawn for this project.
