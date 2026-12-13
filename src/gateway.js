// Fixed upstream: clients cannot choose arbitrary destination URLs.
export async function forward(path, upstream, fetcher = fetch) {
  const target = new URL(upstream);
  target.pathname = path;
  target.search = '';
  return fetcher(target, {signal: AbortSignal.timeout(5000), redirect: 'manual'});
}
