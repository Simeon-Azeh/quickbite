// Optional non-modal chat. Transcripts exist only in this page's memory.
(() => {
  const launcher = document.createElement("button");
  launcher.className = "support-launch";
  launcher.type = "button";
  launcher.textContent = "QuickBite support";
  launcher.setAttribute("aria-expanded", "false");
  launcher.setAttribute("aria-controls", "support-panel");
  const panel = document.createElement("section");
  panel.id = "support-panel";
  panel.className = "support-panel";
  panel.hidden = true;
  panel.setAttribute("aria-labelledby", "support-title");
  // Fixed template only. All customer/server content uses textContent below.
  panel.innerHTML = `<header><div><h2 id="support-title">QuickBite assistant</h2><span class="support-subtitle">AI menu help</span></div><button type="button" id="support-close" aria-label="Close support">✕</button></header>
    <div class="support-messages" role="log" aria-label="Support messages" aria-live="polite" aria-relevant="additions"></div>
    <div id="support-progress" class="support-typing" role="status" hidden><span class="support-dots" aria-hidden="true"><i></i><i></i><i></i></span><span id="support-progress-label">Assistant is typing</span></div>
    <div class="support-tools" aria-label="Order support"><button type="button" id="support-order">Check my order</button><button type="button" id="support-review" aria-expanded="false" aria-controls="support-review-form">Request human review</button></div>
    <form id="support-review-form" hidden><label for="support-category">Complaint category</label><select id="support-category"><option value="late_order">Late order</option><option value="incorrect_order">Incorrect order</option><option value="food_quality">Food quality</option><option value="other">Other</option></select><p>Save this category and your authorized order reference for administrator review? No live support or response time is promised.</p><div><button type="submit">Confirm request</button><button type="button" id="support-review-cancel">Cancel</button></div></form>
    <form id="support-form"><input aria-label="Message (maximum 500 characters)" id="support-input" placeholder="Ask about the menu…" maxlength="500" required autocomplete="off"><button type="submit" aria-label="Send message">Send</button></form>
    <p id="support-error" role="alert"></p>
    <details class="support-info"><summary>About this assistant</summary><p>Keep personal, login and payment details private. AI answers can be wrong. Check the menu for current prices and availability. No live human support. Orders, cancellations and refunds cannot be changed here.</p></details>`;
  document.body.append(launcher, panel);
  const find = selector => panel.querySelector(selector);
  const input = find("#support-input");
  const log = find(".support-messages");
  const review = find("#support-review-form");
  let csrf = "", guestCsrf = "", busy = false;
  function close() { panel.hidden = true; launcher.setAttribute("aria-expanded", "false"); launcher.focus(); }
  launcher.addEventListener("click", () => {
    if (!panel.hidden) return close();
    panel.hidden = false; launcher.setAttribute("aria-expanded", "true"); input.focus();
  });
  find("#support-close").addEventListener("click", close);
  panel.addEventListener("keydown", event => { if (event.key === "Escape") { event.preventDefault(); close(); } });
  function formatReply(element, text) {
    // Only **bold** is supported. Never interpret model output as HTML.
    if (!text.includes("**")) { element.textContent = text; return; }
    for (const part of text.split(/(\*\*[^*\n]+\*\*)/g)) {
      if (!part) continue;
      const bold = part.startsWith("**") && part.endsWith("**") && part.length > 4;
      const segment = document.createElement(bold ? "strong" : "span");
      segment.textContent = bold ? part.slice(2, -2) : part;
      element.append(segment);
    }
  }
  function message(label, text) {
    const row = document.createElement("p");
    row.className = label === "You" ? "support-bubble support-sent" : "support-bubble support-received";
    row.setAttribute("aria-label", label);
    const sender = document.createElement("span"); sender.className = "support-sender"; sender.textContent = label;
    const content = document.createElement("span");
    if (label === "AI assistant") formatReply(content, text);
    else content.textContent = text;
    row.append(sender, content);
    log.append(row);
    while (log.children.length > 40) log.firstElementChild.remove();
    log.scrollTop = log.scrollHeight;
  }
  message("Assistant", "Hi! What would you like to know about the menu?");
  async function send(path, body, token = csrf) {
    const response = await fetch(path, { method: "POST", credentials: "same-origin", cache: "no-store",
      headers: { "Content-Type": "application/json", ...(token ? { "X-CSRF-Token": token } : {}) },
      body: JSON.stringify(body), signal: AbortSignal.timeout(35000) });
    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || "Support is unavailable. Please retry later.");
      error.status = response.status;
      throw error;
    }
    return data;
  }
  function hideReview() {
    review.hidden = true;
    find("#support-review").setAttribute("aria-expanded", "false");
    if (!panel.hidden) find("#support-review").focus();
  }
  async function action(question, path = "", body = { message: question }) {
    if (busy) return;
    busy = true;
    find("#support-error").textContent = "";
    find("#support-progress").hidden = false;
    find("#support-progress").setAttribute("aria-label", path ? "Checking your request" : "Assistant is typing");
    find("#support-progress-label").textContent = path ? "Checking your request…" : "Assistant is typing";
    panel.querySelectorAll("form button, .support-tools button").forEach(button => { button.disabled = true; });
    if (question) message("You", question);
    try {
      if (!path && !csrf) { const session = await send("/api/support/chat/session", {}); csrf = session.csrfToken; }
      if (path && !guestCsrf) { const session = await send("/api/session", {}, ""); guestCsrf = session.csrfToken; }
      const data = await send(`/api/support/chat${path}`, body, path ? guestCsrf : csrf);
      if (path === "/order-status") message("Verified order status", `${data.order.reference}: ${data.order.status.replaceAll("_", " ")}`);
      else if (path === "/reviews") {
        if (data.saved !== true) throw new Error("Saving could not be confirmed. Please retry later.");
        message("QuickBite", data.message);
        hideReview();
      } else message(data.source === "ai" ? "AI assistant" : "QuickBite", data.message);
      if (!path && input.value.trim() === question) input.value = "";
    } catch (error) {
      if ([401, 403].includes(error.status)) { if (path) guestCsrf = ""; else csrf = ""; }
      find("#support-error").textContent = error.name === "TimeoutError" ? "Taking too long. Please try again." : path && error.status === 401 ? "Your order session has expired. Menu chat still works. Use checkout recovery for an uncertain order." : error.message;
    }
    finally {
      busy = false; find("#support-progress").hidden = true;
      panel.querySelectorAll("form button, .support-tools button").forEach(button => { button.disabled = false; });
      if (path === "/reviews" && review.hidden && !panel.hidden) find("#support-review").focus();
    }
  }
  find("#support-form").addEventListener("submit", event => { event.preventDefault(); if (input.value.trim()) return action(input.value.trim()); });
  find("#support-order").addEventListener("click", () => action("Check my order", "/order-status", {}));
  find("#support-review").addEventListener("click", () => {
    review.hidden = false;
    find("#support-review").setAttribute("aria-expanded", "true");
    find("#support-category").focus();
  });
  find("#support-review-cancel").addEventListener("click", hideReview);
  review.addEventListener("submit", event => {
    event.preventDefault();
    return action("Request human review", "/reviews", { category: find("#support-category").value, confirmed: true });
  });
})();
