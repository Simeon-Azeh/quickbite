# Administrator meal management (M05-T03)

## Setup

Keep the existing Node/Express backend, private environment configuration and provisioned administrator. No new dependency, image upload, storage service or browser credential is needed.

After successful migrations **01 → 02 → 03 → 05 → 06 → 07**, run **`supabase/09_admin_meals.sql` once** in the development project's SQL Editor as `postgres`. The numbered 04 and 08 scripts are verification tests, not migrations. Optionally run **`supabase/10_verify_admin_meals.sql`** afterward: it creates only a temporary fictional meal/order, verifies edit/delete snapshot preservation and permissions, then rolls everything back. If a test fails, issue `ROLLBACK` separately; never commit the verification script.

Run `npm run check`, `npm test`, then `npm start`. Sign in and follow **Meal management** on the existing protected dashboard. Do not rerun already successful migrations or use the Python directory server.

## Behavior and validation

- The administrator list includes available and unavailable records. Empty, loading, error/Refresh, saving and success states have accessible feedback. Categories are suggested from existing records; new category text is allowed within the existing schema limits.
- Add opens a labeled inline editor. The backend generates a unique stable `meal-<UUID>` text identifier. Editing never changes the identifier, even when the name changes. IDs are displayed as read-only text, not editable inputs.
- Required trimmed name: 1–120 characters; description: 1–1000; category: 1–80. The server rejects unknown fields and null/incorrect types. Prices must be JSON integer numbers from **1 to 1000000 FCFA**; availability must be a boolean. Database logic independently checks these rules and existing constraints remain active.
- Images are restricted to the actual four served assets: `assets/images/classic-burger.jpg`, `margherita-pizza.jpg`, `grilled-chicken.jpg`, and `chicken-shawarma.jpg` (all under `assets/images/`). Both the backend and SQL use this exact allowlist. External URLs, nonexistent files, traversal paths and uploads are rejected. This intentional demonstration allowlist must be reviewed in a future image-management lesson.
- Save persists only after the protected API/database call succeeds. Form values survive errors. Save/availability/deletion requests do not overlap; the shared administrator request queue also serializes them with overview refresh and sign-out.
- Edits, availability changes and deletion include the reviewed `updated_at` timestamp, preserving its original database precision. The database locks the meal and rejects stale writes with a conflict. Refresh to see the latest list; for a stale edit, keep a copy of desired changes, cancel editing and reopen **Edit** to review the current version before reapplying changes.
- If a mutation's response is lost or cannot be confirmed, the editor does not announce success or retry automatically. Further writes are disabled until **Refresh meals** succeeds. Inspect the database-backed list before retrying, particularly for a newly created meal; automatic duplicate-safe creation after a lost response is not provided in this lesson.
- Meal cards use safe DOM/text rendering, labeled controls, descriptive image alternatives, text availability indicators and visible focus. Cards stack on mobile and form two columns from 768px; controls wrap and share the existing QuickBite colors/fonts/focus styles.

## Unavailable versus permanently removed

**Mark unavailable** keeps the record/identifier and can be reversed with **Make available**. Prefer this for routine catalogue changes. It is not a separate archive state: no archive column is introduced. The customer menu excludes unavailable meals.

**Delete permanently** opens an explicit confirmation panel with Confirm/Cancel. Cancel changes nothing. Confirmation calls the protected DELETE endpoint, which also requires `confirm: true` and the reviewed record version. Successful deletion removes the meal record entirely; it no longer appears in the administrator or customer list.

The approved foreign key uses **`order_items.meal_id ON DELETE SET NULL`**. Deletion detaches the live meal pointer only; the order item remains with its historical meal name, unit price, quantity and line total. Orders and final totals remain unchanged. Meal editing never rewrites snapshots. Existing confirmation rendering accepts detached meal links, using snapshots rather than live meal data. No order-deletion or status-update interface is added.

## API and security

All routes sit behind the existing `requireAdmin` gate. Every operation rechecks Supabase identity and the `profiles` administrator role; mutations also require the existing same-origin JSON/CSRF protections. Guest sessions are unchanged.

| Route | Request |
| --- | --- |
| `GET /api/admin/meals` | No body; returns all meal fields plus `updated_at` |
| `POST /api/admin/meals` | Six editable fields; no client-supplied ID |
| `PATCH /api/admin/meals/:id` | `{ meal: { six editable fields }, expected_updated_at }` |
| `DELETE /api/admin/meals/:id` | `{ expected_updated_at, confirm: true }` |

The six editable fields are `name`, `description`, `category`, `image_reference`, `price_fcfa` and `is_available`. Backend-only `admin-meals.js` validates and projects records. It is not served to browsers; `admin-meals-page.js` is the browser asset.

The server invokes only `quickbite_admin_meals`, supplying the backend-verified user UUID. That SQL function rechecks the role, validates input, locks rows for writes and exposes no role promotion. It uses `SECURITY DEFINER` because direct table writes/reads are restricted, a fixed `pg_catalog` search path and fully qualified objects. EXECUTE is revoked from public/anonymous/ordinary authenticated clients and granted only to backend roles. No RLS disabling, broad policies or direct public meal modification grants are introduced. Responses remain `no-store`, and raw database errors/credentials are never logged or returned.

## Customer behavior

The menu, cart and checkout already load database meals through `catalogue.js` and `/api/meals`, with no fixture fallback. New/edited available meals and category options appear on the next catalogue load or page reload, without changing frontend meal data. No live-polling promise is added. Existing saved carts retain only meal IDs/quantities: unavailable/deleted meals are blocked on validation, and checkout's trusted transaction still rechecks current prices and availability and requires renewed review after price changes. `data/meals.json` is preserved as an educational fixture.

## Verification

Local automated tests use mocked Supabase with real local HTTP/Express and lightweight DOM checks. They cover validation, immutable IDs, CRUD/availability, unavailable listing, confirmation/cancellation, CSRF/origin/role denial, stale/missing records, generic errors, draft preservation, refresh/review after failure, and sign-out cleanup, alongside existing customer/authentication/overview tests.

Verified locally on 7 December 2026: syntax checks passed and all **51 automated tests passed**, with no failures or skips. This includes eight new meal-management tests. SQL script 10 is prepared for manual execution; neither the migration nor verification SQL was executed remotely.

Manual checks still required:

1. Execute 09 and optionally rollback-only 10 in the development database. Confirm anonymous/ordinary authenticated clients cannot execute the management RPC or modify meals directly. Verify signed-out/non-admin HTTP requests fail.
2. Add a fictional meal using each approved image; reload customer menu and administrator page. Edit its fields/price, toggle availability off/on, and verify search/category options after catalogue reload.
3. Keep a meal in a guest cart while marking it unavailable or deleting it; checkout must be blocked. Change its price before submitting: the existing database transaction must require a renewed review.
4. Order the test meal, then edit/delete it: saved confirmation/item names/prices/quantities/totals must remain unchanged. Deletion confirmation cancellation must leave the meal intact. Rollback-only script 10 prepares this database test but has not been executed by the agent.
5. Open two administrator sessions editing one meal. Save in one, then attempt a stale save/delete in the other; require a refresh without losing its draft. Simulate a lost response/outage and inspect the saved record before retrying.
6. Check keyboard navigation, inline errors/status announcements, confirm/cancel focus, 320/768/1280px widths and 200% text enlargement in a browser.

No live PostgreSQL, Supabase authentication or browser rendering tests are implied by mocked tests. Existing loopback-only, temporary in-memory administrator session/rate-limit limitations remain. No order management, uploads, external storage, roadmap updates or deployment changes are included.
