const MAX_HISTORY = 1000;
const MAX_LOGS = 50;

const history = [];
const recentLogs = [];

let totalRequests = 0;
let totalLatency = 0;

const statusCodes = {};

export function recordRequest(log) {
  totalRequests++;
  totalLatency += log.ms;

  statusCodes[log.status] =
    (statusCodes[log.status] || 0) + 1;

  const entry = {
    ...log,
    timestamp: Date.now(),
  };

  history.push(entry);

  if (history.length > MAX_HISTORY) {
    history.shift();
  }

  recentLogs.unshift(entry);

  if (recentLogs.length > MAX_LOGS) {
    recentLogs.pop();
  }
}

function percentile(values, p) {
  if (!values.length) return 0;

  const sorted = [...values].sort((a, b) => a - b);

  const index = Math.ceil((p / 100) * sorted.length) - 1;

  return sorted[Math.max(0, index)];
}

export function getMetrics() {
  const now = Date.now();

  const lastMinute = history.filter(
    (request) => request.timestamp > now - 60000
  );

  const latencies = history.map(
    (request) => request.ms
  );

  return {
    totalRequests,

    averageLatency: totalRequests
      ? Number((totalLatency / totalRequests).toFixed(2))
      : 0,

    p95: percentile(latencies, 95),

    p99: percentile(latencies, 99),

    requestsPerSecond: Number(
      (lastMinute.length / 60).toFixed(2)
    ),

    statusCodes: { ...statusCodes },

    recentLogs: [...recentLogs],
  };
}