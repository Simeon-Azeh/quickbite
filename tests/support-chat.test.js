import test from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { createApp } from "../server.js";
import { readConfig } from "../server-utils.js";
import { readChatConfig, sensitiveMessage } from "../support-chat.js";

const env = { SUPABASE_URL: "https://fictional.supabase.co", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  SUPABASE_SECRET_KEY: "sb_secret_test", SESSION_SECRET: "a".repeat(96), SUPPORT_CHAT_ENABLED: "true",
  N8N_SUPPORT_CHAT_URL: "http://localhost:5678/webhook/menu", N8N_SUPPORT_CHAT_SECRET: "b".repeat(64) };
test("chat config is opt-in, fixed-loopback and separately authenticated; sensitive patterns rejected", () => {
  assert.equal(readChatConfig({}).enabled, false);
  for (const change of [{ SUPPORT_CHAT_ENABLED: "yes" }, { N8N_SUPPORT_CHAT_URL: "https://example.com/chat" },
    { N8N_SUPPORT_CHAT_URL: "http://localhost:5678/webhook/chat?secret=x" }, { N8N_SUPPORT_CHAT_SECRET: env.SESSION_SECRET }]) assert.throws(() => readChatConfig({ ...env, ...change }));
  for (const text of ["me@example.test", "+237 600 123 456", "password abc", "card 4111 1111 1111 1111", "sk-private", "address 12 Street"]) assert(sensitiveMessage(text));
  assert(!sensitiveMessage("What meals cost 2500 FCFA?"));
});

async function fixture(t, enabled = true, chatTimeoutMs) {
  const calls = [], orders = new Map();
  const state = { output: { output: "See the menu for available meals." }, fail: false, save: true };
  const server = createApp(readConfig({ ...env, SUPPORT_CHAT_ENABLED: String(enabled) }), { fetchImpl: async (url, options) => {
    const body = JSON.parse(options.body); calls.push({ url, options, body });
    if (url === env.N8N_SUPPORT_CHAT_URL) {
      if (state.slow) await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 60);
        options.signal.addEventListener("abort", () => { clearTimeout(timer); reject(options.signal.reason); }, { once: true });
      });
      if (state.fail) throw new Error("PRIVATE UPSTREAM ERROR");
      if (state.response) return state.response;
      return new Response(JSON.stringify(state.output), { headers: { "Content-Type": "application/json" } });
    }
    let data;
    if (url.endsWith("quickbite_submit_order")) {
      data = { ok: true, replayed: true, order: { id: "11111111-1111-4111-8111-111111111111", reference: "QB-DEMO", status: "pending" } };
      orders.set(body.p_attempt_id, { hash: body.p_guest_session_hash, secret: body.p_confirmation_token_hash, order: data.order });
    } else if (url.endsWith("quickbite_recover_attempt")) {
      const row = orders.get(body.p_attempt_id);
      data = row?.hash === body.p_guest_session_hash && row.secret === body.p_confirmation_token_hash ? { ...row.order, delivery: "PRIVATE" } : null;
    } else if (url.endsWith("quickbite_request_support_review")) data = { saved: state.save };
    else throw new Error("Unexpected upstream");
    return { ok: true, json: async () => data };
  }, webhookLogger: () => {}, chatTimeoutMs }).listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  function client() {
    const cookies = new Map(); let csrf = "";
    async function send(path, body = {}, headers = {}) {
      const raw = JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const req = request({ hostname: "127.0.0.1", port: server.address().port, path, method: "POST",
          headers: { Host: "localhost:8000", Origin: "http://localhost:8000", "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(raw), Cookie: [...cookies.values()].join("; "), "X-CSRF-Token": csrf, ...headers } }, res => {
          for (const value of res.headers["set-cookie"] || []) { const pair = value.split(";")[0]; cookies.set(pair.split("=")[0], pair); }
          let text = ""; res.on("data", part => text += part); res.on("end", () => {
            const data = JSON.parse(text); if (data.csrfToken) csrf = data.csrfToken;
            resolve({ status: res.statusCode, data, headers: res.headers });
          });
        }); req.on("error", reject); req.end(raw);
      });
    }
    return { send };
  }
  return { client, calls, state, orders };
}
const chat = "/api/support/chat";
test("stale checkout cookie cannot block menu chat or gain fresh order authorization", async t => {
  const f = await fixture(t), c = f.client();
  const stale = "quickbite_guest=s%3Astale-checkout-session.invalid";
  assert.equal((await c.send("/api/session", {}, { Cookie: stale })).status, 401);
  const session = await c.send(`${chat}/session`, {}, { Cookie: stale });
  assert.equal(session.status, 200);
  const chatCookie = session.headers["set-cookie"][0].split(";")[0];
  assert(chatCookie.startsWith("quickbite_chat="));
  assert(!session.headers["set-cookie"].some(value => value.startsWith("quickbite_guest=")));
  const headers = { Cookie: `${stale}; ${chatCookie}` };
  assert.equal((await c.send(chat, { message: "What meals are available?" }, headers)).status, 200);
  assert.equal((await c.send(`${chat}/order-status`, {}, headers)).status, 401);
  assert.equal((await c.send("/api/session", {}, headers)).status, 401);
});
test("HTTP chat requires session, CSRF, same origin and bounded non-sensitive menu input", async t => {
  const f = await fixture(t), c = f.client();
  assert.equal((await c.send(chat, { message: "menu" })).status, 401);
  await c.send("/api/support/chat/session");
  assert.equal((await c.send(chat, { message: "menu" }, { "X-CSRF-Token": "wrong" })).status, 403);
  assert.equal((await c.send(chat, { message: "menu" }, { Origin: "http://evil.test" })).status, 403);
  for (const body of [{ message: "" }, { message: "x".repeat(501) }, { message: "menu", order_reference: "QB-OTHER" }, { message: "menu me@example.test" }]) assert.equal((await c.send(chat, body)).status, 400);
  assert.equal(f.calls.length, 0);
  assert.equal((await c.send(chat, { message: "cancel my order" })).data.source, "local");
  assert.equal(f.calls.length, 0);
  const response = await c.send(chat, { message: "What meals are available?" });
  assert.equal(response.status, 200); assert.equal(response.headers["cache-control"], "no-store");
  const call = f.calls[0];
  assert.deepEqual(call.body, { message: "What meals are available?" });
  assert.equal(call.options.headers["X-QuickBite-Chat-Secret"], env.N8N_SUPPORT_CHAT_SECRET);
  assert.equal(call.options.redirect, "error"); assert(call.options.signal);
  assert(!JSON.stringify(call).includes("quickbite_guest"));
});
test("invalid, excessive, sensitive and unavailable AI outputs fail closed", async t => {
  const f = await fixture(t), c = f.client(); await c.send("/api/support/chat/session");
  for (const output of [{ output: "" }, { output: "x".repeat(4001) }, { output: "hello", extra: "private" }, { output: "password secret" }, { output: "x".repeat(17000) }]) {
    f.state.output = output;
    assert.equal((await c.send(chat, { message: "menu" })).status, 503);
  }
  f.state.fail = true;
  const result = await c.send(chat, { message: "menu" });
  assert.equal(result.status, 503); assert(!JSON.stringify(result).includes("PRIVATE"));
});

test("chat reports safe distinct reasons for rejected webhook replies", async t => {
  const f = await fixture(t), c = f.client(); await c.send(`${chat}/session`);
  for (const [response, code] of [
    [new Response("PRIVATE", { status: 401 }), "CHAT_AUTH_FAILED"],
    [new Response("PRIVATE", { status: 500 }), "CHAT_UPSTREAM_FAILED"],
    [new Response("PRIVATE", { headers: { "Content-Type": "text/html" } }), "CHAT_INVALID_RESPONSE"],
    [new Response("PRIVATE", { headers: { "Content-Type": "application/json" } }), "CHAT_INVALID_RESPONSE"],
    [new Response(JSON.stringify({ output: "password secret" }), { headers: { "Content-Type": "application/json" } }), "CHAT_UNSAFE_RESPONSE"]
  ]) {
    f.state.response = response;
    const result = await c.send(chat, { message: "menu" });
    assert.equal(result.status, 503); assert.equal(result.data.code, code);
    assert(!JSON.stringify(result.data).includes("PRIVATE"));
  }
  f.state.response = null; f.state.fail = true;
  assert.equal((await c.send(chat, { message: "menu" })).data.code, "CHAT_CONNECTION_FAILED");
});

test("slow chat replies succeed within the limit; expired requests return CHAT_TIMEOUT", async t => {
  const slow = await fixture(t, true, 200), a = slow.client();
  await a.send(`${chat}/session`); slow.state.slow = true;
  assert.equal((await a.send(chat, { message: "menu" })).status, 200);
  const timed = await fixture(t, true, 10), b = timed.client();
  await b.send(`${chat}/session`); timed.state.slow = true;
  const result = await b.send(chat, { message: "menu" });
  assert.equal(result.status, 503); assert.equal(result.data.code, "CHAT_TIMEOUT");
});
test("disabled AI leaves deterministic actions available and support rate is bounded", async t => {
  const f = await fixture(t, false), c = f.client(); await c.send("/api/support/chat/session");
  assert.equal((await c.send(chat, { message: "menu" })).status, 503);
  assert.equal((await c.send(`${chat}/order-status`)).status, 401);
  for (let i = 0; i < 8; i++) await c.send(chat, { message: "menu" });
  assert.equal((await c.send(chat, { message: "menu" })).status, 429);
  assert.equal(f.calls.length, 0);
});
test("status and review reuse confirmation ownership, project minimal data and report only saved reviews", async t => {
  const f = await fixture(t), a = f.client(), b = f.client();
  await a.send("/api/session"); await b.send("/api/session");
  const attempt = await a.send("/api/checkout-attempts");
  await a.send("/api/orders", { attemptId: attempt.data.attemptId, payload: {
    items: [{ meal_id: "classic-burger", quantity: 1, expected_unit_price_fcfa: 2500 }],
    delivery: { name: "Demo Guest", phone: "000000000", address: "123 Fictional Street", instructions: "" }, outcome: "success" } });
  // Starting independent chat must preserve an existing guest's order access.
  await a.send(`${chat}/session`);
  await a.send("/api/session");
  const result = await a.send(`${chat}/order-status`);
  assert.deepEqual(result.data, { ok: true, order: { reference: "QB-DEMO", status: "pending" } });
  assert.equal((await b.send(`${chat}/order-status`)).status, 404);
  assert.equal((await b.send(`${chat}/order-status`, { reference: "QB-DEMO" })).status, 400);
  assert.equal((await a.send(`${chat}/reviews`, { category: "late_order", confirmed: false })).status, 400);
  assert.equal((await a.send(`${chat}/reviews`, { category: "free text", confirmed: true })).status, 400);
  assert.equal((await b.send(`${chat}/reviews`, { category: "late_order", confirmed: true })).status, 404);
  f.state.save = false;
  assert.equal((await a.send(`${chat}/reviews`, { category: "late_order", confirmed: true })).status, 503);
  f.state.save = true;
  assert.equal((await a.send(`${chat}/reviews`, { category: "late_order", confirmed: true })).data.saved, true);
  const review = f.calls.findLast(call => call.url.endsWith("quickbite_request_support_review"));
  assert.deepEqual(review.body, { p_order_reference: "QB-DEMO", p_category: "late_order" });
  f.orders.clear(); // simulate expired or revoked confirmation authorization
  assert.equal((await a.send(`${chat}/order-status`)).status, 404);
  assert(!f.calls.some(call => call.url === env.N8N_SUPPORT_CHAT_URL));
});

test("compact chat renders safe replies and verifies order/review actions without forwarding them to AI", async () => {
  class Element {
    constructor() { this.events = {}; this.children = []; this.attrs = {}; this.hidden = false; this.value = ""; this.textContent = ""; }
    addEventListener(type, fn) { this.events[type] = fn; }
    setAttribute(key, value) { this.attrs[key] = value; }
    append(...children) { this.children.push(...children); }
    focus() { focused = this; }
  }
  let focused;
  const selectors = new Map();
  const find = selector => { if (!selectors.has(selector)) selectors.set(selector, new Element()); return selectors.get(selector); };
  const sendButton = new Element();
  const created = [], calls = [];
  let fail = false, reviewSaved = true;
  let replyText = '<img src=x onerror="alert(1)">';
  const context = vm.createContext({ document: {
    body: new Element(), createElement: tag => {
      const el = new Element(); el.tagName = tag; created.push(el);
      el.querySelector = find;
      el.querySelectorAll = () => [sendButton];
      return el;
    }
  }, AbortSignal, fetch: async (path, options) => {
    calls.push({ path, body: JSON.parse(options.body) });
    return { ok: !fail, json: async () => fail ? { error: "Unavailable" } : path.endsWith("/session") ? { csrfToken: "fictional" }
      : path.endsWith("/reviews") ? { saved: reviewSaved, message: "Saved for review." }
      : path.endsWith("/order-status") ? { order: { reference: "QB-DEMO", status: "preparing" } }
      : { source: "ai", message: replyText } };
  } });
  vm.runInContext(await readFile(new URL("../support-chat-page.js", import.meta.url), "utf8"), context);
  const [launcher, panel] = created;
  assert(panel.hidden);
  launcher.events.click(); assert(!panel.hidden); assert.equal(focused, find("#support-input"));
  find("#support-input").value = "What meals are available?";
  const pending = find("#support-form").events.submit({ preventDefault() {} });
  assert.equal(find("#support-progress").hidden, false);
  await pending;
  assert.equal(find(".support-messages").children[1].className, "support-bubble support-sent");
  const reply = find(".support-messages").children[2];
  assert.equal(reply.className, "support-bubble support-received");
  assert.equal(reply.children[1].textContent, '<img src=x onerror="alert(1)">');
  assert.equal(reply.children[1].children.length, 0);
  assert(find("#support-progress").hidden);
  assert.deepEqual(calls.map(call => call.path), ["/api/support/chat/session", "/api/support/chat"]);
  assert(panel.innerHTML.includes('id="support-review-form" hidden'));
  assert(!panel.innerHTML.includes("data-question"));
  assert(panel.innerHTML.includes("About this assistant"));
  await find("#support-order").events.click();
  assert.equal(calls.at(-1).path, "/api/support/chat/order-status");
  assert.equal(find(".support-messages").children.at(-1).children[1].textContent, "QB-DEMO: preparing");
  const beforeReview = calls.length;
  find("#support-review").events.click();
  assert.equal(calls.length, beforeReview);
  assert.equal(find("#support-review-form").hidden, false);
  assert.equal(focused, find("#support-category"));
  find("#support-review-cancel").events.click();
  assert(find("#support-review-form").hidden);
  assert.equal(calls.length, beforeReview);
  find("#support-review").events.click();
  find("#support-category").value = "late_order";
  reviewSaved = false;
  const beforeFailedSave = find(".support-messages").children.length;
  await find("#support-review-form").events.submit({ preventDefault() {} });
  assert.equal(find("#support-review-form").hidden, false);
  assert.equal(find(".support-messages").children.length, beforeFailedSave + 1); // customer request only
  assert.equal(find("#support-error").textContent, "Saving could not be confirmed. Please retry later.");
  reviewSaved = true;
  await find("#support-review-form").events.submit({ preventDefault() {} });
  assert.deepEqual(calls.at(-1), { path: "/api/support/chat/reviews", body: { category: "late_order", confirmed: true } });
  assert(find("#support-review-form").hidden);
  assert.equal(find(".support-messages").children.at(-1).children[1].textContent, "Saved for review.");
  assert.equal(focused, find("#support-review"));
  assert.equal(calls.filter(call => call.path === "/api/support/chat").length, 1);
  replyText = 'Try **Chicken Shawarma** — 2000 FCFA.\n**<img src=x onerror="alert(1)">**';
  find("#support-input").value = "Recommend a meal";
  await find("#support-form").events.submit({ preventDefault() {} });
  const formatted = find(".support-messages").children.at(-1).children[1];
  assert.deepEqual(formatted.children.map(node => [node.tagName, node.textContent]), [
    ["span", "Try "], ["strong", "Chicken Shawarma"], ["span", " — 2000 FCFA.\n"],
    ["strong", '<img src=x onerror="alert(1)">']
  ]);
  assert(formatted.children.every(node => node.children.length === 0));
  fail = true;
  find("#support-input").value = "menu";
  await find("#support-form").events.submit({ preventDefault() {} });
  assert.equal(find("#support-error").textContent, "Unavailable");
  assert.equal(sendButton.disabled, false);
  panel.events.keydown({ key: "Escape", preventDefault() {} });
  assert(panel.hidden); assert.equal(focused, launcher); assert.equal(launcher.attrs["aria-expanded"], "false");
});
