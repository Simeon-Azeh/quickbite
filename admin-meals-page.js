/* Administrator meal editor. All writes go through the protected server API. */
(() => {
  const get = id => document.getElementById(id);
  const form = get("meal-editor");
  if (!form) return;
  const list = get("meal-admin-list");
  const status = get("meal-admin-status");
  const error = get("meal-admin-error");
  const inputs = { name: get("meal-name"), description: get("meal-description"), category: get("meal-category"),
    image_reference: get("meal-image"), price_fcfa: get("meal-price"), is_available: get("meal-available") };
  let request, meals = [], editing = null, deleting = null;
  let active = false, busy = false, needsReview = false, generation = 0;
  const fieldIds = { name: "meal-name", description: "meal-description", category: "meal-category", image_reference: "meal-image", price_fcfa: "meal-price" };
  function message(text) { error.textContent = text; error.hidden = false; error.focus(); }
  function controls() {
    for (const id of ["meal-add", "meal-refresh", "meal-cancel", "meal-delete-cancel"]) get(id).disabled = !active || busy;
    get("meal-editor-fields").disabled = !active || busy;
    get("meal-save").disabled = !active || busy || needsReview;
    get("meal-delete-confirm").disabled = !active || busy || needsReview;
    for (const button of list.querySelectorAll("button")) button.disabled = !active || busy || needsReview;
  }
  function clearErrors() {
    error.hidden = true;
    for (const [key, id] of Object.entries(fieldIds)) {
      get(`${id}-error`).textContent = "";
      inputs[key].setAttribute("aria-invalid", "false");
    }
  }
  function openEditor(meal = null) {
    if (!active || busy) return;
    editing = meal;
    deleting = null; get("meal-delete-confirmation").hidden = true;
    clearErrors(); form.hidden = false;
    get("meal-editor-heading").textContent = meal ? "Edit meal" : "Add meal";
    get("meal-editor-id").textContent = meal ? `Identifier: ${meal.id} (kept unchanged)` : "A stable identifier will be generated when saved.";
    for (const key of ["name", "description", "category", "price_fcfa"]) inputs[key].value = meal ? meal[key] : "";
    inputs.image_reference.value = meal ? meal.image_reference : "assets/images/classic-burger.jpg";
    inputs.is_available.checked = meal ? meal.is_available : false;
    controls(); inputs.name.focus();
  }
  function render() {
    const fragment = document.createDocumentFragment();
    for (const meal of meals) {
      const card = document.createElement("li"); card.className = "content-card meal-admin-card";
      const image = document.createElement("img"); image.src = meal.image_reference; image.alt = meal.name; image.loading = "lazy";
      const heading = document.createElement("h3"); heading.textContent = meal.name;
      const details = document.createElement("p"); details.textContent = `${meal.category} · ${meal.price_fcfa.toLocaleString("en-GB")} FCFA · ${meal.is_available ? "Available" : "Unavailable (record retained)"}`;
      const description = document.createElement("p"); description.textContent = meal.description;
      const identifier = document.createElement("p"); identifier.textContent = `ID: ${meal.id}`;
      const actions = document.createElement("div"); actions.className = "meal-admin-actions";
      function action(label, handler) {
        const button = document.createElement("button"); button.type = "button"; button.className = "nav-link";
        button.textContent = label; button.setAttribute("aria-label", `${label}: ${meal.name}`);
        button.addEventListener("click", handler); actions.append(button);
      }
      action("Edit", () => openEditor(meal));
      action(meal.is_available ? "Mark unavailable" : "Make available", () => write(meal, { ...fields(meal), is_available: !meal.is_available }));
      action("Delete permanently", () => {
        if (!active || busy || needsReview) return;
        deleting = meal; clearErrors();
        get("meal-delete-message").textContent = `Permanently delete ${meal.name}?`;
        get("meal-delete-confirmation").hidden = false;
        get("meal-delete-confirmation").focus();
      });
      card.append(image, heading, details, description, identifier, actions); fragment.append(card);
    }
    list.replaceChildren(fragment);
    get("meal-admin-empty").hidden = meals.length !== 0;
    const options = [...new Set(meals.map(meal => meal.category))].sort().map(category => {
      const option = document.createElement("option"); option.value = category; return option;
    });
    get("meal-category-options").replaceChildren(...options);
    controls();
  }
  function fields(meal) {
    return Object.fromEntries(Object.keys(inputs).map(key => [key, meal[key]]));
  }
  async function load() {
    if (!active || busy) return;
    const version = generation;
    busy = true; controls(); error.hidden = true; list.setAttribute("aria-busy", "true");
    status.textContent = "Loading all meals…";
    get("meal-admin-empty").hidden = true;
    try {
      const data = await request("meals");
      if (!active || version !== generation) return;
      meals = data.meals; needsReview = false;
      deleting = null; get("meal-delete-confirmation").hidden = true;
      render(); status.textContent = `Loaded ${meals.length} meals, including unavailable meals. Review saved records before retrying any uncertain change.`;
    } catch (e) {
      if (active && version === generation) { needsReview = true; message(e.message); status.textContent = "Meal list unavailable. Use Refresh meals to retry."; }
    } finally {
      busy = false; list.setAttribute("aria-busy", "false"); controls();
      if (active && version !== generation) load();
    }
  }
  async function write(meal, values, remove = false) {
    if (!active || busy || needsReview) return;
    const version = generation;
    busy = true; controls(); error.hidden = true;
    status.textContent = remove ? "Deleting meal…" : "Saving meal…";
    try {
      const path = meal ? `meals/${encodeURIComponent(meal.id)}` : "meals";
      const body = remove ? { expected_updated_at: meal.updated_at, confirm: true }
        : meal ? { meal: values, expected_updated_at: meal.updated_at } : values;
      const data = await request(path, body, remove ? "DELETE" : meal ? "PATCH" : "POST");
      if (!active || version !== generation) return;
      meals = remove ? meals.filter(item => item.id !== meal.id) : [...meals.filter(item => item.id !== data.meal.id), data.meal];
      meals.sort((a, b) => a.name.localeCompare(b.name));
      // Never clear an unrelated open editor when toggling/removing another meal.
      if (!meal || editing?.id === meal.id) { editing = null; form.hidden = true; }
      deleting = null; get("meal-delete-confirmation").hidden = true;
      render();
      status.textContent = remove ? "Meal permanently removed. Historical order snapshots were preserved." : "Meal saved. Customer pages reflect the change when they reload meal information.";
      get("meal-add").focus();
    } catch (e) {
      if (active && version === generation) {
        needsReview = true; message(`${e.message} Your form information has been kept. Refresh meals and review the saved record before another attempt.`);
        status.textContent = "Meal change was not confirmed.";
      }
    } finally {
      busy = false; controls();
      if (active && version !== generation) load();
    }
  }
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!active || busy || needsReview) return;
    clearErrors();
    const values = { name: inputs.name.value.trim(), description: inputs.description.value.trim(), category: inputs.category.value.trim(),
      image_reference: inputs.image_reference.value, price_fcfa: Number(inputs.price_fcfa.value), is_available: inputs.is_available.checked };
    const invalid = [];
    function check(key, valid, text) {
      if (valid) return;
      inputs[key].setAttribute("aria-invalid", "true"); get(`${fieldIds[key]}-error`).textContent = text; invalid.push(key);
    }
    for (const [key, max] of [["name",120],["description",1000],["category",80]]) check(key, values[key].length > 0 && [...values[key]].length <= max, `Enter 1–${max} characters.`);
    check("price_fcfa", /^[0-9]+$/.test(inputs.price_fcfa.value) && Number.isInteger(values.price_fcfa) && values.price_fcfa >= 1 && values.price_fcfa <= 1000000, "Enter a whole FCFA price from 1 to 1000000.");
    check("image_reference", ["classic-burger","margherita-pizza","grilled-chicken","chicken-shawarma"].some(name => values.image_reference === `assets/images/${name}.jpg`), "Choose an existing local image.");
    if (invalid.length) {
      error.textContent = "Check the highlighted meal fields. No changes were saved."; error.hidden = false; inputs[invalid[0]].focus(); return;
    }
    write(editing, values);
  });
  get("meal-add").addEventListener("click", () => openEditor());
  get("meal-refresh").addEventListener("click", load);
  get("meal-cancel").addEventListener("click", () => { if (busy) return; form.hidden = true; editing = null; get("meal-add").focus(); });
  get("meal-delete-confirm").addEventListener("click", () => { if (deleting) write(deleting, null, true); });
  get("meal-delete-cancel").addEventListener("click", () => { if (busy) return; deleting = null; get("meal-delete-confirmation").hidden = true; get("meal-add").focus(); });
  window.addEventListener("quickbite:admin-ready", event => { request = event.detail.request; active = true; generation++; load(); });
  window.addEventListener("quickbite:admin-ended", () => {
    active = false; generation++; meals = []; editing = null; deleting = null;
    list.replaceChildren(); form.reset(); form.hidden = true; error.hidden = true;
    get("meal-admin-empty").hidden = true; get("meal-delete-confirmation").hidden = true;
    status.textContent = "Sign in again to manage meals."; controls();
  });
})();
