# Administrator order management (M05-T02)

## Setup and files

Keep the existing Node 24/Express backend, private `.env`, administrator provisioning and guest checkout. No new dependency or service is needed.

After successful migrations **01 → 02 → 03 → 05 → 06 → 07 → 09**, run **`supabase/11_admin_orders.sql` once** as SQL Editor `postgres`. The 04, 08 and 10 scripts are optional verification scripts, not migrations. Then optionally run **`supabase/12_verify_admin_orders.sql`** in the development project: it briefly blocks other order writes, creates a fictional meal/order through existing functions, tests status changes/immutability/permissions, and ends with **ROLLBACK**. If an assertion fails, run `ROLLBACK` separately; never commit a verification script. Neither new SQL script has been executed remotely by the agent.

Run `npm run check`, `npm test`, then `npm start`. Sign in and select **Order management** in the protected dashboard.

New files: server-only `admin-orders.js`, browser `admin-orders-page.js`, SQL scripts 11/12, `tests/admin-orders-page.test.js`, and this guide. Existing authorization installation, frontend asset allowlist, dashboard HTML/shared styles, overview-refresh handler, syntax checks and relevant tests are updated. Original planning files/roadmap and customer checkout code remain unchanged.

## Exact business rules

The PRD, wireframes and roadmap already define these transitions; no additional status was invented:

| Current status | Permitted next status |
| --- | --- |
| Pending (`pending`) | Preparing or Cancelled |
| Preparing (`preparing`) | Out for delivery or Cancelled |
| Out for delivery (`out_for_delivery`) | Delivered |
| Delivered (`delivered`) | None — final |
| Cancelled (`cancelled`) | None — final |

Skipping stages, reversing a status, repeating the same status and unknown status values are rejected. Both backend validation and the trusted database operation enforce the rules. Every write supplies the reviewed current status and exact `updated_at` timestamp. The database locks the order, rejects stale/conflicting writes and changes **only `status`** (the existing trigger updates `updated_at`). It does not change item snapshots, quantities, delivery details, fees, totals, simulated payment, checkout attempts or confirmation authorization.

Cancellation is final. It excludes the order from the two all-time simulated sales metrics; it does not delete the order, take money or perform a refund. Pending, Preparing, Out for delivery and Delivered remain included. The overview is automatically fetched again after a confirmed change, including a follow-up fetch if an earlier overview request was already processing. These are simulated order values, not payments received or realized revenue.

## Interface

- List existing orders newest first, ordered by creation timestamp then UUID descending, **50 per page** with Previous/Next and Refresh. Lists show reference, status, local creation date/time and authoritative total, not delivery information. All statuses are listed; date/status filtering remains outside this task.
- **View order** loads an individual protected record. Display historical meal names, quantities, unit prices, line totals, subtotal, fixed 0 FCFA delivery fee, final total, simulated-payment information and fictional recipient/phone/address/instructions. No input permits editing these submitted fields. Current menu changes or deleted meal links do not alter historical display.
- A labeled selector offers only allowed next statuses. **Save status** is disabled while processing and omitted for final states. Success is announced only after the database confirms the saved result; the order list and overview refresh afterward.
- Conflicting, rejected or uncertain changes retain the displayed review with a clear warning and disable further status submission until **Reload order details** succeeds. No automatic mutation retry occurs after a lost response; reloading discovers the actual saved status first. Failed list/overview refresh after a confirmed update must not claim the update itself failed.
- Loading, empty, failure/retry, detail review, save pending, saved and final-status states are distinct. Order cards stack on mobile and use the shared responsive grid on wider screens. All text uses safe DOM insertion, semantic headings/time markup, visible focus, labeled controls and announced feedback. No credentials, delivery information or complete orders are stored in browser storage or page URLs.
- Back to orders closes and clears the private detail DOM. Sign-out/expiry clears lists/details/select options and invalidates active responses. Browser history restoration clears old data and rechecks identity before reloading. Backend authorization remains the actual access boundary.

## Protected API and database security

| Endpoint | Behavior |
| --- | --- |
| `GET /api/admin/orders?page=1` | Paginated summaries (page defaults to 1; positive integer up to 999999) |
| `GET /api/admin/orders/:id` | Projected saved order detail; UUID required |
| `PATCH /api/admin/orders/:id/status` | Exact JSON fields `expected_status`, `expected_updated_at`, `next_status` |

All endpoints reuse the existing administrator middleware: live server-managed session, Supabase Auth identity verification and `profiles.role = admin` check **on every request**. Mutation requests also require the existing exact-origin, bounded JSON and CSRF protections. Unknown/financial fields are rejected before invoking SQL. A guest cookie or an order UUID alone never authorizes these endpoints.

`quickbite_admin_orders` is backend-only, rechecks the verified administrator UUID, and uses `SECURITY DEFINER` because direct order access remains revoked. It has a fixed `pg_catalog` search path, qualified object references, no dynamic SQL, no public execution and no new direct table grants/policies. Detail serialization reuses the internal historical serializer without granting that serializer to public roles. The backend explicitly projects allowed fields and never returns hashes, confirmation secrets or checkout/session ownership metadata.

Sensitive API/HTML responses retain `Cache-Control: no-store`. No customer details, credentials or raw upstream errors are logged. The existing guest confirmation RPCs, 24-hour session binding, guest A/B isolation, atomic checkout and duplicate-safe attempt mechanism are unchanged. Guest confirmation recovery can display an administrator-updated status through its existing status mapping, without allowing the guest to update it.

## Tests and manual verification

Local tests use actual local HTTP/Express with mocked Supabase, and lightweight DOM tests. They cover all 25 source/destination combinations at backend validation, permitted updates, forged totals/items/delivery rejection, stale conflicts, private list/detail projection, pagination, empty/errors, authorization denial, missing CSRF, sign-out invalidation, UI allowed/final states, refresh signals, conflict recovery and erasing private details. The existing meal-management, authentication, guest A/B isolation, lost-response retry and customer checkout suites also run.

Local verification on 7 December 2026: `npm run check` passed and `npm test` passed **62 tests**, with none failed or skipped. HTTP/DOM tests use mocked data and do not execute PostgreSQL or prove live Supabase grants/concurrency behavior.

The prepared rollback-only SQL test checks all 25 database transition combinations and compares every order field except status/update time and all item records before/after; it also checks stale conflicts, cancelled-order metric changes, missing-role rejection and grants. It has **not** been executed. Live concurrent sessions and service authorization cannot be established by mocked tests.

Manual checklist:

1. Execute 11, then optionally rollback-only 12. Run the existing 04 guest-checkout/privacy, 08 dashboard and 10 meal-management tests separately in development. Inspect public grants/RLS; anonymous and ordinary authenticated roles must have no order read/write/RPC access.
2. Place a persisted fictional guest order. Sign in as administrator; open it and walk through valid statuses. Test Pending/Preparing cancellation on separate fictional orders. Confirm final states cannot change, including through direct HTTP requests.
3. Open one order in two administrator sessions; save in one and attempt a stale save in the other. The latter must fail without changing its totals/items and require reloading details.
4. Confirm two non-cancelled orders worth 5000 and 4000 FCFA yield 2/9000, then cancel the latter and verify automatic overview refresh gives 1/5000. Payment status remains simulated success; no refund occurs.
5. Test expired/non-admin/signed-out direct page/list/detail/status access. Sign out, then retry the same protected API with the old cookie. Confirm an administrator cookie cannot substitute for a guest confirmation session. Retest guest A/B isolation using existing verification steps.
6. Simulate a lost status-save response; reload detail before retrying. Verify no false success or automatic second status change, and that overview failure is distinguished from confirmed status persistence.
7. Check keyboard use, labels, status/error announcements, skip links, focus, 320/768/1280px layouts, 200% text enlargement, empty lists and pagination in a browser.

## Remaining security/deployment limitations

This remains loopback-only educational development: administrator/guest sessions and rate limiting are in memory and reset with the server. Production still requires HTTPS/Secure cookies, durable session storage, shared rate limiting and reviewed proxy configuration. MFA, account recovery and a durable administrator action-audit trail are not introduced. The project secret key is privileged and must stay server-side; RLS does not replace backend identity/role checks. SQL permissions, real Auth revocation, simultaneous database transactions and browser accessibility still need live verification. No real payments, refunds, delivery integrations, roadmap completion or deployment is included.
