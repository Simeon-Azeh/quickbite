// An array stores multiple objects. Each object describes one meal.
// Names are strings, prices are numbers, and availability uses booleans.
const meals = [
  { name: "Classic Burger", price: 2500, available: true },
  { name: "Margherita Pizza", price: 4000, available: true },
  { name: "Grilled Chicken", price: 3000, available: true },
  { name: "Chicken Sharwarma", price: 2000, available: true }
];

// Variables store references to the HTML elements we want to use.
const mealList = document.getElementById("meal-list");
const mealSelect = document.getElementById("meal-select");
const quantityInput = document.getElementById("quantity");
const calculateButton = document.getElementById("calculate-btn");
const result = document.getElementById("result");

// A for...of loop visits each meal in the array.
for (const meal of meals) {
  // An if statement checks the meal's boolean availability value.
  if (meal.available) {
    const listItem = document.createElement("li");
    listItem.textContent = `${meal.name} — ${meal.price} FCFA`;
    mealList.appendChild(listItem);

    const option = document.createElement("option");
    option.value = meal.price;
    option.textContent = meal.name;
    mealSelect.appendChild(option);
  }
}

// A named function accepts two parameters and returns their product.
function calculateTotal(price, quantity) {
  return price * quantity;
}

// An event listener runs this function when the button is clicked.
calculateButton.addEventListener("click", function () {
  // Input values are strings; Number converts them into numbers.
  const price = Number(mealSelect.value);
  const quantity = Number(quantityInput.value);

  // Reject quantities that are not positive whole numbers.
  if (!Number.isInteger(quantity) || quantity <= 0) {
    result.textContent = "Please enter a positive whole number for quantity.";
    return;
  }

  if (mealSelect.value === "") {
    result.textContent = "Please choose a meal.";
    return;
  }

  const subtotal = calculateTotal(price, quantity);
  // A template literal combines text and a variable into a string.
  result.textContent = `Subtotal: ${subtotal} FCFA`;
});
