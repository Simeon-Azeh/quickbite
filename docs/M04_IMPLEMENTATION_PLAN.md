# M04 Implementation Plan — Persistent Guest Orders

Status: Design only, 7 December 2026. No code, schema, database connection, dependency installation, commit, or task completion is authorized by this document alone.

References: [AGENTS.md](../AGENTS.md), [PROJECT_BRIEF.md](../PROJECT_BRIEF.md), [PRD.md](PRD.md), [USER_JOURNEYS.md](USER_JOURNEYS.md), [WIREFRAMES.md](WIREFRAMES.md), [DATABASE_PLAN.md](DATABASE_PLAN.md), and [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md). The user's current decisions resolve the earlier proposals as recorded below; those source files remain unchanged.

## 1. Architecture and scope

```text
Plain HTML/CSS/JavaScript browser
    | same-origin HTTP, guest cookie, CSRF token
    v
Node.js + Express at http://localhost:8000
    | restricted server-side database connection, verified TLS
    v
Supabase PostgreSQL
    meals / orders / order_items / profiles
```

- Express replaces the Python development server and serves both approved frontend files and `/api/` routes. Keep the existing design, meal identifiers/images, cart APIs, field validation, and simulated-payment choices.
- Use Node's built-in cryptographic tools for identifiers/tokens and a PostgreSQL driver for parameterized database calls. Express and the database driver are future implementation dependencies, not installed now. No browser Supabase SDK or frontend framework is required.
- The browser calls only the application API; database credentials and privileged operations stay on the server. Existing client calculations remain previews; PostgreSQL becomes authoritative.
- Keep `quickbite_cart` unchanged: localStorage contains only meal IDs and quantities. No delivery details, session secrets, or confirmations in localStorage, sessionStorage, or URLs.
- Create no customer accounts or separate customers table. `profiles` is reserved for M05 and starts empty. Supabase Auth will handle administrator authentication in M05; no passwords belong in application tables.

## 2. Explicit file serving and configuration

Allow only named page routes (`/`, `/index.html`, `/menu.html`, `/cart.html`, `/checkout.html`), approved frontend scripts/styles, and the four existing image paths. Map each URL to a fixed resolved file; do not expose the workspace with a root-wide static middleware or a catch-all file route. Unknown files, dotfiles, encoded traversal, and directory listings return 404. Match HTTP methods deliberately.

Never serve server modules, `.env*`, configuration secrets, SQL, `package*.json`, dependencies, Git metadata, `docs/`, or workflow exports. Preserve educational exercises on disk; they are not served by this application's allowlist. Retain JSON/mock files as learning references; do not serve them as an automatic database-outage fallback. If a separate mock mode is later needed, it must be explicit.

Proposed future file responsibilities:

| Location | Responsibility |
| --- | --- |
| `server/` | Express entry point, file allowlist, sessions/CSRF, API handlers, database access. |
| `database/` | Reviewed schema, grants/functions, and fictional seed files; never publicly served. |
| `api.js`, `order-api.js` | Shared browser catalogue/session operations and persistent order adapter. |
| Existing UI scripts | Replace JSON fetch calls and mock submission with adapter calls while retaining rendering and validation. |
| `.env`, `.env.example`, `.gitignore` | Excluded server credentials; placeholder-only example and explicit ignore rules. No real values in tracked files. |
| `package.json` / lockfile | Minimal dependencies and development start/check commands when implementation is authorized. |

Server settings will include database connection credentials, a stable random session-hashing secret, exact allowed origin `http://localhost:8000`, and port 8000. Fail closed on missing required settings. Do not send environment configuration to the browser. Use `localhost` consistently; `127.0.0.1` is a different origin. Select a supported Node version and verify dependency/connection details during implementation.

## 3. Finalized schema plan

Money uses PostgreSQL `integer` FCFA; identifiers described as UUIDs use `uuid`; times use `timestamptz`. Text fields are required/non-empty unless marked optional. Server/database supplies IDs and timestamps.

| Table | Fields and important rules |
| --- | --- |
| `meals` | `id` **text PK**, `name`, `description`, `category`, `image_reference` (text); `price_fcfa` integer; `is_available` boolean; `created_at`, `updated_at`. IDs are lowercase letters/digits/hyphens, maximum 64 characters. Price 1–1,000,000. Default availability false for new meals; seed all existing four as true. |
| `orders` | `id` **UUID PK**; unique server-generated `order_reference` text; `recipient_name`, `recipient_phone`, `delivery_address`, optional `delivery_instructions`; `status` text initially `pending`; integer `subtotal_fcfa`, `delivery_fee_fcfa`, `total_fcfa`; `payment_method = simulated`, `payment_status = simulated_success`; unique `checkout_attempt_id` UUID; `checkout_payload_hash` text; `guest_session_hash` text; `confirmation_expires_at`, `retry_expires_at`, `created_at`, `updated_at`. References are display identifiers, never access credentials. |
| `order_items` | `id` **UUID PK**; required `order_id` **UUID FK → orders.id**; `meal_id` **text FK → meals.id**, required at creation but nullable following meal deletion; `meal_name` text and `unit_price_fcfa` integer snapshots; `quantity` integer 1–99; `line_total_fcfa` integer. One line per meal per order; unique `(order_id, meal_id)` while linked. |
| `profiles` | `id` **UUID PK/FK → auth.users.id**; `role` text restricted to `admin`; `created_at`. Empty and inaccessible to application users in M04; no provisioning or login UI. |

Each accepted order has at least one item. Meal deletion sets the live item link to null without altering the snapshot. Normal application operations cannot modify accepted item snapshots or delete orders. Restrict order deletion while items exist; controlled cleanup deletes children first. Auth-user deletion may remove the reserved profile but never guest orders.

Status vocabulary remains `pending`, `preparing`, `out_for_delivery`, `delivered`, `cancelled`. M04 creates Pending orders only; it exposes no status-update endpoint. M05 implements the previously planned transition rules.

**Adjustments to the earlier database plan:** meal and item meal-FK types become text. `guest_session_hash` replaces the separate `confirmation_token_hash` proposal: one server-managed session authorizes its own orders, so no separate browser confirmation bearer token is needed. Expiry fields remain explicit. Hashes and session fields are never returned in public responses. There is no FK to the temporary in-memory session store.

Seed the four records from `data/meals.json`, preserving exact IDs, current descriptions/categories/prices, Chicken Shawarma spelling, and `assets/images/` paths. The earlier unavailable Grilled Chicken record is illustrative and does not override the approved all-available dataset. Seed import must be intentional and must not overwrite later edits on every server startup.

## 4. Validation and proposed safety limits

Preserve the existing delivery rules in browser, backend, and trusted persistence logic:

- Name: trimmed 2–80 characters.
- Phone: 7–15 digits, optional leading `+`; allow spaces, parentheses, hyphens, and dots; reject letters/other symbols. Normalize permitted separators for storage while retaining a leading plus and zeroes. Bound raw phone input to 64 characters before normalization.
- Address: trimmed 10–250 characters. Optional instructions: at most 300 entered characters; trim for storage and convert empty instructions to null.
- Mirror the current JavaScript string-length behavior at validation boundaries, including supplementary Unicode characters, so database checks do not silently disagree with the form. Add explicit Unicode boundary tests.

Proposed limits for this demonstration (implementation defaults, not previously approved business requirements):

| Limit | Proposal |
| --- | --- |
| Request body | JSON only, at most 16 KiB; reject unsupported content types, unknown fields, and compressed request bodies. |
| Cart | 1–20 distinct meal IDs; reject duplicates rather than silently merging an untrusted request. Quantities must be JSON integer numbers 1–99. |
| Money | Unit price at most 1,000,000 FCFA; line at most 99,000,000; subtotal/final total at most 1,980,000,000. |
| Memory/rate limits | At most 1,000 active local sessions, 20 active attempts per session, and 10 order attempts per minute per session plus a coarse IP limit. Reject overflow with a retryable response; do not evict an active session silently. Bound and expire rate-limit metadata too. |

The largest permitted cart is `20 × 99 × 1,000,000 = 1,980,000,000`, below the PostgreSQL integer maximum. Compute intermediate sums/products in a wider database type, validate bounds, then store integers. Enforce safe-integer checks in Node as well. Delivery fee is **fixed 0 FCFA**, with no taxes, discounts, or variable fee formula.

## 5. Guest sessions, CSRF, and the 24-hour window

- Generate an opaque session identifier with at least 32 random bytes using server cryptography. Keep session state in a bounded in-memory server map for local development only; periodically remove expired entries. Do not accept caller-selected session IDs or adopt an unknown cookie.
- Cookie: `quickbite_guest`, HttpOnly, SameSite=Strict, Path=/, no Domain attribute. Use a 24-hour Max-Age; the server enforces its own expiry. Local HTTP uses Secure=false only for this loopback development environment. Production requires HTTPS and Secure=true.
- Use an exact Origin check on unsafe requests and a synchronizer CSRF token returned by the session endpoint. The browser keeps this token in memory and sends it in `X-CSRF-Token`; verify it server-side. Require JSON and no permissive CORS. Reject missing/wrong origins and missing/incorrect tokens on mutations. SameSite is an additional defense, not the sole CSRF control.
- Establish sessions using an Origin-checked JSON bootstrap POST; GET requests must not create orders or other business mutations. Rotate/regenerate identifiers when establishing a new session; do not extend an existing session on ordinary activity.
- Bind attempts/orders to an HMAC of the opaque session ID using the excluded server secret. Authorization derives from the cookie and live server session, never a request-body session hash. Return generic not-found/expired responses for inaccessible orders.
- **Expiry decision:** use one fixed 24-hour session window from session creation. Attempt, retry, and confirmation access expire no later than that same deadline. An order placed late in a session therefore has less than 24 hours of remaining access; there is no sliding extension. Database order records outlive this access window until manual cleanup.
- An expired session cannot adopt older attempts/orders. Require a new session and explicit customer action; never resubmit automatically after refresh or expiry.

**Restart limitation:** restarting the local server loses sessions, CSRF tokens, and attempt metadata. Database orders survive, but prior browser cookies cannot recover their confirmations. Show a clear session-lost message; an uncertain prior order must not be silently retried under a new session. Keep the HMAC secret stable, but do not treat surviving hashes as sufficient authorization without a live session.

Production requires a shared durable expiring session/attempt store, multiple-instance coordination, HTTPS, appropriate proxy/cookie settings, stable protected secrets, durable rate limits, monitoring, backups, and a reviewed retention/recovery policy. Local in-memory sessions are not a production deployment design.

## 6. API and trusted checkout contract

Suggested same-origin routes:

| Route | Purpose and authorization |
| --- | --- |
| `POST /api/session` | Origin-checked bootstrap/recovery of a live session and CSRF token; no delivery input. |
| `GET /api/meals` | Public available catalogue in the existing frontend record shape; no privileged fields. Unavailable/missing cart items remain blocked rather than orderable. |
| `POST /api/checkout-attempts` | Session + CSRF; issue a random attempt UUID and expiry. Store only bounded metadata/hashes in the session. |
| `POST /api/orders` | Session + CSRF; validate and submit a simulated order using that attempt. |
| `GET /api/orders/:id` | Live session + ownership hash + unexpired confirmation; return only its authorized confirmation. UUID/reference knowledge alone grants nothing. |

Send IDs/quantities, fictional delivery fields, simulation outcome, attempt ID, and the reviewed quote (IDs, quantities, unit prices). Quote values permit change detection only; they never set stored prices or totals. Ignore/reject client-supplied totals, statuses, role values, and ownership fields. Disable caching on session/confirmation/error responses; do not log request bodies or cookies.

The PostgreSQL operation must:

1. Accept only backend-authenticated session identity/expiry, normalized validated inputs, and an issued attempt. Check an existing successful attempt first: same session and same canonical payload fingerprint returns the saved order; changed payload or different ownership is rejected. Do not reprice an already committed retry.
2. Validate cart/field/expiry limits, lock relevant meal rows consistently, and read current names, prices, and availability. Reject missing/unavailable meals. A changed quote returns updated amounts for review without accepting an order; use a new attempt for a newly reviewed payload.
3. Calculate snapshots and totals from database meals, with fixed zero fee and overflow checks. The browser preview is not trusted.
4. On simulated failure, save no order. On success, insert the Pending order and every snapshot item in **one transaction**. A thrown error rolls back everything. Do not use independent browser or server insert requests for parent and children.
5. Use unique attempt enforcement and transactional duplicate handling so concurrent requests cannot create two orders. On a lost response, retry the same attempt/payload within its authorized window. Persist its fingerprint and ownership with the order so duplicate prevention does not rely only on a browser flag.

Failure attempts remain bound to their session/payload in temporary metadata; retries with identical input are allowed. Editing input or changing failure to success starts a new attempt. The frontend must reuse an uncertain attempt instead of generating a fresh one. Reuse existing form error/focus behavior, submission guards, price-review UX, and `QuickBiteCart.clear(expectedEntries)` only after confirmed database commit. Never silently fall back to the in-memory adapter after a persistence failure.

## 7. Database permissions and RLS

Enable RLS on all four tables and explicitly revoke unnecessary table/function grants. Browser/public Supabase roles receive no direct order, item, or profile access and no meal writes. Public available-meal reads may have a narrow SELECT policy, but this integration uses the Express catalogue endpoint.

Use a dedicated restricted server database role with permission to read allowed meal fields and execute the specific order/confirmation functions, not arbitrary table writes, deletes, or role management. Trusted write functions can use a carefully constrained owner with a fixed safe search path and no dynamic SQL. Revoke default/public function execution and grant only the needed server role. Review function ownership and RLS bypass behavior explicitly: RLS does not replace ownership checks inside a privileged function.

Guest confirmation logic filters by authenticated server-derived session hash and expiry before returning delivery data. Do not expose broad list endpoints or treat null customer IDs as public ownership. Profiles remain empty with no application access. No administrator bypass/promotion policies are added in M04.

## 8. Implementation sequence and scope adjustments

1. **M04-T01:** This plan records architecture decisions; task status remains unchanged at the user's request. Resolve the proposed numeric limits and practical deployment inputs below before executing dependent work.
2. **M04-T02:** When authorized, prepare reviewed schema/seed files for meals, orders, items, and reserved profiles. Seed fictional data and test key/validation/snapshot behavior in a development project.
3. **M04-T03 adjustment:** Implement restrictive grants, RLS, and the dedicated backend access path. **Administrator provisioning, Auth login, dashboard, and active administrator permissions move to M05.** Creating the empty profile table/FK does not provision an administrator. Do not change the roadmap in this task.
4. **M04-T04:** Build the Express server/allowlist, excluded configuration, guest sessions/CSRF, and transactional submission/retry flow. Test forged amounts, atomic rollback, concurrency, expiry, and lost-response recovery.
5. **M04-T05:** Connect one shared catalogue loader and the persistent order adapter to existing UI code. Preserve search/filter/cart behavior and fictional payment choices. Update privacy copy: fictional details are now transmitted to this application backend and stored in PostgreSQL; remove claims that accepted orders are memory-only. Preserve exactly: **Demo only: no real payments or deliveries.**

Acceptance must cover both required price examples (5000 FCFA; 7000 FCFA/count 3), 1–99 quantities, unavailable/missing meals, changed-price review, rollback, duplicate attempts, guest A/B isolation, expired/restarted sessions, CSRF rejection, storage-clear failure, blocked private-file downloads, and browser accessibility/regression checks. No real payments, accounts, administration, automation, AI, or unrelated redesign belongs in M04.

## 9. Fictional-data cleanup and remaining blockers

**Manual cleanup after the course:** stop demo submissions; identify the dedicated development project and reviewed test-order IDs/date range; preview affected row counts; obtain explicit approval before deletion. In one controlled transaction delete those orders' `order_items` first, then their `orders`; verify counts and commit only after review. Do not delete all project data, meals, profiles, or Auth users as a shortcut. Reset local sessions/restart the local server and clear only `quickbite_cart` in test browsers. Keep any temporary exports private and remove them according to the course retention decision. Access expiry alone does not delete database records.

Remaining implementation blockers:

- Supabase development project selection, suitable database connection/pool endpoint, restricted role setup, and secure local environment values. No credentials are requested or accessed in this planning step.
- Confirm the proposed numeric/body/rate/memory limits before enforcing them; existing approved fee, quantities, field limits, IDs, backend choice, and administrator deferral need no further approval.
- Confirm the documented fixed-window interpretation if a full 24 hours of confirmation access after every order is required instead; that would require changing session renewal/lifetime rules together.
- Choose the supported Node/dependency versions and verify connection/security details during implementation. Production infrastructure and durable session storage remain outside this local lesson.

Review status: Document checked against the existing schema proposal, roadmap, and current validation/cart implementation. No schema, server, RLS, CSRF, session, database, or deployment tests have been performed. Only this planning document is created; no existing files or task statuses are changed.
