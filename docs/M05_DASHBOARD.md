# Read-only administrator dashboard

This step builds the M05 overview/recent-order portion of M05-T02 and M05-T04. Subsequent steps add [meal management](M05_MEAL_MANAGEMENT.md) and [order details/status changes](M05_ORDER_MANAGEMENT.md). Full MVP acceptance remains a separate task. The roadmap is not updated here.

## Setup

1. Keep the existing private `.env`, Node 24 server and provisioned administrator from [the sign-in guide](M05_ADMIN_AUTH.md).
2. After successful migrations **01 → 02 → 03 → 05 → 06**, run **`supabase/07_admin_dashboard.sql` once** as SQL Editor `postgres`. No new environment variables or dependencies are needed. Existing RLS and restrictive grants remain intact.
3. Optionally run **`supabase/08_verify_admin_dashboard.sql`** in the development project only. This is a rollback-only test, not a migration. It requires a provisioned admin profile, briefly blocks concurrent order/meal writes, creates a fictional order through the existing checkout transaction, tests Pending inclusion/Cancelled exclusion, checks privacy and function permissions, and rolls everything back. If an assertion fails, issue `ROLLBACK`; never commit the test. `04_verify_checkout.sql` also remains a separate rollback-only test.
4. Run `npm run check`, `npm test`, then `npm start`. Sign in at **http://localhost:8000/admin-login.html**. Existing migrations should not be rerun if already successful.

## Exact metric definitions

The PRD already defines the two initial metrics, so the request's fallback metrics are not added. Both are **all-time**, with no date window, based only on persisted `payment_method = simulated` and `payment_status = simulated_success` records:

| Metric | Calculation | Included order statuses |
| --- | --- | --- |
| Non-cancelled simulated orders | Count eligible rows in `orders` | Pending, Preparing, Out for delivery, Delivered |
| Total simulated order value | Sum stored, authoritative `orders.total_fcfa` for the same rows | Pending, Preparing, Out for delivery, Delivered |

Cancelled orders are excluded from both. Pending orders count even though no real payment was taken. No orders means **0 / 0 FCFA**; an unavailable database means an error, never fabricated zeros. These figures represent simulated order value, not payments received or realized revenue. Two non-cancelled orders worth 5000 and 4000 FCFA produce **2 / 9000 FCFA**; cancelling the latter produces **1 / 5000 FCFA**.

The database calculates both aggregates; it does not sum only the recent list or use browser/cart prices. Aggregate values cross the API as exact decimal strings, then use browser `BigInt` formatting, avoiding floating-point rounding for large FCFA totals.

## Recent orders and navigation

- Overview shows the ten newest persisted successful simulated orders, **including Cancelled orders**, sorted by `created_at` descending with UUID descending as a deterministic tie-breaker. There is no pagination or complete order-management interface yet.
- Only reference, readable status, creation date/time and stored final total are returned. Dates use the browser's local time and semantic `<time>` markup. No recipient, phone, address, instructions, hashes, attempt identifiers or confirmation tokens are included.
- Header navigation reaches Overview, Meal management, Order management and Sign out. Management links now reach their implemented editors. Successful order status changes also refresh this overview; see the order-management guide for transition rules.
- The mobile-first overview uses stacked cards; from 768px it uses two columns. Navigation wraps, long references/amounts wrap, shared focus/skip-link/brand styles remain, and status text communicates meaning without relying on color.
- Initial verification, loading, success, empty, error/Retry and Refresh states are distinct. Refresh clears stale figures while loading. Database failures never fall back to mock numbers. Result/status changes are announced; rendering uses safe DOM methods and `textContent`.
- Sign-out/expiry clears loaded dashboard data. Browser-history restoration clears old figures and rechecks authorization. Client requests are queued so refresh/sign-out do not overlap with the backend's existing per-session guard.

## Protected data path

`admin-dashboard.js` → **GET `/api/admin/dashboard`** → existing `requireAdmin` middleware → backend-only **`quickbite_admin_dashboard(p_admin_user_id uuid)`** RPC.

Every request revalidates Supabase Auth identity and the profile's `admin` role. The backend supplies only the verified user UUID, never an ID accepted from query parameters/body. The SQL function checks that profile again before reading. It uses `SECURITY DEFINER` because direct order-table reads remain revoked, with fixed `pg_catalog` search path, qualified objects and EXECUTE granted only to backend roles. No public policies or direct table grants are added; no writes are performed.

One SQL statement provides consistent metrics and recent records. The backend validates response shape/statuses/bounds and projects only approved fields. Failures return a generic 503 without raw database data. The existing session, no-store, private-file allowlist and privileged server-key protections remain. `admin.html` remains a middleware-protected route, not a public static asset. Future protected APIs must remain behind this gate.

## Verification

Automated HTTP tests use local Express and **mocked Supabase**, testing authorization on every dashboard request, guest/signed-out/expired/role-revoked denial, response privacy, empty results, exact large integers and sanitized malformed/upstream failures. Lightweight DOM tests cover initial loading, safe rendering, status labels/dates, empty versus error/Retry, overlapping refresh prevention, sign-out cleanup and exact amount formatting. Existing authentication and customer checkout tests also run.

Verified locally on 7 December 2026: `npm run check` passed; `npm test` passed **43 tests**, with none failed or skipped. Database aggregation calculations are specified in SQL and the prepared rollback script; mock-based tests do not execute those calculations or validate live database grants.

Still requiring manual verification:

- Execute 07 and the optional 08 test against the development database; confirm public `anon`/`authenticated` clients cannot execute the overview RPC or read protected tables.
- Place real persisted **fictional** demo orders; refresh the overview and compare values with database records. Verify the 5000/4000 FCFA example and cancellation using trusted development SQL until status controls are implemented. Check an empty development database and an all-cancelled dataset (zero metrics with Cancelled entries still in Recent orders).
- Verify recent ordering and the ten-row limit with more than ten records. Check session expiry, revoked role, database outage and Retry with real services.
- Test keyboard focus, skip link, announced loading/errors, navigation, sign-out, 320/768/1280px viewports and 200% enlarged text in a browser.

No live database, real Auth or browser rendering checks are implied by local mock-based tests. Development-only in-memory session/limiter and loopback/HTTPS deployment limitations from the sign-in guide still apply.
