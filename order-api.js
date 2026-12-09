// Persistent guest adapter. Delivery payloads/CSRF live in memory only.
// No localStorage/sessionStorage, URL tokens, logging, or mock fallback.
window.QuickBiteOrders = {
  createSession() {
    let csrf = "";
    let initialized = false;
    let initializing = null;
    let busy = false;
    let uncertain = false;
    let completed = false;
    let attemptId = null;
    let recoveryAttemptId = null;
    let orderId = null;
    let pendingPayload = null;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

    async function request(path, body) {
      const response = await fetch(path, {
        method: body === undefined ? "GET" : "POST", credentials: "same-origin", cache: "no-store",
        headers: body === undefined ? {} : { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(20000)
      });
      const data = await response.json();
      return { status: response.status, data };
    }

    function getState() {
      return { initialized, busy, uncertain, completed, attemptId, orderId,
        canRetry: uncertain && pendingPayload !== null, canRecover: recoveryAttemptId !== null || orderId !== null };
    }

    function validOrder(order) {
      if (!order || !uuid.test(order.id) || typeof order.reference !== "string" || !order.reference ||
          !["pending", "preparing", "out_for_delivery", "delivered", "cancelled"].includes(order.status) ||
          typeof order.payment !== "string" || !order.delivery ||
          !["name", "phone", "address", "instructions"].every(key => typeof order.delivery[key] === "string") ||
          !Array.isArray(order.items) || order.items.length < 1 || order.items.length > 20 ||
          order.delivery_fee_fcfa !== 0) return false;
      let sum = 0;
      for (const item of order.items) {
        if (!item || typeof item.name !== "string" || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99 ||
            !Number.isInteger(item.unit_price_fcfa) || item.unit_price_fcfa < 1 || item.unit_price_fcfa > 1000000 ||
            item.line_total_fcfa !== item.quantity * item.unit_price_fcfa) return false;
        sum += item.line_total_fcfa;
      }
      return Number.isSafeInteger(sum) && sum <= 1980000000 && order.subtotal_fcfa === sum && order.total_fcfa === sum;
    }

    async function initialize() {
      if (initialized) return getState();
      if (initializing) return initializing;
      initializing = (async () => {
        let result = await request("/api/checkout-state");
        if (result.status === 401) {
          // The server refuses stale cookies instead of silently replacing identity.
          result = await request("/api/session", {});
        }
        if (result.status !== 200 || typeof result.data.csrfToken !== "string") {
          throw new Error(result.data.error || "Guest session could not be established. Do not restart an uncertain order.");
        }
        csrf = result.data.csrfToken;
        const previous = result.data.attempt;
        if (previous && uuid.test(previous.id)) {
          recoveryAttemptId = previous.state === "new" ? null : previous.id;
          orderId = previous.orderId && uuid.test(previous.orderId) ? previous.orderId : null;
          uncertain = ["pending", "uncertain"].includes(previous.state) ||
            (previous.state === "completed" && !previous.acknowledged);
          if (previous.state === "new" || uncertain) attemptId = previous.id;
        }
        initialized = true;
        return getState();
      })();
      try { return await initializing; } finally { initializing = null; }
    }

    async function performSubmission() {
      try {
        const result = await request("/api/orders", { attemptId, payload: JSON.parse(pendingPayload) });
        if (result.status === 200 && result.data.ok === true && validOrder(result.data.order)) {
          uncertain = false; completed = true; orderId = result.data.order.id;
          return { ok: true, order: result.data.order, replayed: result.data.replayed === true };
        }
        if ((result.data.ok === false && ["PRICE_CHANGED", "SIMULATED_FAILURE"].includes(result.data.code)) ||
            (result.status === 422 && result.data.code === "CHECKOUT_REJECTED")) {
          attemptId = null; recoveryAttemptId = null; pendingPayload = null; uncertain = false;
          return { ...result.data, ok: false, message: result.data.error || (result.data.code === "PRICE_CHANGED"
            ? "Database prices changed. Review the updated summary, then submit again."
            : "Simulated failure. No order was saved. Your cart and delivery details are preserved.") };
        }
        uncertain = true;
        return { ok: false, code: "OUTCOME_UNCERTAIN", message: result.data.error || "The order outcome could not be verified. Recover the confirmation or retry only this same submission." };
      } catch {
        uncertain = true;
        return { ok: false, code: "OUTCOME_UNCERTAIN", message: "The response was lost or invalid. Your order may already be saved. Recover it or retry the same attempt; do not place a replacement order." };
      }
    }

    async function submit({ entries, catalogue, delivery, outcome }) {
      if (busy || completed) return { ok: false, message: "This checkout is processing or already completed." };
      busy = true;
      try {
        await initialize();
        if (uncertain) return { ok: false, code: "OUTCOME_UNCERTAIN", message: "Resolve the earlier submission before starting another." };
        const summary = QuickBiteCart.calculateCartTotals(entries, catalogue);
        if (!summary.canCheckout || entries.length > 20) return { ok: false, message: "Resolve invalid cart items before submitting." };
        if (!attemptId) {
          const created = await request("/api/checkout-attempts", {});
          if (created.status !== 201 || !uuid.test(created.data.attemptId)) {
            initialized = false;
            return { ok: false, message: created.data.error || "Could not create a checkout attempt. No order was submitted." };
          }
          attemptId = created.data.attemptId;
        }
        recoveryAttemptId = attemptId;
        orderId = null; // a new uncertain attempt must never recover an older order
        // These are reviewed quote values, not trusted subtotal/final-total inputs.
        pendingPayload = JSON.stringify({ items: summary.lines.map(line => ({ meal_id: line.meal_id,
          quantity: line.quantity, expected_unit_price_fcfa: line.unit_price_fcfa })),
          delivery: { name: delivery.name, phone: delivery.phone, address: delivery.address, instructions: delivery.instructions }, outcome });
        return await performSubmission();
      } catch {
        return { ok: false, message: "Guest checkout could not be initialized. Your cart and details are preserved; no mock fallback was used." };
      } finally { busy = false; }
    }

    async function retryUncertain() {
      if (busy || completed || !uncertain || !pendingPayload) return { ok: false, message: "Use protected confirmation recovery. The original submission is not available on this page." };
      busy = true;
      try { return await performSubmission(); } finally { busy = false; }
    }

    async function recover() {
      if (busy) return { ok: false, message: "A request is already processing." };
      busy = true;
      try {
        await initialize();
        if (!recoveryAttemptId && !orderId) return { ok: false, message: "No confirmation is associated with this session." };
        const response = orderId ? await request(`/api/orders/${orderId}`)
          : await request(`/api/checkout-attempts/${recoveryAttemptId}/recover`, {});
        const order = orderId ? response.data : response.data.order;
        if (response.status === 200 && validOrder(order)) {
          orderId = order.id; completed = true; uncertain = false;
          return { ok: true, order };
        }
        return { ok: false, message: response.data.error || "No authorized confirmation is available. This does not prove failure; do not submit a replacement order." };
      } catch { return { ok: false, message: "Confirmation recovery failed. No new order was submitted. Please retry recovery later." }; }
      finally { busy = false; }
    }

    async function acknowledge() {
      if (!completed || !orderId) return false;
      try { return (await request(`/api/orders/${orderId}/acknowledge`, {})).status === 200; }
      catch { return false; } // confirmation remains displayed; never resubmit it
    }

    return { initialize, getState, submit, retryUncertain, recover, acknowledge };
  }
};
