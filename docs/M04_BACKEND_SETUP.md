# M04 backend setup and verification

## What this step changes

Catalogue reads now use `catalogue.js` → same-origin `GET /api/meals` → Supabase Data API with the publishable key. Existing rendering, categories, filters, cart storage, and form validation remain. Missing/unavailable cart meals are blocked through the existing handling.

M04-T05 now connects `order-api.js` to the persistent order and protected confirmation routes. Database mode is the default; `mock-order.js` remains an explicitly selected learning mode, never a fallback. Fictional delivery information is now submitted to the backend and stored with successful database orders. See [persistent checkout verification](M04_PERSISTENT_CHECKOUT.md) for the current recovery flow and manual test matrix.

The implementation uses native server fetch plus the explicitly requested Supabase keys instead of the earlier plan's direct PostgreSQL driver/credentials. No browser Supabase SDK or extra dependency is introduced. New `sb_publishable_` / `sb_secret_` keys go in `apikey`, not Bearer authorization. The secret maps to `service_role`; because it bypasses RLS, the SQL deliberately retains revoked direct table access and grants only the two reviewed RPCs. This key is privileged across the project: use a dedicated development project, keep it server-only, and do not assume these app-table grants restrict unrelated project resources. [Supabase API-key reference](https://supabase.com/docs/guides/getting-started/api-keys).

## SQL execution order

1. `supabase/01_schema_seed.sql` — already executed; do not rerun the one-time migration.
2. Corrected `supabase/02_security.sql` — already executed; do not rerun if it succeeded.
3. **Run `supabase/03_checkout.sql` once as SQL Editor postgres.** It creates the internal serializer, atomic submission RPC, confirmation RPC, and explicit permission changes in one transaction, then requests schema-cache reload.
4. **Run `supabase/05_confirmation_recovery.sql` once** after 03. It adds a backend-only read operation for locating an already committed order by its authorized attempt when the original response/order ID was lost.
5. **Run the updated `supabase/04_verify_checkout.sql` separately in development after 03 and 05.** It checks fictional pricing, changed-price review, canonical retries, session/expiry isolation, attempt recovery, invalid inputs, simulated failure, forced child-insert rollback, and grants. It ends with ROLLBACK. If an assertion interrupts execution, run ROLLBACK separately; never COMMIT this test transaction.

The RPCs use SECURITY DEFINER because calling roles have no protected-table privileges. The migration-owned `postgres` definer has a fixed `pg_catalog` search path, fully qualified application objects, no dynamic SQL, and narrowly granted entry points. The internal serializer is not directly executable by API roles. This is a deliberate managed-Supabase alternative to transferring functions to the reserved owner role; no broad table grants, bypass flags, or administrator accounts are added. Keep role credentials away from browsers. [PostgreSQL function-security guidance](https://www.postgresql.org/docs/current/sql-createfunction.html).

The SQL independently validates/normalizes a canonical JSONB payload, computes its SHA-256 hash, and locks the attempt ID before checking an existing successful attempt. Identical authorized retries return the saved snapshot before reading current prices. New orders lock selected meals in sorted order, compare expected prices, calculate amounts from stored prices, then insert parent/items atomically. Confirmation requires the session hash, per-attempt confirmation-secret hash, and unexpired record; a UUID/reference alone grants no access.

## Local configuration (keep actual values private)

Use **Node 24 LTS** (native fetch and `--env-file` are required). Close the Python server using port 8000. From the QuickBite workspace, run these commands yourself:

```powershell
npm install
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

If `.env` already exists, edit it rather than overwrite it. Enter your Supabase project HTTPS URL, publishable key, secret key, and freshly generated random SESSION_SECRET locally in `.env`. Do not paste them into chat, commit them, or put them in frontend code. The example contains only empty placeholders. Keep PORT=8000, HOST=127.0.0.1, NODE_ENV=development.

```powershell
npm run check
npm test
npm start
```

`npm start` executes exactly `node --env-file=.env server.js`. Open **http://localhost:8000**. Use that hostname consistently (not 127.0.0.1 in the browser). The server binds only to loopback and rejects alternate Host headers. `npm install` will generate the dependency lockfile; no packages were installed and no lockfile was fabricated during this task. Do not serve this workspace with Python after adding secrets: Python's general directory server is not the new file allowlist.

## API contract for the next frontend task

All unsafe endpoints require exact Origin `http://localhost:8000`, same-origin fetch metadata when present, uncompressed JSON at most 16 KiB, and a valid server session. Bootstrap is the sole CSRF-token acquisition exception.

- `POST /api/session`, body `{}`: returns `csrfToken`, `expiresAt`; sets a signed HttpOnly, SameSite=Strict, 24-hour cookie. Keep CSRF in memory.
- `POST /api/checkout-attempts`, body `{}`, header `X-CSRF-Token`: returns `attemptId`, expiry. Secret confirmation material stays only in the session store; only its hash reaches PostgreSQL.
- `POST /api/orders`, body `{attemptId, payload}` with the same header. `payload` contains `items` (each `meal_id`, `quantity`, `expected_unit_price_fcfa`), `delivery` (`name`, `phone`, `address`, `instructions` strings), and `outcome` (`success` or `failure`). No browser totals/status/ownership fields are accepted. Preserve ID and unchanged payload on uncertain outcomes; never replace them automatically.
- Price changes return `PRICE_CHANGED` and updated quote/totals without saving an order. Show the new review and create a new attempt only after explicit acceptance. Simulation failure returns no order. Changing details/outcome also requires a new attempt after a definite rejection.
- A lost/unknown upstream response returns 503 and marks the attempt uncertain; new attempts are blocked until retry of the same ID/payload resolves it. Only explicit transactional PostgreSQL errors are treated as definite rejection. Expiry/restart may prevent recovery; never silently start over.
- `GET /api/orders/:id`: requires the same live session and its completed attempt metadata. Server supplies both hashes to the protected RPC. No raw token, delivery details, or confirmation is stored in browser storage or URLs.
- `GET /api/checkout-state`: returns CSRF/expiry and only the guest's attempt status/IDs/receipt acknowledgment. It never returns delivery information or confirmation secrets. It allows a refreshed page to discover that recovery is required without placing an order.
- `POST /api/checkout-attempts/:id/recover`, body `{}`, CSRF header: retrieves an existing authorized result without submitting/repricing anything. A missing result does not prove failure and does not authorize a replacement order.
- `POST /api/orders/:id/acknowledge`, body `{}`, CSRF header: records that this guest has seen the receipt, in session metadata only. If the response was lost before display, an unacknowledged receipt requires recovery before the frontend offers a new order.

## Sessions and deployment limits

Sessions use 32 cryptographically random bytes, signed cookies, constant-time CSRF checks, and fixed server-side 24-hour expiry. Ordinary requests do not extend server authorization. Session storage contains only hashes/secrets/attempt metadata and expiry, not delivery payloads or complete confirmations. A bound Node payload fingerprint is stored before RPC; PostgreSQL separately derives its authoritative canonical hash.

The local store is limited to 1,000 sessions and prunes expiry on access; each session allows 20 attempts and 10 checkout mutation requests/minute, plus 60/minute/IP and bounded IP metadata. Full capacity fails rather than silently losing a session. Request/response bodies and upstream error details are not logged. SQL/test endpoints are not exposed.

Restarting loses session/confirmation-secret/attempt metadata even though database orders survive. Old cookies produce session-lost errors and are not silently renewed. For a deliberately new session, review any uncertain prior order first, then explicitly remove the old cookie in browser tools. Refresh never submits an order by itself. Ordinary double clicks are guarded in the frontend; backend session serialization and database attempt locking/uniqueness cover concurrent authorized retries.

This implementation intentionally refuses production/non-loopback startup. Production needs HTTPS, Secure cookies, a durable shared expiring session/attempt/rate-limit store, reviewed proxy settings, credential rotation, concurrency handling across processes, backups and retention. Local HTTP/Secure=false is for loopback development only. [Express session-store guidance](https://expressjs.com/en/resources/middleware/session/).

## Verification checklist

- Run `npm test`: dependency-free tests run immediately; real local Express HTTP tests activate after installation. All upstream requests in tests are mocked; no Supabase project is contacted.
- Run the SQL verification script and review NOTICE output. Cross-session locking requires the additional two-session manual procedure at its end; a single rollback-only script cannot prove contention.
- Browse Home/Menu/Cart, test search/category/reset/Retry, and confirm totals still use current catalogue data. Verify database mode persists orders, while explicitly selected mock learning mode remains temporary and never calls the order submission API.
- Check `/.env`, `/server.js`, `/server-utils.js`, `/package.json`, `/supabase/03_checkout.sql`, `/.git/config`, `/docs/PRD.md`, and `/data/meals.json` return 404. Only named frontend pages/scripts/styles and four images are public.
- Test missing/wrong Origin, missing/wrong CSRF, stale cookies, oversized JSON, forged totals, cross-guest order IDs, and same-attempt retries using fictional input only. Verify cookie flags and fixed expiry.
- Test browser widths 320/768/1280, text zoom 200%, keyboard/skip links and status announcements. Check Console/Network without recording keys or delivery payloads.

No Supabase SQL or API requests were executed during implementation. Local tests now exercise installed Express middleware with mocked Supabase responses; live database behavior, multi-session SQL locking, and browser visual/accessibility checks still require manual verification.
