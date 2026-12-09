# Persistent checkout and protected recovery

## Setup and execution order

Keep the existing Node 24 / Express / `.env` setup in [M04_BACKEND_SETUP.md](M04_BACKEND_SETUP.md). No new dependency or environment variable is needed. Never paste credentials into chat. Use the existing private Supabase URL/publishable/secret keys and SESSION_SECRET; keep `http://localhost:8000` as the browser origin.

The existing `01_schema_seed.sql`, corrected `02_security.sql`, and `03_checkout.sql` must already have succeeded. Do not rerun these one-time migrations. Run **`supabase/05_confirmation_recovery.sql`** as SQL Editor postgres, then optionally run the updated rollback-only **`supabase/04_verify_checkout.sql`** in the development project. The recovery migration creates no order or table; it adds one protected read-only function and explicit grants in the same transaction. No SQL was executed remotely during this task.

```powershell
npm run check
npm test
npm start
```

## Submission and privacy

- `order-api.js` defaults checkout to the persistent backend. It initializes the guest session/CSRF token and obtains a server-issued checkout-attempt UUID only after the user chooses Place demo order.
- The body contains only the attempt ID and a payload of meal IDs, quantities, expected reviewed unit prices, fictional delivery fields, and deterministic simulation outcome. No browser subtotal, delivery fee, total, status, session hash, or confirmation secret is accepted as authoritative.
- Existing frontend validation and catalogue checks remain. `POST /api/orders` normalizes input and calls `quickbite_submit_order`; it does not insert tables separately. PostgreSQL rechecks prices/availability under row locks and computes snapshots/totals atomically.
- Price-change replies stop submission and update the review. A new attempt is created only on the next explicit reviewed submission. A definite simulated/database rejection preserves the cart and form. A successful receipt uses the database reference/status/item snapshots/amounts.
- Fictional delivery fields are transmitted to the same-origin application backend and persisted in PostgreSQL on success. They are never stored in localStorage, sessionStorage, URL parameters, or application logs. Only cart IDs/quantities remain in localStorage. CSRF and any frozen retry payload live in page memory; confirmation secrets stay in server-side session metadata and only their hashes reach the database.
- The exact educational notice remains: **Demo only: no real payments or deliveries.**

## Retry and recovery behavior

An uncertain response freezes the original in-memory payload and attempt ID. Form/mode controls are blocked; **Retry the same submission** reuses those exact values. It does not reprice an already successful retry or generate a new UUID. Duplicate clicks are blocked in the frontend, backend metadata processing, and PostgreSQL attempt locking/uniqueness.

On refresh, `GET /api/checkout-state` discovers only the authorized session's attempt metadata. It never automatically submits an order. Pending/uncertain attempts or a successful receipt not yet displayed require recovery before a new checkout. The original delivery payload is not restored, so a refreshed page offers **Recover protected confirmation**, not reconstruction/resubmission of the old order.

- With an already known order UUID, recovery uses `GET /api/orders/:id`.
- If the original order response was lost, recovery uses `POST /api/checkout-attempts/:id/recover` and the new read-only `quickbite_recover_attempt` function.
- Both paths require the live owning guest session, server-held confirmation secret/hash, and unexpired database authorization. Knowing an order/attempt UUID or display reference alone grants no access. Sensitive API responses use `Cache-Control: no-store`.
- A 202 recovery response means no successful result is visible yet; it is **not** proof of failure. Keep the attempt unresolved and retry recovery later. Never automatically replace it.
- After rendering a successful receipt, the frontend acknowledges it through a CSRF-protected metadata-only route. Failed acknowledgment leaves the receipt displayed; a later refresh may require another protected retrieval. No duplicate order is submitted.

Only a confirmed submission clears a matching saved cart, through `QuickBiteCart.clear(expectedEntries)`. Failed storage clearing is reported accurately. A read-only recovered old receipt leaves the current basket untouched, because it might contain newly selected meals; the user can explicitly choose **Clear cart only if it still matches this order**. The clear operation compares IDs/quantities independent of their display order and refuses to erase a different basket.

An empty cart with no prior authorized receipt redirects to Cart with an explanation. An empty cart with a prior receipt may display recovery controls only; this is read-only recovery, not permission to submit an empty order.

## Explicit learning mode

The Checkout mode selector offers **Learning mode — in-memory mock only**. Choosing it explicitly invokes the existing `mock-order.js` adapter and labels its receipt as temporary. It makes no persistent order request and never activates automatically on an API, session, or database failure. Both modes continue using the shared catalogue; there is no silent local-JSON fallback.

## Verification matrix

All inputs and recipients must be fictional. Automated HTTP tests use real local Express with mocked upstream responses, and frontend tests use a simulated DOM/fetch. They do not prove that the remote database has the intended schema, functions, grants, or transaction behavior.

| Scenario | Automated/local coverage | Live/manual verification still required |
| --- | --- | --- |
| Persistent success | Adapter payload/receipt shape, default database mode, no repeat submission, authoritative amount display, cart cleared/count updated. | Place a fictional order; inspect one matching order and its items in Supabase, with Pending status and simulated payment. |
| Atomic rollback | Rollback-only SQL script forces an item-insert error and checks no parent remains. | Run `04_verify_checkout.sql`; this SQL has not been executed during implementation. |
| Invalid quantities | Backend normalization tests reject 0, fractions, strings and >99; SQL script validates raw numbers before casts. | Send a tampered request with quantity 0/100/1.5 and confirm no order is accepted. |
| Unavailable/missing meal | Existing cart/catalogue handling; SQL verification exercises unavailable/missing IDs. | Change availability in development between review and submission; verify rejection and cart preservation. |
| Changed price | Adapter tests require a new reviewed attempt; frontend tests verify updated quote and stopped submission. | Change a development price between review and submit; review updated amounts before explicitly submitting again. |
| Forged totals | Backend exact-key tests reject extra `total_fcfa`; SQL script rejects extra fields. | Tamper with subtotal/total/status and verify no direct table insertion path exists. |
| Duplicate-safe retry | Same attempt/body test; existing HTTP test simulates lost upstream response and idempotent recovery. | Repeat the same authorized attempt; inspect exactly one saved order. Run two-session concurrency procedure in SQL test comments. |
| Lost response / refresh | Frozen-payload retry and metadata-only refresh recovery tests; recovery calls no submit RPC. | Interrupt the response after save, reload checkout, and recover without a new order. Do not discard the existing guest cookie. |
| Expired confirmation | Adapter/HTTP tests handle denial; SQL script verifies expired retry/confirmation/recovery windows. | Verify denial after the fixed session/confirmation deadline using controlled development fixtures. |
| Guest A/B isolation | Real HTTP test prevents guest B recovering guest A's known attempt/order; protected payloads are no-store. | Repeat with normal/private browser sessions and confirm B sees no delivery data. |
| Public restrictions | Existing allowlist/CSRF/permission tests; SQL script checks RPC/helper/table grants. | Confirm direct public order reads/writes and unauthorized RPC execution are denied in Supabase; keep RLS enabled. |
| Failure preservation | Frontend simulated failure leaves cart/form unchanged and shows no success. | Select Simulate failure and check the database has no new accepted order. |
| Cart clearing | Frontend success and storage-failure tests; recovered receipts preserve new baskets until explicit clearing. | Block browser storage and verify the receipt still displays with a truthful cart-clear warning. |

Also check widths 320/768/1280, 200% text zoom, visible focus, first-error focus, skip links, recovery-button behavior, and screen-reader status messages. Do not record real keys or delivery data in screen recordings.

## Remaining security/deployment limits

The 24-hour authorization uses a fixed session deadline; a late order has less than 24 hours remaining. Session/confirmation-secret/attempt state is temporary server memory. Restarting loses authorization even though database records survive; do not create a replacement order simply because recovery fails. The server refuses stale-session renewal. Production needs durable shared session/attempt/rate-limit storage, HTTPS/Secure cookies, reviewed proxy settings, backups, retention, and credential management; current startup is intentionally loopback-development-only.

Supabase secret keys remain highly privileged outside these narrowly granted application tables/RPCs. Use a dedicated development project and never expose the key to browsers. Local tests cannot certify remote grants, secret handling on a deployed host, or concurrency between independent database sessions. No customer accounts, real payments, administrator functions, or new external integrations are introduced here.
