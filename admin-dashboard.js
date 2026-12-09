/* Read-only dashboard. No local fixtures or customer delivery information. */
(() => {
  const content = document.getElementById("dashboard-content");
  if (!content) return;
  const status = document.getElementById("dashboard-status");
  const error = document.getElementById("dashboard-error");
  const refresh = document.getElementById("dashboard-refresh");
  const retry = document.getElementById("dashboard-retry");
  const list = document.getElementById("dashboard-recent-orders");
  const labels = { pending: "Pending", preparing: "Preparing", out_for_delivery: "Out for delivery", delivered: "Delivered", cancelled: "Cancelled" };
  let request;
  let loading = false;
  let active = false;
  let generation = 0;
  let reloadRequested = false;
  const amount = value => `${BigInt(value).toLocaleString("en-GB")} FCFA`;

  function clearData() {
    content.hidden = true;
    list.replaceChildren();
    document.getElementById("dashboard-order-count").textContent = "";
    document.getElementById("dashboard-order-value").textContent = "";
  }
  async function load() {
    if (!active || !request) return;
    if (loading) { reloadRequested = true; return; }
    const version = generation;
    loading = true;
    refresh.disabled = true; retry.disabled = true;
    clearData(); error.hidden = true;
    content.setAttribute("aria-busy", "true");
    status.textContent = "Loading dashboard information…";
    try {
      const data = await request("dashboard");
      if (!active || version !== generation) return;
      document.getElementById("dashboard-order-count").textContent = BigInt(data.metrics.non_cancelled_order_count).toLocaleString("en-GB");
      document.getElementById("dashboard-order-value").textContent = amount(data.metrics.simulated_order_value_fcfa);
      const fragment = document.createDocumentFragment();
      for (const order of data.recent_orders) {
        const card = document.createElement("li");
        card.className = "content-card dashboard-order";
        const heading = document.createElement("h4");
        heading.textContent = order.reference;
        const state = document.createElement("p");
        state.textContent = `Status: ${labels[order.status]}`;
        const date = document.createElement("p");
        date.textContent = "Placed: ";
        const time = document.createElement("time");
        time.dateTime = order.created_at;
        time.textContent = new Date(order.created_at).toLocaleString("en-GB");
        date.append(time);
        const total = document.createElement("p");
        total.textContent = `Simulated total: ${amount(order.total_fcfa)}`;
        card.append(heading, state, date, total);
        fragment.append(card);
      }
      list.replaceChildren(fragment);
      document.getElementById("dashboard-empty").hidden = data.recent_orders.length !== 0;
      content.hidden = false;
      status.textContent = data.recent_orders.length ? `Overview updated. Showing ${data.recent_orders.length} recent orders.` : "Overview updated. No saved orders yet.";
    } catch {
      if (!active || version !== generation) return;
      clearData();
      document.getElementById("dashboard-error-message").textContent = "Dashboard information could not be loaded. Please retry; no order or meal records were changed.";
      error.hidden = false;
      status.textContent = "Dashboard information is unavailable.";
    } finally {
      loading = false;
      content.setAttribute("aria-busy", "false");
      refresh.disabled = !active; retry.disabled = !active;
      if (active && (version !== generation || reloadRequested)) { reloadRequested = false; load(); }
    }
  }
  refresh.addEventListener("click", load);
  retry.addEventListener("click", load);
  window.addEventListener("quickbite:orders-changed", load);
  window.addEventListener("quickbite:admin-ready", event => {
    request = event.detail.request;
    active = true;
    generation++;
    load();
  });
  window.addEventListener("quickbite:admin-ended", () => {
    active = false; generation++; reloadRequested = false;
    clearData(); error.hidden = true;
    refresh.disabled = true; retry.disabled = true;
    status.textContent = "Signed out. Sign in again to view the dashboard.";
  });
})();
