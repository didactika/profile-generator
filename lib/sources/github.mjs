/**
 * The GitHub REST API. An answer is either what was asked for or an error: a
 * figure that could not be read is never taken for zero, because a profile with
 * part of its data missing would be committed as if it were true.
 */
const RATE_LIMIT_ATTEMPTS = 3;
const MAX_WAIT_MS = 90000;
const DEFAULT_WAIT_MS = 60000;
const MAX_STATS_PAUSE_MS = 15000;
const SECONDARY_LIMIT = /secondary rate limit|abuse detection/i;
const REFUSAL = "Refusing to render with incomplete figures.";

export class GitHubClient {
  #token;
  #log;
  #userAgent;
  #fetch;
  #sleep;
  #now;

  constructor({
    token,
    log,
    userAgent = "profile-generator",
    fetchImpl = fetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
  }) {
    this.#token = token;
    this.#log = log;
    this.#userAgent = userAgent;
    this.#fetch = fetchImpl;
    this.#sleep = sleep;
    this.#now = now;
  }

  get authenticated() {
    return Boolean(this.#token);
  }

  /** Asks for a statistic once, so GitHub starts computing it before it is needed. */
  async prime(path) {
    await (await this.#send(this.#url(path))).res.arrayBuffer();
  }

  /**
   * @param optional a 404 is an expected answer, returned as null.
   * @returns the parsed body; null for a 204 or an optional 404; an empty list for
   *   a repository without commits (409).
   * @throws for anything else that is not the data.
   */
  async get(path, { retries202 = 8, optional = false } = {}) {
    for (let attempt = 0; ; attempt++) {
      const { res, message } = await this.#send(this.#url(path));

      // Statistics endpoints answer 202 while GitHub warms the cache.
      if (res.status === 202) {
        if (attempt >= retries202) throw new Error(`202 on ${path}: GitHub is still computing it. ${REFUSAL}`);
        await this.#sleep(Math.min(2000 * (attempt + 1), MAX_STATS_PAUSE_MS));
        continue;
      }
      if (res.status === 204) return null;
      if (res.status === 409) return [];
      if (res.status === 404 && optional) return null;
      if (!res.ok) {
        throw new Error(`${res.status} on ${path}: ${message || res.statusText || "no message"}. ${REFUSAL}`);
      }
      // A 200 can still carry an empty body, which res.json() would reject.
      const text = await res.text();
      return text ? JSON.parse(text) : null;
    }
  }

  #url(path) {
    return path.startsWith("http") ? path : `https://api.github.com${path}`;
  }

  /** One request, repeated while GitHub rate limits it. */
  async #send(url) {
    const headers = {
      accept: "application/vnd.github+json",
      "user-agent": this.#userAgent,
      "x-github-api-version": "2022-11-28",
    };
    if (this.#token) headers.authorization = `Bearer ${this.#token}`;

    for (let attempt = 1; ; attempt++) {
      const res = await this.#fetch(url, { headers });
      if (res.ok) return { res, message: "" };

      const message = (await res.clone().json().catch(() => null))?.message ?? "";
      const spent = res.headers.get("x-ratelimit-remaining") === "0";
      const limited = res.status === 429 || (res.status === 403
        && (spent || res.headers.has("retry-after") || SECONDARY_LIMIT.test(message)));
      if (!limited) return { res, message };
      if (attempt >= RATE_LIMIT_ATTEMPTS) {
        throw new Error(
          `GitHub API rate limit exhausted: ${message || res.status}\n` +
          (this.#token ? "" : "No GITHUB_TOKEN set — unauthenticated runs get only 60 requests/hour.\n") +
          REFUSAL,
        );
      }

      const wait = this.#waitFor(res, spent);
      this.#log.detail(`rate limited, retrying in ${Math.ceil(wait / 1000)} s`);
      await this.#sleep(wait);
    }
  }

  /** `retry-after`, else the time to the reset of a spent budget, else a minute. */
  #waitFor(res, spent) {
    const retryAfter = Number(res.headers.get("retry-after") ?? NaN);
    const reset = Number(res.headers.get("x-ratelimit-reset") || 0) * 1000;
    let wait = DEFAULT_WAIT_MS;
    if (Number.isFinite(retryAfter)) wait = retryAfter * 1000;
    else if (spent && reset) wait = reset - this.#now() + 1000;
    return Math.min(Math.max(wait, 1000), MAX_WAIT_MS);
  }
}
