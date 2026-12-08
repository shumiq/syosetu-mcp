/**
 * Minimal HTTP client for the Syosetu APIs and novel site.
 * - Honest identifying User-Agent (overridable via SYOSETU_USER_AGENT)
 * - Request timeout (SYOSETU_TIMEOUT_MS, default 30s)
 * - One retry on network errors / 5xx
 * - In-memory TTL cache (SYOSETU_CACHE_TTL_MS, default 300s, 0 disables).
 *   The official API guidelines recommend caching and refreshing within
 *   two weeks; 5 minutes keeps stats fresh for interactive use.
 */

export class SyosetuError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "SyosetuError";
    this.status = status;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HttpClient {
  private readonly userAgent: string;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly cache = new Map<string, { expires: number; body: string }>();

  constructor(opts?: { fetchFn?: typeof fetch }) {
    this.fetchFn = opts?.fetchFn ?? fetch;
    this.userAgent =
      process.env.SYOSETU_USER_AGENT ??
      "syosetu-mcp/0.1.0 (+https://github.com/shumiq/syosetu-mcp)";
    this.timeoutMs = Number(process.env.SYOSETU_TIMEOUT_MS ?? 30_000);
    this.cacheTtlMs = Number(process.env.SYOSETU_CACHE_TTL_MS ?? 300_000);
  }

  async getText(url: string, opts?: { cache?: boolean }): Promise<string> {
    const useCache = opts?.cache !== false && this.cacheTtlMs > 0;
    if (useCache) {
      const hit = this.cache.get(url);
      if (hit && hit.expires > Date.now()) return hit.body;
      if (hit) this.cache.delete(url);
    }
    const body = await this.fetchWithRetry(url);
    if (useCache) {
      // Simple size cap: evict oldest insertions first.
      if (this.cache.size >= 200) {
        const oldest = this.cache.keys().next().value;
        if (oldest) this.cache.delete(oldest);
      }
      this.cache.set(url, { expires: Date.now() + this.cacheTtlMs, body });
    }
    return body;
  }

  /** GET JSON from the Syosetu APIs. Throws on the APIs' plain-text `Error: ...` replies. */
  async getJson<T>(url: string): Promise<T> {
    const text = await this.getText(url);
    if (text.startsWith("Error:")) {
      throw new SyosetuError(text.trim());
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new SyosetuError(`Unexpected non-JSON response from Syosetu API: ${text.slice(0, 200)}`);
    }
  }

  private async fetchWithRetry(url: string): Promise<string> {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await this.fetchFn(url, {
          headers: {
            "User-Agent": this.userAgent,
            Accept: "application/json, text/html;q=0.8, */*;q=0.5",
            "Accept-Language": "ja,en;q=0.8",
          },
          signal: AbortSignal.timeout(this.timeoutMs),
          redirect: "follow",
        });
        if (res.status >= 500 && attempt === 0) {
          lastError = new SyosetuError(`Syosetu server error (HTTP ${res.status}) for ${url}`, res.status);
          await sleep(500);
          continue;
        }
        return await res.text().then((body) => {
          // Preserve the status for callers that need to distinguish 404s:
          // encode it on the error when non-2xx and not the last attempt case.
          if (res.status === 404) {
            const err = new SyosetuError(`Not found (HTTP 404): ${url}`, 404);
            (err as SyosetuError & { body?: string }).body = body;
            throw err;
          }
          if (!res.ok) {
            throw new SyosetuError(`HTTP ${res.status} for ${url}: ${body.slice(0, 200)}`, res.status);
          }
          return body;
        });
      } catch (err) {
        lastError = err;
        if (err instanceof SyosetuError && err.status === 404) throw err;
        if (attempt === 0) {
          await sleep(500);
          continue;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new SyosetuError(`Request failed: ${url}`);
  }
}
