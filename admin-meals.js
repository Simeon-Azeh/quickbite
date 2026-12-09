// Server-only meal validation and protected RPC boundary.
import { randomUUID } from "node:crypto";
import { exactKeys } from "./server-utils.js";

export const MEAL_IMAGES = ["classic-burger", "margherita-pizza", "grilled-chicken", "chicken-shawarma"]
  .map(name => `assets/images/${name}.jpg`);
const fields = ["name", "description", "category", "image_reference", "price_fcfa", "is_available"];
const validId = value => typeof value === "string" && /^[a-z0-9-]{1,64}$/.test(value);
const validVersion = value => typeof value === "string" && value.length <= 40 &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));

export function normalizeMeal(value) {
  if (!exactKeys(value, fields)) throw new Error("Send only the required meal fields.");
  const result = {};
  for (const [key, max] of [["name", 120], ["description", 1000], ["category", 80]]) {
    if (typeof value[key] !== "string") throw new Error(`Check the meal ${key}.`);
    const text = value[key].trim();
    if (!text || [...text].length > max || text.includes("\u0000")) throw new Error(`${key}: enter 1–${max} characters.`);
    result[key] = text;
  }
  if (!MEAL_IMAGES.includes(value.image_reference)) throw new Error("Choose an approved existing local image.");
  if (!Number.isInteger(value.price_fcfa) || value.price_fcfa < 1 || value.price_fcfa > 1000000) throw new Error("Price must be a whole FCFA amount from 1 to 1000000.");
  if (typeof value.is_available !== "boolean") throw new Error("Availability must be true or false.");
  return { ...result, image_reference: value.image_reference, price_fcfa: value.price_fcfa, is_available: value.is_available };
}
function projectMeal(meal) {
  if (!validId(meal?.id) || !validVersion(meal.updated_at)) throw new Error("Invalid database meal");
  return { id: meal.id, ...normalizeMeal(Object.fromEntries(fields.map(key => [key, meal[key]]))), updated_at: meal.updated_at };
}

// Installed AFTER requireAdmin/CSRF middleware; never mount this independently.
export function installAdminMeals(app, config, fetchImpl) {
  async function run(req, res, action) {
    let meal = null;
    let id = null;
    let version = null;
    try {
      if (action === "create") {
        meal = normalizeMeal(req.body);
        id = `meal-${randomUUID()}`; // stable, immutable text ID; names need not be unique
      } else if (action === "update") {
        if (!exactKeys(req.body, ["meal", "expected_updated_at"])) throw new Error("Send meal fields and the reviewed version.");
        meal = normalizeMeal(req.body.meal);
        version = req.body.expected_updated_at;
      } else if (action === "delete") {
        if (!exactKeys(req.body, ["expected_updated_at", "confirm"]) || req.body.confirm !== true) throw new Error("Confirm permanent deletion first.");
        version = req.body.expected_updated_at;
      }
      if (["update", "delete"].includes(action)) {
        id = req.params.id;
        if (!validId(id) || !validVersion(version)) throw new Error("Invalid meal identifier or reviewed version. Refresh meals.");
      }
    } catch (error) { return res.status(400).json({ error: error.message }); }
    try {
      const response = await fetchImpl(`${config.supabaseUrl}/rest/v1/rpc/quickbite_admin_meals`, {
        method: "POST", headers: { apikey: config.secretKey, "Content-Type": "application/json" },
        body: JSON.stringify({ p_admin_user_id: req.adminUserId, p_action: action, p_meal_id: id,
          p_meal: meal, p_expected_updated_at: version }), signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error("Meal operation unavailable");
      const result = await response.json();
      if (result?.ok === false && ["NOT_FOUND", "CONFLICT"].includes(result.code)) {
        return res.status(result.code === "NOT_FOUND" ? 404 : 409).json({ error: result.code === "NOT_FOUND"
          ? "This meal was permanently removed. Refresh meals." : "Another administrator changed this meal. Refresh and review it before saving." });
      }
      if (result?.ok !== true) throw new Error("Invalid meal result");
      if (action === "list") {
        if (!Array.isArray(result.meals)) throw new Error("Invalid list");
        return res.json({ meals: result.meals.map(projectMeal) });
      }
      if (action === "delete") {
        if (result.deleted_id !== id) throw new Error("Invalid deletion result");
        return res.json({ ok: true, deleted_id: id });
      }
      const saved = projectMeal(result.meal);
      if (saved.id !== id) throw new Error("Unexpected meal identifier");
      res.status(action === "create" ? 201 : 200).json({ ok: true, meal: saved });
    } catch {
      res.status(503).json({ error: action === "list" ? "Meals could not be loaded. Please retry."
        : "The meal change could not be confirmed. Refresh meals and check the saved record before retrying." });
    }
  }
  app.get("/api/admin/meals", (req, res) => run(req, res, "list"));
  app.post("/api/admin/meals", (req, res) => run(req, res, "create"));
  app.patch("/api/admin/meals/:id", (req, res) => run(req, res, "update"));
  app.delete("/api/admin/meals/:id", (req, res) => run(req, res, "delete"));
}
