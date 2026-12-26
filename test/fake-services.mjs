/** Fakes of GitHub, npm, ghcr.io and the Moodle directory, built from a description of repositories. */

export const NOW = new Date("2026-12-26T12:00:00Z");

export const commit = (date, { merge = false, bot = false } = {}) => ({
  parents: merge ? [{}, {}] : [{}],
  author: { login: bot ? "renovate[bot]" : "someone", type: bot ? "Bot" : "User" },
  commit: { author: { date } },
});

export function repository(fullName, extra = {}) {
  const [owner, name] = fullName.split("/");
  return {
    name,
    full_name: fullName,
    html_url: `https://github.com/${fullName}`,
    owner: { login: owner },
    default_branch: "main",
    description: `${name} does something.`,
    private: false,
    archived: false,
    fork: false,
    stargazers_count: 1,
    license: { spdx_id: "MIT" },
    ...extra,
  };
}

const encoded = (text) => ({ encoding: "base64", content: Buffer.from(text).toString("base64") });

/**
 * @param specs `{ repo, files, releases, commits, contributors, apiFiles }` per repository; `files` maps a path
 *              to its text
 */
export function fakeGitHub(specs) {
  const calls = [];
  const paged = (items, url) => {
    const page = Number(url.searchParams.get("page") ?? 1);
    const size = Number(url.searchParams.get("per_page") ?? 30);
    return items.slice((page - 1) * size, page * size);
  };
  return {
    calls,
    async get(path) {
      calls.push(path);
      const url = new URL(path, "https://api.github.com");
      const [, root, a, b, ...rest] = url.pathname.split("/");
      if (root === "orgs" && !b) return { login: a, name: a, avatar_url: "avatar", html_url: `https://github.com/${a}` };
      if (root === "orgs") return paged(specs.filter((s) => s.repo.owner.login === a).map((s) => s.repo), url);

      const spec = specs.find((s) => s.repo.full_name === `${a}/${b}`);
      const what = rest.join("/");
      if (what === "branches") return paged([{ name: "main" }], url);
      if (what === "languages") return { TypeScript: 10 };
      if (what === "contributors") return paged(spec.contributors ?? [], url);
      if (what === "stats/commit_activity") return [];
      if (what === "releases") return paged(spec.releases ?? [], url);
      if (what === "releases/latest") return null;
      if (what === "commits") return paged(spec.commits ?? [], url);
      if (what === "readme") return null;
      if (what === "contents/docs/api") return spec.apiFiles?.map((name) => ({ name })) ?? null;
      if (what.startsWith("contents/")) {
        const text = spec.files?.[what.slice("contents/".length)];
        return text === undefined ? null : encoded(text);
      }
      throw new Error(`Unexpected GitHub request: ${path}`);
    },
  };
}

export const fakeNpm = (packages) => ({
  async publishedPackage(name) {
    const fullName = packages[name];
    return fullName ? { name, version: "1.2.3", repository: `git+https://github.com/${fullName}.git` } : null;
  },
});

export const fakeDirectory = (...components) => ({
  async publishedPlugin(component) {
    return components.includes(component) ? { component, url: `https://moodle.org/plugins/${component}` } : null;
  },
});

export const fakeRegistry = (images) => ({
  async publicImage(fullName) {
    return images[fullName] ? { name: `ghcr.io/${fullName}`, version: images[fullName] } : null;
  },
});
