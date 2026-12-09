// Shared cart storage contains identifiers and quantities only, never meal details.
window.QuickBiteCart = (function () {
  const storageKey = "quickbite_cart";
  let notice = "";

  function validQuantity(value) {
    return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 99;
  }

  function readEntries() {
    notice = "";
    const stored = localStorage.getItem(storageKey);
    if (stored === null) {
      return [];
    }
    try {
      const entries = JSON.parse(stored);
      const ids = new Set();
      if (!Array.isArray(entries) || !entries.every(entry => {
        if (!entry || typeof entry !== "object" || Object.keys(entry).length !== 2 ||
            typeof entry.meal_id !== "string" || !/^[a-z0-9-]+$/.test(entry.meal_id) ||
            !validQuantity(entry.quantity) || ids.has(entry.meal_id)) {
          return false;
        }
        ids.add(entry.meal_id);
        return true;
      })) {
        throw new Error("Invalid saved cart.");
      }
      return entries;
    } catch (error) {
      // Reject a corrupt cart rather than guessing quantities or trusting extra fields.
      notice = "The saved cart was invalid and could not be restored.";
      localStorage.removeItem(storageKey);
      return [];
    }
  }

  function getEntries() {
    try {
      return readEntries();
    } catch (error) {
      notice = "Saved cart storage is unavailable. Your saved items could not be read. Changes cannot be reliably saved.";
      return [];
    }
  }

  function getNotice() {
    return notice;
  }

  // Only report success after storage accepts the complete change.
  function changeCart(change) {
    try {
      const entries = readEntries();
      const previousNotice = notice;
      const message = change(entries);
      const minimalEntries = entries.map(entry => ({ meal_id: entry.meal_id, quantity: entry.quantity }));
      localStorage.setItem(storageKey, JSON.stringify(minimalEntries));
      updateNavigationCartCount();
      return { ok: true, message: [previousNotice, message, "Cart saved on this browser."].filter(Boolean).join(" ") };
    } catch (error) {
      return { ok: false, message: error.cartMessage || "Your cart change could not be saved. Check browser storage settings and try again. The last saved cart has not been replaced." };
    }
  }

  function reject(message) {
    const error = new Error(message);
    error.cartMessage = message;
    throw error;
  }

  function availableMeal(id, catalogue) {
    const meal = catalogue.find(item => item.id === id);
    if (!meal || meal.is_available !== true) {
      reject("This meal is missing or unavailable and cannot be added or updated. You can remove it from your cart.");
    }
    return meal;
  }

  function add(id, catalogue) {
    return changeCart(entries => {
      const meal = availableMeal(id, catalogue);
      const entry = entries.find(item => item.meal_id === id);
      if (entry) {
        if (entry.quantity === 99) reject("You can add up to 99 of each meal. Your quantity has not changed.");
        entry.quantity += 1;
      } else {
        entries.push({ meal_id: id, quantity: 1 });
      }
      return `${meal.name} added to your cart.`;
    });
  }

  function updateQuantity(id, value, catalogue) {
    return changeCart(entries => {
      // Empty input must not become zero through Number conversion.
      const quantity = (typeof value !== "string" && typeof value !== "number") ||
        (typeof value === "string" && value.trim() === "") ? NaN : Number(value);
      if (!validQuantity(quantity)) reject("Enter a whole-number quantity from 1 to 99. Your saved quantity has not changed.");
      const meal = availableMeal(id, catalogue);
      const entry = entries.find(item => item.meal_id === id);
      if (!entry) reject("This meal is no longer in your cart. Refresh the cart to see the latest items.");
      entry.quantity = quantity;
      return `${meal.name} quantity updated to ${quantity}.`;
    });
  }

  function remove(id) {
    return changeCart(entries => {
      const index = entries.findIndex(entry => entry.meal_id === id);
      if (index === -1) reject("This item is no longer in your cart. Refresh to see the latest items.");
      entries.splice(index, 1);
      return "Item removed from your cart.";
    });
  }

  function clear(expectedEntries) {
    try {
      // Do not erase new items added in another tab during submission.
      const entries = readEntries();
      const canonical = items => JSON.stringify(items.map(item => ({ meal_id: item.meal_id, quantity: item.quantity }))
        .sort((a, b) => a.meal_id < b.meal_id ? -1 : a.meal_id > b.meal_id ? 1 : 0));
      if (notice || canonical(entries) !== canonical(expectedEntries)) {
        return { ok: false, message: "The saved cart changed and was not cleared. Review it before starting another order." };
      }
      localStorage.removeItem(storageKey);
      updateNavigationCartCount();
      return { ok: true, message: "The saved cart was cleared." };
    } catch (error) {
      return { ok: false, message: "The demo order succeeded, but the saved cart could not be cleared. It may still contain these meals; review it before starting another order." };
    }
  }

  // The same validation is used by the menu and cart before resolving live data.
  function validateCatalogue(dataset) {
    if (!Array.isArray(dataset)) throw new Error("Expected a meal array.");
    const ids = new Set();
    for (const meal of dataset) {
      const fields = ["id", "name", "description", "category", "image_reference"];
      if (!meal || typeof meal !== "object" ||
          !fields.every(field => typeof meal[field] === "string" && meal[field].trim()) ||
          !/^[a-z0-9-]+$/.test(meal.id) ||
          !Number.isSafeInteger(meal.price_fcfa) || meal.price_fcfa <= 0 ||
          typeof meal.is_available !== "boolean" || ids.has(meal.id) ||
          !/^assets\/images\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/i.test(meal.image_reference)) {
        throw new Error("Invalid meal record or duplicate identifier.");
      }
      ids.add(meal.id);
    }
  }

  function calculateLineTotal(unitPrice, quantity) {
    if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0 || !validQuantity(quantity)) {
      throw new Error("Invalid price or quantity.");
    }
    const amount = unitPrice * quantity;
    if (!Number.isSafeInteger(amount)) throw new Error("Line amount is too large.");
    return amount;
  }

  function calculateCartCount(entries) {
    let count = 0;
    for (const entry of entries) {
      if (!entry || !validQuantity(entry.quantity)) throw new Error("Invalid cart quantity.");
      count += entry.quantity;
      if (!Number.isSafeInteger(count)) throw new Error("Cart count is too large.");
    }
    return count;
  }

  // Resolve current prices by ID. A blocked cart never returns a payable amount.
  function calculateCartTotals(entries, catalogue) {
    validateCatalogue(catalogue);
    if (!Array.isArray(entries)) throw new Error("Expected cart entries.");
    const seen = new Set();
    const lines = entries.map(entry => {
      if (!entry || typeof entry.meal_id !== "string") {
        return { meal_id: null, meal: undefined, unit_price_fcfa: null,
          line_total_fcfa: null, reason: "Invalid cart entry." };
      }
      const meal = catalogue.find(item => item.id === entry.meal_id);
      let reason = "";
      let lineTotal = null;
      if (seen.has(entry.meal_id)) reason = "Duplicate cart entry.";
      else if (!validQuantity(entry.quantity)) reason = "Quantity must be a whole number from 1 to 99.";
      else if (!meal) reason = "Meal is missing from the current menu.";
      else if (!meal.is_available) reason = "Meal is currently unavailable.";
      else {
        try { lineTotal = calculateLineTotal(meal.price_fcfa, entry.quantity); }
        catch (error) { reason = "This line amount cannot be calculated safely."; }
      }
      seen.add(entry.meal_id);
      return { meal_id: entry.meal_id, quantity: entry.quantity, meal,
        unit_price_fcfa: meal ? meal.price_fcfa : null, line_total_fcfa: lineTotal, reason };
    });
    let subtotal = 0;
    let hasInvalidItems = lines.some(line => line.reason !== "");
    for (const line of lines) {
      if (!line.reason) subtotal += line.line_total_fcfa;
    }
    if (!Number.isSafeInteger(subtotal)) hasInvalidItems = true;
    return {
      lines,
      subtotal_fcfa: hasInvalidItems ? null : subtotal,
      delivery_fee_fcfa: 0,
      total_fcfa: hasInvalidItems ? null : subtotal + 0,
      hasInvalidItems,
      canCheckout: entries.length > 0 && !hasInvalidItems
    };
  }

  function updateNavigationCartCount() {
    const entries = getEntries();
    const unavailable = getNotice() !== "";
    const label = unavailable ? "Cart (?)" : `Cart (${calculateCartCount(entries)})`;
    document.querySelectorAll("[data-cart-count]").forEach(link => {
      link.textContent = label;
      link.setAttribute("aria-label", unavailable ? "Cart, saved count unavailable" : `Cart, ${calculateCartCount(entries)} selected items`);
    });
  }

  // Refresh on navigation/back-cache restores and changes made by another tab.
  window.addEventListener("pageshow", updateNavigationCartCount);
  window.addEventListener("storage", function (event) {
    if (event.key === storageKey || event.key === null) updateNavigationCartCount();
  });
  updateNavigationCartCount();

  return { getEntries, getNotice, add, updateQuantity, remove, clear, validateCatalogue,
    calculateLineTotal, calculateCartCount, calculateCartTotals, updateNavigationCartCount };
})();
