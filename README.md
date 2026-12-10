# QuickBite

**Good food. Delivered fast.** QuickBite is a fictional food ordering application for a beginner-friendly AI coding and automation course. Prices use FCFA. Use fictional customer data only: no real payments or deliveries occur.

## Main features

- Search and filter the current meal catalogue.
- Manage a browser-saved cart and review current prices.
- Save simulated orders through guest checkout, with protected confirmation and retry recovery.
- Choose an explicit, temporary browser-only checkout learning mode.
- Sign in as a provisioned administrator to view dashboard metrics, manage meals and update permitted order statuses.
- Optionally send order-created events to local n8n and enable AI menu help.
- Check authorized guest order status and save complaint categories for administrator review.

Customer registration and customer-account login are not implemented; customers use guest sessions.

## Technologies and architecture

HTML, CSS and browser JavaScript provide the interface. Node.js 24, Express 5 and express-session provide the local backend. Native fetch connects to Supabase Auth and PostgreSQL REST/RPC endpoints. Optional n8n workflows supply notifications and AI menu responses. Tests use Node's built-in test runner, assertions and VM; no additional test framework is required.

```text
Browser pages -> same-origin Express API -> Supabase Auth / PostgreSQL RPCs
                                      -> optional local n8n webhooks
```

- `server.js`: exact public-file allowlist, request protections, guest sessions and checkout routes.
- `server-utils.js`: configuration, checkout normalization and shared security helpers.
- `catalogue.js`: shared loader returning validated meals; no fixture fallback on outages.
- `cart.js`, `menu.js`, `cart-page.js`, `checkout.js`, `order-api.js`, `mock-order.js`: customer flow.
- `admin-auth.js`, `admin-meals.js`, `admin-orders.js`: server-side administrator authorization and operations; page scripts render the interface.
- `order-webhook.js`, `support-agent.js`, `support-chat.js`: optional integration boundaries.
- `supabase/`: schema, permission migrations and separate verification scripts.
- `tests/`: mocked browser and upstream tests, plus real local Express HTTP requests.
- `docs/`: requirements, roadmap and detailed phase setup guides. Start with [PROJECT_BRIEF.md](PROJECT_BRIEF.md) and [AGENTS.md](AGENTS.md).

The browser stores cart identifiers and quantities only. Privileged API keys, admin access tokens and confirmation secrets stay on the server. SQL validates orders, computes prices and saves order/item snapshots in a transaction. Admin routes verify identity and role; mutations retain same-origin and CSRF protections.

## Installation

Use Node.js **24.x** and npm. In the project directory:

```powershell
npm ci
```

This installs the versions in the committed lockfile. Do not replace an existing private `.env`. For a new checkout without one:

```powershell
Copy-Item .env.example .env
```

## Environment configuration

Edit `.env` privately. The following values are placeholders, not usable credentials:

```dotenv
PORT=8000
HOST=127.0.0.1
NODE_ENV=development
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_PRIVATELY
SUPABASE_SECRET_KEY=sb_secret_REPLACE_PRIVATELY
SESSION_SECRET=REPLACE_WITH_RANDOM_HEX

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

Generate the session secret privately; this prints a new random value, so keep its output out of recordings and chat:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Never commit `.env`, paste private values into frontend code, or share credentials. Use separate random secrets for integrations. Optional settings can remain empty while their flags are `false`. Restart the application after environment changes; inherited terminal environment variables take precedence over `--env-file` values.

The Supabase secret key is privileged across the project. Use a dedicated development project and keep it server-only; application table restrictions do not limit access to unrelated project resources.

## Supabase setup

In a dedicated development Supabase project, use the SQL Editor as `postgres`. Inspect each script first. These are **one-time migrations**: check which have already succeeded and do not blindly rerun them or reset existing data.

For a fresh project, run migrations in this order:

1. `01_schema_seed.sql` — tables, constraints and fictional meals.
2. `02_security.sql` — roles, restricted grants and row-level security.
3. `03_checkout.sql` — transactional checkout and protected confirmations.
4. `05_confirmation_recovery.sql` — protected attempt recovery.
5. `06_admin_auth.sql` — backend administrator-role lookup.
6. `07_admin_dashboard.sql` — dashboard metrics.
7. `09_admin_meals.sql` — protected meal management.
8. `11_admin_orders.sql` — protected order management.
9. `13_support_demo_status.sql` — optional single-demo-order support tool.
10. `14_support_reviews.sql` — support-review queue for website support actions.

All filenames above are under `supabase/`. The numbered files `04`, `08`, `10` and `12` are verification scripts, not migrations. Run them separately in development after the corresponding migrations; checkout verification requires migration 05. They use rollback-based checks: follow each script's instructions and issue `ROLLBACK` if a failed assertion leaves a transaction open. The checkout script also describes a separate two-session concurrency check.

Provision administrator Auth users and their matching `profiles` role manually using [M05_ADMIN_AUTH.md](docs/M05_ADMIN_AUTH.md). Use private passwords and verified UUIDs. Disable public Auth sign-ups for this staff-only demo; no public role assignment is provided.

See [backend setup](docs/M04_BACKEND_SETUP.md) and [persistent checkout](docs/M04_PERSISTENT_CHECKOUT.md) for permission checks, recovery rules and detailed setup.

## n8n and AI integration

Integrations are disabled by default and require separately configured local n8n workflows. This repository does not automatically install or publish them.

| Integration | Requirements |
| --- | --- |
| Order-created notification | Enable `N8N_WEBHOOK_ENABLED`; set the full loopback endpoint in `N8N_WEBHOOK_URL` and a separate random `N8N_WEBHOOK_SECRET`. Receiver: POST JSON with Header Auth `X-QuickBite-Webhook-Secret`. |
| Website AI menu chat | Enable `SUPPORT_CHAT_ENABLED`; set the full loopback endpoint in `N8N_SUPPORT_CHAT_URL` and separate `N8N_SUPPORT_CHAT_SECRET`. Receiver: POST with Header Auth `X-QuickBite-Chat-Secret`; return JSON `{ "output": "Menu answer" }` with `application/json`. Configure model credentials privately in n8n. |
| Restricted demo-order tool | Enable `SUPPORT_AGENT_ENABLED`, set a separate 64-character random hex `SUPPORT_AGENT_SECRET`, and choose one fictional `SUPPORT_DEMO_ORDER_REFERENCE`. Calls require `X-QuickBite-Support-Secret`. This is separate from website chat. |

Example endpoint placeholders are `http://localhost:5678/webhook/YOUR_ORDER_ENDPOINT` and `http://localhost:5678/webhook/YOUR_CHAT_ENDPOINT`. URLs must be fixed loopback destinations without embedded credentials, query strings or fragments. Redirects are rejected. Enabled configuration is validated at startup.

Ground website AI answers in the current public `/api/meals` catalogue. Do not connect website chat to private order tools, write tools or conversation memory. Keep credentials out of workflow exports and minimize execution/model-provider payload retention. The application cannot enforce external retention settings or guarantee AI accuracy.

Order notifications are best effort with a three-second timeout, no durable queue and no automatic retry. A successful HTTP acknowledgement does not prove downstream notification delivery. `automations/order-notifications.json` is an inactive manual learning example that builds notification text; it is not the webhook receiver and sends no actual email.

See [order webhook setup](docs/N8N_WEBHOOK_SETUP.md), [support demo](docs/SUPPORT_AGENT_DEMO.md) and [website assistant setup](docs/M10_WEBSITE_ASSISTANT.md).

## Run locally

```powershell
npm start
```

This runs `node --env-file=.env server.js`. Open **http://localhost:8000** (or the configured port); use `localhost` consistently in the browser. Admin sign-in is `/admin-login.html`. Do not serve the project directory with a general-purpose static server: Express deliberately exposes only approved public assets.

## Automated checks

```powershell
npm run check
npm test
node --test tests/catalogue.test.js
```

`check` performs syntax checks on the scripts listed in `package.json`. `test` runs all `tests/*.test.js` files, including catalogue validation/retry, checkout recovery, administrator access and interfaces, webhook delivery isolation, and support tools/chat. The last command runs only the catalogue regression tests.

Tests use mocked Supabase/n8n responses and simulated browser elements; they do not need `.env` or live service credentials. They do not apply SQL or contact real services. Separately verify migrations/permissions, concurrent SQL behavior, real browser keyboard/mobile flows, and authenticated n8n workflows with fictional data. Historical test counts in phase documents describe earlier snapshots.

## Educational limitations

- Local development only: startup rejects production mode and non-loopback binding. HTTPS, Secure cookies, durable shared sessions and reviewed hosting configuration are required before deployment.
- Restarting loses in-memory sessions and checkout recovery secrets while saved database orders remain. Resolve uncertain orders before restarting; do not create a replacement order just because a response or notification is missing.
- Guest confirmation access expires within its 24-hour session; administrator sessions last at most one hour. Customer accounts are not available.
- Checkout accepts at most 20 distinct meals, although the current cart interface does not enforce that limit early.
- Payments, delivery and customer records are fictional. Human-review requests save a category for staff review; they provide no live response channel or promised response time.
- AI privacy filtering is pattern-based and AI answers can be wrong. Never submit personal, login or payment details.
- No guaranteed notification delivery, automated database migration runner or real-browser end-to-end test suite is included.
