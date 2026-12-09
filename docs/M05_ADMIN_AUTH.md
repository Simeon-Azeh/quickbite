# M05-T01: Administrator access

This authentication step adds sign-in/out and protected administrator access. Subsequent steps add the [overview and recent orders](M05_DASHBOARD.md), [meal management](M05_MEAL_MANAGEMENT.md) and [order management](M05_ORDER_MANAGEMENT.md). Existing guest checkout, its 24-hour cookie, and its recovery identity are unchanged.

## Setup and manual account provisioning

1. Keep the existing private `.env` configuration. No new keys or dependencies are required. Use the existing Node 24 / Express server, never the Python directory server.
2. After successful SQL migrations **01 → 02 → 03 → 05**, run **`supabase/06_admin_auth.sql` once** in the Supabase SQL Editor as `postgres`. `04_verify_checkout.sql` remains a separate rollback-only verification script, not a migration. Run the permission queries at the end of 06: anonymous/authenticated execution must be false, backend execution true, profile INSERT false.
3. In your dedicated fictional development project's **Authentication → Users**, use the trusted create/add-user action to create an email/password user. Confirm the email through the trusted administrator action if needed. Choose a strong unique password privately; never put it in SQL, source files, recordings, logs or chat. Do not create a public registration page. Disable public new-user sign-ups in the project's Auth settings if they are enabled; this application needs only provisioned staff and guest checkout.
4. Copy that user's UUID from Authentication → Users. In the SQL Editor, replace the placeholder below with that exact UUID. This inserts the role only if the Auth user exists; it does not create credentials. Run this manually as `postgres`, inspect the result, and commit only after checking the UUID:

   ```sql
   BEGIN;
   INSERT INTO public.profiles (id, role)
   SELECT id, 'admin' FROM auth.users
   WHERE id = 'REPLACE_WITH_AUTH_USER_UUID'::uuid
   RETURNING id, role;
   -- Expect exactly one row. If wrong or zero rows, ROLLBACK instead.
   -- Run COMMIT separately only after inspecting the returned UUID.
   ```

   An existing profile causes an error; inspect it rather than blindly overwriting it. Never assign roles using user-editable metadata. Ordinary users have no profile write grant or promotion API.
5. Run `npm run check`, `npm test`, then `npm start`. Visit **http://localhost:8000/admin-login.html** and sign in privately. The homepage, menu, cart and checkout footer links now reach this page.

To remove an administrator role, first verify the exact intended UUID, then use a trusted SQL Editor operation:

```sql
BEGIN;
DELETE FROM public.profiles WHERE id = 'REPLACE_WITH_AUTH_USER_UUID'::uuid RETURNING id;
-- Review the returned UUID before COMMIT; otherwise ROLLBACK.
-- Run COMMIT separately only after inspecting the returned UUID.
```

Removing the role blocks the next protected request. It does not delete the Auth account or guest orders. Auth-user removal also removes the matching profile through its existing foreign key.

## Authentication and authorization

- `admin-auth.js` is server-only. Native server fetch calls Supabase Auth's password-token endpoint using the existing publishable key. Neither access nor refresh tokens are sent to browser JavaScript; the refresh token is discarded and never persisted.
- `quickbite_admin` is a separate signed, HttpOnly, SameSite=Strict cookie. Login regenerates its random identifier, invalidates the previous identifier and rotates its CSRF token. Guest cookies and attempts are never regenerated or destroyed by administrator sign-in/out.
- Pre-login CSRF sessions last 15 minutes. Authenticated sessions have a fixed maximum **one hour**, bounded by the Auth token's remaining lifetime. There is no automatic refresh or sliding expiry: sign in again. The backend enforces expiry even if JavaScript is disabled or the client clock differs.
- Reusable `requireAdmin` middleware calls Auth `/user` to verify the current identity, then calls `quickbite_is_admin` using the server key and the verified UUID. It runs on `/admin.html` and every private `/api/admin/*` route, including the session endpoint. Future administrator pages must explicitly use this same middleware; do not add them to the public asset allowlist.
- The SQL function is `SECURITY DEFINER` because direct profile access remains revoked. Its fixed `pg_catalog` search path, qualified table reference and backend-only EXECUTE grant expose only a boolean role lookup. No new public RLS policies, profile/table grants, meal writes or order writes are introduced. The privileged project key remains server-only and requires this trusted authorization boundary.
- Every unsafe API request requires exact same-origin headers and bounded JSON through existing middleware. Login/logout require CSRF tokens. The private API gate also requires CSRF for future mutations. The same-origin bootstrap is the only token-acquisition exception.
- Login allows five attempts per IP per 15 minutes, regardless of success or account spelling. The bounded in-memory limiter cannot be evaded by obtaining a new cookie. Errors distinguish validation, failed authorization, throttling and upstream outages without revealing account existence or upstream details.
- Login email is trimmed, syntactically checked and limited to 254 characters. Passwords are not trimmed; they are required and limited to 1024 characters. Browser inline errors and an alert summary support keyboard and assistive-technology users.
- Sign-out destroys local administrator access first and attempts Supabase logout with `scope=local`, preserving other devices and guest checkout. An upstream failure is reported accurately. Responses are `no-store`; tokens and passwords are never logged or put in URLs/storage. The `reason=expired` URL flag contains no personal information.

Endpoints: `POST /api/admin/bootstrap` (`{}`), `POST /api/admin/login` (`{email,password}`), protected `GET /api/admin/session`, and CSRF-protected `POST /api/admin/logout` (`{}`). Login returns only success/expiry; session returns CSRF/expiry. No user-ID or role parameter is accepted from the browser. Unknown private admin routes pass through authorization before returning 404.

References: [Supabase Auth REST interface](https://github.com/supabase/auth/blob/master/openapi.yaml), [server-side identity checks](https://supabase.com/docs/guides/auth/server-side/advanced-guide), [local logout and token lifetime](https://supabase.com/docs/guides/auth/signout).

## Verification and limitations

Automated tests use real local HTTP/Express with **mocked Supabase**, never remote credentials. Check login validation, generic credential/non-admin rejection, rotated cookies and old-cookie rejection, guest independence, protected page/API denial, immediate role removal, identity mismatch, fixed expiry, CSRF/origin rejection, throttling, sanitized outages, sign-out, and missing private-file access. The existing guest/order suite must still pass.

Local verification on 7 December 2026: `npm run check` passed; `npm test` passed **35 tests**, with none failed or skipped. Twelve tests cover administrator security, including concurrent login prevention and simulated Auth revocation; the remaining 23 cover the existing application. SQL permission assertions inspect the prepared script; they do not execute PostgreSQL. Live Auth/database behavior and browser accessibility remain unverified.

Manual checks still required:

- Execute 06 and verify grants; provision a real development Auth user/profile and a non-admin test user. Sign in/out with both; directly request protected HTML and APIs while signed out. Confirm public clients cannot read/write profiles or execute the role RPC.
- Remove an administrator role or revoke its Auth session in Supabase; check that protected requests stop succeeding. Test expiry and service outages, including failed upstream logout. Auth access JWTs can outlive logout; QuickBite additionally destroys its local session and rechecks identity/role rather than trusting a decoded JWT.
- Use one browser for guest checkout plus administrator sign-in/out; verify guest attempt recovery remains intact. Run the live M04 transaction/privacy matrix after deployment changes.
- Check keyboard operation, password-manager autocomplete, screen-reader errors/status, skip link, 320/768/1280px layouts and 200% enlarged text. No real credentials should appear in a recording.

This is **loopback-only development**. Both session storage and rate limiting are bounded in-memory and reset on restart; restarting signs administrators out. No MFA, password-recovery UI, shared production limiter or persistent session store is added. Before deployment, add HTTPS with Secure cookies, carefully configured proxy trust, durable expiring session storage, distributed rate limiting and reviewed credential/recovery policies. Existing configuration rejects production/non-loopback operation. There is no claim of completed live Supabase or browser verification.
