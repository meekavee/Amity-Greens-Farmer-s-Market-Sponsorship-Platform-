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

      if (!token) {
        window.location.href = redirectPath;
        return false;
      }

      try {
        const result = await request("/me");
        localStorage.setItem(userStorageKey, JSON.stringify(result.user));

        if (requiredRole && result.user.role !== requiredRole) {
          localStorage.removeItem(tokenStorageKey);
          localStorage.removeItem(userStorageKey);
          window.location.href = redirectPath;
          return false;
        }

        return true;
      } catch {
        localStorage.removeItem(tokenStorageKey);
        localStorage.removeItem(userStorageKey);
        window.location.href = redirectPath;
        return false;
      }
    },
    redirectForRole: (user) => {
      window.location.href = user?.role === "organizer"
        ? "../organizer-pov/Dashboard.html"
        : "../sponsor-pov/frontpage.html";
    }
  };
})();
