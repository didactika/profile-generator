import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { generatorUrlFrom } from "../lib/config.mjs";
import { Content } from "../lib/content.mjs";
import { level, quartiles, RecentChart } from "../lib/drawings/recent-chart.mjs";
import { ProfileGenerator } from "../lib/generator.mjs";
import { indexTable } from "../lib/pages/listing.mjs";
import { Links } from "../lib/pages/links.mjs";
import { ProjectPage } from "../lib/pages/project-page.mjs";
import { ReadmePage } from "../lib/pages/readme.mjs";
import { groupKind, stateOf } from "../lib/publication.mjs";
import { ProfileCollector } from "../lib/sources/collector.mjs";
import { ContainerRegistryClient } from "../lib/sources/ghcr.mjs";
import { GitHubClient } from "../lib/sources/github.mjs";
import { STRINGS } from "../lib/strings.mjs";
import { Theme } from "../lib/theme.mjs";
import {
  commit, fakeDirectory, fakeGitHub, fakeNpm, fakeRegistry, NOW, repository,
} from "./fake-services.mjs";

const both = (text) => ({ en: text, es: text });
const typed = (type) => ({ custom_properties: { "project-type": type } });
const version = (component) => `<?php $plugin->component = '${component}'; $plugin->supported = [503, 503];`;
const release = { tag_name: "v1.0.0", html_url: "https://example.test/v1", draft: false };

async function collect(specs, { npm = {}, directory = [], images = {}, options, organizations = ["didactika"] } = {}) {
  const warnings = [];
  const github = fakeGitHub(specs);
  const collector = new ProfileCollector({
    github,
    npm: fakeNpm(npm),
    moodleDirectory: fakeDirectory(...directory),
    containerRegistry: fakeRegistry(images),
    log: { step() {}, detail() {}, warn: (message) => warnings.push(message) },
    now: () => NOW,
  });
  const data = await collector.collect(organizations, options);
  return { data, warnings, calls: github.calls };
}

const content = new Content({
  org: { login: "didactika", name: "Didactika", tagline: both("Tagline") },
  sections: {
    about: { enabled: false }, metrics: { enabled: false }, contributors: { enabled: false },
    contributing: { enabled: false }, founders: { enabled: false }, projects: { showPending: false },
  },
  copy: {
    projects: {
      heading: both("Projects"), count: both("published"), back: both("Back"),
      soonHeading: both("Soon"), soonNote: both("soon"),
    },
    footer: both("Footer"),
  },
  groups: [
    { id: "moodle", projectTypes: ["moodle-plugin"], label: both("Plugins"), blurb: both("Plugins") },
    { id: "npm", projectTypes: ["npm-package"], discover: { npm: true }, label: both("Packages"), blurb: both("Packages") },
    { id: "services", projectTypes: ["service"], label: both("Services"), blurb: both("Services") },
  ],
  projects: [],
});

const links = new Links("didactika", "main");
const readme = (data) => new ReadmePage({ content, data, links, locale: "en", stamp: "2026-12-26" }).render();
const listing = (data, id, view = "published") => new ProjectPage({
  content, data, links, locale: "en", stamp: "2026-12-26", view,
  group: content.groups.find((group) => group.id === id),
}).render();

test("private, archived and forked repositories are neither listed nor counted", async () => {
  const { data } = await collect([
    { repo: repository("didactika/open", typed("service")) },
    { repo: repository("didactika/secret", { ...typed("service"), private: true }), commits: [commit("2026-12-26T01:00:00Z")] },
    { repo: repository("didactika/old", { ...typed("service"), archived: true }) },
    { repo: repository("didactika/copy", { ...typed("service"), fork: true }) },
  ]);

  assert.deepEqual(data.repos.map((repo) => repo.name), ["open"]);
  assert.equal(data.repositoryCount, 1);
  assert.equal(data.stars, 1);
  assert.equal(data.commits30d, 0);
  assert.doesNotMatch(JSON.stringify(data), /secret/);
});

test("the kind is the property and, without it, what the repository shows", async () => {
  const { data, warnings } = await collect([
    { repo: repository("didactika/moodle-local_bare"), files: { "version.php": version("local_bare") } },
    { repo: repository("didactika/connector"), files: { "package.json": '{"name":"@d/connector"}' } },
    { repo: repository("didactika/elsewhere"), files: { "package.json": '{"name":"@d/elsewhere"}' } },
    { repo: repository("didactika/template"), files: { "version.php": version("PLUGINTYPE_PLUGINNAME") } },
    { repo: repository("didactika/kampus") },
    { repo: repository("didactika/site", typed("docs-site")), files: { "version.php": version("local_site") } },
  ], { npm: { "@d/connector": "didactika/connector", "@d/elsewhere": "other/repo" } });

  const kinds = Object.fromEntries(data.repos.map((repo) => [repo.name, repo.kind]));
  assert.equal(kinds["moodle-local_bare"], "moodle-plugin");
  assert.equal(kinds.connector, "npm-package");
  assert.equal(kinds.elsewhere, undefined);
  assert.equal(kinds.site, undefined, "a declared property wins over any evidence");
  assert.deepEqual(content.projectsIn("moodle", data.repos).map((p) => p.repo), ["moodle-local_bare"]);
  assert.deepEqual(content.projectsIn("npm", data.repos).map((p) => p.repo), ["connector"]);
  const unkinded = warnings.filter((w) => w.includes("no evidence"));
  assert.deepEqual(unkinded.map((w) => w.split(" ")[0]).sort(),
    ["didactika/elsewhere", "didactika/kampus", "didactika/template"]);
});

test("published is the catalogue, released is a GitHub release, the rest is in development", async () => {
  const { data } = await collect([
    { repo: repository("didactika/listed", typed("service")), releases: [release], apiFiles: ["openapi.yaml", "asyncapi.yaml", "notes.md"] },
    { repo: repository("didactika/released", typed("service")), releases: [release] },
    { repo: repository("didactika/draft", typed("service")), releases: [{ ...release, draft: true }] },
  ], { images: { "didactika/listed": "1.4.0" } });

  assert.deepEqual(data.repos.map((repo) => stateOf("service", repo)), ["published", "released", "development"]);
  assert.equal(data.releases, 2, "drafts are not releases");
  assert.deepEqual(data.repos[0].apiContracts, ["openapi.yaml", "asyncapi.yaml"]);
});

test("a catalogue that cannot be read stops the run", async () => {
  const github = fakeGitHub([{ repo: repository("didactika/api", typed("service")) }]);
  const registry = new ContainerRegistryClient({
    fetchImpl: async () => new Response("{}", { status: 500 }),
    sleep: async () => {},
  });
  const collector = new ProfileCollector({
    github, containerRegistry: registry, log: { step() {}, detail() {}, warn() {} },
  });

  await assert.rejects(collector.collect(["didactika"]), /500 .*ghcr\.io/);
});

test("ghcr answers for images: denied is a real no, tags give the latest version", async () => {
  const answers = [
    new Response('{"errors":[{"code":"DENIED"}]}', { status: 403 }),
    new Response('{"token":"t"}'),
    new Response('{"tags":["1.2.0","latest","1.10.0-migrate"]}', { headers: { link: '</v2/o/r/tags/list?last=x>; rel="next"' } }),
    new Response('{"tags":["1.10.0","1.9.0"]}'),
    new Response('{"token":"t"}'),
    new Response('{"errors":[{"code":"NAME_UNKNOWN"}]}', { status: 404 }),
    new Response("forbidden", { status: 403 }),
  ];
  const registry = new ContainerRegistryClient({ fetchImpl: async () => answers.shift() });

  assert.equal(await registry.publicImage("o/missing"), null);
  assert.deepEqual(await registry.publicImage("O/R"), { name: "ghcr.io/o/r", version: "1.10.0" });
  assert.equal(await registry.publicImage("o/untagged"), null);
  await assert.rejects(registry.publicImage("o/broken"), /403/);
});

test("services reach the profile once one can be had, and their page says how", async () => {
  const development = { repo: repository("didactika/soon", typed("service")) };
  const quiet = (await collect([development])).data;
  assert.doesNotMatch(readme(quiet), /Services/);
  assert.match(listing(quiet, "services", "unpublished"), /## In development[\s\S]*soon/);

  const { data } = await collect([
    development,
    { repo: repository("didactika/api", { ...typed("service"), license: { spdx_id: "Apache-2.0" } }), apiFiles: ["openapi.yaml"] },
  ], { images: { "didactika/api": "1.0.0" } });
  const page = listing(data, "services");

  assert.match(readme(data), /alt="Services: 1 service, 1 published"/);
  assert.doesNotMatch(readme(data), /ghcr\.io/);
  assert.match(page, /Pull its container image from ghcr\.io\./);
  assert.doesNotMatch(readme(data), /in development/);
  assert.match(page, /docker pull ghcr\.io\/didactika\/api:1\.0\.0/);
  assert.match(page, /\| Service \| What it does \| Version \| License \|/);
  assert.match(page, /<b>License:<\/b> Apache-2\.0/);
  assert.match(page, /blob\/main\/docs\/api\/openapi\.yaml">OpenAPI<\/a>/);
  assert.match(page, /#in-development"><b>1<\/b> in development/);
});

test("a group is what it lists, not Moodle or else npm", () => {
  assert.equal(groupKind({ projectTypes: ["moodle-plugin"] }), "moodle");
  assert.equal(groupKind({ projectTypes: ["service"] }), "service");
  assert.equal(groupKind({ discover: { npm: true } }), "npm");
  assert.equal(groupKind({ id: "tools" }), "other");
});

test("the figures count the organisation's own repositories, and every page of each list", async () => {
  const people = [
    ...Array.from({ length: 100 }, (_, i) => ({ login: `p${i}`, type: "User", contributions: 1 })),
    { login: "Claude", type: "User", contributions: 5 },
    { login: "last", type: "User", contributions: 1 },
  ];
  const { data, calls } = await collect([
    { repo: repository("didactika/own", typed("service")), contributors: people },
    { repo: repository("resilientmq/core", typed("npm-package")), commits: [commit("2026-12-26T01:00:00Z")], releases: [release] },
  ], {
    organizations: ["didactika", "resilientmq"],
    options: { memberOrganizations: ["ResilientMQ"], excludeContributors: ["claude"] },
  });

  assert.equal(data.repos.length, 2, "member projects are still listed");
  assert.equal(data.repositoryCount, 1);
  assert.equal(data.stars, 1);
  assert.equal(data.releases, 0);
  assert.equal(data.commits30d, 0);
  assert.equal(data.contributors.length, 101);
  assert.ok(data.contributors.some((c) => c.login === "last"));
  assert.ok(!data.contributors.some((c) => c.login === "Claude"));
  assert.ok(calls.includes("/repos/didactika/own/contributors?per_page=100&page=2"));
});

test("commits of the last 30 days, per day and per repository, without merges or bots", async () => {
  const { data } = await collect([
    {
      repo: repository("didactika/busy", typed("service")),
      commits: [
        commit("2026-12-26T01:00:00Z"), commit("2026-12-20T01:00:00Z"), commit("2026-12-20T02:00:00Z"),
        commit("2026-12-25T01:00:00Z", { merge: true }), commit("2026-12-25T01:00:00Z", { bot: true }),
        commit("2026-11-27T00:00:00Z"), commit("2026-11-26T23:59:59Z"),
      ],
    },
    { repo: repository("didactika/older", typed("service")), commits: [commit("2026-12-10T01:00:00Z")] },
    { repo: repository("didactika/kampus"), commits: [commit("2026-12-26T02:00:00Z")] },
  ]);
  const { start, total, rows } = data.recent;

  assert.equal(start, "2026-11-27");
  assert.equal(total.length, 30);
  assert.deepEqual([total[0], total[13], total[23], total[29]], [1, 1, 2, 2]);
  assert.equal(data.commits30d, total.reduce((s, n) => s + n, 0));
  assert.deepEqual(rows.map((r) => [r.label, r.days.reduce((s, n) => s + n, 0)]), [["busy", 4], ["older", 1]]);
});

test("draws the days with the organisation's brand, in either language", () => {
  assert.deepEqual(quartiles([0, 8, 1, 2, 3, 4, 5, 6, 7]), [2, 4, 6]);
  assert.equal(level(1, quartiles([1])), 1);
  const days = Array.from({ length: 30 }, (_, i) => (i === 29 ? 1 : 0));
  const recent = { start: "2026-11-27", total: days, rows: [{ label: "only", days, lastCommit: "2026-12-26T01:00:00Z" }] };
  const theme = new Theme("light", { light: { brand: "#CC4D00" } });
  const svg = new RecentChart(theme, recent, "es", STRINGS.es, "Últimos 30 días").render();

  assert.match(svg, /fill="#CC4D00"/);
  assert.match(svg, />Todos los repositorios</);
  assert.match(svg, />26 dic</);
  assert.equal(svg.match(/class="column"/g).length, 1);
});

test("leaves the 30-day chart and figure out until there are commits", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "profile-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const paths = {
    assets: join(root, "assets"),
    projects: join(root, "projects"),
    readme: (locale) => join(root, `README.${locale}.md`),
  };
  const metrics = new Content({
    org: { login: "didactika", name: "Didactika", tagline: both("Tagline") },
    sections: {
      about: { enabled: false }, projects: { enabled: false }, contributors: { enabled: false },
      contributing: { enabled: false }, founders: { enabled: false },
    },
    copy: {
      metrics: {
        heading: both("Numbers"), languages: both("Languages"), licenses: both("Licenses"),
        weekday: both("Weekdays"), activity: both("Activity"),
      },
      footer: both("Footer"),
    },
    groups: [],
  });
  const render = async (commits) => {
    const { data } = await collect([{ repo: repository("didactika/own", typed("service")), commits }]);
    const log = { step() {}, warn() {}, removed() {}, warnings: [] };
    await new ProfileGenerator({ content: metrics, data, log, paths }).run();
    const stats = await readFile(join(paths.assets, "stats-en-light.svg"), "utf8");
    return {
      charts: (await readdir(paths.assets)).filter((name) => name.startsWith("recent-")).length,
      readme: await readFile(paths.readme("en"), "utf8"),
      kpi: stats.includes(STRINGS.en.commits30d.toUpperCase()),
      figures: stats.match(/class="rise"/g).length,
    };
  };

  for (const [commits, charts, figures] of [[[commit("2026-12-26T01:00:00Z")], 8, 6], [[], 0, 5], [[commit("2026-12-26T01:00:00Z")], 8, 6]]) {
    const result = await render(commits);

    assert.equal(result.charts, charts);
    assert.equal(result.figures, figures);
    assert.equal(result.kpi, charts > 0);
    assert.equal(result.readme.includes("recent-en"), charts > 0);
  }
});

test("serves a narrow drawing to phones, the wide dark one first", () => {
  const picture = links.picture("recent-en", "Recent", "100%", "recent-narrow-en");
  const sources = [...picture.matchAll(/<source media="([^"]+)" srcset="[^"]*\/([\w-]+)\.svg">/g)]
    .map((match) => [match[1], match[2]]);

  assert.deepEqual(sources, [
    ["(min-width: 601px) and (prefers-color-scheme: dark)", "recent-en-dark"],
    ["(prefers-color-scheme: dark)", "recent-narrow-en-dark"],
    ["(max-width: 600px)", "recent-narrow-en-light"],
  ]);
  assert.match(picture, /<img alt="Recent" src="[^"]*\/recent-en-light\.svg" width="100%">/);
});

test("draws the narrow charts on a phone-sized canvas, all thirty days included", () => {
  const theme = new Theme("light");
  const days = Array.from({ length: 30 }, () => 1);
  const recent = { start: "2026-11-27", total: days, rows: [{ label: "only", days, lastCommit: "2026-12-26T01:00:00Z" }] };
  const svg = new RecentChart(theme, recent, "en", STRINGS.en, "t", { narrow: true }).render();

  assert.match(svg, /viewBox="0 0 360 /);
  assert.equal(svg.match(/class="column"/g).length, 30);
  assert.equal(svg.match(/>\d+ (Nov|Dec)</g).length, 2);
});

test("warns about listed projects without a description", () => {
  const warnings = [];
  const repos = [repository("didactika/mute", { ...typed("service"), description: null })];
  const generator = new ProfileGenerator({
    content, data: { repos }, log: { step() {}, warn: (m) => warnings.push(m), removed() {} },
    paths: { assets: "unused", projects: "unused" },
  });
  generator.warnUndescribed();

  assert.deepEqual(warnings, ["didactika/mute has no description"]);
});

test("a column with nothing in it is left out of the package index", () => {
  const table = indexTable("npm", [{
    name: "a", anchor: "a", description: "d", latest: null, lines: [], install: null,
  }], "en");

  assert.equal(table.split("\n")[0], "| Package | What it does | Latest |");
  assert.doesNotMatch(table, /Maintained/);
});

test("content.json without the new keys still works", () => {
  const old = new Content({ org: { login: "x" }, groups: [] });

  assert.deepEqual(old.excludedContributors, []);
  assert.equal(old.section("metrics").recentRows, undefined);
});

const client = (answers) => {
  const waits = [];
  const github = new GitHubClient({
    token: "t", log: { detail() {} },
    fetchImpl: async () => answers.shift(),
    sleep: async (ms) => { waits.push(ms); },
  });
  return { github, waits };
};
const json = (status, body = {}, headers = {}) => new Response(JSON.stringify(body), { status, headers });

test("an answer that is not the data stops the run", async () => {
  const refused = async (answers, options) => assert.rejects(client(answers).github.get("/x", options), /Refusing to render/);

  await refused([json(202), json(202)], { retries202: 1 });
  await refused([json(403, { message: "Resource not accessible" })]);
  await refused([json(404)]);
  await refused([429, 429, 429].map((status) => json(status)));
  assert.equal(await client([json(404)]).github.get("/x", { optional: true }), null);
  assert.equal(await client([new Response(null, { status: 204 })]).github.get("/x"), null);
});

test("statistics and rate limits are waited out", async () => {
  const { github, waits } = client([
    json(202), json(403, {}, { "retry-after": "5" }), json(403, { message: "secondary rate limit" }), json(200, [1]),
  ]);

  assert.deepEqual(await github.get("/x"), [1]);
  assert.deepEqual(waits, [2000, 5000, 60000]);
});

test("credits the repository the generator was checked out from", () => {
  const config = (url) => `[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*\n`;
  const expected = "https://github.com/acme/profile-generator/blob/main/generate-profile.mjs";

  assert.equal(generatorUrlFrom(config("https://github.com/acme/profile-generator")), expected);
  assert.equal(generatorUrlFrom(config("git@github.com:acme/profile-generator.git")), expected);
  assert.equal(generatorUrlFrom(config("https://example.com/x/y")), null);
});
