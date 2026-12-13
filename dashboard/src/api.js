
async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(100000),
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (
      response.status === 401 &&
      path.startsWith("/monitor/")
    ) {
      window.dispatchEvent(
        new Event("trafficpilot:unauthorized")
      );
    }

    const error = new Error(
      data.error ||
      `Request failed: HTTP ${response.status}`
    );

    error.status = response.status;
    throw error;
  }

  return data;
}

export const api = {
  login: (username, password) =>
    request("/auth/login", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        username,
        password,
      }),
    }),

  getSession: () =>
    request("/auth/session"),

  logout: () =>
    request("/auth/logout", {
      method: "POST",
    }),

  getHealth: () =>
    request("/monitor/health"),

  getServers: () =>
    request("/monitor/servers"),

  getCacheStats: () =>
    request("/monitor/cache/stats"),

  getMetrics: () =>
    request("/monitor/metrics"),

  getProducts: () =>
    request("/monitor/api/products"),

  clearCache: () =>
    request("/monitor/cache/products", {
      method: "DELETE",
    }),
};
