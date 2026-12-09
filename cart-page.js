const cartItems = document.getElementById("cart-items");
const cartStatus = document.getElementById("cart-status");
const storageNotice = document.getElementById("cart-storage-notice");
const retryCart = document.getElementById("retry-cart");
let cartMeals = [];
let cartLoading = false;
let catalogueLoaded = false;
const invalidEdits = new Set();

function updateCartSummary(entries, storageWarning = "") {
  const summary = QuickBiteCart.calculateCartTotals(entries, cartMeals);
  const blocked = !catalogueLoaded || storageWarning !== "" || invalidEdits.size > 0 || summary.hasInvalidItems;
  document.getElementById("proceed-checkout").hidden = blocked || !summary.canCheckout;
  document.getElementById("cart-subtotal").textContent = blocked ? "Not available" : `${summary.subtotal_fcfa} FCFA`;
  document.getElementById("cart-total").textContent = blocked ? "Not available" : `${summary.total_fcfa} FCFA`;
  document.getElementById("cart-readiness").textContent = blocked
    ? "Totals and checkout eligibility are blocked. Resolve invalid quantities, missing or unavailable meals, or storage/loading problems."
    : entries.length === 0 ? "Your cart is empty. Add a meal before continuing."
    : "Amounts use current menu prices with a fixed 0 FCFA delivery fee. Proceed to save a simulated database order; no real payment or delivery will occur.";
  return summary;
}

function renderCart() {
  const entries = QuickBiteCart.getEntries();
  storageNotice.textContent = QuickBiteCart.getNotice();
  const summary = updateCartSummary(entries, storageNotice.textContent);
  const fragment = document.createDocumentFragment();
  entries.forEach((entry, index) => {
    const meal = cartMeals.find(item => item.id === entry.meal_id);
    const card = document.createElement("article");
    card.className = "content-card cart-item";
    const details = document.createElement("div");
    const heading = document.createElement("h2");
    heading.textContent = meal ? meal.name : `Missing meal (${entry.meal_id})`;
    details.append(heading);
    const line = summary.lines[index];
    const unitPrice = document.createElement("p");
    unitPrice.textContent = line.unit_price_fcfa === null ? "Unit price: Not available" : `Unit price: ${line.unit_price_fcfa} FCFA`;
    const lineTotal = document.createElement("p");
    function updateLineTotal() {
      const current = QuickBiteCart.getEntries();
      const warning = QuickBiteCart.getNotice();
      const latest = updateCartSummary(current, warning);
      storageNotice.textContent = warning;
      const updated = latest.lines.find(item => item.meal_id === entry.meal_id);
      lineTotal.textContent = invalidEdits.has(entry.meal_id) || !updated || updated.line_total_fcfa === null
        ? "Line total: Not available" : `Line total: ${updated.line_total_fcfa} FCFA`;
    }
    lineTotal.textContent = line.line_total_fcfa === null ? "Line total: Not available" : `Line total: ${line.line_total_fcfa} FCFA`;
    details.append(unitPrice, lineTotal);

    if (meal) {
      const image = document.createElement("img");
      image.src = meal.image_reference;
      image.alt = meal.name;
      image.className = "cart-item__image";
      image.width = 240;
      image.height = 180;
      card.append(image);
    }

    if (!meal || !meal.is_available) {
      const warning = document.createElement("p");
      warning.textContent = meal ? "This meal is currently unavailable. Please remove it or keep browsing." : "This meal is no longer in the menu. You can remove it from your cart.";
      details.append(warning);
    }

    const label = document.createElement("label");
    const input = document.createElement("input");
    const error = document.createElement("p");
    input.id = `cart-quantity-${index}`;
    input.type = "number";
    input.min = "1";
    input.max = "99";
    input.step = "1";
    input.value = entry.quantity;
    input.disabled = !meal || !meal.is_available;
    label.htmlFor = input.id;
    label.textContent = `Quantity for ${meal ? meal.name : entry.meal_id} (1–99)`;
    error.id = `cart-error-${index}`;
    error.className = "cart-item__error";
    input.setAttribute("aria-describedby", error.id);
    input.addEventListener("input", function () {
      const quantity = input.value.trim() === "" ? NaN : Number(input.value);
      const invalid = !Number.isInteger(quantity) || quantity < 1 || quantity > 99;
      // An unsaved edit must not be mistaken for the quantity used in totals.
      invalidEdits.add(entry.meal_id);
      input.setAttribute("aria-invalid", String(invalid));
      error.textContent = invalid ? "Enter a whole-number quantity from 1 to 99." : "Finish editing to save this quantity and recalculate totals.";
      updateLineTotal();
    });
    input.addEventListener("change", function () {
      const result = QuickBiteCart.updateQuantity(entry.meal_id, input.value, cartMeals);
      input.setAttribute("aria-invalid", String(!result.ok));
      error.textContent = result.ok ? "" : result.message;
      cartStatus.textContent = result.message;
      if (result.ok) invalidEdits.delete(entry.meal_id);
      else invalidEdits.add(entry.meal_id);
      updateLineTotal();
      // Leave invalid input editable; persisted quantity stays unchanged.
    });

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button cart-remove";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${meal ? meal.name : entry.meal_id}`);
    remove.addEventListener("click", function () {
      const result = QuickBiteCart.remove(entry.meal_id);
      if (result.ok) {
        invalidEdits.clear();
        renderCart();
        const next = cartItems.querySelector("button");
        if (next) next.focus();
        else document.getElementById("cart-heading").focus();
      }
      cartStatus.textContent = result.message;
    });
    details.append(label, input, error, remove);
    card.append(details);
    fragment.append(card);
  });
  cartItems.replaceChildren(fragment);
  if (entries.length === 0) {
    const empty = document.createElement("p");
    empty.textContent = storageNotice.textContent ? "No cart items could be restored. Keep browsing to try adding meals." : "Your cart is empty. Choose Keep browsing to find a meal.";
    cartItems.append(empty);
  }
}

async function loadCartMeals() {
  if (cartLoading) return;
  cartLoading = true;
  catalogueLoaded = false;
  document.getElementById("proceed-checkout").hidden = true;
  document.getElementById("cart-subtotal").textContent = "Not available";
  document.getElementById("cart-total").textContent = "Not available";
  document.getElementById("cart-readiness").textContent = "Current prices must load before totals or checkout eligibility can be verified.";
  retryCart.disabled = true;
  cartStatus.textContent = "Loading your cart and current meal information.";
  try {
    const dataset = await QuickBiteCatalogue.loadMeals();
    QuickBiteCart.validateCatalogue(dataset);
    cartMeals = dataset;
    catalogueLoaded = true;
    invalidEdits.clear();
    renderCart();
    cartStatus.textContent = "Cart loaded. Quantities are saved on this browser when changes succeed.";
    if (document.activeElement === retryCart) document.getElementById("cart-heading").focus();
    retryCart.hidden = true;
  } catch (error) {
    cartStatus.textContent = "Current meal information could not be loaded. Your saved cart has not been changed. Please retry.";
    retryCart.hidden = false;
  } finally {
    cartLoading = false;
    retryCart.disabled = false;
  }
}

retryCart.addEventListener("click", loadCartMeals);
window.addEventListener("storage", function (event) {
  if ((event.key === "quickbite_cart" || event.key === null) && catalogueLoaded && !cartLoading) {
    invalidEdits.clear();
    renderCart();
    cartStatus.textContent = "Cart updated from another browser tab.";
  }
});
window.addEventListener("pageshow", function () {
  if (catalogueLoaded && !cartLoading) {
    invalidEdits.clear();
    renderCart();
  }
});
loadCartMeals();
