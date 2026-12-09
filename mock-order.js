// A session lives only in memory. This adapter performs no network or storage writes.
window.QuickBiteMockOrder = {
  createSession() {
    let active = false;
    let completedOrder = null;

    return {
      async submit({ entries, catalogue, delivery, outcome, canAccept }) {
        if (completedOrder) return { ok: true, order: completedOrder };
        if (active) return { ok: false, message: "A demo submission is already processing." };
        active = true;
        try {
          const totals = QuickBiteCart.calculateCartTotals(entries, catalogue);
          if (!totals.canCheckout || !["success", "failure"].includes(outcome)) {
            return { ok: false, message: "The demo order is invalid. Review your cart and simulation choice." };
          }
          // Copy the snapshot before waiting so later UI edits cannot rewrite it.
          const snapshot = {
            status: "Pending",
            payment: "Simulated success — no money charged",
            items: totals.lines.map(line => ({
              meal_id: line.meal_id, name: line.meal.name,
              unit_price_fcfa: line.unit_price_fcfa, quantity: line.quantity,
              line_total_fcfa: line.line_total_fcfa
            })),
            subtotal_fcfa: totals.subtotal_fcfa, delivery_fee_fcfa: 0,
            total_fcfa: totals.total_fcfa,
            delivery: { name: delivery.name.trim(), phone: delivery.phone.trim(),
              address: delivery.address.trim(), instructions: delivery.instructions.trim() }
          };
          await new Promise(resolve => setTimeout(resolve, 500));
          if (outcome === "failure") {
            return { ok: false, message: "Demo submission failed as selected. No order was accepted. Your cart and details are preserved; you can retry." };
          }
          if (!canAccept()) {
            return { ok: false, message: "Your saved cart changed or could not be verified during processing. No order was accepted. Review the cart before retrying." };
          }
          snapshot.reference = `QB-DEMO-${crypto.randomUUID()}`;
          completedOrder = snapshot;
          return { ok: true, order: completedOrder };
        } finally {
          active = false;
        }
      }
    };
  }
};
