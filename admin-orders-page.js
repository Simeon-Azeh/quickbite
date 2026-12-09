/* Private order details stay in page memory only, never browser storage/URLs. */
(() => {
  const get = id => document.getElementById(id);
  const list = get("orders-list");
  if (!list) return;
  const stateText = get("orders-status"), error = get("orders-error"), panel = get("order-detail"), form = get("order-status-form");
  const labels = { pending: "Pending", preparing: "Preparing", out_for_delivery: "Out for delivery", delivered: "Delivered", cancelled: "Cancelled" };
  const transitions = { pending: ["preparing","cancelled"], preparing: ["out_for_delivery","cancelled"], out_for_delivery: ["delivered"], delivered: [], cancelled: [] };
  let request, active = false, busy = false, generation = 0, page = 1, hasMore = false, selected = null, selectedId = null, needsReview = false;
  const amount = value => `${value.toLocaleString("en-GB")} FCFA`;
  function controls() {
    get("orders-refresh").disabled = !active || busy;
    get("orders-previous").disabled = !active || busy || page === 1;
    get("orders-next").disabled = !active || busy || !hasMore;
    get("order-reload").disabled = !active || busy || !selectedId;
    get("order-close").disabled = busy;
    get("order-status-save").disabled = !active || busy || needsReview;
    get("order-next-status").disabled = !active || busy || needsReview;
    for (const button of list.querySelectorAll("button")) button.disabled = !active || busy;
  }
  function showError(text) { error.textContent = text; error.hidden = false; error.focus(); }
  function clearDetail() {
    selected = null; panel.hidden = true; form.hidden = true;
    get("order-detail-content").replaceChildren();
    get("order-next-status").replaceChildren(); get("order-final-status").hidden = true;
  }
  function text(tag, value) { const element = document.createElement(tag); element.textContent = value; return element; }
  function date(value) { const time = text("time", new Date(value).toLocaleString("en-GB")); time.dateTime = value; return time; }
  function renderList(orders) {
    const fragment = document.createDocumentFragment();
    for (const order of orders) {
      const card = document.createElement("li"); card.className = "content-card dashboard-order";
      const placed = text("p", "Placed: "); placed.append(date(order.created_at));
      const button = text("button", "View order"); button.type = "button"; button.className = "nav-link";
      button.setAttribute("aria-label", `View order ${order.reference}`);
      button.addEventListener("click", () => loadDetail(order.id));
      card.append(text("h3", order.reference), text("p", `Status: ${labels[order.status]}`), placed, text("p", `Simulated total: ${amount(order.total_fcfa)}`), button);
      fragment.append(card);
    }
    list.replaceChildren(fragment); get("orders-empty").hidden = orders.length !== 0;
    get("orders-page").textContent = `Page ${page}`;
  }
  function renderDetail(order) {
    selected = order; selectedId = order.id; needsReview = false;
    const content = get("order-detail-content"), fragment = document.createDocumentFragment();
    fragment.append(text("h4", order.reference), text("p", `Status: ${labels[order.status]}`));
    const placed = text("p", "Placed: "); placed.append(date(order.created_at)); fragment.append(placed);
    fragment.append(text("h4", "Ordered meals — historical snapshots"));
    const items = document.createElement("ul");
    for (const item of order.items) items.append(text("li", `${item.name}: ${item.quantity} × ${amount(item.unit_price_fcfa)} = ${amount(item.line_total_fcfa)}`));
    fragment.append(items, text("p", `Subtotal: ${amount(order.subtotal_fcfa)}`), text("p", `Delivery fee: ${amount(order.delivery_fee_fcfa)}`),
      text("p", `Final simulated total: ${amount(order.total_fcfa)}`), text("p", "Payment: simulated success — no money charged."),
      text("h4", "Fictional delivery information"));
    for (const [key, label] of [["name","Recipient"],["phone","Phone"],["address","Address"],["instructions","Instructions"]]) {
      fragment.append(text("p", `${label}: ${order.delivery[key] || "None"}`));
    }
    content.replaceChildren(fragment);
    const next = transitions[order.status];
    get("order-next-status").replaceChildren(...next.map(value => { const option = text("option", labels[value]); option.value = value; return option; }));
    // Setting the first value explicitly also makes the allowed default clear.
    get("order-next-status").value = next[0] || "";
    form.hidden = next.length === 0; get("order-final-status").hidden = next.length !== 0;
    panel.hidden = false;
  }
  async function loadList(target = page) {
    if (!active || busy) return;
    const version = generation;
    busy = true; controls(); error.hidden = true;
    list.setAttribute("aria-busy", "true"); list.replaceChildren(); get("orders-empty").hidden = true;
    stateText.textContent = "Loading orders…";
    try {
      const data = await request(`orders?page=${target}`);
      if (!active || version !== generation) return;
      page = data.page; hasMore = data.has_more; renderList(data.orders);
      stateText.textContent = data.orders.length ? `Loaded ${data.orders.length} orders on page ${page}.` : "No orders on this page.";
    } catch (e) { if (active && version === generation) { hasMore = false; showError(e.message); stateText.textContent = "Orders could not be loaded. Use Refresh orders to retry."; } }
    finally { busy = false; list.setAttribute("aria-busy", "false"); controls(); if (active && version !== generation) loadList(1); }
  }
  async function loadDetail(id) {
    if (!active || busy) return;
    const version = generation;
    selectedId = id; clearDetail(); busy = true; controls(); error.hidden = true;
    stateText.textContent = "Loading order details…";
    try {
      const data = await request(`orders/${encodeURIComponent(id)}`);
      if (!active || version !== generation) return;
      renderDetail(data.order); stateText.textContent = "Order details loaded. Prices and totals are historical and read-only."; panel.focus();
    } catch (e) {
      if (active && version === generation) {
        panel.hidden = false; needsReview = true; showError(e.message);
        stateText.textContent = "Details unavailable. Use Reload order details to retry.";
      }
    } finally { busy = false; controls(); if (active && version !== generation) loadList(1); }
  }
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!active || busy || !selected || needsReview) return;
    const next = get("order-next-status").value;
    if (!transitions[selected.status].includes(next)) return showError("Choose a permitted next status.");
    const version = generation, previous = selected;
    busy = true; controls(); error.hidden = true; stateText.textContent = "Saving order status…";
    let saved = false;
    try {
      const data = await request(`orders/${encodeURIComponent(previous.id)}/status`, {
        expected_status: previous.status, expected_updated_at: previous.updated_at, next_status: next }, "PATCH");
      if (!active || version !== generation) return;
      renderDetail(data.order); saved = true;
      stateText.textContent = `Status saved: ${labels[data.order.status]}. No financial information was changed.`;
      window.dispatchEvent(new Event("quickbite:orders-changed"));
    } catch (e) {
      if (active && version === generation) {
        needsReview = true; showError(`${e.message} Reload order details before trying again.`);
        stateText.textContent = "Status update was not confirmed. The displayed details may be out of date.";
      }
    } finally {
      busy = false; controls();
      // Reload the list after success; the selected, confirmed detail remains open.
      if (active && version === generation && saved) {
        const note = stateText.textContent;
        await loadList();
        if (!active || version !== generation) return;
        if (!error.hidden) stateText.textContent = "Status was saved, but the order list could not be refreshed. Please retry Refresh orders.";
        else stateText.textContent = note;
      } else if (active && version !== generation) loadList(1);
    }
  });
  get("orders-refresh").addEventListener("click", () => loadList());
  get("orders-previous").addEventListener("click", () => { if (page > 1) loadList(page - 1); });
  get("orders-next").addEventListener("click", () => { if (hasMore) loadList(page + 1); });
  get("order-reload").addEventListener("click", () => { if (selectedId) loadDetail(selectedId); });
  get("order-close").addEventListener("click", () => { if (!busy) { clearDetail(); selectedId = null; get("orders-refresh").focus(); } });
  window.addEventListener("quickbite:admin-ready", event => { request = event.detail.request; active = true; generation++; loadList(1); });
  window.addEventListener("quickbite:admin-ended", () => {
    active = false; generation++; selectedId = null; hasMore = false; clearDetail(); list.replaceChildren(); error.hidden = true;
    get("orders-empty").hidden = true; stateText.textContent = "Signed out. Sign in again to view orders."; controls();
  });
})();
