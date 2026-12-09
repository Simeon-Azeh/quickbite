# Local order-created webhook

This lesson adds a best-effort backend HTTP POST, not a notification workflow, durable queue or guaranteed delivery. Existing checkout, guest confirmation, administrator authorization, database schema and frontend remain intact. The original `automations/order-notifications.json` learning reference is unchanged; it is not automatically converted into a webhook receiver.

## Configuration

The existing `.env.example` now includes these disabled-by-default placeholders:

```dotenv
N8N_WEBHOOK_ENABLED=false
N8N_WEBHOOK_URL=
N8N_WEBHOOK_SECRET=
```

Keep existing private `.env` settings. Add these three variables locally; never overwrite the existing Supabase/session configuration or paste private values into chat, source control or recordings.

1. Configure your local n8n receiver for POST and header authentication using **`X-QuickBite-Webhook-Secret`**. Store the matching secret privately in n8n's credential configuration. Reject missing/wrong secrets before processing an event. Avoid saving or exporting raw incoming authentication headers in workflow execution/debug data. The backend sender does not install/configure a receiver or additional workflow in this task.
2. Generate a separate unpredictable secret privately, for example using `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`. Use it for `N8N_WEBHOOK_SECRET`; do not reuse session secrets or Supabase keys. Enabled-mode validation accepts 16–256 printable ASCII characters with no spaces/control characters for this loopback-only demo. A long randomly generated secret is recommended; character count alone does not establish unpredictability.
3. Set `N8N_WEBHOOK_URL` to the exact URL of your local receiver, for example **`http://localhost:5678/webhook/quickbite-order-created`**. If using a temporary test listener, use its actual test URL instead and ensure it is listening. Copy the URL from your own n8n setup rather than assuming the example path exists.
4. Set `N8N_WEBHOOK_ENABLED=true`, then restart with `npm start` (Node 24). Changing `.env` needs a restart. This restarts the development-only session stores, so sign in again and do not replace an uncertain checkout attempt blindly. To disable delivery, set the flag to `false` and restart.

The enabled flag accepts only lowercase `true`/`false`; omitted means false. Disabled mode requires no URL/secret and makes no webhook requests. Enabled mode requires a fixed HTTP/HTTPS loopback URL (`localhost`, `127.0.0.1` or `[::1]`) with no user-info, query or fragment. Invalid enabled configuration prevents startup rather than posting without authentication. The URL is never accepted from customer JSON. Redirects are rejected so the secret is not forwarded to another destination.

QuickBite runs on the host's loopback interface. For n8n in Docker, publish its receiver port to the host loopback interface and use that host URL from the Node process. This implementation deliberately does not enable arbitrary container/network/remote destinations. It does not relax QuickBite's existing loopback-only deployment restrictions. HTTPS and reviewed network/session configuration remain required before any remote deployment.

## Event contract

Example fictional body:

```json
{
  "event": "order.created",
  "event_id": "order.created:33333333-3333-4333-8333-333333333333",
  "order_reference": "QB-DEMO-TEST",
  "total_fcfa": 7000,
  "item_count": 3,
  "status": "pending",
  "simulated": true
}
```

- `event_id` is derived deterministically from the saved order UUID (lowercase). It stays the same for that order, supporting future receiver deduplication; it is not a confirmation authorization token.
- Reference, total and status come from the trusted database checkout result, not browser-submitted totals. A newly created order is Pending.
- `item_count` is the **sum of submitted, backend-normalized quantities accepted by the database**, not the number of distinct meal lines: two burgers plus one shawarma = 3.
- Exactly these seven fields are sent. No customer names, phones, addresses, delivery instructions, meal descriptions, prices submitted for review, session/attempt metadata, hashes or confirmation secrets are forwarded. The authentication secret goes only in the dedicated header, never JSON or the URL.

The request uses `Content-Type: application/json`, the configured authentication header and a **3000ms timeout**. A successful HTTP status is treated only as receiver acknowledgement, not proof that any later workflow action completed. Response bodies are discarded rather than parsed/logged; there is no required response JSON schema. Non-success HTTP statuses, redirects, network errors and timeouts are contained without logging arbitrary error/receiver content.

## Trigger and failure isolation

`server.js` calls the reusable `createOrderWebhook` sender from `order-webhook.js` only after `quickbite_submit_order` returns a successful **new** result (`ok === true`, `replayed === false`) and completed checkout session metadata is saved. The success response is issued first; delivery runs independently with a bounded timeout outside checkout's failure handler. A webhook error cannot mark the committed order uncertain, change its total, prevent successful confirmation or alter cart-clearing behavior.

No event is emitted for validation/database rejection, unavailable meals, price-review responses, simulated payment failure, uncertain database responses, replayed attempts, recovery/confirmation reads or administrator status changes. Explicit browser-only mock checkout does not call this backend submission route, so it cannot emit a webhook.

## Best-effort limitations

- There is one delivery attempt per observed new successful database result. No retry queue, outbox, delivery ledger or persistent webhook outcome tracking is added. Fixed diagnostic messages log only acknowledgement/failure categories and numeric HTTP status codes; no credentials, event payloads, order references, full URLs, raw errors or customer details are logged.
- Process termination, a session-save failure after commit, or loss of the database response can leave a saved order with **no event**. A subsequent `replayed:true` result intentionally does not create a new delivery attempt. Existing checkout recovery still works independently.
- A receiver may accept an event while its acknowledgement is lost. The sender cannot prove processing success, and stable event IDs alone do not implement receiver deduplication. A future receiver should persist/process event IDs idempotently before producing side effects.
- Delivery is neither guaranteed nor exactly once. Do not ask the customer to submit another order because a webhook was missed. Durable retries/recovery/deduplication require the separately reviewed M09 design and possible schema extension.
- There is no actual email, message, AI action or delivery integration. This step does not make the original text-only learning workflow send notifications.

## Verification

Run `npm run check` and `npm test`. Tests use real local Express requests with **mocked Supabase and mocked webhook fetches**; no real Supabase or n8n service is contacted. Coverage includes configuration validation/disabled mode, exact payload/privacy, sum-of-quantities counting, stable IDs, headers/fixed URL/no redirects, HTTP/network failures, abort timeout, fresh-order trigger, replay suppression, successful checkout despite a stalled/failed receiver, failed-checkout suppression and the lost-database-response event-loss window. Existing mock-only checkout, guest A/B isolation, duplicate-safe retry, administrator and meal/order-management regression tests remain active.

Local checks on 7 December 2026: syntax checks passed; **71 tests passed**, with no failures or skips. The test timeout uses a shorter injected bound; the production sender's default is asserted to be 3000ms.

Still requiring manual verification:

1. Configure/start your authenticated local n8n receiver and enable the variables privately. Test correct/missing/wrong-secret requests against that receiver without displaying credentials in recordings.
2. Submit a real persisted **fictional** order: two Classic Burgers and one Chicken Shawarma should emit `total_fcfa: 7000`, `item_count: 3`, Pending status and no delivery information. Meal prices must still be the expected demonstration prices.
3. Retry the same successful checkout attempt and recover a confirmation: no additional event should arrive. Mock-only, rejected and simulated-failure orders must produce none.
4. Stop the receiver or make it return a failure/slow response. The database order and customer success confirmation must still succeed. Disable the flag and verify ordinary ordering without webhook delivery.
5. Inspect the receiver body for exactly the seven documented fields and ensure its execution/export settings do not disclose the secret header.

No SQL migration, new public API, frontend redesign, dependency installation, roadmap update or remote execution is required for this step.

## Troubleshooting a missing execution

Restart **QuickBite only** after code changes so the new diagnostics run. Review uncertain checkouts before restarting the in-memory guest store. The terminal reports whether the webhook is enabled, and then reports outcomes after new database orders:

- **Receiver accepted (HTTP 2xx):** inspect n8n's **Executions** page, not just the node editor output. Acknowledgement does not prove downstream processing.
- **Authentication rejected (401/403):** n8n's Header Auth name must be exactly `X-QuickBite-Webhook-Secret`, and its private value must match QuickBite's `.env`.
- **Endpoint not found (404):** check the published POST path and correct production/test URL.
- **Timed out / connection failed:** check the running n8n service and configured local port. The order remains successfully saved.
- **Skipped replayed checkout:** expected duplicate protection; no event is sent. Recovery does not replay missed events.
- **Disabled:** check the flag in the actual environment used to start QuickBite.

The two programs use **`N8N_WEBHOOK_URL` differently**. In QuickBite it means the full destination (`http://localhost:5678/webhook/quickbite-order-created`). In n8n itself it means its base address (`http://localhost:5678/`). The n8n editor base address must also be its origin, not the webhook path. Keep their terminals/environments separate: inherited PowerShell variables take precedence over Node's `--env-file`. Enabled QuickBite configuration now rejects a bare origin so it cannot accidentally POST to n8n's editor root.

If the n8n terminal complains about `POST quickbite-order-created/rest/telemetry/proxy/v1/track`, that is an **editor telemetry URL**, not QuickBite's order endpoint. It suggests editor/base-URL or browser-page configuration is wrong; it is not evidence that an order POST was sent. Return to `http://localhost:5678/` for the editor and hard-refresh it after correcting n8n's base configuration.

For this local setup, stop n8n with Ctrl+C in its own terminal and start it from your user directory with explicit base addresses:

```powershell
Set-Location $env:USERPROFILE
$env:N8N_WEBHOOK_URL="http://localhost:5678/"
$env:WEBHOOK_URL="http://localhost:5678/"
$env:N8N_EDITOR_BASE_URL="http://localhost:5678/"
$env:N8N_PATH="/"
npx n8n
```

The legacy `WEBHOOK_URL` is included for compatibility. Do not copy these base-address overrides to QuickBite's terminal or replace its full endpoint in `.env`. Open the editor at its root (not `/webhook/...`), hard-refresh, and inspect the published workflow. No workflow, user, credentials or data directory needs to be deleted.

Debugging verification on 8 December 2026: configuration metadata was checked without exposing the secret; both local health/page checks returned 200; a read-only OPTIONS registration probe at the configured endpoint returned 204 with POST allowed. No order was created and no workflow was executed by these probes. Syntax checks and **75 mocked/local automated tests passed**. Actual authenticated order-event delivery remains unverified; the registration probe does not validate the Header Auth secret or prove that the running QuickBite process has reloaded its configuration.
