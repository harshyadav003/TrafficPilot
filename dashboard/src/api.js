async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    cache: "no-store",
    signal: AbortSignal.timeout(100000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && (path.startsWith("/monitor/") || path.startsWith("/demo/"))) {
      window.dispatchEvent(new CustomEvent("trafficpilot:unauthorized", { detail: data }));
    }
    const error = new Error(data.error || `Request failed: HTTP ${response.status}`);
    error.status = response.status;
    error.code = data.code;
    error.retryAfterSeconds = data.retryAfterSeconds || Number(response.headers.get("Retry-After") || 0);
    throw error;
  }
  return data;
}

export const api = {
  login: (username, password) => request("/auth/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  }),
  startDemo: () => request("/auth/demo/start", { method: "POST" }),
  getSession: () => request("/auth/session"),
  logout: () => request("/auth/logout", { method: "POST" }),
  getHealth: () => request("/monitor/health"),
  getServers: () => request("/monitor/servers"),
  getCacheStats: () => request("/monitor/cache/stats"),
  getMetrics: () => request("/monitor/metrics"),
  getProducts: () => request("/monitor/api/products"),
  clearCache: () => request("/monitor/cache/products", { method: "DELETE" }),
  getDemoHealth: () => request("/demo/health"),
  getDemoServers: () => request("/demo/servers"),
  getDemoCacheStats: () => request("/demo/cache/stats"),
  getDemoMetrics: () => request("/demo/metrics"),
  getDemoProducts: () => request("/demo/api/products"),
  clearDemoCache: () => request("/demo/cache/products", { method: "DELETE" }),
  toggleDemoServer2: () => request("/demo/server2/toggle", { method: "POST" }),
};
