const FORWARD_TIMEOUT = Number(
  process.env.FORWARD_TIMEOUT || 5000
);

export async function forward(
  path,
  upstream,
  fetcher = fetch
) {
  const target = new URL(upstream);

  target.pathname = path;
  target.search = "";

  return fetcher(target, {
    signal: AbortSignal.timeout(FORWARD_TIMEOUT),
    redirect: "manual"
  });
}