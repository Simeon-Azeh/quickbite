import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const meals = JSON.parse(await readFile(new URL("../data/meals.json", import.meta.url), "utf8"));
const tick = () => new Promise(resolve => setImmediate(resolve));

class Element {
  constructor(tag) {
    this.tag = tag; this.children = []; this.events = {}; this.value = "";
    this.hidden = false; this.textContent = "";
  }
  append(...items) {
    for (const item of items) this.children.push(...(item.tag === "fragment" ? item.children : [item]));
  }
  replaceChildren(...items) { this.children = []; this.append(...items); }
  addEventListener(type, handler) { this.events[type] = handler; }
  setAttribute() {}
  focus() {}
}

// Run the actual shared loader and cart validator, with no network or storage writes.
async function browser(dataset, script, search = "") {
  const elements = {}, calls = [], writes = [];
  const savedCart = JSON.stringify([{ meal_id: "classic-burger", quantity: 2 }]);
  const context = vm.createContext({
    document: {
      activeElement: null, getElementById: id => elements[id] ||= new Element(id),
      querySelectorAll: () => [], createElement: tag => new Element(tag),
      createDocumentFragment: () => new Element("fragment")
    },
    localStorage: {
      getItem: () => savedCart,
      setItem: (...args) => { writes.push(args); assert.fail("Loading meals must not change the cart"); },
      removeItem: (...args) => { writes.push(args); assert.fail("Loading meals must not clear the cart"); }
    },
    fetch: async (url, options = {}) => {
      calls.push({ url, options });
      assert.equal(url, "/api/meals", "Catalogue loading must not submit an order or use a fixture fallback");
      return { ok: true, json: async () => dataset };
    },
    URLSearchParams, AbortSignal, console: { error() {} }
  });
  context.window = context;
  context.addEventListener = () => {};
  context.location = { search, replace: () => assert.fail("Unexpected redirect") };
  // Existing tests cover persistent checkout. This isolates catalogue loading from session bootstrap.
  if (script === "checkout.js") context.document.getElementById("checkout-mode").value = "mock";
  for (const file of ["cart.js", "catalogue.js", ...(script === "checkout.js" ? ["order-api.js", "mock-order.js"] : []), ...(script ? [script] : [])]) {
    vm.runInContext(await readFile(new URL(`../${file}`, import.meta.url), "utf8"), context);
  }
  await tick();
  return { context, elements, calls, writes, useMeals() { dataset = meals; } };
}

test("shared catalogue loader returns valid records unchanged", async () => {
  const page = await browser(meals);
  assert.equal(await page.context.QuickBiteCatalogue.loadMeals(), meals);
  assert.equal(page.calls.length, 1);
  assert.equal(page.calls[0].options.cache, "no-store");
});

test("shared catalogue loader rejects malformed records using the real cart validator", async () => {
  for (const dataset of [null, {}, [{ ...meals[0], price_fcfa: "2500" }],
    [{ ...meals[0], image_reference: "https://example.invalid/meal.jpg" }], [meals[0], meals[0]]]) {
    const page = await browser(dataset);
    await assert.rejects(page.context.QuickBiteCatalogue.loadMeals());
    assert.equal(page.calls.length, 1);
  }
});

for (const [script, retryId, statusId, blockedId] of [
  ["menu.js", "retry-menu", "menu-status", "menu-filters"],
  ["cart-page.js", "retry-cart", "cart-status", "proceed-checkout"],
  ["checkout.js", "retry-checkout", "checkout-status", "delivery-fields"]
]) {
  test(`${script} blocks malformed catalogue data and recovers on explicit retry without cart writes`, async () => {
    const page = await browser([{ ...meals[0], price_fcfa: -1 }], script);
    const { elements } = page;
    assert.equal(page.calls.length, 1);
    assert.equal(elements[retryId].hidden, false);
    assert.match(elements[statusId].textContent, /could not be loaded|could not load/i);
    assert.equal(script === "cart-page.js" ? elements[blockedId].hidden : elements[blockedId].disabled, true);
    if (script === "menu.js") assert.equal(elements["meal-list"].children.length, 0);
    page.useMeals();
    await elements[retryId].events.click();
    await tick();
    assert.equal(page.calls.length, 2);
    assert.equal(elements[retryId].hidden, true);
    assert.equal(script === "cart-page.js" ? elements[blockedId].hidden : elements[blockedId].disabled, false);
    if (script === "menu.js") assert.equal(elements["meal-list"].children.length, 4);
    else assert.equal(elements[script === "cart-page.js" ? "cart-total" : "checkout-total"].textContent, "5000 FCFA");
    assert.equal(page.writes.length, 0);
  });
}


test("homepage search filters the menu and clear filters restores available meals", async () => {
  const page = await browser(meals, "menu.js", "?q=Classic+Burger");
  assert.equal(page.elements["meal-search"].value, "Classic Burger");
  assert.match(page.elements["menu-status"].textContent, /^1 of /);
  page.elements["clear-filters"].events.click();
  assert.equal(page.elements["meal-search"].value, "");
  assert.equal(page.elements["meal-list"].children.length, meals.filter(meal => meal.is_available).length);
});
