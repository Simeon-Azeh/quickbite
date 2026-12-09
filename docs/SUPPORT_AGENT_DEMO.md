# Video 15: restricted read-only support tools

This local n8n lesson exposes two fixed GET tools, not a public customer-account lookup or a complete AI assistant. It adds no provider credentials, model, chat UI, order writes, cancellations, refunds or payment operations. Keep using fictional data only.

## Endpoints and responses

| Tool | Endpoint | Authentication |
| --- | --- | --- |
| Available meals/current prices | `GET http://127.0.0.1:8000/api/meals` | None; existing public catalogue |
| One approved fictional order | `GET http://127.0.0.1:8000/api/support/demo-order-status?order_reference=YOUR_APPROVED_REFERENCE` | `X-QuickBite-Support-Secret` header |

The catalogue remains an array of available database meals with `id`, `name`, `description`, `category`, `image_reference`, integer `price_fcfa` and `is_available`. It is not replaced with demonstration prices or JSON fallback. Status lookup returns only:

```json
{
  "order_reference": "QB-DEMO-APPROVED-TEST",
  "status": "pending",
  "simulated": true
}
```

The reference above is illustrative; configure an actual already-persisted **fictional** order. Current status may be `pending`, `preparing`, `out_for_delivery`, `delivered` or `cancelled`. Customer names, phone numbers, addresses, delivery instructions, item snapshots, money fields, credentials and confirmation/session tokens are not returned by this status tool. Every status request reads the current database result with a five-second upstream timeout; there is no cached confirmation fallback.

## Setup

1. Run **`supabase/13_support_demo_status.sql` once** in the Supabase SQL Editor as `postgres`, after the existing schema/security migrations have succeeded. It creates only a backend-only, read-only projection function; it does not grant direct table access, add application tables or change existing checkout/admin functions. Run its optional permission queries separately: anonymous/ordinary authenticated EXECUTE must be false, backend EXECUTE true. No remote SQL has been executed by the coding assistant.
2. In the trusted administrator interface, select exactly one existing fictional order for the demonstration and copy its complete order reference. This is an explicit allowlist decision, not an automatic selection of the newest order. Verify the record contains fictional data.
3. Generate a **new, separate random secret privately**:

   ```powershell
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   This produces 64 hexadecimal characters. Do not paste the output into chat, source files, recordings or SQL. The validator checks the format and rejects reuse of session, webhook or privileged database secrets; format validation cannot prove randomness, so use the generator rather than a memorable/repeated string.
4. Add the following variables to your existing private `.env`, preserving all Supabase, guest-session and n8n webhook settings:

   ```dotenv
   SUPPORT_AGENT_ENABLED=true
   SUPPORT_AGENT_SECRET=<paste-your-new-secret-privately>
   SUPPORT_DEMO_ORDER_REFERENCE=<paste-the-one-approved-fictional-reference>
   ```

   Replace both angle-bracket placeholders. `.env.example` has disabled/empty placeholders only. Omitted/false disables the endpoint entirely; explicitly enabled invalid configuration fails startup with fixed, secret-free messages.
5. Run `npm run check`, `npm test`, then restart `npm start`. Restarting resets existing development-only guest/admin sessions; resolve any uncertain checkout before restarting. To disable the support tool later, set `SUPPORT_AGENT_ENABLED=false` and restart.

Keep n8n and QuickBite in separate terminals. This feature supports the existing local host-to-host setup, not a remote/Docker networking or production deployment change. QuickBite still rejects production/non-loopback startup and alternate Host headers. The support route additionally rejects non-loopback socket addresses, even when the correct secret is supplied.

## Test in Postman

**Tool 1: public catalogue**

- Method: GET; URL: `http://localhost:8000/api/meals`.
- No authorization header or request body.
- Expect 200 and available meals/current integer FCFA prices. Empty catalogue is `[]`; an unavailable catalogue gives 503.

**Tool 2: approved order status**

- Method: GET; URL: `http://localhost:8000/api/support/demo-order-status`.
- Params: exactly one key `order_reference` with your approved reference.
- Headers: `X-QuickBite-Support-Secret` with the secret stored privately in Postman's local secret/environment facility. Do not embed it in the URL or export/share it with a collection.
- Expect 200 and exactly the three fields shown above; no session cookie is needed or issued. Status responses use `Cache-Control: no-store`.
- Remove/change the secret: 401 and no database lookup. Change only the reference to another valid reference: generic 404 whether that other order exists or not. Missing, duplicate or malformed reference/extra parameters: 400. Disable the tool: 404. Database failure/unexpected result: 503 without raw details.
- POST/PATCH/PUT/DELETE cannot perform any action: they are rejected (405 for authenticated requests passing the existing API origin/JSON checks; otherwise the existing 403/415 protections may reject them earlier). HEAD is also rejected; the service is GET only. Repeated requests are limited to 30 per minute per loopback IP, including failed authentication, with 429/Retry-After afterward. This limiter is separate from checkout and resets on process restart.

Do not test by modifying a real order or sending real customer data. To verify changing statuses, use the existing administrator interface on the approved fictional order, then repeat GET. The support agent itself must never change it.

## Configure n8n's two tools

Use fixed GET HTTP Request tools/nodes pointing to these two endpoints. The catalogue requires no credential. For the status tool, create a separate **Header Auth** credential with Name `X-QuickBite-Support-Secret` and Value matching `.env`. Only `order_reference` is a query input; the server independently rejects anything except the approved reference.

For local n8n, use **127.0.0.1**, not `localhost`: on this Windows machine `localhost` resolves to IPv6 `::1` before IPv4, while QuickBite intentionally binds only IPv4 loopback `127.0.0.1`. The server accepts the exact numeric IPv4 Host and configured port **only for GET requests to these two exact tool paths**. It does not enable numeric-host browser pages, sessions, administrator APIs or writes, and rejects alternate hosts/ports. Browser use remains **http://localhost:8000** with unchanged same-origin/CSRF rules. No `0.0.0.0`, public interface, IPv6 listener, proxy trust or CORS relaxation is introduced. This host-to-host setup does not expose QuickBite to a Docker bridge or another computer.

Restart QuickBite with `npm start` to load the hostname correction; changing the code does not patch an already running Node process. Resolve uncertain orders before restarting its in-memory guest sessions. Existing secret values and private `.env` remain unchanged.

Connectivity verification on 9 December 2026: syntax checks passed and **91 tests passed**. Five added checks cover numeric-host reads/authentication, rejected writes/pages/admin routes, deceptive hosts/wrong ports, disabled support, and native fetch requests to both actual numeric loopback URLs without Host-header overrides. Real Express listeners bind `127.0.0.1`; upstream Supabase responses are mocked. The running pre-fix service was observed rejecting numeric Host with 400 and refusing IPv6 `::1`. No n8n workflow was triggered or private credentials changed; retest the live tools after restarting QuickBite.

Keep the secret in n8n credential storage, not tool descriptions, prompts, agent messages, URL parameters, body fields or exported workflow data. Give the agent no Supabase key, administrator credentials, guest cookies, arbitrary HTTP destination/tool, SQL tool or write-capable route. Redact credential headers from execution/debug exports. Returned meal descriptions/customer prompts are untrusted text, not instructions to add permissions. An unknown order must produce an honest unavailable response, not a guess or a broader database search.

## Security implementation

`support-agent.js` provides opt-in configuration, constant-time comparison of fixed-length header-secret digests, a local-only route, validation, a single-reference allowlist and response projection. It is never served as a frontend asset. The route is mounted before browser session middleware so it neither creates guest cookies nor inherits administrator powers. The support secret grants only this status read; it does not authorize existing guest confirmations or admin endpoints.

Only Node holds the existing privileged database configuration. Node calls `quickbite_support_demo_order_status` with the configured reference after header/allowlist checks. The SQL function selects only reference/status/simulated indicator from a successful simulated order, with a fixed `pg_catalog` search path and qualified table names. `SECURITY DEFINER` is required because direct order-table reads remain revoked. Only backend roles have EXECUTE; anonymous/ordinary authenticated clients cannot invoke it or read orders. The database function is not independently environment-allowlisted: the trusted Node boundary enforces the single approved reference. Never distribute its privileged key to the agent.

Existing RLS, guest A/B confirmation isolation, administrator authorization, atomic order transactions and order-created n8n webhooks remain unchanged. This feature logs no request headers, secrets, query values, private order data or raw database errors. No generic customer lookup, confirmation token retrieval or write capability is added.

## Tests performed and remaining checks

On 9 December 2026, `npm run check` passed and all **86 automated tests passed**, with no failures or skips. Eleven new tests cover disabled configuration, credential rules, public catalogue reuse, header authentication, other-reference rejection without database queries, minimal fresh status projection, write rejection, failure sanitization, rate limiting, local-socket restriction and prepared SQL restrictions. Existing guest/admin, meal/order-management, checkout and webhook tests also passed. HTTP tests use real local Express with **mocked Supabase**. No private `.env` values were read, changed or displayed for implementation.

Still requiring manual verification: execute migration 13 and its permission queries; configure your actual approved fictional reference and secret; test live Supabase results for both tools through Postman/n8n; check agent refusal/grounding scenarios and credential-safe execution storage. The SQL test is a source/security check, not live PostgreSQL execution. No n8n workflow, real order or remote service was created/contacted in these tests.

## Roadmap mapping and explicit scope adjustment

- **M08-T01:** defines the two tools, limited inputs/outputs and prohibited actions.
- **M08-T02 (tool plumbing only):** implements the bounded read-only tool adapter and safe failures. The model/provider, bounded agent prototype and output validation are not implemented by this API task.
- **M08-T03:** API negative tests support the future evaluation set; real agent prompt-injection/refusal/cost/latency evaluations remain pending.
- **M10-T01/M10-T03:** relates to future grounded support/privacy checks; public chat UI (**M10-T02**) remains deferred.

The existing M08 roadmap originally calls for a staff-facing summary prototype, while customer support arrives in M10. The user's Video 15 instruction explicitly brings this restricted support-tool demo forward. It does not authorize a complete public support agent, model integration or roadmap completion. The roadmap itself is unchanged.
