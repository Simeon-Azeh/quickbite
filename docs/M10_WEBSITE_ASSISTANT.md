# Video 17: website assistant

This local educational implementation covers the M10 endpoint and optional interface. It does not mark M10 acceptance complete. No dependency was added, no credentials changed, and no migration was applied automatically.

## Setup

1. Run `supabase/14_support_reviews.sql` as SQL Editor postgres after the existing checkout/recovery and administrator migrations. This is a new two-column complaint identity plus timestamp queue, with RLS, no browser table grants, and backend-only RPC execution. Existing checkout and demo-tool SQL remain unchanged.
2. Keep `SUPPORT_CHAT_ENABLED=false` until the n8n workflow is ready. In private `.env`, set `N8N_SUPPORT_CHAT_URL` to the full fixed loopback webhook endpoint and `N8N_SUPPORT_CHAT_SECRET` to a separate random secret (32–256 printable non-space characters). Set `SUPPORT_CHAT_ENABLED=true` and restart Node. Do not put either value in browser code. Existing `SUPPORT_AGENT_*` values belong only to the separate single-demo-order tool.
3. Configure n8n POST Webhook Header Auth with the exact header name `X-QuickBite-Chat-Secret` and the matching secret. Return one JSON object `{ "output": "Assistant response" }` with an application/json content type. The request body is exactly `{ "message": "Customer question" }`. Use the published webhook or run the test listener while testing its test URL.
4. Configure the workflow for public menu help only, grounded in the current public `/api/meals` tool. Acknowledge unknowns; do not invent prices, ingredients, allergens, availability, guarantees or policies. Do not connect website chat to the demo-order tool, write tools, credentials, customer records or conversation memory. Treat messages and menu descriptions as untrusted data. Disable unnecessary n8n execution payload retention and model-provider retention where supported; the app cannot enforce external retention settings.
5. Signed-in administrators can use **Human review requests → Refresh review requests** on the existing dashboard. It shows the latest 100 entries. The SQL primary key combines duplicate order/category requests, including retries after a lost save response. There is no live response channel, contact collection, automated notification or resolution workflow. Delete fictional review records through SQL Editor when resetting the teaching dataset; no transcript cleanup is needed in the application.

## Browser API contract

Support operations use POST JSON and existing same-origin/CSRF checks. Public menu chat uses a separate `quickbite_chat` HttpOnly cookie and `X-CSRF-Token` from `POST /api/support/chat/session` with `{}`. This bootstrap can renew an expired chat session without clearing or replacing a stale checkout cookie. Order status and review still require the protected `quickbite_guest` cookie and token from `POST /api/session` with `{}`. URLs below are relative to the configured Node origin. Responses use `Cache-Control: no-store`.

| Endpoint | Body | Success |
| --- | --- | --- |
| `/api/support/chat/session` | `{}` | `{ "csrfToken": "?" }` for public menu chat only |
| `/api/support/chat` | `{ "message": "What meals are available?" }` | `{ "ok": true, "source": "ai", "message": "…" }`; deterministic guidance uses `source: "local"` |
| `/api/support/chat/order-status` | `{}` | `{ "ok": true, "order": { "reference": "QB-…", "status": "pending" } }` |
| `/api/support/chat/reviews` | `{ "category": "late_order", "confirmed": true }` | `{ "ok": true, "saved": true, "message": "…" }` only after confirmed database save |
| `/api/admin/support-reviews` (GET) | none | `{ "reviews": [{ "reference": "QB-…", "category": "late_order", "created_at": "…" }] }`; existing administrator Auth/role gate plus SQL role check |

Categories: `late_order`, `incorrect_order`, `food_quality`, `other`. No free-text complaint or conversation is saved. Review records contain only the authorized reference, category and creation time. Latest eligible checkout attempt is selected server-side, including uncertain attempts; existing recovery RPC verifies session hash, confirmation hash and database expiry. Missing/expired authorization returns 404 rather than accepting a reference. Recovery does not acknowledge a receipt or mutate checkout state. Order status returns only reference and status; full confirmation stays server-side.

Errors are `{ "error": "safe explanation" }`: 400 invalid/sensitive input, 401 unavailable guest session, 403 origin/CSRF rejection, 415 unsupported content type, 429 rate limited, 503 disabled/unavailable/invalid upstream or unconfirmed save. No automatic AI retries. Support actions remain available with AI disabled. Chat failure does not alter cart or checkout.

Messages are bounded to 500 characters, model output to 4000 characters and streamed response to 16 KiB. Webhook timeout is 30 seconds; redirects are rejected. Shared support limits are 10 requests/session/minute and 40/IP/minute with bounded expiring server-memory entries, separate from checkout limits. Obvious email, phone/card numbers, credentials and address indicators are rejected before forwarding. This heuristic cannot detect all personal information or prompt injection; customers receive a warning. Topic filtering is also heuristic, not proof of semantic grounding. AI output is text only and has no executable tools or order mutation capabilities.

The UI keeps at most 40 displayed messages in page memory; refresh clears them. It sends each question independently with no conversation history. Avoid personal information even in fictional demonstrations. Existing local-only session limitations still apply: restarting Node loses guest authorization; do not silently restart uncertain checkout under another identity.

## Roadmap conflicts and remaining acceptance

- M10 still says future/not started, and M08/M09 evaluation and durable workflow prerequisites are not evidenced as complete. This implementation is a focused Video 17 increment, not evidence those milestones passed.
- M10 starts with public menu support and requires separate authorization for personalized support. The deterministic status/review path above provides that boundary without giving the model private order tools.
- The original four-table MVP has no complaint queue. Migration 14 is the minimal schema extension required here; it does not add an outbox or promise reliable human notification.
- Real model grounding, prompt-injection behavior, unsupported promises, repeated-run latency/cost and provider retention require evaluation in the configured n8n workflow. Backend text rendering and tool restrictions do not prove answers are correct.
- Run live SQL/grant/RLS tests, real n8n authenticated webhook/timeout checks, and browser keyboard/screen-reader/mobile (320/768/1280px, 200% zoom) acceptance before marking M10 complete. These checks are not established by mocked HTTP tests.

## Verification

Run `npm run check` and `npm test`. The added HTTP tests exercise session/CSRF/origin rejection, fixed authenticated payload, sensitive and bounded input, invalid/oversized/sensitive AI output, unavailable/disabled AI, rate limiting, cross-guest isolation, minimal status projection, expired/revoked confirmation, explicit review confirmation/categories, and failed/successful persistence. Existing checkout, webhook, demo support and administrator regressions remain part of the suite. All upstream services in these automated tests are fictional mocks.

Initial implementation verification: `npm run check` passed; `npm test` passed **98 tests, 0 failures, 0 skipped**. Added simulated-browser checks cover keyboard open/close, safe text rendering, explicit review confirmation and error recovery. The administrator queue test verifies identity/role protection, response projection and rejection of invalid queue data. No live database migration, n8n/model execution or real-browser accessibility/visual acceptance was performed.

## Chat usability follow-up

The interface now uses left/right sender bubbles, a short privacy notice, collapsible capability details, and a typing indicator with reduced-motion support. Chat sessions are separate from guest checkout sessions so restarting Node does not force users to clear an order cookie just to ask public menu questions. Regressions cover stale-cookie menu access, preserved guest authorization, and typing visibility during requests. A direct authenticated local n8n smoke request returned HTTP 200 with a nonempty output; no credentials or output payload were logged. This does not establish grounding or real-browser acceptance. Restart Node and refresh the page after updating these files.

Follow-up verification: `npm run check` passed and all **99 automated tests passed**. A temporary server running the updated application completed a real menu chat request through the configured n8n webhook with HTTP 200 and `source: ai`, while carrying a stale guest cookie. The separate chat session did not replace the guest cookie. No response text or credentials were logged. Real-browser visual/accessibility acceptance remains pending.

## Webhook response troubleshooting

A successful n8n execution does not guarantee a successful browser response: QuickBite must receive and validate the reply before its timeout. The backend now waits up to 30 seconds and the browser up to 35 seconds. The previous 10-second backend limit could expire before a slower AI execution finished. No automatic retry is performed.

503 responses now contain a safe `code` plus `error`: `CHAT_TIMEOUT`, `CHAT_AUTH_FAILED` (webhook 401/403), `CHAT_UPSTREAM_FAILED` (other webhook errors), `CHAT_INVALID_RESPONSE` (content type/JSON/output shape), `CHAT_RESPONSE_TOO_LARGE`, `CHAT_UNSAFE_RESPONSE` (privacy filter), `CHAT_CONNECTION_FAILED`, or `CHAT_DISABLED`. Inspect the chat request response in the browser Network tab to distinguish them. No raw upstream errors, credentials or payloads are returned. Keep the webhook response as application/json with exactly one nonempty `output` string.

During troubleshooting, direct webhook and running-server checks returned HTTP 200; the reported intermittent failure was not reproduced. Timeout behavior and each rejection category are covered by automated tests. Restart the Node server and refresh the browser to load these changes.

## Minimal chat layout

At the user's request, the website chat now shows the conversation, typing/error states, message input, Send button and collapsed About this assistant information. Suggested questions, order-status and human-review controls were removed from this interface, along with their frontend handlers. The existing protected backend operations and administrator review queue remain available, but this chat now directs only menu questions rather than advertising removed controls. The privacy notice is inside About this assistant. This intentionally supersedes the earlier interface checklist; the removed actions are no longer reachable from this chat. JavaScript syntax and all nine focused support-chat tests passed after this change.

## Restored order support controls

The user requested the Video 17 order-verification and human-review actions again. Two compact buttons now sit beneath the conversation. Request human review opens an initially hidden category/confirmation form with Cancel; opening or cancelling sends no request. Verified reference/status and confirmed persistence results are displayed as chat bubbles. The form stays open on failed/unconfirmed saves; it never announces a saved review without `saved: true`. Menu requests use the chat token; order/review requests use the separate existing guest token. No private order data is forwarded to n8n. Suggested menu buttons remain removed. This supersedes the minimal-layout note above.

The full syntax check and all 101 automated tests passed during this update; focused UI assertions cover verified status display, cancellation without submission, failed saves, confirmed results and separate AI/order routes. Real SQL migration and human-review save acceptance still need a configured development database; no live review was created by the automated tests.

Recommendation troubleshooting reproduced independently of the browser: the available-meals request succeeded in about 6 seconds, while the exact under-3000-FCFA recommendation returned n8n HTTP 500 after about 52 seconds. The user supplied the failing tool error: the meal catalogue was temporarily unavailable. A subsequent live GET to the local numeric IPv4 catalogue tool succeeded with HTTP 200 and four meals. A direct database check from the coding sandbox was denied with EACCES, which does not diagnose the running application's earlier failure. These observations identify a catalogue retrieval failure inside the workflow, not a rule blocking second chat messages; temporary connectivity is possible but the exact underlying database/network cause is not established. The fixed menu tool needs no AI-filled parameters. No n8n workflow settings, credentials, database permissions or timeout limits were changed in response to this finding.
