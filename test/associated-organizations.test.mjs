import assert from "node:assert/strict";
import test from "node:test";

import { Content } from "../lib/content.mjs";
import { ReadmePage } from "../lib/pages/readme.mjs";
import { ProfileCollector } from "../lib/sources/collector.mjs";
import { Theme } from "../lib/theme.mjs";
import { Badges } from "../lib/pages/badges.mjs";
import { Links } from "../lib/pages/links.mjs";
import { ParentAffiliation } from "../lib/drawings/parent-affiliation.mjs";

function repository(fullName, extra = {}) {
  const [owner, name] = fullName.split("/");
  return {
    name,
    full_name: fullName,
    html_url: `https://github.com/${fullName}`,
    owner: { login: owner },
    private: false,
    archived: false,
    fork: false,
    stargazers_count: 1,
    license: { spdx_id: "MIT" },
    ...extra,
  };
}

test("aggregates repositories from associated organizations", async () => {
  const primary = repository("didactika/prisma-entity");
  const associated = repository("resilientmq/core");
  const calls = [];
  const github = {
    async get(path) {
      calls.push(path);
      if (path === "/orgs/didactika") {
        return {
          login: "didactika", name: "Didactika", description: "Educational technology",
          avatar_url: "didactika-avatar", html_url: "https://github.com/didactika", blog: "https://didactika.org",
        };
      }
      if (path === "/orgs/resilientmq") {
        return {
          login: "resilientmq", name: "ResilientMQ", description: "Reliable event processing",
          avatar_url: "resilient-avatar", html_url: "https://github.com/resilientmq", blog: "",
        };
      }
      if (path.startsWith("/orgs/didactika/")) return [primary];
      if (path.startsWith("/orgs/resilientmq/")) return [associated];
      if (path.endsWith("/branches?per_page=100")) return [{ name: "main" }];
      if (path.endsWith("/languages")) return { TypeScript: 100 };
      if (path.endsWith("/contributors?per_page=100")) {
        return [{ login: "hector-ae21", type: "User", contributions: 10, avatar_url: "avatar", html_url: "profile" }];
      }
      if (path.endsWith("/stats/commit_activity")) {
        return [{ week: 1, total: 10, days: [0, 2, 2, 2, 2, 2, 0] }];
      }
      if (path.endsWith("/releases?per_page=100")) return [{}];
      if (path.endsWith("/releases/latest")) return null;
      if (path.endsWith("/contents/version.php")) return null;
      if (path.includes("/commits?since=")) return [];
      throw new Error(`Unexpected GitHub request: ${path}`);
    },
  };

  const collector = new ProfileCollector({
    github,
    log: { step() {}, detail() {}, warn() {} },
  });
  const data = await collector.collect(["didactika", "resilientmq"]);

  assert.equal(data.repos.length, 2);
  assert.equal(data.stars, 2);
  assert.equal(data.releases, 2);
  assert.equal(data.organizations[1].description, "Reliable event processing");
  assert.equal(data.organizations[1].avatar, "resilient-avatar");
  assert.equal(data.contributors[0].contributions, 20);
  assert.equal(data.repositoryCount, 2);
  assert.equal(data.commits30d, 0);
  assert.ok(calls.includes("/repos/resilientmq/core/stats/commit_activity"));
});

test("resolves short primary ids and qualified associated ids", () => {
  const content = new Content({
    org: {
      login: "didactika",
      associatedOrganizations: ["another-org"],
      memberOrganizations: [{ login: "resilientmq", name: "ResilientMQ" }],
    },
    projects: [],
  });
  const repos = [repository("didactika/core"), repository("resilientmq/core")];

  assert.deepEqual(content.metricOrganizations, ["didactika", "another-org", "resilientmq"]);
  assert.equal(content.repositoryFor(repos, "core").full_name, "didactika/core");
  assert.equal(content.repositoryFor(repos, "resilientmq/core").full_name, "resilientmq/core");
});

test("discovers typed projects across organizations and preserves editorial overrides", () => {
  const content = new Content({
    org: { login: "didactika" },
    groups: [{ id: "npm", projectTypes: ["npm-package"] }],
    projects: [
      {
        repo: "prisma-entity", group: "npm", name: "Curated name",
        desc: { en: "Curated description", es: "Descripción editorial" },
      },
      {
        repo: "future-package", group: "npm", name: "Future package",
        desc: { en: "Not public yet", es: "Todavía no es público" },
      },
    ],
  });
  const repos = [
    repository("didactika/prisma-entity", {
      description: "Repository description",
      custom_properties: { "project-type": "npm-package" },
    }),
    repository("resilientmq/core", {
      description: "Reliable RabbitMQ processing",
      homepage: "https://www.npmjs.com/package/%40resilientmq%2Fcore",
      custom_properties: { "project-type": "npm-package" },
    }),
    repository("didactika/service", {
      description: "Not an npm package",
      custom_properties: { "project-type": "service" },
    }),
  ];

  const projects = content.projectsIn("npm", repos);

  assert.deepEqual(projects.map((project) => project.repo), [
    "prisma-entity", "resilientmq/core", "future-package",
  ]);
  assert.equal(projects[0].desc.en, "Curated description");
  assert.equal(projects[1].name, "@resilientmq/core");
  assert.equal(projects[1].npm, "@resilientmq/core");
  assert.equal(projects[1].desc.es, "Reliable RabbitMQ processing");
});

test("discovers registry-verified npm packages without custom properties", () => {
  const content = new Content({
    org: { login: "resilientmq" },
    groups: [{ id: "npm", discover: { npm: true } }],
    projects: [{
      repo: "prisma-connector",
      group: "npm",
      name: "Curated Prisma connector",
      desc: { en: "Curated description", es: "Descripción editorial" },
    }],
  });
  const repos = [
    repository("resilientmq/prisma-connector", {
      description: "Prisma persistence connector",
      packages: {
        npm: { name: "@resilientmq/prisma-connector", version: "0.1.1" },
      },
    }),
    repository("resilientmq/core", {
      description: "Reliable RabbitMQ processing",
      packages: { npm: { name: "@resilientmq/core", version: "3.0.1" } },
    }),
    repository("resilientmq/unpublished", {
      description: "Not published",
    }),
  ];

  const projects = content.projectsIn("npm", repos);

  assert.deepEqual(projects.map((project) => project.repo), ["prisma-connector", "core"]);
  assert.equal(projects[0].name, "Curated Prisma connector");
  assert.equal(projects[1].name, "@resilientmq/core");
  assert.equal(projects[1].npm, "@resilientmq/core");
});

test("an explicit project group prevents dynamic reassignment", () => {
  const content = new Content({
    org: { login: "resilientmq" },
    groups: [
      { id: "runtime", projectTypes: ["npm-package"] },
      { id: "types" },
    ],
    projects: [{
      repo: "types__core", group: "types", name: "Types",
      desc: { en: "Types", es: "Tipos" },
    }],
  });
  const repos = [repository("resilientmq/types__core", {
    custom_properties: { "project-type": "npm-package" },
  })];

  assert.deepEqual(content.projectsIn("runtime", repos), []);
  assert.equal(content.projectsIn("types", repos).length, 1);
});

test("renders a parent directly below the organization name", () => {
  const localized = (value) => ({ en: value, es: value });
  const content = new Content({
    org: {
      login: "resilientmq",
      name: "ResilientMQ",
      tagline: localized("Reliable messaging"),
      parent: { name: "Didactika", url: "https://github.com/didactika", label: localized("Part of") },
    },
    copy: {
      about: { heading: localized("About"), body: { en: [], es: [] }, quote: localized("Quote") },
      projects: { heading: localized("Projects") },
      metrics: {
        heading: localized("Metrics"), languages: localized("Languages"), licenses: localized("Licenses"),
        weekday: localized("Weekdays"), perRepo: localized("Repositories"), activity: localized("Activity"),
      },
      contributors: { heading: localized("Contributors") },
      contributing: { heading: localized("Contributing"), steps: { en: [], es: [] } },
      founders: { heading: localized("Founder"), intro: localized("Intro"), role: localized("Founder") },
      footer: localized("Footer"),
    },
    groups: [],
    projects: [],
    founders: [{
      name: "Hector", github: "hector-ae21", linkedin: "https://example.com",
      bio: localized("Bio"),
    }],
  });
  const links = {
    profileEn: "https://github.com/resilientmq",
    profileEs: "https://example.com/es",
    tabBar: () => "",
    picture: () => "",
    chartGrid: () => "",
    parentAffiliation: (locale, label, url) =>
      `<a href="${url}"><img src="parent-${locale}.svg" alt="${label}" height="12"></a>`,
  };

  const output = new ReadmePage({
    content,
    data: { repos: [], contributors: [] },
    links,
    locale: "en",
    stamp: "2026-08-12",
  }).render();

  assert.match(output, /<h1 align="center">ResilientMQ<br><a href="https:\/\/github\.com\/didactika"><img src="parent-en\.svg" alt="Part of · Didactika" height="12"><\/a><\/h1>/);
  assert.doesNotMatch(output, /<\/h1>\s*<p[^>]*>[^<]*Part of/);
  assert.doesNotMatch(output, /href="undefined"/);
});

test("draws parent affiliations at a fixed tiny size", () => {
  const svg = new ParentAffiliation(new Theme("dark"), "Part of · Didactika").render();

  assert.match(svg, /<svg[^>]*height="12"/);
  assert.match(svg, /font-size="9"/);
  assert.match(svg, />Part of · Didactika<\/text>/);
});

test("links the tiny affiliation with light and dark assets", () => {
  const output = new Links("resilientmq", "main").parentAffiliation(
    "en", "Part of · Didactika", "https://github.com/didactika",
  );

  assert.match(output, /^<a href="https:\/\/github\.com\/didactika">/);
  assert.match(output, /parent-en-dark\.svg/);
  assert.match(output, /parent-en-light\.svg/);
  assert.match(output, /alt="Part of · Didactika"/);
  assert.match(output, /height="12"/);
});

test("renders member organizations at the end from GitHub profile data", () => {
  const localized = (value) => ({ en: value, es: value });
  const content = new Content({
    org: {
      login: "didactika", name: "Didactika", tagline: localized("Tagline"),
      memberOrganizations: [{ login: "resilientmq", name: "ResilientMQ" }],
    },
    sections: {
      about: { enabled: false }, projects: { enabled: false }, metrics: { enabled: false },
      contributors: { enabled: false }, contributing: { enabled: false }, founders: { enabled: false },
      memberOrganizations: { enabled: true },
    },
    copy: {
      memberOrganizations: { heading: localized("Member organizations") },
      footer: localized("Footer"),
    },
    groups: [], projects: [], founders: [],
  });
  const links = {
    profileEn: "https://github.com/didactika", profileEs: "https://example.com/es",
    tabBar: () => "", picture: () => "",
  };
  const output = new ReadmePage({
    content,
    data: {
      repos: [], contributors: [],
      organizations: [{
        login: "resilientmq", name: "RabbitMQ Resilience Packages",
        description: "Reliable event processing for RabbitMQ",
        avatar: "https://avatars.example/resilient?v=4", url: "https://github.com/resilientmq",
      }],
    },
    links, locale: "en", stamp: "2026-08-12",
  }).render();

  assert.match(output, /## Member organizations/);
  assert.match(output, /<img src="https:\/\/avatars\.example\/resilient\?v=4&s=160"[^>]*ResilientMQ logo/);
  assert.match(output, /Reliable event processing for RabbitMQ/);
  const memberSection = output.slice(output.indexOf("## Member organizations"));
  assert.equal((memberSection.match(/^## /gm) || []).length, 1);
});

test("supports organization-specific brand colors", () => {
  const custom = {
    light: { brand: "#CC4D00" },
    dark: { brand: "#FF7021" },
  };
  const light = new Theme("light", custom);
  const dark = new Theme("dark", custom);

  assert.equal(light.brand, "#CC4D00");
  assert.equal(light.brandSoft, "rgba(204,77,0,0.14)");
  assert.equal(dark.brand, "#FF7021");
  assert.equal(dark.brandSoft, "rgba(255,112,33,0.18)");
  assert.match(Badges.for({ npm: "@resilientmq/core" }, repository("resilientmq/core"), custom), /color=CC4D00/);
});

test("renders only sections enabled by profile data", () => {
  const localized = (value) => ({ en: value, es: value });
  const content = new Content({
    org: { login: "minimal", name: "Minimal", tagline: localized("Tagline") },
    sections: {
      about: { enabled: false }, projects: { enabled: false }, metrics: { enabled: false },
      contributors: { enabled: false }, contributing: { enabled: false }, founders: { enabled: false },
    },
    copy: { footer: localized("Footer") },
    groups: [], projects: [], founders: [],
  });
  const links = {
    profileEn: "https://github.com/minimal", profileEs: "https://example.com/es",
    tabBar: () => "", picture: () => { throw new Error("disabled metrics must not render pictures"); },
  };

  const output = new ReadmePage({
    content, data: { repos: [], contributors: [] }, links, locale: "en", stamp: "2026-08-12",
  }).render();

  assert.match(output, /<h1 align="center">Minimal<\/h1>/);
  assert.doesNotMatch(output, /^## /m);
});

const real = new Links("didactika", "main");

const renderGroups = (count) => {
  const localized = (value) => ({ en: value, es: value });
  const content = new Content({
    org: { login: "didactika", name: "Didactika", tagline: localized("Tagline") },
    sections: {
      about: { enabled: false }, metrics: { enabled: false }, contributors: { enabled: false },
      contributing: { enabled: false }, founders: { enabled: false }, projects: { enabled: true, showPending: false },
    },
    copy: {
      projects: {
        heading: localized("Projects"), count: localized("published"), viewAll: localized("Browse"),
        soonHeading: localized("Soon"),
      },
      footer: localized("Footer"),
    },
    groups: [
      { id: "npm", label: localized("Packages"), blurb: localized("Libraries") },
      { id: "moodle", label: localized("Moodle"), blurb: localized("Plugins") },
      { id: "tools", label: localized("Tools"), blurb: localized("Utilities") },
      { id: "apps", label: localized("Apps"), blurb: localized("Applications") },
    ].slice(0, count),
    projects: [], founders: [],
  });
  const links = {
    profileEn: "https://github.com/didactika", profileEs: "https://example.com/es",
    tabBar: () => "", projectPage: (id, _locale, view = "published") => `https://example.com/${id}/${view}`,
    inlinePicture: real.inlinePicture, responsivePicture: real.responsivePicture, assets: real.assets,
  };
  return new ReadmePage({
    content, data: { repos: [], contributors: [] }, links, locale: "en", stamp: "2026-08-12",
  }).render();
};

const cards = (output) => [...output.matchAll(/card-(\w+)-en-light\.svg" width="(\d+)"/g)].map((match) => [match[1], match[2]]);

test("draws one card per group as a link to its listing, without a table", () => {
  assert.deepEqual(cards(renderGroups(1)), [["npm", "560"]]);
  assert.deepEqual(cards(renderGroups(3)), [["npm", "272"], ["moodle", "272"], ["tools", "272"]]);
  assert.match(renderGroups(1), /<source media="\(max-width: 600px\)" srcset="[^"]*card-npm-narrow-en-light\.svg">/);
  assert.doesNotMatch(renderGroups(3), /<table>|narrow/);
  assert.match(renderGroups(3), /<a href="https:\/\/example\.com\/npm\/published"><picture>/);
});

test("breaks four cards into two pairs", () => {
  const rows = (count) => renderGroups(count).split("<br>").map((part) => cards(part).length).filter(Boolean);

  assert.deepEqual(rows(2), [2]);
  assert.deepEqual(rows(3), [3]);
  assert.deepEqual(rows(4), [2, 2]);
});

test("names a group with nothing in it without any figure", () => {
  const output = renderGroups(3);

  assert.doesNotMatch(output, /Browse/);
  assert.match(output, /alt="Packages"/);
  assert.doesNotMatch(output, /in development/i);
});
