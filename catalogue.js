// Shared same-origin adapter: callers receive validated meals or a rejected promise.
// JSON remains a fixture, never an outage fallback.
window.QuickBiteCatalogue = {
  async loadMeals() {
    const response = await fetch("/api/meals", { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("Meal catalogue request failed.");
    const meals = await response.json();
    QuickBiteCart.validateCatalogue(meals);
    return meals;
  }
};
