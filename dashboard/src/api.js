async function request(path, options = {}) {
  const response = await fetch(`/monitor${path}`, {
    ...options,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`Request failed: HTTP ${response.status}`);
  }

  return response.json();
}

export const api = {
  getHealth: () => request("/health"),

  getServers: () => request("/servers"),

  getCacheStats: () => request("/cache/stats"),

  getMetrics: () => request("/metrics"),

  getProducts: () => request("/api/products"),

  clearCache: () =>
    request("/cache/products", {
      method: "DELETE",
    }),
};