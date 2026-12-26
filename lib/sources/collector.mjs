/**
 * Turns the GitHub API into the one plain object every drawing and page reads
 * from.
 *
 * Everything here is an organisation-wide aggregate — total stars, total
 * commits, every contributor across every repository — as opposed to a
 * personal profile generator, which has to weight each repository by one
 * author's share of it. An org has no "share" to weight by: every repository
 * it owns counts in full. Repositories of member organisations are listed as
 * projects but never enter these figures.
 *
 * The return value stays a plain serialisable object on purpose: PROFILE_DUMP
 * writes it to disk and PROFILE_FIXTURE reads it back, so layout work can
 * happen without spending API budget.
 */

import { isUnfilledTemplate, parseVersionFile, phpBadgeOf, pluginComponent } from "../moodle-plugin.mjs";
import { declaredKind, evidencedKind, isEligible, kindOf } from "../publication.mjs";

const RANK_LIMIT = 6;
const PAGE_SIZE = 100;
const RECENT_DAYS = 30;
const RECENT_ROWS = 8;
const DAY_MS = 86400000;

/** The branches whose `version.php` says what a Moodle plugin supports: the line in development and every maintenance line. */
const MOODLE_LINE = /^MOODLE_\d+_STABLE$/;

export class ProfileCollector {
  #github;
  #log;
  #moodleDirectory;
  #npm;
  #containerRegistry;
  #now;

  constructor({ github, npm, moodleDirectory, containerRegistry, log, now = () => new Date() }) {
    this.#github = github;
    this.#npm = npm;
    this.#moodleDirectory = moodleDirectory;
    this.#containerRegistry = containerRegistry;
    this.#log = log;
    this.#now = now;
  }

  /**
   * @param organizations the primary organisation first, then those whose projects belong to it
   * @param options.memberOrganizations listed, but kept out of every figure
   * @param options.excludeContributors logins never shown nor counted as contributors
   * @param options.recentRows rows of the last-30-days chart
   */
  async collect(organizations, { memberOrganizations = [], excludeContributors = [], recentRows = RECENT_ROWS } = {}) {
    const [login] = organizations;
    this.#log.step(`Fetching ${organizations.join(", ")} …`);
    const organizationProfiles = await this.#organizationProfiles(organizations);
    const repos = await this.#repositories(organizations);
    this.#log.detail(`${repos.length} public repos`);

    const members = new Set(memberOrganizations.map((name) => name.toLowerCase()));
    const own = repos.filter((repo) => !members.has(repo.owner.login.toLowerCase()));
    const excluded = new Set(excludeContributors.map((name) => name.toLowerCase()));
    const totals = await this.#walkRepositories(own, login, excluded);
    const timeline = this.#timeline(totals.weeks);
    const recent = await this.#recentActivity(own, recentRows);

    return {
      org: login,
      organizations: organizationProfiles,
      repos,
      repositoryCount: own.length,
      stars: totals.stars,
      releases: own.reduce((s, repo) => s + repo.releaseCount, 0),
      timeline,
      weekdays: totals.weekdays,
      languages: this.#rank(totals.languages, RANK_LIMIT),
      licenses: this.#rank(totals.licenses, RANK_LIMIT),
      contributors: [...totals.contributors.values()].sort((a, b) => b.contributions - a.contributions),
      commits12mo: timeline.reduce((s, w) => s + w.total, 0),
      commits30d: recent.total.reduce((s, n) => s + n, 0),
      recent,
    };
  }

  /** Every page of a listing. */
  async #list(path) {
    const items = [];
    for (let page = 1; ; page += 1) {
      const batch = await this.#github.get(page === 1 ? path : `${path}&page=${page}`) || [];
      items.push(...batch);
      if (batch.length < PAGE_SIZE) return items;
    }
  }

  async #organizationProfiles(organizations) {
    return Promise.all(organizations.map(async (login) => {
      const org = await this.#github.get(`/orgs/${login}`);
      return {
        login: org.login,
        name: org.name || org.login,
        description: org.description || "",
        avatar: org.avatar_url,
        url: org.html_url,
        website: org.blog || "",
      };
    }));
  }

  /** The repositories that may appear on the profile, with the evidence their
   *  kind and state are decided from. */
  async #repositories(organizations) {
    const kept = [];
    for (const login of organizations) {
      const all = await this.#list(`/orgs/${login}/repos?per_page=100&type=public`);
      kept.push(...all.filter(isEligible));
    }

    // Branch names are how the profile answers "which versions are supported"
    // without anybody maintaining a list: the org's branching schemes put that
    // fact in the branch name itself (vMAJOR.x, MOODLE_XXX_STABLE), so a line
    // that has gone out of support disappears from the profile the moment its
    // branch is deleted. One extra request per repository, and it is what
    // keeps the claim honest.
    for (const repo of kept) {
      const branches = await this.#list(`/repos/${repo.full_name}/branches?per_page=100`);
      repo.branchNames = branches.map((b) => b.name);
    }

    await this.#discoverPublishedNpmPackages(kept);
    await this.#findKinds(kept);
    await this.#readMoodleLines(kept);
    await this.#readPhpBadges(kept);
    await this.#checkMoodleDirectory(kept);
    await this.#readReleases(kept);
    await this.#readServices(kept);

    return kept;
  }

  /** Gives a repository without a `project-type` the kind its evidence shows. */
  async #findKinds(repos) {
    for (const repo of repos) {
      if (declaredKind(repo)) continue;
      const source = await this.#file(repo, "version.php");
      const kind = evidencedKind(repo, source === null ? null : parseVersionFile(source));
      if (kind) repo.kind = kind;
      else this.#log.warn(`${repo.full_name} has no project-type and no evidence of one — not listed as a project`);
    }
  }

  /** The text of a file of the repository, or null when it has none. */
  async #file(repo, path, ref) {
    const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
    const file = await this.#github.get(`/repos/${repo.full_name}/${path === "readme" ? path : `contents/${path}`}${query}`,
      { optional: true });
    if (!file?.content || file.encoding !== "base64") return null;
    return Buffer.from(file.content.replace(/\s/g, ""), "base64").toString("utf8");
  }

  /**
   * Reads `version.php` on the default branch and on every MOODLE_XXX_STABLE branch of each Moodle plugin, because
   * what a plugin supports is declared there, once for each line it maintains, and nowhere else.
   */
  async #readMoodleLines(repos) {
    for (const repo of repos) {
      const isPlugin = kindOf(repo) === "moodle-plugin"
        || repo.branchNames.some((name) => MOODLE_LINE.test(name));
      if (!isPlugin) continue;

      const branches = [...new Set([
        repo.default_branch || "main",
        ...repo.branchNames.filter((name) => MOODLE_LINE.test(name)),
      ])];
      const lines = [];
      for (const branch of branches) {
        const source = await this.#file(repo, "version.php", branch);
        if (source !== null) lines.push({ branch, ...parseVersionFile(source) });
      }
      if (lines.length) repo.moodleLines = lines;
    }
  }

  /**
   * The PHP requirement of a plugin is what its own README says in its PHP badge, so it is the plugin that maintains
   * it: a README without the badge leaves the profile without a PHP requirement for that plugin.
   */
  async #readPhpBadges(repos) {
    for (const repo of repos) {
      if (!repo.moodleLines?.length || isUnfilledTemplate(repo)) continue;
      const readme = await this.#file(repo, "readme");
      const php = readme === null ? null : phpBadgeOf(readme);
      if (php) repo.phpBadge = php;
    }
  }

  /**
   * A plugin is published when the Moodle plugins directory has its component. The unfilled template is not a plugin
   * and is never asked about.
   */
  async #checkMoodleDirectory(repos) {
    if (!this.#moodleDirectory) return;

    for (const repo of repos) {
      if (!repo.moodleLines?.length || isUnfilledTemplate(repo)) continue;
      const component = pluginComponent(repo);
      if (!component) continue;
      const listed = await this.#moodleDirectory.publishedPlugin(component);
      if (listed) repo.moodleDirectory = listed;
    }
  }

  /** The published releases: how many, and the one GitHub marks as the latest,
   *  which is the one of `main` by the organisation's own rule. */
  async #readReleases(repos) {
    for (const repo of repos) {
      const releases = (await this.#list(`/repos/${repo.full_name}/releases?per_page=100`)).filter((r) => !r.draft);
      repo.releaseCount = releases.length;
      const latest = await this.#github.get(`/repos/${repo.full_name}/releases/latest`, { optional: true })
        || releases[0];
      if (latest?.tag_name) repo.latestRelease = { tag: latest.tag_name, url: latest.html_url };
    }
  }

  /** The public image of each service and the API contracts it keeps in docs/api. */
  async #readServices(repos) {
    for (const repo of repos) {
      if (kindOf(repo) !== "service") continue;
      const image = await this.#containerRegistry?.publicImage(repo.full_name);
      if (image) repo.containerImage = image;
      const files = await this.#github.get(`/repos/${repo.full_name}/contents/docs/api`, { optional: true });
      repo.apiContracts = (Array.isArray(files) ? files : []).map((file) => file.name)
        .filter((name) => name === "openapi.yaml" || name === "asyncapi.yaml").sort().reverse();
    }
  }

  /**
   * Reads each public repository's root package manifest and retains npm
   * metadata only when the package is public and points back to that repository.
   */
  async #discoverPublishedNpmPackages(repos) {
    if (!this.#npm) return;

    for (const repo of repos) {
      const json = await this.#file(repo, "package.json");
      if (json === null) continue;

      let manifest;
      try {
        manifest = JSON.parse(json);
      } catch (error) {
        this.#log.warn(`Invalid package.json in ${repo.full_name}: ${error.message}`);
        continue;
      }

      if (manifest.private === true || typeof manifest.name !== "string" || !manifest.name.trim()) continue;

      const published = await this.#npm.publishedPackage(manifest.name);
      if (!published) continue;
      if (!this.#belongsToRepository(published.repository, repo.full_name)) {
        this.#log.warn(
          `Ignoring npm package ${published.name}: its registry metadata does not point to ${repo.full_name}`,
        );
        continue;
      }

      repo.packages = {
        ...(repo.packages || {}),
        npm: { name: published.name, version: published.version },
      };
    }
  }

  /** Returns whether npm repository metadata identifies the expected GitHub repository. */
  #belongsToRepository(repositoryUrl, fullName) {
    const match = repositoryUrl.match(/github\.com[/:]([^/\s]+)\/([^/#\s]+?)(?:\.git)?(?:[?#].*)?$/i);
    return Boolean(match && `${match[1]}/${match[2]}`.toLowerCase() === fullName.toLowerCase());
  }

  async #walkRepositories(repos, login, excluded) {
    const languages = new Map(), licenses = new Map();
    const contributors = new Map(), weeks = new Map();
    const weekdays = [0, 0, 0, 0, 0, 0, 0]; // Sunday-first, as GitHub returns it
    let stars = 0;

    for (const repo of repos) {
      await this.#github.prime?.(`/repos/${repo.full_name}/stats/commit_activity`);
    }

    for (const repo of repos) {
      stars += repo.stargazers_count || 0;
      this.#tallyLicense(licenses, repo);
      await this.#tallyLanguages(languages, repo);
      await this.#tallyContributors(contributors, repo, excluded);
      await this.#tallyActivity(weeks, weekdays, repo);
      this.#log.detail(`· ${repo.full_name}`);
    }

    return { languages, licenses, contributors, weeks, weekdays, stars };
  }

  /**
   * Commits per day over the last ${RECENT_DAYS} UTC calendar days, across every
   * repository and for each of the most recently active projects. Merges and bot
   * commits are not work anybody did that day, so neither counts.
   */
  async #recentActivity(repos, rows) {
    const today = new Date(this.#now());
    today.setUTCHours(0, 0, 0, 0);
    const since = new Date(today.getTime() - (RECENT_DAYS - 1) * DAY_MS);
    const total = new Array(RECENT_DAYS).fill(0);
    const active = [];

    for (const repo of repos) {
      if (repo.pushed_at && Date.parse(repo.pushed_at) < since.getTime()) continue;
      const commits = await this.#list(`/repos/${repo.full_name}/commits?since=${since.toISOString()}&per_page=100`);
      const days = new Array(RECENT_DAYS).fill(0);
      let last = 0;
      for (const c of commits) {
        const at = Date.parse(c.commit.author.date);
        const day = Math.floor((at - since.getTime()) / DAY_MS);
        if ((c.parents?.length ?? 0) > 1 || day < 0 || day >= RECENT_DAYS) continue;
        if (c.author?.type === "Bot" || /\[bot\]$/.test(c.author?.login || "")) continue;
        days[day] += 1;
        total[day] += 1;
        last = Math.max(last, at);
      }
      if (last && kindOf(repo) && !isUnfilledTemplate(repo)) {
        active.push({ label: repo.name, days, lastCommit: new Date(last).toISOString() });
      }
    }

    return {
      start: since.toISOString().slice(0, 10),
      total,
      rows: active.sort((a, b) => Date.parse(b.lastCommit) - Date.parse(a.lastCommit)).slice(0, rows),
    };
  }

  #tallyLicense(licenses, repo) {
    const lic = repo.license?.spdx_id;
    if (lic && lic !== "NOASSERTION") licenses.set(lic, (licenses.get(lic) || 0) + 1);
  }

  async #tallyLanguages(languages, repo) {
    const bytes = (await this.#github.get(`/repos/${repo.full_name}/languages`)) || {};
    for (const [name, n] of Object.entries(bytes)) {
      languages.set(name, (languages.get(name) || 0) + n);
    }
  }

  async #tallyContributors(contributors, repo, excluded) {
    const rows = await this.#list(`/repos/${repo.full_name}/contributors?per_page=100`);
    for (const p of rows) {
      if (p.type === "Bot" || /\[bot\]$/.test(p.login) || excluded.has(p.login.toLowerCase())) continue;
      const prev = contributors.get(p.login);
      contributors.set(p.login, {
        login: p.login, avatar: p.avatar_url, url: p.html_url,
        contributions: (prev?.contributions || 0) + (p.contributions || 0),
        repos: (prev?.repos || 0) + 1,
      });
    }
  }

  /** Folds the weeks and weekdays of the repository's last year into the totals. */
  async #tallyActivity(weeks, weekdays, repo) {
    const activity = await this.#github.get(`/repos/${repo.full_name}/stats/commit_activity`);
    for (const w of Array.isArray(activity) ? activity : []) {
      weeks.set(w.week, (weeks.get(w.week) || 0) + w.total);
      // days[] is Sunday-first; fold it into the same order the labels use.
      (w.days || []).forEach((n, d) => { weekdays[d] += n; });
    }
  }

  #timeline(weeks) {
    return [...weeks.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([week, total]) => ({ week, total }));
  }

  /** Sort a name→value map descending and fold everything past `limit` into
   *  "Other", so a long tail cannot squeeze the readable rows off the chart. */
  #rank(map, limit) {
    const all = [...map.entries()]
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value);
    if (all.length <= limit) return all;
    return [
      ...all.slice(0, limit - 1),
      { name: "__other__", value: all.slice(limit - 1).reduce((s, x) => s + x.value, 0) },
    ];
  }
}
