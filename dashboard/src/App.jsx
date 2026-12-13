
import { useState, useEffect, useCallback, useRef } from "react";

import {
  ShieldCheck,
  Server,
  Activity,
  Database,
  Zap,
  RefreshCw,
  AlertTriangle,
  Clock,
  Gauge,
  CheckCircle2,
  XCircle,
  BarChart3,
  Terminal,
  Layers,
  Play,
  Trash2,
} from "lucide-react";

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Legend,
} from "recharts";

import { api } from "./api";

const COLORS = [
  "#22c55e",
  "#3b82f6",
  "#f59e0b",
  "#ef4444",
  "#8b5cf6",
];

const benchmarkData = [
  { test: 1, MISS: 32.568, HIT: 49.446 },
  { test: 2, MISS: 18.699, HIT: 15.702 },
  { test: 3, MISS: 20.918, HIT: 3.886 },
  { test: 4, MISS: 14.486, HIT: 6.371 },
  { test: 5, MISS: 27.103, HIT: 10.943 },
  { test: 6, MISS: 15.393, HIT: 5.164 },
  { test: 7, MISS: 27.422, HIT: 5.844 },
  { test: 8, MISS: 12.317, HIT: 3.833 },
  { test: 9, MISS: 12.427, HIT: 5.270 },
  { test: 10, MISS: 25.353, HIT: 6.271 },
  { test: 11, MISS: 11.852, HIT: 6.022 },
  { test: 12, MISS: 14.700, HIT: 6.233 },
  { test: 13, MISS: 27.272, HIT: 25.117 },
  { test: 14, MISS: 16.997, HIT: 7.334 },
  { test: 15, MISS: 32.416, HIT: 5.670 },
  { test: 16, MISS: 20.103, HIT: 11.921 },
  { test: 17, MISS: 52.097, HIT: 5.685 },
  { test: 18, MISS: 38.534, HIT: 4.433 },
  { test: 19, MISS: 25.712, HIT: 5.089 },
  { test: 20, MISS: 21.687, HIT: 17.835 },
];

const tooltipStyle = {
  backgroundColor: "#15171d",
  border: "1px solid #334155",
  borderRadius: "10px",
  color: "#e2e8f0",
};

function MetricCard({
  title,
  value,
  subtitle,
  icon: Icon,
  color,
}) {
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-400">
          {title}
        </p>

        <Icon size={21} className={color} />
      </div>

      <h2 className="mt-4 text-3xl font-bold text-white">
        {value}
      </h2>

      <p className="mt-2 text-xs text-slate-500">
        {subtitle}
      </p>
    </div>
  );
}

function Panel({ title, icon: Icon, children }) {
  return (
    <section className="min-w-0 rounded-2xl border border-slate-800 bg-slate-900/40 p-6">
      <div className="mb-6 flex items-center gap-3">
        <Icon size={20} className="text-blue-400" />

        <h3 className="text-lg font-semibold text-white">
          {title}
        </h3>
      </div>

      {children}
    </section>
  );
}

function EmptyState({ message }) {
  return (
    <div className="flex h-60 items-center justify-center text-sm text-slate-500">
      {message}
    </div>
  );
}

function formatDemoTime(ms) {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function Dashboard({ onHome, guest = false, demoSession = null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!guest) return; const timer = setInterval(() => setNow(Date.now()), 250); return () => clearInterval(timer); }, [guest]);
  const [liveHealth, setHealth] = useState(null);
  const [liveServers, setServers] = useState([]);
  const [liveCache, setCache] = useState(null);
  const [liveMetrics, setMetrics] = useState(null);

  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState(null);

  const [actionMessage, setActionMessage] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const refreshing = useRef(false);
const [isRefreshing, setIsRefreshing] = useState(false);

  // =====================================
  // FETCH LIVE MONITORING DATA
  // =====================================

  const refresh = useCallback(async () => {
    if (refreshing.current) return;

  refreshing.current = true;
setIsRefreshing(true);

    try {
      const [
        healthData,
        serverData,
        cacheData,
        metricsData,
      ] = guest ? await Promise.all([
        api.getDemoHealth(),
        api.getDemoServers(),
        api.getDemoCacheStats(),
        api.getDemoMetrics(),
      ]) : await Promise.all([
        api.getHealth(),
        api.getServers(),
        api.getCacheStats(),
        api.getMetrics(),
      ]);

      setHealth(healthData);
      setServers(serverData);
      setCache(cacheData);
      setMetrics(metricsData);

      setLastUpdated(new Date());
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
     refreshing.current = false;
setIsRefreshing(false);
    }
  }, [guest]);

  // =====================================
  // AUTOMATIC POLLING
  // =====================================

  useEffect(() => {
    let active = true;
    let timer;

    async function poll() {
      await refresh();

      if (active) {
        timer = setTimeout(poll, 5000);
      }
    }

    poll();

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [refresh, guest]);

  // =====================================
  // INTERACTIVE TESTING
  // =====================================

  async function sendTestRequest() {
    setActionBusy(true);
    setActionMessage("");

    try {
      const data = guest ? await api.getDemoProducts() : await api.getProducts();

      setActionMessage(
        `Success | Source: ${data.source} | ` +
        `Original backend: ${data.servedBy} | ` +
        `Products: ${Array.isArray(data.products) ? data.products.length : 0}`
      );
    } catch (err) {
      setActionMessage(`Request failed: ${err.message}`);
    } finally {
      setActionBusy(false);
      await refresh();
    }
  }

  async function clearProductsCache() {
    setActionBusy(true);
    setActionMessage("");

    try {
      const result = guest ? await api.clearDemoCache() : await api.clearCache();

      setActionMessage(result.message);
    } catch (err) {
      setActionMessage(`Cache error: ${err.message}`);
    } finally {
      setActionBusy(false);
      await refresh();
    }
  }

  async function testDemoRateLimit() {
    if (!guest || actionBusy) return;
    setActionBusy(true);
    setActionMessage("Sending eight real requests against your demo token bucket...");
    try {
      const outcomes = await Promise.allSettled(Array.from({ length: 8 }, () => api.getDemoProducts()));
      const successful = outcomes.filter(o => o.status === "fulfilled").length;
      const limited = outcomes.filter(o => o.status === "rejected" && o.reason?.status === 429).length;
      setActionMessage(`${successful} succeeded · ${limited} rate-limited (HTTP 429). Your demo metrics are updated.`);
    } catch (err) {
      setActionMessage(`Rate-limit test failed: ${err.message}`);
    } finally {
      setActionBusy(false);
      await refresh();
    }
  }

  async function toggleDemoFailure() {
    if (!guest || actionBusy) return;
    setActionBusy(true);
    try {
      const result = await api.toggleDemoServer2();
      setActionMessage(`${result.message}. Actual backend health is unchanged.`);
    } catch (err) {
      setActionMessage(`Demo fault test failed: ${err.message}`);
    } finally {
      setActionBusy(false);
      await refresh();
    }
  }

  // =====================================
  // DERIVED METRICS
  // =====================================

  const health = liveHealth;
  const servers = liveServers;
  const cache = liveCache;
  const metrics = liveMetrics;
  const timeLeft = guest && demoSession ? Math.max(0, demoSession.clientDeadline - now) : 0;
  const virtualFailure = guest && servers.some(server => server.demoFaultInjected);

  const healthyServers = servers.filter(
    (server) => server.healthy
  ).length;

  const openCircuits = servers.filter(
    (server) =>
      server.circuitBreaker.state === "OPEN"
  ).length;

  const recentLogs = metrics?.recentLogs ?? [];

  const latencyData = [...recentLogs]
    .reverse()
    .map((log, index) => ({
      request: index + 1,
      latency: log.ms,
      status: log.status,
      time: new Date(
        log.timestamp
      ).toLocaleTimeString(),
    }));

  const statusData = Object.entries(
    metrics?.statusCodes ?? {}
  ).map(([status, count]) => ({
    name: `HTTP ${status}`,
    value: count,
    status: Number(status),
  }));

  const cacheData = [
    {
      name: "HIT",
      value: cache?.hits ?? 0,
    },
    {
      name: "MISS",
      value: cache?.misses ?? 0,
    },
  ];

  const successfulRequests = statusData
    .filter(
      (item) =>
        item.status >= 200 && item.status < 300
    )
    .reduce(
      (sum, item) => sum + item.value,
      0
    );

  const successRate = metrics?.totalRequests
    ? (
        successfulRequests /
        metrics.totalRequests *
        100
      ).toFixed(2) + "%"
    : "--";

  return (
    <div className="tp-dashboard min-h-screen">

      {/* HEADER */}

      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 backdrop-blur">

       <div className="mx-auto flex max-w-[1440px] min-h-[76px] flex-wrap items-center justify-between gap-4 px-6 py-2">
          <div className="flex items-center gap-3">

           <img
  src="/logo.png"
  alt="TrafficPilot"
  className="h-[65px] w-auto object-contain shrink-0"
/>

            <div>
              <h1 className="text-xl font-bold tracking-widest text-white">
                TrafficPilot
              </h1>

              <p className="text-xs text-slate-500">
                Traffic Management Console
              </p>
            </div>

          </div>

          <div className="flex items-center gap-3">
            <button className="tp-secondary" onClick={onHome}>← Home</button>
            <span className={`rounded-full px-3 py-1 text-xs ${
              error
                ? "bg-red-500/10 text-red-400"
                : health
                ? "bg-emerald-500/10 text-emerald-400"
                : "bg-slate-800 text-slate-400"
            }`}>

              {error
                ? "MONITORING ERROR"
                : health
                ? (guest ? "LIVE DEMO ACTIVE" : "GATEWAY ONLINE")
                : "CONNECTING"}

            </span>

           <button
  onClick={refresh}
  disabled={isRefreshing}
  aria-label="Refresh dashboard"
  title="Refresh dashboard"
  className="rounded-lg border border-slate-700 p-2 hover:bg-slate-800 disabled:opacity-50"
>
  <RefreshCw
    size={18}
    className={isRefreshing ? "animate-spin" : ""}
  />
</button>

          </div>

        </div>

      </header>

      <main className="mx-auto max-w-[1600px] space-y-8 px-6 py-8">

        {guest && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-blue-500/30 bg-blue-500/5 p-4 text-blue-200">
            <div>
              <strong className="block">LIVE DEMO · Real backend, session-isolated controls</strong>
              <p className="mt-1 text-xs text-slate-400">API, Redis and PostgreSQL are real. Demo cache, request metrics and fault injection are isolated; production settings remain unchanged.</p>
            </div>
            <div className="text-right" aria-live="polite">
              <span className="block text-xs text-slate-400">Session time remaining</span>
              <strong className={`font-mono text-3xl ${timeLeft <= 30000 ? "text-red-400" : "text-yellow-300"}`}>{formatDemoTime(timeLeft)}</strong>
            </div>
          </div>
        )}
        {/* TITLE */}

        <div>
          <h2 className="text-3xl font-bold text-white">
            Infrastructure Overview
          </h2>

          <p className="mt-2 text-sm text-slate-400">
            {guest ? "Live traffic generated in your own isolated demo session" : "Live infrastructure, traffic and performance analytics"}
          </p>
        </div>

        {loading && (
          <p className="text-blue-400">
            Connecting to TrafficPilot...
          </p>
        )}

        {error && (
          <div className="flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-400">
            <AlertTriangle size={20} />

            Monitoring unavailable: {error}.
            Displayed metrics may be stale.
          </div>
        )}


        {/* INFRASTRUCTURE METRICS */}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">

          <MetricCard
            title="Healthy Servers"
            value={servers.length
              ? `${healthyServers}/${servers.length}`
              : "--"}
            subtitle="Upstream health checks"
            icon={Server}
            color="text-emerald-400"
          />

          <MetricCard
            title="Cache Hit Rate"
            value={cache?.hitRate ?? "--"}
            subtitle="Successful cache lookups"
            icon={Zap}
            color="text-yellow-400"
          />

          <MetricCard
            title="Redis Status"
            value={cache
              ? cache.connected
                ? "Online"
                : "Offline"
              : "--"}
            subtitle={guest ? "Live Redis · isolated key space" : "Cache infrastructure"}
            icon={Database}
            color="text-red-400"
          />

          <MetricCard
            title="Open Circuits"
            value={servers.length ? openCircuits : "--"}
            subtitle="Circuit breaker protection"
            icon={Activity}
            color="text-blue-400"
          />

        </div>

        {/* TRAFFIC METRICS */}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">

          <MetricCard
            title="Total API Requests"
            value={metrics?.totalRequests ?? "--"}
            subtitle={guest ? "During this live demo" : "Since gateway startup"}
            icon={Activity}
            color="text-blue-400"
          />

          <MetricCard
            title="Throughput"
            value={metrics
              ? `${metrics.requestsPerSecond} RPS`
              : "--"}
            subtitle="Last 60 seconds average"
            icon={Zap}
            color="text-yellow-400"
          />

          <MetricCard
            title="Average Latency"
            value={metrics
              ? `${metrics.averageLatency} ms`
              : "--"}
            subtitle="Gateway processing duration"
            icon={Clock}
            color="text-purple-400"
          />

          <MetricCard
            title="Success Rate"
            value={successRate}
            subtitle="HTTP 2xx responses"
            icon={CheckCircle2}
            color="text-emerald-400"
          />

        </div>

        {/* UPSTREAM INFRASTRUCTURE */}

        <Panel title="Upstream Infrastructure" icon={Server}>

          <div className="grid gap-4 md:grid-cols-3">

            {servers.map((server, index) => (
              <div
                key={server.url}
                className="rounded-xl border border-slate-800 bg-slate-950/70 p-5"
              >

                <div className="flex items-center justify-between">

                  <Server
                    size={28}
                    className={server.healthy
                      ? "text-emerald-400"
                      : "text-red-400"}
                  />

                  {server.healthy ? (
                    <CheckCircle2
                      size={20}
                      className="text-emerald-400"
                    />
                  ) : (
                    <XCircle
                      size={20}
                      className="text-red-400"
                    />
                  )}

                </div>

                <h4 className="mt-4 text-lg font-semibold">
                  Server-{index + 1}
                </h4>

                <p className="mt-1 text-xs text-slate-500">
                  {server.url}
                </p>

                <div className="mt-5 space-y-3 text-sm">

                  <div className="flex justify-between">

                    <span className="text-slate-400">
                      Health
                    </span>

                    <span className={server.healthy
                      ? "text-emerald-400"
                      : "text-red-400"}>

                      {server.healthy
                        ? "Healthy"
                        : "Unhealthy"}

                    </span>

                  </div>

                  <div className="flex justify-between">

                    <span className="text-slate-400">
                      Health failures
                    </span>

                    <span>{server.failures}</span>

                  </div>

                  <div className="flex justify-between">

                    <span className="text-slate-400">
                      Circuit
                    </span>

                    <span className={
                      server.circuitBreaker.state === "CLOSED"
                        ? "text-emerald-400"
                        : server.circuitBreaker.state === "OPEN"
                        ? "text-red-400"
                        : "text-yellow-400"
                    }>

                      {server.circuitBreaker.state}

                    </span>

                  </div>

                  <div className="flex justify-between">

                    <span className="text-slate-400">
                      Request failures
                    </span>

                    <span>
                      {server.circuitBreaker.failures}
                    </span>

                  </div>

                  <div className="flex justify-between">

                    <span className="text-slate-400">
                      Retry after
                    </span>

                    <span>
                      {(
                        server.circuitBreaker.retryAfterMs /
                        1000
                      ).toFixed(1)}s
                    </span>

                  </div>

                </div>

              </div>
            ))}

          </div>

        </Panel>

        {/* LATENCY ANALYTICS */}

        <Panel title={guest ? "Your Live Demo Latency" : "Live Request Latency"} icon={Gauge}>

          <div className="mb-6 grid grid-cols-2 gap-4">

            <div className="rounded-xl bg-slate-950 p-4">

              <p className="text-sm text-slate-400">
                P95 Latency
              </p>

              <p className="mt-2 text-2xl font-bold text-yellow-400">
                {metrics ? `${metrics.p95} ms` : "--"}
              </p>

            </div>

            <div className="rounded-xl bg-slate-950 p-4">

              <p className="text-sm text-slate-400">
                P99 Latency
              </p>

              <p className="mt-2 text-2xl font-bold text-red-400">
                {metrics ? `${metrics.p99} ms` : "--"}
              </p>

            </div>

          </div>

          {latencyData.length ? (

            <ResponsiveContainer width="100%" height={300}>

              <AreaChart data={latencyData}>

                <defs>
                  <linearGradient
                    id="latencyGradient"
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop
                      offset="0%"
                      stopColor="#3b82f6"
                      stopOpacity={0.4}
                    />

                    <stop
                      offset="100%"
                      stopColor="#3b82f6"
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>

                <CartesianGrid
                  stroke="#282b35"
                  strokeDasharray="3 3"
                />

                <XAxis
                  dataKey="request"
                  stroke="#64748b"
                />

                <YAxis
                  stroke="#64748b"
                  unit=" ms"
                />

                <Tooltip
                  contentStyle={tooltipStyle}
                />

                <Area
                  type="monotone"
                  dataKey="latency"
                  name="Latency (ms)"
                  stroke="#a6b9ff"
                  strokeWidth={2}
                  fill="url(#latencyGradient)"
                  isAnimationActive={false}
                />

              </AreaChart>

            </ResponsiveContainer>

          ) : (
            <EmptyState message="Send API requests to populate the latency chart." />
          )}

          <p className="mt-3 text-xs text-slate-500">
            Latest 50 completed API requests.
            Percentiles use up to 1,000 recent requests.
          </p>

        </Panel>

        {/* DISTRIBUTION CHARTS */}

        <div className="grid gap-6 lg:grid-cols-2">

          <Panel
            title="HTTP Status Distribution"
            icon={BarChart3}
          >

            {statusData.length ? (

              <ResponsiveContainer width="100%" height={280}>

                <PieChart>

                  <Pie
                    data={statusData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={65}
                    outerRadius={100}
                    paddingAngle={3}
                    isAnimationActive={false}
                  >

                    {statusData.map((entry, index) => (
                      <Cell
                        key={entry.name}
                        fill={
                          entry.status < 300
                            ? "#22c55e"
                            : entry.status < 400
                            ? "#3b82f6"
                            : entry.status < 500
                            ? "#f59e0b"
                            : COLORS[3 + index % 2]
                        }
                      />
                    ))}

                  </Pie>

                  <Tooltip contentStyle={tooltipStyle} />

                  <Legend />

                </PieChart>

              </ResponsiveContainer>

            ) : (
              <EmptyState message="No API requests recorded." />
            )}

          </Panel>

          <Panel
            title="Cache HIT vs MISS"
            icon={Database}
          >

            {cacheData.some((item) => item.value > 0) ? (

              <ResponsiveContainer width="100%" height={280}>

                <PieChart>

                  <Pie
                    data={cacheData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={65}
                    outerRadius={100}
                    paddingAngle={3}
                    isAnimationActive={false}
                  >

                    <Cell fill="#22c55e" />
                    <Cell fill="#f59e0b" />

                  </Pie>

                  <Tooltip contentStyle={tooltipStyle} />

                  <Legend />

                </PieChart>

              </ResponsiveContainer>

            ) : (
              <EmptyState message="No cache activity recorded." />
            )}

          </Panel>

        </div>

        {/* CACHE COUNTERS */}

        <Panel title="Redis Cache Analytics" icon={Layers}>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">

            {[
              ["Cache Hits", cache?.hits, "text-emerald-400"],
              ["Cache Misses", cache?.misses, "text-yellow-400"],
              ["Cache Writes", cache?.writes, "text-blue-400"],
              ["Cache Errors", cache?.errors, "text-red-400"],
            ].map(([label, value, color]) => (

              <div
                key={label}
                className="rounded-xl bg-slate-950/70 p-5"
              >

                <p className="text-sm text-slate-400">
                  {label}
                </p>

                <p className={`mt-3 text-3xl font-bold ${color}`}>
                  {value ?? "--"}
                </p>

              </div>

            ))}

          </div>

          <div className="mt-6">

            <div className="mb-2 flex justify-between text-sm">

              <span className="text-slate-400">
                Cache hit rate
              </span>

              <span className="text-emerald-400">
                {cache?.hitRate ?? "--"}
              </span>

            </div>

            <div className="h-3 overflow-hidden rounded-full bg-slate-800">

              <div
                className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                style={{
                  width: `${Math.min(
                    100,
                    Math.max(
                      0,
                      parseFloat(cache?.hitRate) || 0
                    )
                  )}%`,
                }}
              />

            </div>

          </div>

        </Panel>

        {/* HISTORICAL BENCHMARK */}

        <Panel
          title="Historical Performance Benchmark"
          icon={BarChart3}
        >

          <p className="mb-5 text-sm text-slate-400">
            Recorded PostgreSQL and Redis benchmark.
            20 validated request pairs. Not live measurements.
          </p>

          <div className="mb-6 grid gap-4 sm:grid-cols-3">

            {[
              ["Average MISS", "23.40 ms", "text-yellow-400"],
              ["Average HIT", "10.40 ms", "text-emerald-400"],
              ["Latency Reduction", "55.55%", "text-blue-400"],
            ].map(([label, value, color]) => (

              <div
                key={label}
                className="rounded-xl bg-slate-950 p-5"
              >

                <p className="text-sm text-slate-400">
                  {label}
                </p>

                <p className={`mt-3 text-3xl font-bold ${color}`}>
                  {value}
                </p>

              </div>

            ))}

          </div>

          <ResponsiveContainer width="100%" height={320}>

            <BarChart data={benchmarkData}>

              <CartesianGrid
                stroke="#282b35"
                strokeDasharray="3 3"
              />

              <XAxis
                dataKey="test"
                stroke="#64748b"
              />

              <YAxis
                stroke="#64748b"
                unit=" ms"
              />

              <Tooltip contentStyle={tooltipStyle} />

              <Legend />

              <Bar
                dataKey="MISS"
                fill="#f59e0b"
                radius={[4, 4, 0, 0]}
              />

              <Bar
                dataKey="HIT"
                fill="#22c55e"
                radius={[4, 4, 0, 0]}
              />

            </BarChart>

          </ResponsiveContainer>

        </Panel>

        {/* TESTING CONTROLS */}

        <Panel title={guest ? "Live Demo Controls" : "Interactive API Testing"} icon={Terminal}>

          <div className="flex flex-wrap gap-3">

            <button
              onClick={sendTestRequest}
              disabled={actionBusy}
              className="flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
            >

              <Play size={16} />

              Send API Request

            </button>

            <button
              onClick={clearProductsCache}
              disabled={actionBusy}
              className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-3 text-sm text-red-400 hover:bg-red-500/20 disabled:opacity-50"
            >

              <Trash2 size={16} />

              {guest ? "Clear My Demo Cache" : "Clear Products Cache"}

            </button>

            {guest && (
              <>
                <button onClick={testDemoRateLimit} disabled={actionBusy}
                  className="tp-secondary disabled:opacity-50">Test Rate Limiting (8 Requests)</button>
                <button onClick={toggleDemoFailure} disabled={actionBusy}
                  className="tp-secondary disabled:opacity-50">
                  {virtualFailure ? "Restore Demo Server 2" : "Inject Demo Server 2 Failure"}
                </button>
              </>
            )}
          </div>
          {guest && <p className="mt-3 text-xs text-slate-400">These are real upstream reads. Failure injection only excludes Server 2 from your demo's routing; no physical server is stopped. Send requests to see failover. Rate limiting applies to this demo session.</p>}

          {actionMessage && (

            <div className="mt-5 rounded-xl bg-slate-950 p-4 font-mono text-sm text-slate-300">

              {actionMessage}

            </div>

          )}

        </Panel>
        {/* REQUEST LOGS */}

        <Panel title={guest ? "My Demo Request Logs" : "Recent Request Logs"} icon={Terminal}>

          <div className="overflow-x-auto">

            <table className="w-full min-w-[850px] text-left text-sm">

              <thead className="border-b border-slate-800 text-xs uppercase text-slate-500">

                <tr>

                  {[
                    "Time",
                    "Method",
                    "Endpoint",
                    "Status",
                    "Cache",
                    "Upstream",
                    "Attempts",
                    "Latency",
                  ].map((column) => (

                    <th key={column} className="px-3 py-4">

                      {column}

                    </th>

                  ))}

                </tr>

              </thead>

              <tbody>

                {recentLogs.map((log) => (

                  <tr
                    key={log.id}
                    className="border-b border-slate-800/60 hover:bg-slate-800/30"
                  >

                    <td className="px-3 py-4 text-slate-400">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </td>

                    <td className="px-3 py-4 text-blue-400">
                      {log.method}
                    </td>

                    <td className="px-3 py-4 font-mono">
                      {log.path}
                    </td>

                    <td className="px-3 py-4">

                      <span className={`rounded-md px-2 py-1 ${
                        log.status < 300
                          ? "bg-emerald-500/10 text-emerald-400"
                          : log.status < 500
                          ? "bg-yellow-500/10 text-yellow-400"
                          : "bg-red-500/10 text-red-400"
                      }`}>

                        {log.status}

                      </span>

                    </td>

                    <td className={`px-3 py-4 ${
                      log.cache === "HIT"
                        ? "text-emerald-400"
                        : "text-yellow-400"
                    }`}>

                      {log.cache ?? "--"}

                    </td>

                    <td className="px-3 py-4 text-slate-400">
                      {log.upstream ?? "--"}
                    </td>

                    <td className="px-3 py-4">
                      {log.attempts}
                    </td>

                    <td className="px-3 py-4 font-mono">
                      {log.ms} ms
                    </td>

                  </tr>

                ))}

              </tbody>

            </table>

            {!recentLogs.length && (

              <p className="py-10 text-center text-slate-500">

                No API requests recorded yet.

              </p>

            )}

          </div>

        </Panel>
        {/* FOOTER */}

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 py-5 text-xs text-slate-500">

          <span>
            TrafficPilot v{health?.version ?? "--"}
          </span>

          <span className="flex items-center gap-2">

            <Clock size={14} />

            Last updated: {
              guest ? new Date(now).toLocaleTimeString() :
              lastUpdated
                ? lastUpdated.toLocaleTimeString()
                : "--"
            }

          </span>

          <span>
            Automatic refresh every 5 seconds
          </span>

        <span>© 2026 TrafficPilot. Developed by Harsh Yadav.</span>
        </footer>

      </main>

    </div>
  );
}


function Home({ onOpen }) {
  const [glowActive, setGlowActive] = useState(false);
  function activateGlow(event) {
    event.preventDefault();
    setGlowActive(true);
    document.getElementById("architecture")?.scrollIntoView({ block: "nearest" });
  }
  return (
    <div className="tp-home">
      <header className="tp-nav"><div className="tp-wrap tp-nav-inner">
        <a className="tp-brand" href="#product">
  <img
    src="/logo.png"
    alt="TrafficPilot"
    className="h-[56px] w-auto object-contain shrink-0"
  />
  <span className="text-white">TrafficPilot</span>
</a>
        <nav><a href="#product">Product</a><a href="#architecture" onClick={activateGlow}>How it works</a><a href="#features">Features</a></nav>
        <button className="tp-primary" onClick={onOpen}>Open dashboard →</button>
      </div></header>
      <section className="tp-hero" id="product"><div className="tp-glow" aria-hidden="true"/><div className="tp-wrap tp-hero-grid">
        <div><p className="tp-eyebrow">API INFRASTRUCTURE, SIMPLIFIED</p><h1>One gateway.<br/>Reliable APIs.</h1><p className="tp-lead">Route requests, protect your services and monitor performance — all from one place.</p><div className="tp-actions"><button className="tp-primary" onClick={onOpen}>Explore dashboard</button><a className="tp-secondary" href="#architecture" onClick={activateGlow}>How it works</a></div></div>
        <div className={`tp-architecture${glowActive ? " glow-active" : ""}`} id="architecture"><h3>How your requests flow</h3><div className="tp-client">Your application ↓</div><div className="tp-gateway">TrafficPilot · Route &amp; protect</div><div className="tp-servers">{[1,2,3].map(n=><div key={n}><strong>Server {n}</strong><small>Upstream service</small></div>)}</div><p>Redis cache · PostgreSQL database</p></div>
      </div></section>
      <section className="tp-features" id="features"><div className="tp-wrap"><h2>Everything your APIs need to stay reliable.</h2><p>A practical toolkit for managing backend traffic.</p><div className="tp-feature-grid">{[["Distribute traffic","Balance requests across multiple backend servers."],["Protect services","Limit excessive requests and isolate failing servers."],["Respond faster","Cache repeated responses and monitor API performance."]].map(([title,description],i)=><article key={title}><span>0{i+1}</span><h3>{title}</h3><p>{description}</p></article>)}</div></div></section>
      <section className="tp-cta"><div className="tp-wrap"><h2>See your infrastructure in action.</h2><p>Explore server health, live requests and cache performance.</p><button className="tp-secondary" onClick={onOpen}>Open monitoring dashboard →</button></div></section>
<footer className="tp-footer">
  <div className="tp-wrap">
    <img
      src="/logo.png"
      alt="TrafficPilot"
      className="h-[85px] w-auto object-contain"
    />

    <p>Built for developers. Designed for reliability.</p>

    <small>© 2026 TrafficPilot. Developed by Harsh Yadav.</small>
  </div>
</footer>
    </div>
  );
}


function Login({ onSuccess, onHome, onGuest, demoNotice = "", cooldownUntil = 0 }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [demoClock, setDemoClock] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setDemoClock(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const demoCoolingDown = demoClock < cooldownUntil;

  async function handleDemo() {
    if (loading || demoCoolingDown) return;
    setLoading(true);
    setError("");
    try {
      await onGuest();
    } catch (err) {
      setError(err.status === 429 ? "Demo access has already been used. Try again after the 24-hour cooldown." : err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(event) {
    event.preventDefault();

    if (loading) return;

    setLoading(true);
    setError("");

    try {
      await api.login(username.trim(), password);
      setPassword("");
      onSuccess();
    } catch (err) {
      setError(
        err.status === 429
          ? "Too many attempts. Please try again later."
          : err.message
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="tp-login-page">

      <div className="tp-login-ambient" />

      <button
        className="tp-login-back"
        onClick={onHome}
      >
        ← Back to home
      </button>

      <div className="tp-login-card">

        <div className="tp-login-brand">
          <img
            src="/logo.png"
            alt="TrafficPilot"
          />
          <span>TrafficPilot</span>
        </div>

        <div className="tp-login-heading">
          <span className="tp-login-eyebrow">
            INFRASTRUCTURE CONSOLE
          </span>

          <h1>Welcome back.</h1>

          <p>
            Sign in to take control of your traffic.
          </p>
        </div>

        <form
          className="tp-login-form"
          onSubmit={handleLogin}
        >

          <label htmlFor="login-username">
            Username
          </label>

          <input
            id="login-username"
            type="text"
            placeholder="Enter your username"
            autoComplete="username"
            value={username}
            onChange={e => setUsername(e.target.value)}
            required
            disabled={loading}
          />

          <label htmlFor="login-password">
            Password
          </label>

          <div className="tp-password-wrapper">

            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              placeholder="Enter your password"
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              disabled={loading}
            />

            <button
              type="button"
              className="tp-password-toggle"
              onClick={() => setShowPassword(v => !v)}
              aria-label={
                showPassword
                  ? "Hide password"
                  : "Show password"
              }
            >
              {showPassword ? "Hide" : "Show"}
            </button>

          </div>

          {error && (
            <div
              className="tp-login-error"
              role="alert"
            >
              {error}
            </div>
          )}

          <button
            className="tp-login-submit"
            type="submit"
            disabled={loading}
          >
            {loading ? (
              <>
                <span className="tp-login-spinner" />
                Authenticating...
              </>
            ) : (
              "Sign in to dashboard →"
            )}
          </button>

        </form>
        <button type="button" className="tp-secondary mt-3 w-full" disabled={loading || demoCoolingDown}
          onClick={handleDemo}>
          {demoCoolingDown ? "Demo already used · 24h cooldown" : loading ? "Opening demo..." : "Launch 2:30 Live Demo →"}
        </button>
        <p className="mt-2 text-center text-xs text-slate-400">No credentials · Real API requests · One demo per visitor per 24 hours</p>
        {demoNotice && <p className="mt-2 text-center text-sm text-yellow-300" role="status">{demoNotice}</p>}

        <div className="tp-login-security">
          <ShieldCheck size={16} />
          Secure session authentication
        </div>

      </div>

      <footer className="tp-login-footer">
  © 2026 TrafficPilot. Developed by Harsh Yadav.
</footer>

    </div>
  );
}


export default function App() {
  const [dashboard, setDashboard] = useState(() => window.location.hash === "#dashboard");
  const [authState, setAuthState] = useState("checking");
  const [authError, setAuthError] = useState("");
  const [demoNotice, setDemoNotice] = useState("");
  const [demoSession, setDemoSession] = useState(null);
  const [cooldownUntil, setCooldownUntil] = useState(() => {
    try { return Number(localStorage.getItem("trafficpilot.demo.cooldownUntil")) || 0; }
    catch { return 0; }
  });
  const [loggingOut, setLoggingOut] = useState(false);

  const checkSession = useCallback(async () => {
    setAuthState("checking");
    setAuthError("");
    try {
      const data = await api.getSession();
      if (data.role === "demo" && data.authenticated) {
        setDemoSession({ expiresAt: data.expiresAt,
          clientDeadline: Date.now() + data.remainingMs });
        setAuthState("guest");
      } else if (data.authenticated && data.role === "admin") {
        setDemoSession(null);
        setAuthState("authenticated");
      } else {
        setDemoSession(null);
        setAuthState("anonymous");
      }
    } catch (error) {
      setDemoSession(null);
      if (error.status === 401) {
        if (error.code === "DEMO_EXPIRED") setDemoNotice("Your 2:30 live demo has ended. The demo is now on cooldown.");
        setAuthState("anonymous");
      } else {
        setAuthState("error");
        setAuthError(error.message);
      }
    }
  }, []);

  useEffect(() => {
    const sync = () => setDashboard(window.location.hash === "#dashboard");
    const unauthorized = event => {
      setDemoSession(null);
      if (event?.detail?.code === "DEMO_EXPIRED") {
        setDemoNotice("Your 2:30 live demo has ended. The demo is now on cooldown.");
      }
      setAuthState("anonymous");
    };
    window.addEventListener("hashchange", sync);
    window.addEventListener("trafficpilot:unauthorized", unauthorized);
    return () => {
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("trafficpilot:unauthorized", unauthorized);
    };
  }, []);

  useEffect(() => {
    if (dashboard) checkSession();
  }, [dashboard, checkSession]);

  // Client timer is presentation only; Express independently enforces expiry.
  useEffect(() => {
    if (authState !== "guest" || !demoSession) return;
    const timer = setInterval(() => {
      if (Date.now() >= demoSession.clientDeadline) {
        clearInterval(timer);
        setDemoSession(null);
        setAuthState("anonymous");
        setDemoNotice("Your 2:30 live demo has ended. The demo is now on cooldown.");
        api.logout().catch(() => {});
      }
    }, 250);
    return () => clearInterval(timer);
  }, [authState, demoSession]);

  function navigate(open) {
    if (open) setAuthState("checking");
    window.location.hash = open ? "dashboard" : "product";
    setDashboard(open);
    window.scrollTo(0, 0);
  }

  async function startGuest() {
    const data = await api.startDemo();
    const until = Date.now() + 86_400_000;
    setCooldownUntil(until);
    try { localStorage.setItem("trafficpilot.demo.cooldownUntil", String(until)); } catch { /* private browsing */ }
    setDemoNotice("");
    setDemoSession({ expiresAt: data.expiresAt,
      clientDeadline: Date.now() + data.remainingMs });
    setAuthState("guest");
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setAuthError("");
    try {
      await api.logout();
      setDemoSession(null);
      setAuthState("anonymous");
      navigate(false);
    } catch {
      setAuthError("Logout failed. Please try again.");
    } finally {
      setLoggingOut(false);
    }
  }

  if (!dashboard) return <Home onOpen={() => navigate(true)} />;

  if (authState === "checking") {
    return <div className="tp-login-page"><div className="tp-login-ambient" />
      <div className="tp-login-card tp-login-status"><span className="tp-login-spinner" /><h2>Verifying session...</h2></div>
    </div>;
  }

  if (authState === "error") {
    return <div className="tp-login-page"><div className="tp-login-card tp-login-status">
      <h2>Connection unavailable</h2><p>{authError}</p>
      <button className="tp-login-submit" onClick={checkSession}>Try again</button>
      <button className="tp-secondary" onClick={() => navigate(false)}>Back to home</button>
    </div></div>;
  }

  if (authState === "guest") {
    return <Dashboard key="guest" guest demoSession={demoSession} onHome={() => navigate(false)} />;
  }

  if (authState !== "authenticated") {
    return <Login onSuccess={() => { setDemoSession(null); setAuthState("authenticated"); }}
      onGuest={startGuest} onHome={() => navigate(false)} demoNotice={demoNotice} cooldownUntil={cooldownUntil} />;
  }

  return <>
    <Dashboard key="admin" onHome={() => navigate(false)} />
    <div className="tp-logout-container">
      {authError && <div className="tp-login-error" role="alert">{authError}</div>}
      <button className="tp-logout" onClick={handleLogout} disabled={loggingOut}>
        {loggingOut ? "Signing out..." : "Sign out"}
      </button>
    </div>
  </>;
}
