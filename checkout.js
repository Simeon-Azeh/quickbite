const deliveryForm = document.getElementById("delivery-form");
const deliveryFields = document.getElementById("delivery-fields");
const checkoutStatus = document.getElementById("checkout-status");
const checkoutItems = document.getElementById("checkout-items");
const retryCheckout = document.getElementById("retry-checkout");
const errorSummary = document.getElementById("error-summary");
const errorList = document.getElementById("error-list");
const fieldIds = ["recipient-name", "recipient-phone", "delivery-address", "delivery-instructions"];
let checkoutMeals = null;
let checkoutLoading = false;
let submitting = false;
let confirmedOrder = null;
let reviewedSignature = "";
const mockSession = QuickBiteMockOrder.createSession();
const persistentSession = QuickBiteOrders.createSession();
const modeSelect = document.getElementById("checkout-mode");
const recoveryPanel = document.getElementById("order-recovery");
const recoverButton = document.getElementById("recover-confirmation");
const retryOrderButton = document.getElementById("retry-order");
let sessionReady = false;
let lastSubmittedEntries = null;
const usesDatabase = () => modeSelect.value !== "mock";

function updateRecoveryControls() {
  const state = persistentSession.getState();
  recoveryPanel.hidden = !usesDatabase() || confirmedOrder !== null || (!state.canRecover && !state.uncertain);
  recoverButton.hidden = !state.canRecover;
  retryOrderButton.hidden = !state.canRetry;
  recoverButton.disabled = submitting;
  retryOrderButton.disabled = submitting;
  modeSelect.disabled = submitting || confirmedOrder !== null || state.uncertain;
  document.getElementById("recovery-status").textContent = state.uncertain
    ? "An earlier outcome needs confirmation. Do not create a replacement order. Recover the result, or retry the exact original submission if it is still in memory."
    : "You can retrieve your previous saved confirmation without submitting another order.";
}

function summarySignature(summary) {
  return JSON.stringify(summary.lines.map(line => [line.meal_id, line.quantity, line.unit_price_fcfa]).sort());
}

// Pure validation: nothing here saves, transmits, or changes the entered values.
function validateDeliveryDetails(details) {
  const errors = {};
  const name = details.name.trim();
  const phone = details.phone.trim();
  const address = details.address.trim();
  if (name.length < 2 || name.length > 80) {
    errors["recipient-name"] = "Enter a recipient name with 2–80 characters after trimming spaces.";
  }
  const digits = phone.replace(/\D/g, "");
  if (phone.length > 64 || !/^\+?[0-9\s().-]+$/.test(phone) || digits.length < 7 || digits.length > 15) {
    errors["recipient-phone"] = "Enter 7–15 digits, with an optional leading + and permitted separators. Letters are not allowed.";
  }
  if (address.length < 10 || address.length > 250) {
    errors["delivery-address"] = "Enter a delivery address with 10–250 characters after trimming spaces.";
  }
  if (details.instructions.length > 300) {
    errors["delivery-instructions"] = "Keep delivery instructions to 300 characters or fewer.";
  }
  return errors;
}

function showDeliveryErrors(errors) {
  errorList.replaceChildren();
  for (const id of fieldIds) {
    const field = document.getElementById(id);
    const message = errors[id] || "";
    field.setAttribute("aria-invalid", String(Boolean(message)));
    document.getElementById(`${id}-error`).textContent = message;
    if (message) {
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.href = `#${id}`;
      link.textContent = message;
      link.addEventListener("click", function (event) {
        event.preventDefault();
        field.focus();
      });
      item.append(link);
      errorList.append(item);
    }
  }
  const firstInvalid = fieldIds.find(id => errors[id]);
  errorSummary.hidden = !firstInvalid;
  if (firstInvalid) document.getElementById(firstInvalid).focus();
}

function refreshCheckoutSummary() {
  if (confirmedOrder || submitting) return false;
  deliveryFields.disabled = true;
  updateRecoveryControls();
  if (usesDatabase() && (!sessionReady || persistentSession.getState().uncertain)) return false;
  const entries = QuickBiteCart.getEntries();
  const storageWarning = QuickBiteCart.getNotice();
  if (entries.length === 0 && !storageWarning) {
    if (usesDatabase() && persistentSession.getState().canRecover) {
      checkoutStatus.textContent = "Your cart is empty. You may recover your previous confirmation; no new order can be submitted.";
      document.getElementById("checkout-subtotal").textContent = "Not available";
      document.getElementById("checkout-total").textContent = "Not available";
      return false;
    }
    // This constant fragment conveys only an empty-cart notice, never form data.
    window.location.replace("cart.html#empty-checkout");
    return false;
  }
  if (!checkoutMeals || storageWarning) {
    document.getElementById("checkout-subtotal").textContent = "Not available";
    document.getElementById("checkout-total").textContent = "Not available";
    checkoutStatus.textContent = storageWarning || "Current meal information must load before a demo order can be simulated.";
    return false;
  }
  const summary = QuickBiteCart.calculateCartTotals(entries, checkoutMeals);
  const fragment = document.createDocumentFragment();
  for (const line of summary.lines) {
    const item = document.createElement("li");
    const name = line.meal ? line.meal.name : `Missing meal (${line.meal_id})`;
    item.textContent = line.reason ? `${name}: ${line.reason} Use Edit cart to resolve this item.`
      : `${name} × ${line.quantity} — ${line.unit_price_fcfa} FCFA each; line total ${line.line_total_fcfa} FCFA`;
    fragment.append(item);
  }
  checkoutItems.replaceChildren(fragment);
  document.getElementById("checkout-subtotal").textContent = summary.canCheckout ? `${summary.subtotal_fcfa} FCFA` : "Not available";
  document.getElementById("checkout-total").textContent = summary.canCheckout ? `${summary.total_fcfa} FCFA` : "Not available";
  deliveryFields.disabled = !summary.canCheckout;
  reviewedSignature = summary.canCheckout ? summarySignature(summary) : "";
  checkoutStatus.textContent = summary.canCheckout
    ? usesDatabase() ? "Review your cart and fictional details. Success saves the simulated order to the database. No real payment or delivery occurs."
      : "Learning mode: this explicit mock creates only an in-memory result; nothing is submitted or saved to the database."
    : "Checkout is blocked. Use Edit cart to resolve missing, unavailable, or invalid items.";
  return summary.canCheckout;
}

async function loadCheckoutMeals() {
  if (checkoutLoading || submitting || confirmedOrder) return;
  checkoutLoading = true;
  checkoutMeals = null;
  deliveryFields.disabled = true;
  retryCheckout.disabled = true;
  retryCheckout.textContent = "Retry loading meals";
  checkoutStatus.textContent = "Loading current meal information.";
  try {
    const dataset = await QuickBiteCatalogue.loadMeals();
    QuickBiteCart.validateCatalogue(dataset);
    checkoutMeals = dataset;
    refreshCheckoutSummary();
    if (document.activeElement === retryCheckout && !deliveryFields.disabled) {
      document.getElementById("recipient-name").focus();
    }
    retryCheckout.hidden = true;
  } catch (error) {
    checkoutStatus.textContent = "Current meal information could not be loaded. Demo submission is blocked. Retry or use Edit cart.";
    retryCheckout.hidden = false;
  } finally {
    checkoutLoading = false;
    retryCheckout.disabled = false;
  }
}

function readDeliveryDetails() {
  return {
    name: document.getElementById("recipient-name").value,
    phone: document.getElementById("recipient-phone").value,
    address: document.getElementById("delivery-address").value,
    instructions: document.getElementById("delivery-instructions").value
  };
}

function renderConfirmation(order, persistent = true) {
  const details = document.getElementById("confirmation-details");
  function addText(text) {
    const paragraph = document.createElement("p");
    paragraph.textContent = text;
    details.append(paragraph);
  }
  details.replaceChildren();
  addText(`Demonstration reference: ${order.reference}`);
  const statusLabels = { pending: "Pending", preparing: "Preparing", out_for_delivery: "Out for delivery", delivered: "Delivered", cancelled: "Cancelled" };
  addText(`Status: ${statusLabels[order.status] || order.status}`);
  addText(`Payment: ${order.payment}`);
  const list = document.createElement("ul");
  for (const item of order.items) {
    const line = document.createElement("li");
    line.textContent = `${item.name} × ${item.quantity} — unit price ${item.unit_price_fcfa} FCFA; line total ${item.line_total_fcfa} FCFA`;
    list.append(line);
  }
  details.append(list);
  addText(`Subtotal: ${order.subtotal_fcfa} FCFA`);
  addText(`Delivery fee: ${order.delivery_fee_fcfa} FCFA`);
  addText(`Final total: ${order.total_fcfa} FCFA`);
  addText(`Fictional recipient: ${order.delivery.name}`);
  addText(`Fictional phone: ${order.delivery.phone}`);
  addText(`Fictional delivery address: ${order.delivery.address}`);
  addText(`Instructions: ${order.delivery.instructions || "None provided"}`);
  document.getElementById("checkout-review").hidden = true;
  document.getElementById("demo-confirmation").hidden = false;
  document.getElementById("confirmation-heading").textContent = persistent ? "Your simulated order is saved" : "Learning mode: mock order confirmed";
  document.getElementById("confirmation-notice").textContent = persistent
    ? "This simulated order and fictional delivery details are stored in the database. Confirmation requires this authorized guest session and expires within its 24-hour window. Refresh never places another order."
    : "Explicit learning mode: this mock order is in memory only, is not durably stored, and is lost on refresh. No delivery details were submitted to the backend.";
  document.getElementById("confirmation-heading").focus();
}

async function finishConfirmation(order, { persistent = true, recovered = false, entries = null } = {}) {
  confirmedOrder = order;
  deliveryFields.disabled = true;
  modeSelect.disabled = true;
  retryCheckout.hidden = true;
  renderConfirmation(order, persistent);
  recoveryPanel.hidden = true;
  if (entries) {
    document.getElementById("cart-clear-status").textContent = QuickBiteCart.clear(entries).message;
  } else {
    // A recovered old order might coexist with a newly assembled cart. Do not
    // erase that basket automatically, even if it happens to contain the same IDs.
    document.getElementById("cart-clear-status").textContent = "Confirmation recovered. Your current cart was left unchanged. Review it before choosing whether to clear matching items.";
    document.getElementById("clear-recovered-cart").hidden = false;
  }
  checkoutStatus.textContent = persistent
    ? recovered ? "Protected confirmation recovered. No new order was submitted." : "The database confirmed the saved simulated order. No real payment was taken."
    : "Learning-mode mock completed locally. No database order was created.";
  if (persistent && !await persistentSession.acknowledge()) {
    checkoutStatus.textContent += " Receipt acknowledgment could not be saved; use confirmation recovery if you refresh.";
  }
}

function applyDatabaseQuote(result) {
  // Use the database's changed-price quote for renewed review, never auto-resubmit.
  if (!Array.isArray(result.items)) return;
  checkoutMeals = checkoutMeals.map(meal => {
    const line = result.items.find(item => item.meal_id === meal.id);
    return line && Number.isInteger(line.unit_price_fcfa) ? { ...meal, price_fcfa: line.unit_price_fcfa } : meal;
  });
}

// Always prevent native submission. Only database mode sends fictional details.
deliveryForm.addEventListener("submit", async function (event) {
  event.preventDefault();
  if (checkoutLoading || submitting || confirmedOrder || !checkoutMeals ||
      (usesDatabase() && (!sessionReady || persistentSession.getState().uncertain))) return;
  const delivery = readDeliveryDetails();
  const errors = validateDeliveryDetails(delivery);
  showDeliveryErrors(errors);
  if (Object.keys(errors).length) {
    checkoutStatus.textContent = "Please correct the highlighted delivery details. No demo order was accepted.";
    return;
  }
  const previousReview = reviewedSignature;
  const outcome = document.getElementById("demo-outcome").value;
  submitting = true;
  updateRecoveryControls();
  deliveryFields.disabled = true;
  retryCheckout.disabled = true;
  deliveryForm.setAttribute("aria-busy", "true");
  checkoutStatus.textContent = "Checking the current catalogue and processing your demo order. Please wait.";
  let returnMessage = "";
  try {
    const catalogue = await QuickBiteCatalogue.loadMeals();
    QuickBiteCart.validateCatalogue(catalogue);
    checkoutMeals = catalogue;
    const entries = QuickBiteCart.getEntries();
    if (QuickBiteCart.getNotice()) throw new Error("Saved cart is unavailable.");
    if (entries.length === 0) {
      window.location.replace("cart.html#empty-checkout");
      return;
    }
    const totals = QuickBiteCart.calculateCartTotals(entries, catalogue);
    if (!totals.canCheckout) {
      returnMessage = "Submission blocked. Resolve missing, unavailable, or invalid cart items using Edit cart.";
      return;
    }
    if (summarySignature(totals) !== previousReview) {
      returnMessage = "Prices or cart quantities changed. The summary has been updated. Review the new amounts, then select Place demo order again to accept them.";
      return;
    }
    const cartSnapshot = JSON.stringify(entries);
    lastSubmittedEntries = entries.map(entry => ({ ...entry }));
    const adapter = usesDatabase() ? persistentSession : mockSession;
    const result = await adapter.submit({ entries, catalogue, delivery, outcome,
      canAccept() {
        const current = QuickBiteCart.getEntries();
        return !QuickBiteCart.getNotice() && JSON.stringify(current) === cartSnapshot;
      }
    });
    if (!result.ok) {
      if (result.code === "PRICE_CHANGED") applyDatabaseQuote(result);
      returnMessage = result.message;
      return;
    }
    await finishConfirmation(result.order, { persistent: usesDatabase(), entries: lastSubmittedEntries });
  } catch (error) {
    checkoutMeals = null;
    returnMessage = "The demo order could not be accepted because current meal or cart information could not be verified. Your details are preserved. Retry loading meals, then try again.";
    retryCheckout.hidden = false;
  } finally {
    submitting = false;
    deliveryForm.setAttribute("aria-busy", "false");
    retryCheckout.disabled = false;
    if (!confirmedOrder) {
      refreshCheckoutSummary();
      if (returnMessage) checkoutStatus.textContent = returnMessage;
    }
    updateRecoveryControls();
  }
});

deliveryForm.addEventListener("input", function () {
  if (!submitting && !confirmedOrder) checkoutStatus.textContent = "Details changed. Review them before selecting Place demo order.";
});
async function initializeCheckout() {
  deliveryFields.disabled = true;
  retryCheckout.disabled = true;
  modeSelect.disabled = true;
  checkoutStatus.textContent = "Checking the authorized guest session. No order is being submitted.";
  try {
    if (usesDatabase()) {
      await persistentSession.initialize();
      sessionReady = true;
    }
    updateRecoveryControls();
    if (usesDatabase() && persistentSession.getState().uncertain) {
      checkoutStatus.textContent = "Resolve the previous checkout using protected confirmation recovery. No new order has been submitted.";
      return;
    }
    const entries = QuickBiteCart.getEntries();
    if (entries.length === 0 && !QuickBiteCart.getNotice()) {
      refreshCheckoutSummary();
      return;
    }
    await loadCheckoutMeals();
  } catch {
    sessionReady = false;
    checkoutStatus.textContent = "Guest session could not be verified. A previous order may need recovery; no replacement order or mock fallback was started. Retry connecting, or return to Cart.";
    retryCheckout.textContent = "Retry guest connection";
    retryCheckout.hidden = false;
  } finally {
    retryCheckout.disabled = false;
    updateRecoveryControls();
  }
}

retryCheckout.addEventListener("click", () => usesDatabase() && !sessionReady ? initializeCheckout() : loadCheckoutMeals());
modeSelect.addEventListener("change", () => {
  if (!submitting && !confirmedOrder) {
    document.getElementById("mode-description").textContent = usesDatabase()
      ? "Database mode submits fictional delivery information to the backend and stores the successful order."
      : "Explicit learning mode: mock-order.js creates only an in-memory confirmation. No persistent order submission or fallback occurs.";
    initializeCheckout();
  }
});

async function recoverOrRetry(retry) {
  if (submitting || confirmedOrder) return;
  submitting = true;
  deliveryFields.disabled = true;
  updateRecoveryControls();
  checkoutStatus.textContent = retry ? "Retrying the original unchanged submission with the same attempt ID." : "Retrieving protected confirmation. No new order is being submitted.";
  let message = "";
  try {
    const result = retry ? await persistentSession.retryUncertain() : await persistentSession.recover();
    if (result.ok) await finishConfirmation(result.order, { recovered: true, entries: retry ? lastSubmittedEntries : null });
    else {
      if (result.code === "PRICE_CHANGED" && checkoutMeals) applyDatabaseQuote(result);
      message = result.message;
    }
  } finally {
    submitting = false;
    if (!confirmedOrder && !persistentSession.getState().uncertain) refreshCheckoutSummary();
    if (message) checkoutStatus.textContent = message;
    updateRecoveryControls();
  }
}
recoverButton.addEventListener("click", () => recoverOrRetry(false));
retryOrderButton.addEventListener("click", () => recoverOrRetry(true));
document.getElementById("clear-recovered-cart").addEventListener("click", () => {
  if (!confirmedOrder) return;
  const expected = confirmedOrder.items.map(item => ({ meal_id: item.meal_id, quantity: item.quantity }));
  const result = QuickBiteCart.clear(expected);
  document.getElementById("cart-clear-status").textContent = result.message;
  if (result.ok) document.getElementById("clear-recovered-cart").hidden = true;
});
document.getElementById("edit-cart").addEventListener("click", event => {
  if (submitting) event.preventDefault();
});
window.addEventListener("storage", function (event) {
  if (!submitting && !confirmedOrder && (event.key === "quickbite_cart" || event.key === null)) refreshCheckoutSummary();
});
window.addEventListener("pageshow", function () {
  if (checkoutMeals && !checkoutLoading && !submitting && !confirmedOrder) refreshCheckoutSummary();
});

// Session recovery is checked before empty-cart redirection: a successfully
// cleared cart must not make its authorized confirmation inaccessible on refresh.
initializeCheckout();
