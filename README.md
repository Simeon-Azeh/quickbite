# QuickBite

**Good food. Delivered fast.** QuickBite is a fictional food-ordering platform for a beginner-friendly AI coding and automation course. Prices use FCFA. **Demo only: no real payments or deliveries.** Use fictional customer data only.

## Deployment status

The application now has a Vercel-compatible entry point that preserves the existing pages, checkout, administrator interface and support assistant. Hosted sessions, request leases and quotas use private Supabase state; session contents are encrypted. Public demonstration readiness still requires applying migration 15 and completing live verification. Nothing has been deployed by this change.

Read [DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md) for exact Vercel settings, environment names, migration order, n8n Cloud requirements, custom-domain setup and rollback. The single-order demo tool is permanently disabled on Vercel. Optional integrations with invalid configuration are disabled individually, leaving the rest of the application available.

## Local features

- Browse, search and filter the current meal catalogue.
- Save cart identifiers and quantities in browser storage; calculate current FCFA prices.
- Save simulated guest orders in Supabase with protected confirmations and duplicate-safe retry/recovery.
- Explicitly select browser-only mock checkout for the learning exercise; it is not an outage fallback.
- Sign in as a provisioned administrator to view metrics, manage meals and update permitted order statuses.
- Optionally send order-created events to local n8n, use AI menu help and request administrator review of an authorized fictional order.

Customer account registration/login is not implemented. Guest checkout does not create an administrator identity.

## Technologies and architecture

HTML, CSS and browser JavaScript form the frontend. Node.js 24, Express 5 and express-session provide the local backend. Native fetch calls Supabase Auth and PostgreSQL REST/RPC endpoints. Optional n8n workflows provide automation and AI responses. Tests use Node's built-in test runner, assertions and VM, with local HTTP requests and mocked upstream services.

```text
Local browser -> Express API -> Supabase Auth / PostgreSQL RPCs
                            -> optional local n8n workflows

Vercel -> api/index.js -> same Express API -> Supabase durable state / Auth / RPCs
                                         -> authenticated n8n Cloud HTTPS webhooks
```

| Files | Responsibility |
| --- | --- |
| `server.js`, `server-utils.js` | Local file allowlist, security middleware, guest sessions, checkout and validation |
| `cart.js`, `catalogue.js`, page scripts | Browser cart, shared current-catalogue loading and customer interface |
| `admin-auth.js`, `admin-meals.js`, `admin-orders.js` | Server-verified administrator identity/role and protected operations |
| `order-webhook.js`, `support-agent.js`, `support-chat.js` | Optional local integration boundaries |
| `api/index.js`, `hosted-deployment.js`, `hosted-runtime.js`, `vercel.json` | Hosted configuration, encrypted durable sessions, fenced leases, quotas and Vercel entry point |
| `supabase/` | One-time migrations and separate rollback-based verification scripts |
| `tests/`, `docs/` | Automated checks, requirements and detailed setup/verification guides |

SQL computes authoritative prices and saves order/item snapshots transactionally. Order IDs alone do not authorize confirmation access. Administrator requests verify Auth identity and the approved role. Privileged keys and tokens stay server-side. Request bodies, upstream errors and credentials must not be logged.

## Installation and local configuration

Use Node.js **24.x** and npm. From the project directory:

```powershell
npm ci
```

For a new checkout without `.env`, copy the template. Never overwrite an existing private configuration:

```powershell
Copy-Item .env.example .env
```

Fill `.env` privately using your dedicated development project. These are placeholders, not usable credentials:

```dotenv
PORT=8000
HOST=127.0.0.1
NODE_ENV=development
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_PRIVATELY
SUPABASE_SECRET_KEY=sb_secret_REPLACE_PRIVATELY
SESSION_SECRET=REPLACE_WITH_RANDOM_HEX
APP_ORIGIN=
SESSION_ENCRYPTION_KEY=
AI_DAILY_REQUEST_LIMIT=50
AI_HOURLY_REQUEST_LIMIT=10

N8N_WEBHOOK_ENABLED=false
N8N_WEBHOOK_URL=
N8N_WEBHOOK_SECRET=
SUPPORT_AGENT_ENABLED=false
SUPPORT_AGENT_SECRET=
SUPPORT_DEMO_ORDER_REFERENCE=
SUPPORT_CHAT_ENABLED=false
N8N_SUPPORT_CHAT_URL=
N8N_SUPPORT_CHAT_SECRET=
```

Generate a session secret privately using the following command. Its output is sensitive: do not record, paste into chat or commit it.

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Keep actual credentials in `.env` (ignored by Git), never in browser code or workflow exports. The Supabase secret is privileged across the project; application table restrictions do not restrict unrelated project resources. Restart after environment changes. Inherited shell variables take precedence over `--env-file` values.

## Supabase setup

Use the SQL Editor as `postgres` in a dedicated fictional-data project. Inspect existing migration history first: these scripts are one-time migrations, not a reset tool. For a fresh project, run the following files under `supabase/` in order:

1. `01_schema_seed.sql`
2. `02_security.sql`
3. `03_checkout.sql`
4. `05_confirmation_recovery.sql`
5. `06_admin_auth.sql`
6. `07_admin_dashboard.sql`
7. `09_admin_meals.sql`
8. `11_admin_orders.sql`
9. `13_support_demo_status.sql` — optional local single-order demonstration only; omit for a new public project.
10. `14_support_reviews.sql` — website support-review actions.
11. `15_hosted_runtime.sql` — required for Vercel: encrypted sessions, shared leases/quotas and fenced wrappers around existing mutations.

Files `04`, `08`, `10`, `12` and `16` are development verification scripts, not migrations. Run after their corresponding migrations and prerequisites; checkout verification also needs migration 05. They roll back fixture changes. If an assertion leaves a transaction open, issue `ROLLBACK`; do not commit the test transaction. Administrator checks need a provisioned admin profile. Scripts 04 and 16 include additional two-connection locking procedures.

Provision staff through Supabase Auth and an approved `profiles` role using [M05_ADMIN_AUTH.md](docs/M05_ADMIN_AUTH.md). Disable public new-user sign-ups for this staff-only demo. Never assign roles from user-editable metadata.

See [backend setup](docs/M04_BACKEND_SETUP.md) and [persistent checkout](docs/M04_PERSISTENT_CHECKOUT.md) for local history. For Vercel, additionally set `APP_ORIGIN` to one canonical HTTPS origin and `SESSION_ENCRYPTION_KEY` to a separate random 32-byte value encoded as 64 hex characters. Keep both session keys stable across deployments. Use separate databases/credentials for protected previews and production.

## n8n integration

Integrations are disabled by default. Local mode accepts fixed loopback destinations; hosted mode accepts fixed authenticated `https://YOUR_WORKSPACE.app.n8n.cloud/webhook/YOUR_PATH` endpoints only, without credentials/query/fragment or redirects. Keep different random secrets for each integration.

| Integration | Local configuration and receiver contract |
| --- | --- |
| Order-created event | `N8N_WEBHOOK_ENABLED=true`, full `N8N_WEBHOOK_URL`, private `N8N_WEBHOOK_SECRET`; POST JSON with Header Auth `X-QuickBite-Webhook-Secret` |
| Website AI menu chat | `SUPPORT_CHAT_ENABLED=true`, full `N8N_SUPPORT_CHAT_URL`, separate `N8N_SUPPORT_CHAT_SECRET`; POST with Header Auth `X-QuickBite-Chat-Secret`; return `application/json` containing `{ "output": "Menu answer" }` |
| Single-order demonstration tool | `SUPPORT_AGENT_ENABLED=true`, separate 64-character hex `SUPPORT_AGENT_SECRET`, one approved `SUPPORT_DEMO_ORDER_REFERENCE`; read-only tool requires `X-QuickBite-Support-Secret` |

Model credentials belong privately in n8n. Ground menu answers in the current public catalogue; do not give website chat private data, order tools, write tools or conversation memory. Minimize execution and model-provider retention. Pattern-based filtering cannot guarantee that arbitrary free text contains no personal information.

`automations/order-notifications.json` is an inactive manual learning example generating text, not an authenticated webhook receiver or actual email delivery. Order-event delivery is best effort with a three-second timeout and no durable retry queue. A missed notification must never trigger a replacement order.

Hosted checkout awaits the bounded notification attempt before responding; notification failure never changes a saved order into a failed order. Delivery remains best effort: a process failure or lost database response can still lose an event. No outbox or automatic delivery retry is claimed.

Hosted chat maps visitor messages to fixed server-owned menu prompts, so raw visitor text never reaches the model/webhook. Order actions remain deterministic and guest-authorized. Shared AI reservations default to 50/day and 10/hour; failures consume reservations. Configure workflow token/iteration limits and provider spending alerts before enabling it. [Deployment guide](docs/DEPLOYMENT_GUIDE.md) contains the exact contract. Detailed local guides: [webhooks](docs/N8N_WEBHOOK_SETUP.md), [restricted demo tool](docs/SUPPORT_AGENT_DEMO.md), [website assistant](docs/M10_WEBSITE_ASSISTANT.md).

## Run and test locally

```powershell
npm start
npm run check
npm test
node --test tests/deployment.test.js
```

`npm start` runs `node --env-file=.env server.js`. Open **http://localhost:8000** (or the configured port); use `localhost` consistently. Administrator sign-in is `/admin-login.html`. Do not serve the repository with a general-purpose directory server: private files must stay behind Express's exact public-file allowlist.

`npm run check` syntax-checks the scripts listed in `package.json`, including the hosted entry point, configuration and runtime. `npm test` runs all test files. Deployment tests exercise the functional app across independent instances with a shared mock database; no Supabase, n8n, Vercel or domain service is contacted. Existing tests cover validation, guest isolation/recovery, admin authorization/interfaces, webhook failure isolation and chat boundaries. Tests do not require real `.env` values, apply SQL or prove deployed policies/platform routing. Historical counts in phase documents describe earlier snapshots.

## Educational limitations

- Local sessions, request locks and limits remain process-local. Hosted mode instead uses Supabase, Secure cookies and fixed HTTPS host validation; deployment restarts retain hosted recovery state when database and keys are unchanged.
- Do not replace uncertain orders blindly. If an invocation is interrupted, its 120-second database lease can temporarily return 409; retry the same attempt after it expires.
- Notifications are awaited on Vercel but are not guaranteed delivery. Daily reporting remains an n8n Cloud schedule, not a background function in Vercel.
- There are no real payments, deliveries, customer accounts or live human support. Review requests save categories without promising a response time.
- Checkout accepts up to 20 distinct meals; early cart enforcement remains a separate improvement.
- AI can be inaccurate and privacy patterns are incomplete. Use fictional data only.
- Browser/device/accessibility checks, live database authorization, concurrency, backup/restore, hosted workflow and Vercel/domain checks remain manual release gates.

Project rules: [AGENTS.md](AGENTS.md). Requirements: [PROJECT_BRIEF.md](PROJECT_BRIEF.md). Progress and acceptance gates: [development roadmap](docs/DEVELOPMENT_ROADMAP.md).
