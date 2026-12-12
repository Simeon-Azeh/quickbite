// Keep the original dataset so later search/filter tasks can reuse it.
let meals = [];

const mealList = document.getElementById("meal-list");
const menuStatus = document.getElementById("menu-status");
const filterControls = document.getElementById("menu-filters");
const searchInput = document.getElementById("meal-search");
const categorySelect = document.getElementById("meal-category");
const clearFiltersButton = document.getElementById("clear-filters");
// Apply searches submitted from the homepage using the existing menu filters.
searchInput.value = window.location.search ? new URLSearchParams(window.location.search).get("q") || "" : "";
let hasLoadedMeals = false;
let isLoading = false;
const retryButton = document.getElementById("retry-menu");

// Build cards safely without interpreting meal text as HTML.
function renderMeals(dataset) {
  const cards = document.createDocumentFragment();

  for (const meal of dataset) {
    if (meal.is_available !== true) {
      continue;
    }

    const card = document.createElement("article");
    card.className = "meal-card";

    const image = document.createElement("img");
    image.className = "meal-card__image";
    image.src = meal.image_reference;
    image.alt = meal.name;
    image.width = 640;
    image.height = 480;
    image.loading = "lazy";

    const content = document.createElement("div");
    content.className = "meal-card__content";

    const name = document.createElement("h2");
    name.className = "meal-card__name";
    name.textContent = meal.name;

    const category = document.createElement("p");
    category.className = "meal-card__category";
    category.textContent = `Category: ${meal.category}`;

    const description = document.createElement("p");
    description.className = "meal-card__description";
    description.textContent = meal.description;

    const price = document.createElement("p");
    price.className = "meal-card__price";
    price.textContent = `${meal.price_fcfa} FCFA`;

    content.append(name, category, description, price);
    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.className = "button";
    addButton.textContent = "Add to Cart";
    addButton.setAttribute("aria-label", `Add ${meal.name} to cart`);
    addButton.addEventListener("click", function () {
      const result = QuickBiteCart.add(meal.id, meals);
      document.getElementById("cart-feedback").textContent = result.message;
    });
    content.append(addButton);
    card.append(image, content);
    cards.append(card);
  }

  // Replace previous cards, allowing the function to be reused without duplicates.
  mealList.replaceChildren(cards);
}

// Derive categories from available meals, keeping their original display names.
function populateCategories() {
  const allCategories = document.createElement("option");
  allCategories.value = "";
  allCategories.textContent = "All categories";
  categorySelect.replaceChildren(allCategories);

  const categories = new Set(
    meals.filter(meal => meal.is_available === true).map(meal => meal.category)
  );

  for (const category of categories) {
    const option = document.createElement("option");
    option.value = category;
    option.textContent = category;
    categorySelect.append(option);
  }
}

// Always start from the source data: filtering creates new arrays, not deletions.
function applyFilters() {
  if (!hasLoadedMeals) {
    return;
  }

  const availableMeals = meals.filter(meal => meal.is_available === true);
  const searchTerm = searchInput.value.trim().toLowerCase();
  const selectedCategory = categorySelect.value;
  const matchingMeals = availableMeals.filter(meal =>
    meal.name.toLowerCase().includes(searchTerm) &&
    (selectedCategory === "" || meal.category === selectedCategory)
  );

  renderMeals(matchingMeals);
  const count = matchingMeals.length;
  menuStatus.textContent = `${count} of ${availableMeals.length} available meals match your filters.`;

  if (availableMeals.length === 0) {
    menuStatus.textContent = "0 available meals. No meals are available right now.";
  } else if (count === 0) {
    menuStatus.textContent += " No meals match. Try another name or category, or select Clear filters.";
  }
}

// Input updates search as you type; change applies the selected category.
searchInput.addEventListener("input", applyFilters);
categorySelect.addEventListener("change", applyFilters);
clearFiltersButton.addEventListener("click", function () {
  searchInput.value = "";
  categorySelect.value = "";
  applyFilters();
});

retryButton.addEventListener("click", loadMeals);

async function loadMeals() {
  // A disabled button and this guard prevent concurrent retry requests.
  if (isLoading) {
    return;
  }
  const retryHadFocus = document.activeElement === retryButton;
  isLoading = true;
  hasLoadedMeals = false;
  filterControls.disabled = true;
  retryButton.disabled = true;
  mealList.replaceChildren();
  mealList.setAttribute("aria-busy", "true");
  menuStatus.textContent = "Loading meals. Please wait.";

  try {
    const dataset = await QuickBiteCatalogue.loadMeals();

    meals = dataset;
    populateCategories();
    hasLoadedMeals = true;
    filterControls.disabled = false;
    applyFilters();
    retryButton.hidden = true;
    if (retryHadFocus) {
      searchInput.focus();
    }
  } catch (error) {
    menuStatus.textContent = "We could not load the food menu. Please check your connection and try again.";
    retryButton.hidden = false;
    console.error("QuickBite menu loading failed:", error);
  } finally {
    isLoading = false;
    retryButton.disabled = false;
    mealList.setAttribute("aria-busy", "false");
  }
}

loadMeals();
