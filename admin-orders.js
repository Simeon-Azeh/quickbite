// Server-only order management. Never expose this module as a frontend asset.
import { exactKeys, UUID } from "./server-utils.js";

export const ORDER_TRANSITIONS = Object.freeze({ pending: ["preparing", "cancelled"], preparing: ["out_for_delivery", "cancelled"],
  out_for_delivery: ["delivered"], delivered: [], cancelled: [] });
const isStatus = value => typeof value === "string" && Object.hasOwn(ORDER_TRANSITIONS, value);
const version = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
export function validateStatusChange(body) {
  if (!exactKeys(body, ["expected_status", "expected_updated_at", "next_status"]) || !isStatus(body.expected_status) ||
      !isStatus(body.next_status) || !version(body.expected_updated_at) || !ORDER_TRANSITIONS[body.expected_status].includes(body.next_status)) {
    throw new Error("Choose a permitted next status and refresh the current order version. Financial fields cannot be edited.");
  }
  return body;
}
function summary(order) {
  if (!order || !UUID.test(order.id) || typeof order.reference !== "string" || !order.reference.trim() || order.reference.length > 80 ||
      !isStatus(order.status) || !version(order.created_at) || !Number.isInteger(order.total_fcfa) || order.total_fcfa < 1 || order.total_fcfa > 1980000000) throw new Error("Invalid order summary");
  return { id: order.id, reference: order.reference, status: order.status, created_at: order.created_at, total_fcfa: order.total_fcfa };
}
function detail(order) {
  const result = summary(order);
  if (!version(order.updated_at) || order.payment_method !== "simulated" || order.payment_status !== "simulated_success" ||
      !Number.isInteger(order.subtotal_fcfa) || order.subtotal_fcfa < 1 || order.delivery_fee_fcfa !== 0 || order.total_fcfa !== order.subtotal_fcfa ||
      !Array.isArray(order.items) || !order.items.length || order.items.length > 20) throw new Error("Invalid saved order");
  const delivery = {};
  for (const [key, max] of [["name",80],["phone",16],["address",250],["instructions",300]]) {
    const value = order.delivery?.[key];
    if (typeof value !== "string" || value.length > max || (key !== "instructions" && !value.trim())) throw new Error("Invalid delivery data");
    delivery[key] = value;
  }
  const items = order.items.map(item => {
    if (!item || typeof item.name !== "string" || !item.name.trim() || [...item.name].length > 120 ||
        !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99 ||
        !Number.isInteger(item.unit_price_fcfa) || item.unit_price_fcfa < 1 || item.unit_price_fcfa > 1000000 ||
        item.line_total_fcfa !== item.quantity * item.unit_price_fcfa) throw new Error("Invalid historical item");
    return { name: item.name, quantity: item.quantity, unit_price_fcfa: item.unit_price_fcfa, line_total_fcfa: item.line_total_fcfa };
  });
  if (items.reduce((sum, item) => sum + item.line_total_fcfa, 0) !== order.subtotal_fcfa) throw new Error("Invalid historical subtotal");
  return { ...result, updated_at: order.updated_at, payment_method: order.payment_method, payment_status: order.payment_status,
    subtotal_fcfa: order.subtotal_fcfa, delivery_fee_fcfa: 0, delivery, items };
}

// Mounted after the existing administrator identity/role and mutation-CSRF gate.
export function installAdminOrders(app, config, fetchImpl) {
  async function run(req, res, action) {
    let change = null, page = 1;
    try {
      if (action === "list") {
        if (Object.keys(req.query).some(key => key !== "page") ||
            (req.query.page !== undefined && (typeof req.query.page !== "string" || !/^[1-9][0-9]{0,5}$/.test(req.query.page)))) throw new Error("Choose a valid order page.");
        page = Number(req.query.page || 1);
      } else if (!UUID.test(req.params.id)) throw new Error("Invalid order identifier.");
      if (action === "status") change = validateStatusChange(req.body);
    } catch (error) { return res.status(400).json({ error: error.message }); }
    try {
      const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/quickbite_admin_orders`, {
        method: "POST", headers: { apikey: config.secretKey, "Content-Type": "application/json" },
        body: JSON.stringify({ p_admin_user_id: req.adminUserId, p_action: action, p_order_id: req.params.id || null,
          p_page: page, p_expected_status: change?.expected_status || null, p_expected_updated_at: change?.expected_updated_at || null,
          p_next_status: change?.next_status || null }), signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error("Order operation unavailable");
      const data = await response.json();
      if (data?.ok === false && ["NOT_FOUND", "CONFLICT", "INVALID_TRANSITION"].includes(data.code)) {
        const messages = { NOT_FOUND: "Order not found. Refresh the order list.", CONFLICT: "This order changed. Reload its details before choosing another status.",
          INVALID_TRANSITION: "That status transition is not permitted. Reload the current order." };
        return res.status(data.code === "NOT_FOUND" ? 404 : data.code === "CONFLICT" ? 409 : 422).json({ error: messages[data.code] });
      }
      if (data?.ok !== true) throw new Error("Invalid order result");
      if (action === "list") {
        if (!Array.isArray(data.orders) || data.orders.length > 50 || typeof data.has_more !== "boolean") throw new Error("Invalid order list");
        return res.json({ orders: data.orders.map(summary), page, has_more: data.has_more });
      }
      const order = detail(data.order);
      if (order.id !== req.params.id) throw new Error("Unexpected order");
      res.json({ ok: true, order });
    } catch {
      res.status(503).json({ error: action === "status" ? "The status change could not be confirmed. Reload order details before another attempt."
        : "Order information is temporarily unavailable. Please retry." });
    }
  }
  app.get("/api/admin/orders", (req, res) => run(req, res, "list"));
  app.get("/api/admin/orders/:id", (req, res) => run(req, res, "detail"));
  app.patch("/api/admin/orders/:id/status", (req, res) => run(req, res, "status"));
}
