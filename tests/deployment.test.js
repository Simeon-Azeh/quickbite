import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { readHostedConfig } from "../hosted-deployment.js";
import { readConfig } from "../server-utils.js";
import { hostedEnv, hostedServer, database, guest, admin, cookie, checkoutPayload } from "./hosted-fixture.js";

const tick = () => new Promise(resolve => setImmediate(resolve));
async function until(check) { for (let i = 0; i < 100 && !check(); i++) await new Promise(resolve => setTimeout(resolve, 5)); assert(check(), "Expected request stage was not reached"); }
const integration = { N8N_WEBHOOK_ENABLED: "true", N8N_WEBHOOK_URL: "https://workspace.app.n8n.cloud/webhook/orders", N8N_WEBHOOK_SECRET: "c".repeat(64),
  SUPPORT_CHAT_ENABLED: "true", N8N_SUPPORT_CHAT_URL: "https://workspace.app.n8n.cloud/webhook/menu", N8N_SUPPORT_CHAT_SECRET: "d".repeat(64) };

async function attempt(send, auth) {
  const result = await send("/api/checkout-attempts", { ...auth, method: "POST", body: {} });
  assert.equal(result.status, 201, result.text);
  return { attemptId: result.json.attemptId, payload: checkoutPayload() };
}

test("hosted configuration requires Vercel production, fixed HTTPS DNS origin and separate encryption key", () => {
  const config = readHostedConfig(hostedEnv);
  assert.equal(config.origin, hostedEnv.APP_ORIGIN);
  assert.equal(config.hosted, true);
  for (const change of [{ VERCEL: undefined }, { NODE_ENV: "development" }, { APP_ORIGIN: undefined },
    { SESSION_ENCRYPTION_KEY: "short" }, { SESSION_ENCRYPTION_KEY: "a".repeat(96) }, { AI_DAILY_REQUEST_LIMIT: "501" },
    { AI_HOURLY_REQUEST_LIMIT: "0" }, ...["http://demo.example.com", "https://localhost", "https://demo.localhost", "https://127.0.0.1", "https://[::1]",
      "https://demo.example.com:8443", "https://user:PRIVATE@demo.example.com", "https://demo.example.com/path",
      "https://demo.example.com?token=PRIVATE", "https://demo.example.com/#PRIVATE", "https://*.example.com"].map(APP_ORIGIN => ({ APP_ORIGIN }))]) {
    assert.throws(() => readHostedConfig({ ...hostedEnv, ...change }), error => !error.message.includes("PRIVATE"));
  }
  assert.throws(() => readConfig({ VERCEL: "1", NODE_ENV: "development" }), /local-only/);
});

test("hosted n8n destinations require fixed authenticated HTTPS cloud endpoints; invalid integrations alone are disabled", () => {
  const config = readHostedConfig({ ...hostedEnv, ...integration, SUPPORT_AGENT_ENABLED: "true" });
  assert.equal(config.webhook.enabled, true); assert.equal(config.supportChat.enabled, true);
  assert.equal(config.supportAgent.enabled, false);
  for (const url of ["http://workspace.app.n8n.cloud/webhook/orders", "http://localhost:5678/webhook/orders", "https://evil.test/webhook/orders",
    "https://workspace.app.n8n.cloud.evil.test/webhook/orders", "https://user:PRIVATE@workspace.app.n8n.cloud/webhook/orders",
    "https://workspace.app.n8n.cloud/webhook/orders?secret=PRIVATE", "https://workspace.app.n8n.cloud/webhook-test/orders"]) {
    const invalid = readHostedConfig({ ...hostedEnv, ...integration, N8N_WEBHOOK_URL: url });
    assert.equal(invalid.webhook.enabled, false); assert.equal(invalid.supportChat.enabled, true);
  }
  for (const secret of ["short", hostedEnv.SESSION_SECRET, integration.N8N_SUPPORT_CHAT_SECRET]) {
    assert.equal(readHostedConfig({ ...hostedEnv, ...integration, N8N_WEBHOOK_SECRET: secret }).webhook.enabled, false);
  }
});

test("Vercel cannot accidentally construct the local in-memory application", () => {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e",
    "import assert from 'node:assert/strict'; import { createApp } from './server.js'; assert.throws(() => createApp({}), /hosted configuration/);"],
  { cwd: new URL("..", import.meta.url), env: { ...process.env, VERCEL: "1" }, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
});

test("homepage, original frontend assets and public catalogue are accessible without a session", async t => {
  const f = await hostedServer(t);
  for (const path of ["/", "/index.html", "/menu.html", "/cart.html", "/checkout.html", "/cart.js", "/style.css", "/assets/images/classic-burger.jpg"]) {
    const response = await f.send(path);
    assert.equal(response.status, 200, path); assert.equal(response.headers["set-cookie"], undefined);
    assert.match(response.headers["content-security-policy"], /frame-ancestors 'none'/);
    assert.equal(response.headers["strict-transport-security"], "max-age=31536000");
    assert.equal(response.headers["referrer-policy"], "no-referrer");
  }
  assert.match((await f.send("/")).text, /QuickBite is an educational simulation\. No real payments or deliveries take place\./);
  const catalogue = await f.send("/api/meals");
  assert.equal(catalogue.status, 200); assert.equal(catalogue.json.length, 4);
  assert.equal(catalogue.headers["set-cookie"], undefined);
  f.state.failSecurity = true;
  assert.equal((await f.send("/")).status, 200, "A security-store outage must not block static pages");
  assert.equal((await f.send("/api/session", { method: "POST", body: {} })).status, 503);
});

test("HTTPS, exact host and trusted single-IP checks reject forged or ambiguous proxy headers", async t => {
  const f = await hostedServer(t);
  for (const headers of [{ Host: "localhost:8000" }, { Host: "demo.example.com.evil.test" }, { Host: "preview.vercel.app" },
    { "X-Forwarded-Host": "evil.test" }, { "X-Forwarded-Proto": "http" }, { "X-Forwarded-Proto": "https,http" }, { "X-Forwarded-Proto": "" }]) {
    assert.equal((await f.send("/", { headers })).status, 400);
  }
  for (const value of ["", "unknown", "192.0.2.1,198.51.100.1"]) {
    assert.equal((await f.send("/api/meals", { headers: { "X-Forwarded-For": value } })).status, 400);
  }
  assert.equal((await f.send("/", { headers: { "X-Forwarded-Host": "demo.example.com" } })).status, 200);
});

test("private files, traversal and the single-order tool remain inaccessible under every method", async t => {
  const f = await hostedServer(t, database(), { SUPPORT_AGENT_ENABLED: "true", SUPPORT_AGENT_SECRET: "c".repeat(64) });
  for (const method of ["GET", "HEAD", "POST", "PUT", "DELETE", "OPTIONS"]) {
    assert.equal((await f.send("/api/support/demo-order-status?order_reference=PRIVATE", { method,
      headers: { "X-QuickBite-Support-Secret": "c".repeat(64) } })).status, 404);
  }
  for (const path of ["/.env", "/.git/config", "/server.js", "/hosted-runtime.js", "/hosted-deployment.js", "/api/index.js", "/api/index.js/../.env",
    "/package.json", "/package-lock.json", "/vercel.json", "/README.md", "/docs/DEPLOYMENT_GUIDE.md", "/admin-auth.js",
    "/supabase/15_hosted_runtime.sql", "/data/meals.json", "/%2eenv", "/assets/../server.js", "/%61dmin.html"]) {
    assert.equal((await f.send(path)).status, 404, path);
  }
  assert.equal((await f.send("/" + "a".repeat(2048))).status, 414);
});

test("guest sessions persist across independent app instances; cookies are secure and stored secrets are encrypted", async t => {
  const db = database(), a = await hostedServer(t, db), b = await hostedServer(t, db);
  const bootstrap = await a.send("/api/session", { method: "POST", body: {} });
  assert.equal(bootstrap.status, 200, bootstrap.text);
  const saved = { cookie: cookie(bootstrap), csrf: bootstrap.json.csrfToken };
  for (const flag of [/Secure/, /HttpOnly/, /SameSite=Strict/]) assert.match(bootstrap.headers["set-cookie"][0], flag);
  const current = await b.send("/api/checkout-state", saved);
  assert.equal(current.status, 200, current.text); assert.equal(current.json.csrfToken, saved.csrf);
  assert.equal(current.json.expiresAt, bootstrap.json.expiresAt);
  const rows = [...db.state.sessions.values()];
  assert(rows.length > 0); assert(rows.every(row => row.data.startsWith("v1.") && !row.data.includes(saved.csrf)));
  assert.equal((await b.send("/api/checkout-attempts", { ...saved, method: "POST", body: {}, csrf: undefined })).status, 403);
  assert.equal((await b.send("/api/checkout-attempts", { ...saved, method: "POST", body: {}, headers: { Origin: "https://evil.test" } })).status, 403);
  assert.equal((await b.send("/api/session", { method: "POST", body: {}, cookie: "quickbite_guest=stale" })).status, 401);
});

test("durable admin login rotates the cookie; logout on one instance revokes access on another", async t => {
  const db = database(), a = await hostedServer(t, db), b = await hostedServer(t, db);
  const auth = await admin(a.send);
  const dashboard = await b.send("/api/admin/dashboard", auth);
  assert.equal(dashboard.status, 200, dashboard.text);
  assert.equal((await b.send("/admin.html", auth)).status, 200);
  const forbidden = await b.send("/api/admin/dashboard"); assert.equal(forbidden.status, 401);
  assert([...db.state.sessions.values()].every(row => !row.data?.includes("accessToken")));
  assert.equal((await b.send("/api/admin/logout", { ...auth, method: "POST", body: {} })).status, 200);
  assert.equal((await a.send("/api/admin/dashboard", auth)).status, 401);
  const another = await admin(a.send);
  db.state.adminRole = false;
  assert.equal((await b.send("/api/admin/dashboard", another)).status, 401);
});

test("shared leases reject overlapping checkout requests on another instance and preserve same-ID replay", async t => {
  const db = database(), a = await hostedServer(t, db), b = await hostedServer(t, db);
  const auth = await guest(a.send), body = await attempt(a.send, auth);
  let release; db.state.waitOrder = new Promise(resolve => { release = resolve; });
  const pending = a.send("/api/orders", { ...auth, method: "POST", body });
  await until(() => db.state.calls.some(call => call.args?.p_name === "quickbite_submit_order"));
  const collision = await b.send("/api/checkout-attempts", { ...auth, method: "POST", body: {} });
  assert.equal(collision.status, 409);
  release(); assert.equal((await pending).status, 200);
  const replay = await b.send("/api/orders", { ...auth, method: "POST", body });
  assert.equal(replay.status, 200, replay.text); assert.equal(replay.json.replayed, true);
  assert.equal(db.state.orders.size, 1);
});

test("lost committed response remains uncertain across cold instances and cannot authorize a replacement or another guest", async t => {
  const db = database(), a = await hostedServer(t, db), b = await hostedServer(t, db);
  const auth = await guest(a.send), body = await attempt(a.send, auth);
  db.state.loseOrderResponse = true;
  const lost = await a.send("/api/orders", { ...auth, method: "POST", body });
  assert.equal(lost.status, 503); assert.equal(lost.json.code, "OUTCOME_UNCERTAIN");
  assert.equal((await b.send("/api/checkout-attempts", { ...auth, method: "POST", body: {} })).status, 409);
  const other = await guest(b.send);
  assert.equal((await b.send(`/api/checkout-attempts/${body.attemptId}/recover`, { ...other, method: "POST", body: {} })).status, 404);
  const recovered = await b.send(`/api/checkout-attempts/${body.attemptId}/recover`, { ...auth, method: "POST", body: {} });
  assert.equal(recovered.status, 200, recovered.text);
  assert.equal((await b.send(`/api/orders/${recovered.json.order.id}`, other)).status, 404);
  assert.equal(db.state.orders.size, 1);
});

test("persistent login limits survive new cookies and independent instances", async t => {
  const db = database(), a = await hostedServer(t, db), b = await hostedServer(t, db);
  const boot = await a.send("/api/admin/bootstrap", { method: "POST", body: {} });
  const settings = { method: "POST", cookie: cookie(boot), csrf: boot.json.csrfToken, body: { email: "staff@example.test", password: "wrong" } };
  for (let i = 0; i < 5; i++) assert.equal((await (i % 2 ? a : b).send("/api/admin/login", settings)).status, 401);
  assert.equal((await b.send("/api/admin/login", settings)).status, 429);
  const fresh = await b.send("/api/admin/bootstrap", { method: "POST", body: {} });
  assert.equal((await a.send("/api/admin/login", { ...settings, cookie: cookie(fresh), csrf: fresh.json.csrfToken })).status, 429);
  assert([...db.state.quotas.keys()].every(key => /^[a-f0-9]{64}$/.test(key)));
});

test("hosted administrator RPCs use the verified identity inside the fenced wrapper", async t => {
  const f = await hostedServer(t), auth = await admin(f.send);
  assert.equal((await f.send("/api/admin/meals", auth)).status, 200);
  assert.equal((await f.send("/api/admin/orders", auth)).status, 200);
  const guarded = f.state.calls.filter(call => ["quickbite_admin_meals", "quickbite_admin_orders"].includes(call.args?.p_name));
  assert.equal(guarded.length, 2);
  for (const call of guarded) {
    assert.equal(call.args.p_args.p_admin_user_id, "11111111-1111-4111-8111-111111111111");
    assert.match(call.args.p_lock_key, /^[a-f0-9]{64}$/);
  }
  assert.equal((await f.send("/api/admin/meals")).status, 401);
  f.state.adminRole = false;
  assert.equal((await f.send("/api/admin/orders", auth)).status, 401);
  assert.equal(f.state.calls.filter(call => ["quickbite_admin_meals", "quickbite_admin_orders"].includes(call.args?.p_name)).length, 2);
});

test("hosted support actions use guest ownership and do not send order data to AI", async t => {
  const f = await hostedServer(t, database(), integration), auth = await guest(f.send);
  const body = await attempt(f.send, auth);
  assert.equal((await f.send("/api/orders", { ...auth, method: "POST", body })).status, 200);
  const changed = structuredClone(body); changed.payload.delivery.name = "Different Fictional Customer";
  assert.equal((await f.send("/api/orders", { ...auth, method: "POST", body: changed })).status, 409);
  assert.equal((await f.send("/api/support/chat/order-status", { ...auth, method: "POST", body: {} })).status, 200);
  assert.equal((await f.send("/api/support/chat/reviews", { ...auth, method: "POST", body: { category: "late_order", confirmed: true } })).status, 200);
  assert.equal(f.state.chatCalls.length, 0);
  const wrapper = f.state.calls.find(call => call.args?.p_name === "quickbite_request_support_review");
  assert.equal(wrapper.args.p_args.p_order_reference, "QB-DEMO-TEST");
});

test("hosted AI never forwards visitor text and daily reservation survives another instance", async t => {
  const db = database(), settings = { ...integration, AI_DAILY_REQUEST_LIMIT: "1" };
  const a = await hostedServer(t, db, settings), b = await hostedServer(t, db, settings);
  const boot = await a.send("/api/support/chat/session", { method: "POST", body: {} });
  assert.equal(boot.status, 200, boot.text);
  const auth = { cookie: cookie(boot), csrf: boot.json.csrfToken, method: "POST" };
  const answer = await a.send("/api/support/chat", { ...auth, body: { message: "Menu please, my name is FICTIONALPRIVATEPERSON" } });
  assert.equal(answer.status, 200, answer.text);
  assert.equal(db.state.chatCalls.length, 1); assert(!JSON.stringify(db.state.chatCalls).includes("FICTIONALPRIVATEPERSON"));
  assert.deepEqual(Object.keys(db.state.chatCalls[0]), ["message"]);
  assert.equal((await b.send("/api/support/chat", { ...auth, body: { message: "What food is available?" } })).status, 429);
  assert.equal(db.state.chatCalls.length, 1);
});

test("hosted notifications finish before checkout response; failure cannot change a committed order and replay never sends", async t => {
  const db = database(), a = await hostedServer(t, db, integration), b = await hostedServer(t, db, integration);
  const auth = await guest(a.send), body = await attempt(a.send, auth);
  let release, returned = false;
  db.state.waitWebhook = new Promise(resolve => { release = resolve; });
  const pending = a.send("/api/orders", { ...auth, method: "POST", body }).then(result => { returned = true; return result; });
  await until(() => db.state.webhookCalls.length === 1);
  await tick(); assert.equal(returned, false);
  release(); assert.equal((await pending).status, 200);
  assert.equal((await b.send("/api/orders", { ...auth, method: "POST", body })).status, 200);
  assert.equal(db.state.webhookCalls.length, 1);
  assert.equal(Object.keys(db.state.webhookCalls[0]).length, 7);
  const other = await guest(b.send), otherBody = await attempt(b.send, other);
  db.state.failWebhook = true;
  assert.equal((await b.send("/api/orders", { ...other, method: "POST", body: otherBody })).status, 200);
  assert.equal(db.state.orders.size, 2);
});

test("tampered encrypted sessions and security-store outages fail closed without exposing errors", async t => {
  const f = await hostedServer(t), auth = await guest(f.send);
  const row = [...f.state.sessions.values()][0]; row.data = row.data.slice(0, -3) + "xxx";
  const result = await f.send("/api/checkout-state", auth);
  assert.equal(result.status, 503); assert(!result.text.includes("PRIVATE"));
  f.state.failSecurity = true;
  assert.equal((await f.send("/api/admin/bootstrap", { method: "POST", body: {} })).status, 503);
  assert.equal((await f.send("/")).status, 200);
});

test("a stale invocation cannot read or resave a session after another instance takes over its expired lease", async t => {
  const db = database(), a = await hostedServer(t, db), b = await hostedServer(t, db);
  const auth = await guest(a.send);
  let release; db.state.waitSessionGet = new Promise(resolve => { release = resolve; });
  const stale = a.send("/api/checkout-state", auth);
  await until(() => db.state.sessionWaiting);
  db.state.now += 121000;
  assert.equal((await b.send("/api/checkout-state", auth)).status, 200);
  release(); assert.equal((await stale).status, 503);
  assert.equal((await b.send("/api/checkout-state", auth)).status, 200);
});

test("AI quota store errors and unsafe input never reach the workflow", async t => {
  const db = database(), f = await hostedServer(t, db, { ...integration, AI_DAILY_REQUEST_LIMIT: "1" });
  const boot = await f.send("/api/support/chat/session", { method: "POST", body: {} });
  const auth = { cookie: cookie(boot), csrf: boot.json.csrfToken, method: "POST" };
  assert.equal((await f.send("/api/support/chat", { ...auth, body: { message: "menu, password PRIVATE" } })).status, 400);
  db.state.failAIQuota = true;
  const failure = await f.send("/api/support/chat", { ...auth, body: { message: "What food is available?" } });
  assert.equal(failure.status, 503); assert(!failure.text.includes("PRIVATE"));
  assert.equal(db.state.chatCalls.length, 0);
});

test("invalid deployment settings produce generic errors without disclosing credentials", async t => {
  const f = await hostedServer(t, database(), { APP_ORIGIN: "https://PRIVATE:PRIVATE@demo.example.com" });
  const result = await f.send("/?private=PRIVATE");
  assert.equal(result.status, 503); assert(!result.text.includes("PRIVATE")); assert.equal(result.headers["set-cookie"], undefined);
});

test("Vercel retains catch-all routing with no filesystem bypass, and includes the existing frontend", async () => {
  const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  assert.deepEqual(config.routes, [{ src: "/.*", dest: "/api/index.js" }]);
  assert.equal(config.builds[0].src, "api/index.js"); assert.equal(config.builds[0].config.maxDuration, 60);
  assert(config.builds[0].config.includeFiles.includes("assets/images/**"));
  const entry = await readFile(new URL("../api/index.js", import.meta.url), "utf8");
  assert.match(entry, /export default createHostedHandler\(process.env\)/); assert(!entry.includes(".listen("));
  const ignored = await readFile(new URL("../.vercelignore", import.meta.url), "utf8");
  for (const name of [".env", ".git/", "tests/", "supabase/"]) assert(ignored.split(/\r?\n/).includes(name));
});

test("application and shared-state RPCs remain backend-only with fixed search paths and fenced mutations", async () => {
  for (const name of ["03_checkout.sql", "05_confirmation_recovery.sql", "06_admin_auth.sql", "07_admin_dashboard.sql", "09_admin_meals.sql",
    "11_admin_orders.sql", "13_support_demo_status.sql", "14_support_reviews.sql", "15_hosted_runtime.sql"]) {
    const sql = await readFile(new URL(`../supabase/${name}`, import.meta.url), "utf8");
    const grants = sql.match(/GRANT EXECUTE\b[^;]+;/gi) || []; assert(grants.length > 0, name);
    for (const grant of grants) assert(grant.split(/\bTO\b/i).at(-1).replace(";", "").split(",").every(role => ["service_role", "quickbite_backend"].includes(role.trim())), name);
    assert.match(sql, /SET search_path\s*=\s*pg_catalog/i, name); assert.match(sql, /REVOKE ALL ON FUNCTION/i, name);
  }
  const runtime = await readFile(new URL("../supabase/15_hosted_runtime.sql", import.meta.url), "utf8");
  assert.match(runtime, /expires_at>clock_timestamp\(\) FOR SHARE/);
  assert.match(runtime, /PERFORM quickbite_private\.assert_runtime_lease\(p_lock_key,p_owner\)/);
  assert(!/EXECUTE format|EXECUTE p_name/i.test(runtime));
});
