/* Browser code holds only a CSRF token in memory, never Supabase tokens. */
(() => {
  const form = document.getElementById("admin-login-form");
  const feedback = document.getElementById("admin-feedback");
  const errors = document.getElementById("admin-errors");
  const submit = document.getElementById("admin-submit");
  const signout = document.getElementById("admin-signout");
  let csrfToken;
  let busy = false;
  let expiryTimer;
  let requestQueue = Promise.resolve();
  // Share a queue with the overview so refresh/sign-out do not overlap on the server.
  function request(path, body, method) {
    const result = requestQueue.then(() => sendRequest(path, body, method));
    requestQueue = result.catch(() => {});
    return result;
  }
  async function sendRequest(path, body, method = body === undefined ? "GET" : "POST") {
    const response = await fetch(`/api/admin/${path}`, { method,
      credentials: "same-origin", cache: "no-store", headers: body === undefined ? {} : {
        "Content-Type": "application/json", ...(csrfToken ? { "X-CSRF-Token": csrfToken } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) });
    const data = await response.json();
    if (!response.ok) {
      if (!form && response.status === 401) {
        window.dispatchEvent(new Event("quickbite:admin-ended"));
        location.replace("admin-login.html?reason=expired");
      }
      throw new Error(data.error || "Administrator request failed. Please retry.");
    }
    return data;
  }
  function showError(message) {
    errors.hidden = false;
    errors.textContent = message;
    errors.focus();
  }
  async function initialize() {
    try {
      const data = await request(form ? "bootstrap" : "session", form ? {} : undefined);
      csrfToken = data.csrfToken;
      if (form) {
        feedback.textContent = new URLSearchParams(location.search).get("reason") === "expired"
          ? "Your administrator session expired or was revoked. Sign in again." : "Enter your administrator email and password.";
        submit.disabled = false;
      } else {
        feedback.textContent = "Administrator access verified. Sessions last at most one hour; sign in again after expiry.";
        signout.disabled = false;
        clearTimeout(expiryTimer);
        expiryTimer = setTimeout(() => {
          window.dispatchEvent(new Event("quickbite:admin-ended"));
          location.replace("admin-login.html?reason=expired");
        }, Math.max(0, data.expiresAt - Date.now()));
        window.dispatchEvent(new CustomEvent("quickbite:admin-ready", { detail: { request } }));
      }
    } catch (error) { showError(error.message); }
  }
  if (form) form.addEventListener("submit", async event => {
    event.preventDefault();
    if (busy || !csrfToken) return;
    errors.hidden = true;
    const email = document.getElementById("admin-email");
    const password = document.getElementById("admin-password");
    const invalid = [];
    for (const [input, message] of [[email, email.value.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()) ? "Enter a valid email address." : ""],
      [password, !password.value.length || password.value.length > 1024 ? "Enter your password (at most 1024 characters)." : ""]]) {
      document.getElementById(input === email ? "email-error" : "password-error").textContent = message;
      input.setAttribute("aria-invalid", String(Boolean(message)));
      if (message) invalid.push({ input, message });
    }
    if (invalid.length) {
      errors.hidden = false;
      errors.textContent = invalid.map(item => item.message).join(" ");
      invalid[0].input.focus();
      return;
    }
    busy = true; submit.disabled = true; feedback.textContent = "Signing in…";
    try {
      await request("login", { email: email.value.trim(), password: password.value });
      password.value = "";
      location.replace("admin.html");
    } catch (error) {
      password.value = "";
      feedback.textContent = "Sign-in was not completed.";
      showError(error.message);
    } finally { busy = false; submit.disabled = false; }
  });
  if (signout) signout.addEventListener("click", async () => {
    if (busy || !csrfToken) return;
    busy = true; signout.disabled = true; errors.hidden = true;
    try {
      const data = await request("logout", {});
      clearTimeout(expiryTimer);
      csrfToken = null;
      // Keep the revocation warning visible when the upstream logout was unavailable.
      feedback.textContent = data.message;
      signout.hidden = true;
      window.dispatchEvent(new Event("quickbite:admin-ended"));
    } catch (error) { showError(error.message); }
    finally { busy = false; signout.disabled = !csrfToken; }
  });
  // A restored browser-history document must recheck authorization as well.
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      window.dispatchEvent(new Event("quickbite:admin-ended"));
      initialize();
    }
  });
  initialize();
})();
