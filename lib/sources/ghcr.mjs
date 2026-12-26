/**
 * Asks the GitHub container registry, anonymously, whether a repository has a
 * public image, which is what publishing a service means.
 */

const HOST = "https://ghcr.io";

/** A tag that names a release rather than a moving alias or a companion image. */
const VERSION_TAG = /^v?(\d+)\.(\d+)\.(\d+)$/;

export class ContainerRegistryClient {
  #fetch;
  #retries;
  #sleep;
  #userAgent;

  constructor({
    fetchImpl = fetch,
    retries = 2,
    sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
    userAgent = "profile-generator",
  } = {}) {
    this.#fetch = fetchImpl;
    this.#retries = retries;
    this.#sleep = sleep;
    this.#userAgent = userAgent;
  }

  /**
   * @returns `{ name, version }` for the public image of `owner/repo`, or null when
   *   there is none: ghcr denies a token for a missing or private image.
   * @throws when the registry cannot be read, so that a bad moment never turns a
   *   published service into an unpublished one.
   */
  async publicImage(fullName) {
    const path = fullName.toLowerCase();
    const access = await this.#json(`${HOST}/token?service=ghcr.io&scope=repository:${path}:pull`);
    if (!access) return null;
    if (!access.body.token) throw new Error(`ghcr.io answered without a token for ${path}`);

    const tags = [];
    let url = `${HOST}/v2/${path}/tags/list?n=100`;
    while (url) {
      const page = await this.#json(url, { authorization: `Bearer ${access.body.token}` });
      if (!page) return null;
      tags.push(...(page.body.tags || []));
      const next = page.link?.match(/<([^>]+)>;\s*rel="next"/)?.[1];
      url = next ? new URL(next, HOST).href : null;
    }
    if (!tags.length) return null;
    return { name: `ghcr.io/${path}`, version: this.#latest(tags) };
  }

  #latest(tags) {
    const versions = tags.map((tag) => ({ tag, parts: VERSION_TAG.exec(tag)?.slice(1).map(Number) }))
      .filter((v) => v.parts)
      .sort((a, b) => b.parts[0] - a.parts[0] || b.parts[1] - a.parts[1] || b.parts[2] - a.parts[2]);
    return versions[0]?.tag || (tags.includes("latest") ? "latest" : tags[tags.length - 1]);
  }

  /** @returns `{ body, link }`, or null for a definite "no such image". */
  async #json(url, headers = {}) {
    for (let attempt = 0; ; attempt++) {
      let response;
      try {
        response = await this.#fetch(url, { headers: { "user-agent": this.#userAgent, ...headers } });
      } catch (error) {
        if (attempt >= this.#retries) throw new Error(`Could not read ghcr.io: ${error.message}`, { cause: error });
        await this.#sleep(1000 * (2 ** attempt));
        continue;
      }

      if (response.ok) return { body: await response.json(), link: response.headers?.get?.("link") };
      if ((response.status === 429 || response.status >= 500) && attempt < this.#retries) {
        await this.#sleep(1000 * (2 ** attempt));
        continue;
      }
      if (response.status === 404) return null;
      if (response.status === 403 || response.status === 401) {
        const body = await response.json().catch(() => null);
        if (body?.errors?.some((error) => error.code === "DENIED" || error.code === "NAME_UNKNOWN")) return null;
      }
      throw new Error(`${response.status} ${response.statusText} while reading ${url}`);
    }
  }
}
