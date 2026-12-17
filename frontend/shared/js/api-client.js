(() => {
  const apiBaseUrl = "http://localhost:3000/api";
  const tokenStorageKey = "amityGreensAuthToken";
  const userStorageKey = "amityGreensAuthUser";
  const dialogStyle = document.createElement("style");
  dialogStyle.textContent = `
    .amity-system-dialog {
      width: min(440px, calc(100vw - 32px));
      max-width: none;
      padding: 0;
      border: 1px solid #bf8d50;
      border-radius: 16px;
      color: #093349;
      background: #fffaf2;
      box-shadow: 0 24px 70px #06233266;
      font: 16px/1.5 system-ui, sans-serif;
    }
    .amity-system-dialog::backdrop {
      background: #062332a8;
      backdrop-filter: blur(3px);
    }
    .amity-system-dialog__header {
     background-color: #093349;
      padding: 20px 24px 12px;
      border-bottom: 1px solid #e8d7bd;
      text-align: center;
    }
    .amity-system-dialog__title {
      margin: 0;
      color: white;
      font-size: 1.15rem;
      font-weight: 700;
    }
    .amity-system-dialog__message {
      margin: 0;
      padding: 20px 24px;
      text-align: center;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .amity-system-dialog__actions {
      display: flex;
      justify-content: center;
      gap: 10px;
      padding: 0 24px 20px;
    }
    .amity-system-dialog__button {
      min-width: 92px;
      min-height: 30px;
      padding: 8px;
      border: 1px solid #093349;
      border-radius: 9px;
      color: #fffaf2;
      background: #093349;
      font: inherit;
      font-weight: 650;
      text-align: center;
      cursor: pointer;
      align-self: center;
    }
    .amity-system-dialog__button:hover {
      background: #062332;
    }
    .amity-system-dialog__button:focus-visible {
      outline: 3px solid #bf8d50;
      outline-offset: 3px;
    }
    .amity-system-dialog__button--secondary {
      color: #093349;
      background: #fffaf2;
    }
    .amity-system-dialog__button--secondary:hover {
      background: #f3e5cf;
    }
    @media (prefers-reduced-motion: no-preference) {
      .amity-system-dialog[open] {
        animation: amity-dialog-enter 140ms ease-out;
      }
      @keyframes amity-dialog-enter {
        from { opacity: 0; transform: translateY(8px) scale(.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
    }
  `;
  document.head.append(dialogStyle);

  let dialogQueue = Promise.resolve();
  const showSystemDialog = (message, needsConfirmation = false) => {
    const result = dialogQueue.then(() => new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "amity-system-dialog";
      dialog.setAttribute("aria-labelledby", "amity-system-dialog-title");

      const header = document.createElement("header");
      header.className = "amity-system-dialog__header";
      const title = document.createElement("h2");
      title.className = "amity-system-dialog__title";
      title.id = "amity-system-dialog-title";
      title.textContent = "Amity Greens";
      header.append(title);

      const body = document.createElement("p");
      body.className = "amity-system-dialog__message";
      body.textContent = String(message);

      const actions = document.createElement("div");
      actions.className = "amity-system-dialog__actions";
      if (needsConfirmation) {
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "amity-system-dialog__button amity-system-dialog__button--secondary";
        cancel.textContent = "Cancel";
        cancel.addEventListener("click", () => dialog.close("cancel"));
        actions.append(cancel);
      }

      const accept = document.createElement("button");
      accept.type = "button";
      accept.className = "amity-system-dialog__button";
      accept.textContent = needsConfirmation ? "Continue" : "OK";
      accept.addEventListener("click", () => dialog.close("confirm"));
      actions.append(accept);

      dialog.append(header, body, actions);
      dialog.addEventListener("close", () => {
        const confirmed = dialog.returnValue === "confirm";
        dialog.remove();
        resolve(needsConfirmation ? confirmed : undefined);
      }, { once: true });
      document.body.append(dialog);
      dialog.showModal();
      accept.focus();
    }));

    dialogQueue = result.then(() => undefined, () => undefined);
    return result;
  };

  window.amityGreensDialog = {
    alert: (message) => showSystemDialog(message),
    confirm: (message) => showSystemDialog(message, true)
  };
  window.alert = (message) => {
    void window.amityGreensDialog.alert(message);
  };

  const request = async (path, options = {}) => {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    const token = localStorage.getItem(tokenStorageKey);

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${apiBaseUrl}${path}`, { ...options, headers });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      const error = new Error(payload.error || "The request could not be completed.");
      error.status = response.status;
      error.code = payload.code;
      error.verificationRequired = payload.verificationRequired === true;
      error.verificationCodeStatus = payload.verificationCodeStatus;
      throw error;
    }

    return payload;
  };

   const download = async (path) => {
    const token = localStorage.getItem(tokenStorageKey);
    const response = await fetch(`${apiBaseUrl}${path}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || "The download could not be completed.");
    }

    return response.blob();
  };

  const getProfileImage = async () => {
    const token = localStorage.getItem(tokenStorageKey);
    if (!token) return null;

    const response = await fetch(`${apiBaseUrl}/profile/image`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new Error(payload.error || "The profile image could not be loaded.");
    }

    return URL.createObjectURL(await response.blob());
  };

  const uploadProfileImage = async (file) => {
    const allowedTypes = ["image/jpeg", "image/png", "image/webp"];
    if (!allowedTypes.includes(file.type)) {
      throw new Error("Choose a JPEG, PNG, or WebP image.");
    }
    if (file.size > 2 * 1024 * 1024) {
      throw new Error("Profile images must be no larger than 2 MB.");
    }

    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("The selected image could not be read."));
      reader.readAsDataURL(file);
    });
    const imageData = dataUrl.split(",", 2)[1];
    await request("/profile/image", {
      method: "PUT",
      body: JSON.stringify({ imageData, mimeType: file.type })
    });
  };

  window.amityGreensApi = {
    request,
    download,
    getProfileImage,
    uploadProfileImage,
    getToken: () => localStorage.getItem(tokenStorageKey),
    getUser: () => {
      try {
        return JSON.parse(localStorage.getItem(userStorageKey) || "null");
      } catch {
        return null;
      }
    },
    saveSession: ({ token, user }) => {
      localStorage.setItem(tokenStorageKey, token);
      localStorage.setItem(userStorageKey, JSON.stringify(user));
    },
    clearSession: () => {
      localStorage.removeItem(tokenStorageKey);
      localStorage.removeItem(userStorageKey);
    },
    requireSession: async (redirectPath, requiredRole = null) => {
      const token = localStorage.getItem(tokenStorageKey);
      document.documentElement.style.visibility = "hidden";

      if (!token) {
        window.location.replace(new URL(redirectPath, window.location.href).href);
        return false;
      }

      try {
        const result = await request("/me");
        localStorage.setItem(userStorageKey, JSON.stringify(result.user));

        if (requiredRole && result.user.role !== requiredRole) {
          localStorage.removeItem(tokenStorageKey);
          localStorage.removeItem(userStorageKey);
          window.location.replace(new URL(redirectPath, window.location.href).href);
          return false;
        }

        document.documentElement.style.visibility = "";
        return true;
      } catch {
        localStorage.removeItem(tokenStorageKey);
        localStorage.removeItem(userStorageKey);
        window.location.replace(new URL(redirectPath, window.location.href).href);
        return false;
      }
    },
    redirectForRole: (user) => {
      window.location.href = user?.role === "organizer"
        ? "../organizer-pov/Dashboard.html"
        : "../sponsor-pov/frontpage.html";
    }
  };

  const getProtectedPage = () => {
    if (window.location.pathname.includes("/organizer-pov/")) {
      return { role: "organizer", redirectPath: "../landing-page/landing-page.html" };
    }

    if (window.location.pathname.includes("/sponsor-pov/")) {
      return { role: "sponsor", redirectPath: "../landing-page/landing-page.html" };
    }

    return null;
  };

  document.addEventListener("click", async (event) => {
    const logoutControl = event.target.closest("[data-logout], .sign-out, .log-out");

    if (!logoutControl) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    document.documentElement.style.visibility = "hidden";

    try {
      if (window.amityGreensApi.getToken()) {
        await window.amityGreensApi.request("/auth/logout", { method: "POST" });
      }
    } catch {
      // Client-side sign-out must still complete if the API is unavailable.
    }

    window.amityGreensApi.clearSession();
    const destination = logoutControl.dataset.redirect || "../landing-page/landing-page.html";
    window.location.replace(new URL(destination, window.location.href).href);
  });

  window.addEventListener("pagehide", () => {
    if (getProtectedPage()) {
      document.documentElement.style.visibility = "hidden";
    }
  });

  window.addEventListener("pageshow", (event) => {
    const protectedPage = getProtectedPage();

    if (event.persisted && protectedPage) {
      window.amityGreensApi.requireSession(protectedPage.redirectPath, protectedPage.role);
    }
  });

  window.addEventListener("storage", (event) => {
    const protectedPage = getProtectedPage();

    if (event.key === tokenStorageKey && !event.newValue && protectedPage) {
      document.documentElement.style.visibility = "hidden";
      window.location.replace(new URL(protectedPage.redirectPath, window.location.href).href);
    }
  });
})();
