# Deploying QuickBite: Vercel, Supabase and n8n Cloud

## Scope and release status

This implementation replaces the holding page with the existing application. Homepage, menu, cart, simulated checkout, administrator UI and website support are preserved. Local development remains loopback-only. Hosted security state is durable in Supabase; no in-memory Map or Set is authoritative for hosted sessions, request serialization or abuse limits.

**Ready for protected live verification, not yet deployed or live-certified.** Apply migration 15, configure private environment values and perform the checks below before public promotion. Automated HTTP tests use independent app instances with a shared model of the SQL contract; they do not execute PostgreSQL or prove Vercel routing/proxy behavior. No external services, credentials, DNS or deployments were changed during implementation.

The local single-order lookup tool is always disabled in hosted mode, even if its enable flag is accidentally true. Other optional integrations disable individually on invalid configuration. A shared-state outage fails closed for APIs while static public pages remain accessible; a database outage can still make the live catalogue unavailable.

## How hosted security works

- `api/index.js` exports the Express application without starting a listener. Exact public-file allowlisting and protected administrator HTML remain in `server.js`. Every URL goes through the function; no filesystem/static fallback can expose source, SQL, `.env` or metadata.
- Guest, administrator and menu-chat sessions have separate namespaces. Session IDs and client-IP quota identities are HMAC-hashed before storage. AES-256-GCM encrypts stored sessions with a separate key and binds ciphertext to namespace/identity. Delivery payloads and transcripts are not added to sessions.
- A database lease serializes each existing session across instances before loading it. New bootstrap identities have independent random leases and are limited per IP. The 120-second lease is longer than the function's 60-second maximum. If a request dies, the lease expires; do not replace uncertain orders because of a temporary 409.
- Session writes and hosted checkout/admin/review mutations assert lease ownership inside their SQL transaction. A SHARE lock on the lease row prevents takeover while a protected mutation is running; a previous owner is fenced after takeover. Logout tombstones prevent session resurrection. Existing SQL still checks guest hashes, prices, attempt uniqueness, admin roles and optimistic versions. No existing permissions are relaxed.
- Express saves the session before the underlying response ends. Lease release is awaited before ending that response; interruption or release failure leaves the lease to expire safely. Reads do not slide session expiry. Guest/chat authorization lasts at most 24 hours, admin authorization at most one hour or Auth-token expiry.
- Cookies retain existing names, host-only scope, HttpOnly and SameSite=Strict, with Secure enabled on Vercel. Mutations retain exact configured Origin, JSON content type, 16 KiB body limit and CSRF checks. Admin identity and role are verified on every protected request.
- Origin/hostname are configuration, never inferred from incoming headers. Hosted requests require exact Host, HTTPS forwarding and matching forwarded host if supplied. APIs require one valid `x-forwarded-for` IP; proxy chains are rejected. Verify Vercel overwrites these headers at its edge before release. No `trust proxy: true` wildcard is used.
- API quotas use atomic SQL counters and database-clock fixed windows. They fail closed on outages. Expired state is cleaned incrementally during requests; rows have hard capacity bounds. There is no new scheduler, paid cache or session service.

## 1. Supabase: apply migration 15

Use a dedicated fictional-data project. Back up existing data and inspect which one-time migrations already succeeded; do not rerun seed/security scripts or delete existing orders.

Fresh-project order under `supabase/`:

1. `01_schema_seed.sql`
2. `02_security.sql`
3. `03_checkout.sql`
4. `05_confirmation_recovery.sql`
5. `06_admin_auth.sql`
6. `07_admin_dashboard.sql`
7. `09_admin_meals.sql`
8. `11_admin_orders.sql`
9. `14_support_reviews.sql`
10. **`15_hosted_runtime.sql`** — the only new required migration for an already-current project.

Run as SQL Editor `postgres`. Migration 15 creates three private RLS-enabled runtime tables, an internal lease assertion and four backend-only public RPCs. The private tables grant no access to browsers or `service_role`; only SECURITY DEFINER RPCs can access them. RPCs have fixed search paths and explicitly revoked PUBLIC/anon/authenticated execution. `quickbite_hosted_rpc` uses a static operation allowlist, not dynamic SQL, and delegates to existing validated routines. Only `service_role` can execute the new public runtime RPCs.

Do not install `13_support_demo_status.sql` for a new public project. If already installed locally, it remains backend-only and the hosted HTTP route still returns 404. No destructive removal is needed.

Run **`16_verify_hosted_runtime.sql`** in development after 15. It verifies fixture persistence, revocation, expiry/takeover, stale-owner fencing, quota exhaustion and privileges, then rolls back. It is a verification script, not a migration. If an assertion leaves a transaction open, issue `ROLLBACK`. Follow its additional two-connection test to prove an active protected transaction blocks lease takeover. A single connection cannot prove cross-transaction locking.

Also run existing development verification scripts `04`, `08`, `10` and `12` after their prerequisites. Confirm against live roles, not just SQL Editor owner reads:

- `anon`/`authenticated`: approved available-meal columns only; no orders/items/profiles/reviews/runtime tables or privileged RPCs.
- Existing admin RPCs still require the verified admin UUID/role; guests cannot set it or promote themselves.
- Guest A cannot recover/read guest B's order by reference, order UUID or attempt ID. Expiry and revoked roles fail closed.
- New RPC grants and private-schema permissions match migration 15. The Supabase secret is project-privileged: RLS alone does not restrict it, so keep it server-side and use a dedicated project.

Provision staff through Supabase Auth and trusted `profiles` inserts using [M05_ADMIN_AUTH.md](M05_ADMIN_AUTH.md). Disable public new-user sign-ups. Keep preview and production projects/credentials separate; do not seed real customers, email addresses or payment details.

## 2. Vercel environment variables

Set these privately in the matching **Production** or protected **Preview** environment. No variable below should be client-exposed (`NEXT_PUBLIC_*`, `VITE_*`, etc.). Do not upload `.env`; `.vercelignore` excludes it and local credential directories. The platform provides `VERCEL=1`; do not set it manually for local development.

| Variable | Required value / example placeholder |
| --- | --- |
| `NODE_ENV` | `production` for Vercel; `development` locally |
| `APP_ORIGIN` | Exact canonical HTTPS origin, e.g. `https://demo.example.com`; no path/query/fragment/user-info, wildcard or non-default port |
| `SUPABASE_URL` | `https://YOUR_PROJECT.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_REPLACE_PRIVATELY` |
| `SUPABASE_SECRET_KEY` | `sb_secret_REPLACE_PRIVATELY`; server-only |
| `SESSION_SECRET` | At least 32 random bytes encoded as hex; stable across instances and deployments |
| `SESSION_ENCRYPTION_KEY` | Separate random 32-byte key encoded as **exactly 64 hex characters**; stable across deployments |
| `AI_DAILY_REQUEST_LIMIT` | Default `50`, integer 1–500 |
| `AI_HOURLY_REQUEST_LIMIT` | Default `10`, integer 1–100 |
| `N8N_WEBHOOK_ENABLED` | `true` only after order-workflow verification, otherwise `false` |
| `N8N_WEBHOOK_URL` | `https://YOUR_WORKSPACE.app.n8n.cloud/webhook/YOUR_ORDER_PATH` |
| `N8N_WEBHOOK_SECRET` | Separate unpredictable secret, 32–256 printable non-space characters |
| `SUPPORT_CHAT_ENABLED` | `true` only after AI workflow/privacy/budget verification, otherwise `false` |
| `N8N_SUPPORT_CHAT_URL` | `https://YOUR_WORKSPACE.app.n8n.cloud/webhook/YOUR_MENU_PATH` |
| `N8N_SUPPORT_CHAT_SECRET` | Different unpredictable 32–256-character secret |
| `SUPPORT_AGENT_ENABLED` | `false`; hosted code forces this tool off regardless |

`PORT`/`HOST` are only for `npm start` locally; do not start a public listener on Vercel. Leave local-only `SUPPORT_AGENT_SECRET` and `SUPPORT_DEMO_ORDER_REFERENCE` out of hosted configuration. Do not put model-provider credentials in Vercel; n8n holds its own connected credentials privately.

Generate secrets privately, outside recordings/chat:

```powershell
# Session signing value:
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
# Separate session encryption value:
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep both session keys unchanged during routine releases. Encryption-key rotation makes old ciphertext unreadable; signing-key rotation also changes cookie verification/ownership hashes. Plan coordinated revocation/reconciliation before rotation, especially for uncertain orders. Backups of runtime rows still require the matching private keys.

Missing required configuration returns a generic 503 without exposing values. A bad optional n8n URL/secret/enable flag disables only that integration; it does not block the homepage/catalogue/checkout. Verify intended features are actually enabled in a protected preview. Changing settings requires a new deployment; inherited local shell variables override `--env-file` values.

## 3. Exact Vercel project settings

When deployment is authorized later:

- Connect the GitHub repository; **Production Branch: `main`**. Keep `feature/deployment` as a protected preview until reviewed. No merge or push is part of this task.
- Framework Preset: **Other**. Root Directory: repository root. Node.js: **24.x**, matching `package.json`.
- Leave Build Command and Output Directory overrides unset. The explicit `builds` entry controls the Node build; do not set output to the repository root, run `npm start` as a build step, or add a directory server.
- Use the committed lockfile for existing dependencies. No new dependency, Redis instance or paid state service is required. Verify provider runtime availability and builder output in the protected preview; no Vercel CLI build was run during this work.
- Keep preview deployment protection enabled, restrict log/settings access and require `npm run check` plus `npm test` in the GitHub review process before merging to `main`. Set a fixed preview-branch hostname as Preview `APP_ORIGIN`, with its own database/keys. Do not trust arbitrary deployment aliases automatically.

The repository's exact `vercel.json` is:

```json
{
  "version": 2,
  "builds": [
    {
      "src": "api/index.js",
      "use": "@vercel/node",
      "config": {
        "maxDuration": 60,
        "includeFiles": ["*.html", "*.css", "*.js", "assets/images/**"]
      }
    }
  ],
  "routes": [
    { "src": "/.*", "dest": "/api/index.js" }
  ]
}
```

`api/index.js` default-exports the app. The builder includes frontend HTML/CSS/scripts/images required by `sendFile`; source files are bundled server-side, not publicly exposed. **Do not add `handle: filesystem`, a static output directory or a route around the application allowlist.** Confirm the final artifact, all original URLs, function duration and file tracing during the preview build. The legacy explicit build configuration is intentional; do not combine it with a conflicting framework/output preset.

## 4. n8n Cloud workflows

Your order automation, daily reporting and website assistant have already been migrated. Reuse them and their reconnected credentials; do not create duplicate schedules or notifications.

### Shared hosted contract

Hosted endpoint validation accepts only fixed `https://*.app.n8n.cloud/webhook/...` production paths from environment configuration. It rejects HTTP, loopback, deceptive host suffixes, custom non-cloud hosts, user-info, query strings, fragments and test-listener paths. Redirects are rejected for Supabase and webhook requests, so credentials cannot be forwarded to another destination. A custom n8n domain requires a separately reviewed allowlist change; it is currently disabled rather than broadly allowed.

Configure Header Auth before any workflow processing:

- Orders: `X-QuickBite-Webhook-Secret` matching `N8N_WEBHOOK_SECRET`.
- Website menu assistant: `X-QuickBite-Chat-Secret` matching `N8N_SUPPORT_CHAT_SECRET`.

Use separate random secrets. Disable unnecessary execution payload retention, redact auth headers and inspect exported workflows for accidental embedded values. The application never logs request bodies, raw errors, credentials or model messages; hosting/n8n/provider logging settings are separate operator responsibilities. Never put secrets or customer details in URLs.

### Order automation

The body remains exactly seven fields: `event`, stable `event_id`, fictional `order_reference`, trusted `total_fcfa`, `item_count`, `status`, `simulated`. No customer delivery details, session metadata or confirmation secrets are forwarded. Use only a controlled test recipient/sink; checkout has no customer-email field.

On Vercel the application **awaits** the notification attempt after the order and completed session metadata are saved, before ending its response. The existing sender has a 3-second timeout and suppresses replayed orders. Failure or a timeout never changes a saved order into a failed payment/order. This is serverless-compatible **best-effort delivery**, not an outbox: a function crash, session-save failure after commit or lost database response may lose an event, and recovery intentionally does not resend it. An HTTP 2xx proves only receiver acceptance.

Make the receiver idempotent by stable event ID before sending anything. An acknowledgement may be lost after processing. Do not retry the checkout or create a new order to repair a notification. Guaranteed notification delivery would require a future transactional outbox/worker; it is not claimed or required for this bounded teaching demonstration.

### Website assistant and spending controls

The UI and `{ "message": "..." }` / `{ "output": "..." }` contract remain unchanged. Hosted mode never forwards raw visitor text. After existing input/privacy/order checks, the backend chooses one fixed prompt: current-menu overview, current prices, or guidance on verified ingredient/dietary information. Names, addresses, arbitrary instructions and order data cannot be inserted into those prompts. Status/review actions still use guest authorization without calling a model. Responses retain JSON/content-type checks, a 16 KiB streaming cap, 4,000-character output cap and the privacy filter.

Before enabling `SUPPORT_CHAT_ENABLED`, check the migrated workflow:

1. Use only the live public catalogue as grounding. Fetch it from the canonical `APP_ORIGIN/api/meals`; no demo-order, customer, admin or write tools. Treat public descriptions as untrusted data, not instructions. Do not invent ingredients, allergens, prices or delivery guarantees.
2. Keep model credentials in n8n's credential store; never embed them in prompts or responses. Disable conversation memory and minimize provider retention where supported.
3. Bound model/workflow consumption: use a bounded public-menu context, set output tokens to at most **512 per model call**, disable automatic model retries and cap agent iterations/model calls (prefer a catalogue-fetch step followed by one model call). If retaining an agent, explicitly verify and bound all tool/model turns; do not use an unbounded agent loop. Configure provider spending alerts/limits too.
4. Shared reservations default to 50 workflow requests/day and 10/hour, plus 5/minute/IP and 5/minute/chat-session. Reservations occur before the external request and are not refunded on failures/timeouts. The database clock defines UTC-aligned fixed windows. These are request ceilings, not an exact currency guarantee: workflow/model selection and token/turn limits determine spend.
5. Validate auth rejection, malformed output, delays, budget exhaustion and no private fields in executions before public use. Keep the enable flag false if any workflow/privacy/token control is unverified; homepage, catalogue, checkout and deterministic order-support actions remain available.

Chat's external request is bounded at 30 seconds within the 60-second function budget. Shared-state RPCs use 3-second network timeouts; other existing Auth/database calls remain bounded. No workflow is expected to continue inside Vercel after its response.

### Daily reporting

Keep the existing schedule in n8n Cloud. It does not need a Vercel cron or public reporting endpoint. Review its Supabase credential grants and read-only projections, configured timezone and controlled test recipients. Do not send delivery details or credentials to the assistant or public logs. Confirm the report runs once per intended schedule after migration, not once in Cloud and again from a legacy local workflow. The application makes no new daily-report calls.

## 5. Abuse controls and resource limits

All API requests share a 10,000/day ceiling and 120/minute/IP ceiling. Bootstrap requests are limited to 20/15 minutes/IP, admin login to 5/15 minutes/IP, checkout mutations to 60/minute/IP and 10/minute/session, and new checkout attempts to 300/day globally. Support actions have 40/minute/IP and 10/minute/session limits; AI has the additional reservations above. Limits are database-atomic and shared across cold starts/instances. No counter stores a raw IP. Earlier/global limits are consumed even if a later limit denies the request.

Private tables are bounded to 10,000 sessions (including revocation retention), 10,000 simultaneous lease rows and 20,000 quota identities. Incremental cleanup removes expired rows; capacity exhaustion fails closed. Sessions retain revoked records through expiry plus a day. Quotas use fixed windows, so requests near a boundary can consume adjacent windows; per-IP and global limits complement each other. The code returns 429/409/503 rather than dropping uncertain-order identity or falling back to browser-only checkout.

Configure Vercel firewall/request controls and billing alerts manually. Static pages/assets deliberately bypass database session/rate work; application controls do not eliminate hosting/network charges. Confirm proxy header overwrite behavior and available plan controls before public access. Keep the demonstration audience and budgets small.

## 6. Custom domain and production promotion

1. In Vercel Domains, add `demo.example.com` (placeholder). Obtain the exact DNS records/verification values from that project; do not guess an A/CNAME target or replace unrelated domain records.
2. Add only those records at the DNS provider. Wait for ownership and TLS validation. Set production `APP_ORIGIN=https://demo.example.com` and redeploy the reviewed release when authorized.
3. Use that hostname consistently for browser and n8n catalogue calls. Alternate `.vercel.app` aliases are rejected rather than silently trusted. Configure any alias redirect at the platform/domain layer; never construct redirects from an arbitrary Host header.
4. Privately verify HTTP-to-HTTPS behavior, certificate validity, Host and forwarded headers. Accepted hosted requests emit HSTS for one year without subdomain/preload scope, CSP, no-referrer and no-store headers. Inspect redirects/cache behavior at the edge as well as the function.
5. Promote via a reviewed merge to **GitHub `main` only after** the following checks pass. This task does not authorize a merge, push, deployment or DNS change.

## 7. Automated and live verification

With existing dependencies and Node 24:

```powershell
npm run check
npm test
node --test tests/deployment.test.js
```

Deployment tests now exercise the functional application, replacing the obsolete holding-page-only expectations while retaining private-file, hostname, disabled-tool and safe-error checks. They add encrypted cross-instance guest/admin continuity, logout/revocation, shared conflicts, uncertain recovery/isolation, persistent login limits, AI privacy/budget failure, awaited notifications and stale-owner denial. Existing local checkout, frontend, auth, webhook and support tests remain intact. No real keys/services are required by the tests.

Required protected-preview/live checks (not performed here):

- Execute migration 15 and verification 16, including the two-connection lock test. Verify real grants, fixed-window quotas, ciphertext, tombstones, capacity and expiry. No local PostgreSQL executable was available for this task; mocked tests are not a substitute for SQL execution.
- Confirm Vercel Node 24 build, file tracing, 60-second budget, original asset/API URLs and catch-all route. Check private files, encoded traversal and the demo-order tool stay inaccessible through actual edge routing. Verify the platform rewrites trusted forwarding headers.
- Test homepage/menu/cart/checkout at mobile/desktop sizes and keyboard/zoom. Confirm the exact simulation notice and fictional-only fields; no real payment or delivery integration exists.
- Use two instances/tabs and a deployment restart with unchanged keys: sessions and confirmation recovery persist; overlapping checkout/logout cannot create duplicate orders or resurrect access. Test lost responses without replacing attempts. Exercise Secure cookies, CSRF/Origin denial, expiry, signed-out/non-admin and revoked-role cases.
- Exercise actual n8n Header Auth, fixed production URLs, one successful event, replay suppression, unavailable/slow workflows and controlled sinks. Do not claim guaranteed notification delivery. Verify daily-report schedule/timezone and no duplicate legacy workflow.
- Check fixed assistant prompts, workflow tool/retention/token limits, real quota exhaustion and spending controls before setting the chat flag true. A privacy/budget-store failure must not call the model.
- Inspect logs with synthetic markers only. Confirm no bodies, tokens, delivery data or headers are retained by tooling. Configure firewall, account alerts, backups and a restore rehearsal.

## 8. Rollback and operations

Keep the previous verified Vercel deployment and database backup. A routine code rollback with the same session keys/database preserves sessions. Do not revert hosted routing to the local memory-store server or expose a static repository directory.

For an incident, restrict access with Vercel protection/firewall first. Disable the affected n8n integration flag and redeploy; if configuration is not yet redeployed, pause that workflow in n8n as an immediate external stop. Keep public pages available when safe. Promote the last verified deployment from Vercel history and pause automatic promotion until investigation is complete.

Migration 15 is additive and does not change order snapshots or old local RPCs. Leave its tables/functions in place during a code rollback; do not delete sessions/orders, drop schemas, rerun seeds or destructively reset policies. Use a later reviewed migration for any schema repair. Preserve the matching encryption/signing keys for restored runtime data.

If a response or notification was lost, recover/retry the same attempt and unchanged payload; a 409 may need the lease's 120-second expiry. Never create a replacement because a workflow missed an event. If keys are exposed, rotate them privately and revoke sessions with a deliberate reconciliation plan. Do not include secret values in incident notes.

Remaining limitations: no transactional notification outbox or guaranteed delivery, no real customer accounts/payment/delivery, and no live provider/database/domain verification yet. The demo lookup tool stays disabled. AI is optional and must remain disabled until the migrated workflow's bounds/privacy are checked. No entire-application holding gate remains when required configuration and migrations are valid.
