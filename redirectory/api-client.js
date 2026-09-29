(() => {
  const apiBaseUrl = "http://localhost:3000/api";
  const tokenStorageKey = "amityGreensAuthToken";
  const userStorageKey = "amityGreensAuthUser";

  const request = async (path, options = {}) => {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    const token = localStorage.getItem(tokenStorageKey);

    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(`${apiBaseUrl}${path}`, { ...options, headers });
    const payload = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(payload.error || "The request could not be completed.");
    }

    return payload;
  };

  window.amityGreensApi = {
    request,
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
