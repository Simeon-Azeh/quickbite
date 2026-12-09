import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const meal = (available = true) => ({ id: "classic-burger", name: "Classic Burger", description: "Fictional burger description.",
  category: "Burgers", image_reference: "assets/images/classic-burger.jpg", price_fcfa: 2500, is_available: available, updated_at: "2026-12-07T10:00:00Z" });
async function page() {
  class Element {
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.textContent = ""; this.value = ""; this.checked = false; this.hidden = false; }
    append(...items) { for (const item of items) this.children.push(...(item.tag === "fragment" ? item.children : [item])); }
    replaceChildren(...items) { this.children = []; this.append(...items); }
    addEventListener(type, fn) { this.events[type] = fn; }
    setAttribute() {}
    focus() { this.focused = true; }
    reset() {}
    querySelectorAll(tag) { return this.children.flatMap(child => [ ...(child.tag === tag ? [child] : []), ...child.querySelectorAll(tag)]); }
  }
  const elements = {}, events = {}, calls = [];
  const state = { meals: [meal(), { ...meal(false), id: "other-meal", name: "Other Meal" }], fail: false };
  const document = { getElementById: id => elements[id] ||= new Element(id), createElement: tag => new Element(tag), createDocumentFragment: () => new Element("fragment") };
  const window = { addEventListener: (key, fn) => { events[key] = fn; } };
  async function request(path, body, method) {
    calls.push({ path, body: body && JSON.parse(JSON.stringify(body)), method });
    if (state.fail) throw new Error("The meal change could not be confirmed.");
    if (!body) return { meals: state.meals.map(item => ({ ...item })) };
    if (method === "DELETE") {
      const id = path.split("/")[1]; state.meals = state.meals.filter(item => item.id !== id); return { ok: true, deleted_id: id };
    }
    const saved = { ...(method === "PATCH" ? body.meal : body), id: method === "PATCH" ? path.split("/")[1] : "meal-generated-unique-id", updated_at: "2026-12-07T11:00:00Z" };
    state.meals = [...state.meals.filter(item => item.id !== saved.id), saved];
    return { ok: true, meal: saved };
  }
  vm.runInNewContext(await readFile(new URL("../admin-meals-page.js", import.meta.url), "utf8"), { document, window });
  const settle = () => new Promise(resolve => setImmediate(resolve));
  events["quickbite:admin-ready"]({ detail: { request } }); await settle();
  const click = id => elements[id].events.click();
  const buttons = () => elements["meal-admin-list"].querySelectorAll("button");
  const submit = () => elements["meal-editor"].events.submit({ preventDefault() {} });
  return { elements, state, calls, click, buttons, submit, settle, end: () => events["quickbite:admin-ended"]() };
}

test("meal editor shows available/unavailable records and edits without replacing identifiers", async () => {
  const p = await page();
  assert.equal(p.elements["meal-admin-list"].children.length, 2);
  assert.match(p.elements["meal-admin-list"].children[1].children[2].textContent, /Unavailable \(record retained\)/);
  p.buttons()[0].events.click();
  assert.equal(p.elements["meal-name"].value, "Classic Burger");
  p.elements["meal-name"].value = "Edited Burger";
  p.submit(); await p.settle();
  const update = p.calls.at(-1);
  assert.equal(update.method, "PATCH"); assert.equal(update.path, "meals/classic-burger");
  assert.equal(update.body.meal.name, "Edited Burger"); assert(!Object.hasOwn(update.body.meal, "id"));
  assert.equal(update.body.expected_updated_at, meal().updated_at);
});

test("meal form rejects invalid prices and creates a meal only after valid fields", async () => {
  const p = await page(); p.click("meal-add");
  p.elements["meal-name"].value = "New fictional meal";
  p.elements["meal-description"].value = "Description";
  p.elements["meal-category"].value = "Wraps";
  const before = p.calls.length;
  for (const price of ["", "0", "-1", "1.5", "words", "1000001"]) {
    p.elements["meal-price"].value = price; p.submit();
    assert.equal(p.calls.length, before);
    assert.equal(p.elements["meal-price"].focused, true);
  }
  p.elements["meal-price"].value = "2000"; p.submit(); await p.settle();
  const created = p.calls.at(-1);
  assert.equal(created.method, "POST"); assert.equal(created.path, "meals");
  assert.equal(created.body.price_fcfa, 2000); assert(!Object.hasOwn(created.body, "id"));
  assert.equal(p.elements["meal-editor"].hidden, true);
});

test("availability changes use the same meal and deletion requires confirmation; cancel does nothing", async () => {
  const p = await page();
  p.buttons()[1].events.click(); await p.settle();
  assert.equal(p.calls.at(-1).body.meal.is_available, false);
  assert.equal(p.calls.at(-1).path, "meals/classic-burger");
  const before = p.calls.length;
  p.buttons()[2].events.click();
  assert.equal(p.elements["meal-delete-confirmation"].hidden, false);
  p.click("meal-delete-cancel"); assert.equal(p.calls.length, before);
  p.buttons()[2].events.click(); p.click("meal-delete-confirm"); await p.settle();
  assert.equal(p.calls.at(-1).method, "DELETE"); assert.equal(p.calls.at(-1).body.confirm, true);
  assert.match(p.elements["meal-admin-status"].textContent, /snapshots were preserved/);
});

test("failed saves retain the draft and require refresh; sign-out clears meal data", async () => {
  const p = await page(); p.buttons()[0].events.click();
  p.elements["meal-name"].value = "Keep this draft"; p.elements["meal-price"].value = "2500";
  p.state.fail = true; p.submit(); await p.settle();
  assert.equal(p.elements["meal-name"].value, "Keep this draft");
  assert.equal(p.elements["meal-editor"].hidden, false);
  assert.equal(p.elements["meal-save"].disabled, true);
  p.state.fail = false; p.click("meal-refresh"); await p.settle();
  assert.equal(p.elements["meal-save"].disabled, false);
  p.end();
  assert.equal(p.elements["meal-admin-list"].children.length, 0);
  assert.equal(p.elements["meal-editor"].hidden, true);
  assert.equal(p.elements["meal-add"].disabled, true);
});
