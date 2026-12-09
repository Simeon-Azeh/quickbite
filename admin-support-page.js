(() => {
  const button = document.getElementById("support-reviews-refresh");
  const list = document.getElementById("support-reviews-list");
  const feedback = document.getElementById("support-reviews-feedback");
  let request;
  window.addEventListener("quickbite:admin-ready", event => {
    request = event.detail.request;
    button.disabled = false;
  });
  window.addEventListener("quickbite:admin-ended", () => {
    request = null; button.disabled = true; list.replaceChildren(); feedback.textContent = "";
  });
  button.addEventListener("click", async () => {
    if (!request) return;
    button.disabled = true;
    feedback.textContent = "Loading review requests…";
    try {
      const data = await request("support-reviews");
      if (!request) return;
      list.replaceChildren(...data.reviews.map(row => {
        const item = document.createElement("li");
        item.textContent = `${row.reference} — ${row.category.replaceAll("_", " ")} — ${new Date(row.created_at).toLocaleString()}`;
        return item;
      }));
      feedback.textContent = data.reviews.length ? "Review requests loaded." : "No review requests.";
    } catch (error) { if (request) feedback.textContent = error.message; }
    finally { button.disabled = !request; }
  });
})();
