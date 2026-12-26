/**
 * The full listing for one project group, one page per language, built so a reader can find a project three ways:
 * scanning an index with one line for each, reading across a compatibility matrix for their own Moodle, or going down
 * to the detail card of one — badges, the install line, the description and where its supported versions are listed.
 *
 * What is published where people look for it is on the group's page. The rest is on a page of its own, in a section
 * per state (released on GitHub, or in development), each with the same views.
 */

import { escapeXml } from "../text.mjs";
import { STRINGS } from "../strings.mjs";
import { Badges } from "./badges.mjs";
import { supportedVersions } from "../supported-versions.mjs";
import { moodleLabel, moodleSupport, pluginComponent, releaseColumns } from "../moodle-plugin.mjs";
import { groupKind, hasDescription, stateOf } from "../publication.mjs";
import { LISTING_COPY, anchorFor, compatibilityMatrix, indexTable } from "./listing.mjs";

export class ProjectPage {
  /** @param view "published" for the projects people can find in the directory or on npm, "unpublished" for the rest */
  constructor({ content, data, links, group, locale, stamp, view = "published" }) {
    this.view = view;
    this.content = content;
    this.data = data;
    this.links = links;
    this.group = group;
    this.locale = locale;
    this.stamp = stamp;
  }

  get filename() {
    return `${this.group.id}${this.view === "unpublished" ? "-unpublished" : ""}${this.locale === "es" ? ".es" : ""}.md`;
  }

  /** What the group lists, which decides its catalogue, columns and wording. */
  get kind() {
    return groupKind(this.group);
  }

  /** The unpublished page exists only when something is unpublished. */
  get hasContent() {
    return this.view === "published" || this.#rows().some((row) => row.state !== "published");
  }

  #rows() {
    const projects = this.content.projectsIn(this.group.id, this.data.repos);
    // By the name that is shown, so the index, the matrix and the details agree on the order a reader scans them in.
    return projects.filter((p) => this.content.repositoryFor(this.data.repos, p.repo)).map((p) => this.#row(p))
      .sort((a, b) => a.name.replace(/^@/, "").localeCompare(b.name.replace(/^@/, "")));
  }

  render() {
    const locale = this.locale;
    const c = this.content.copy.projects;
    const projects = this.content.projectsIn(this.group.id, this.data.repos);
    const showPending = this.content.section("projects").showPending !== false;
    const pending = showPending
      ? projects.filter((p) => !this.content.repositoryFor(this.data.repos, p.repo))
      : [];
    const rows = this.#rows();
    const published = rows.filter((row) => row.state === "published");
    const unpublished = rows.filter((row) => row.state !== "published");
    const copy = LISTING_COPY[locale];
    const unpublishedView = this.view === "unpublished";
    const group = this.group;
    const heading = unpublishedView ? `${group.label[locale]} · ${copy.unpublished[this.kind]}` : group.label[locale];
    const intro = unpublishedView ? copy.unpublishedNote[this.kind] : group.blurb[locale];
    const body = unpublishedView
      ? `${this.#overview(unpublished, [])}${["released", "development"].map((state) => this.#stateSection(state, unpublished)).join("")}`
      : `${this.#overview(published, unpublished)}${published.length
        ? `<sub>${copy.how[this.kind].published}</sub>\n\n${this.#views(published, "##")}`
        : `_${STRINGS[locale].noData}_\n\n`}${this.#soon(pending, c, locale)}`;
    const back = unpublishedView
      ? `<a href="${this.links.projectPage(group.id, locale)}">← ${group.label[locale]}</a>`
      : `<a href="${locale === "es" ? this.links.profileEs : this.links.profileEn}">← ${c.back[locale]}</a>`;

    return `<!--
  GENERATED FILE — DO NOT EDIT.
  Rendered from profile/data/content.json + the GitHub API by
  profile-generator. Last generated: ${this.stamp}
-->

${this.links.tabBar(locale, this.links.projectPage(group.id, "en", this.view), this.links.projectPage(group.id, "es", this.view))}

# ${heading}

${intro}

${body}<sub>${back}</sub>
`;
  }

  /** Everything the index, the matrix and the card of one project are made from. */
  #row(project) {
    const repo = this.content.repositoryFor(this.data.repos, project.repo);
    const support = this.kind === "moodle" ? moodleSupport(repo.moodleLines) : null;
    const state = stateOf(this.kind, repo);
    const published = state === "published";
    // Only a package that is on npm has an npm page and an install line.
    const npm = published && this.kind === "npm" ? project.npm || repo.packages.npm.name : undefined;
    const npmVersion = repo.packages?.npm?.version;
    const image = published && this.kind === "service" ? repo.containerImage : null;
    // A service is known by the version of the image one pulls.
    const latest = image
      ? { tag: image.version, url: repo.latestRelease?.url || `${repo.html_url}/releases` }
      : repo.latestRelease
        || (npmVersion && npm ? { tag: `v${npmVersion}`, url: `https://www.npmjs.com/package/${npm}` } : null);

    // A plugin is known by its component (local_demo), which its version.php states, rather than by the name of its
    // repository (moodle-local_demo), so every plugin is written the way Moodle writes it.
    const component = this.kind === "moodle" ? pluginComponent(repo) : null;
    const name = component || project.name;
    const description = project.desc[this.locale];

    return {
      project,
      repo,
      name,
      anchor: anchorFor(name),
      state,
      image,
      license: repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION" ? repo.license.spdx_id : null,
      npm,
      moodleUrl: published ? repo.moodleDirectory?.url || project.moodleUrl : undefined,
      // The PHP the README of the plugin states, which is the plugin's to maintain; no badge there, none here.
      php: repo.phpBadge || null,
      // A repository with no description of its own is described by its name, which says nothing, so it says nothing.
      description: hasDescription(description, [project.name, repo.name, name]) ? description : "",
      support,
      latest,
      lines: supportedVersions(this.group, repo.branchNames),
      install: npm ? `npm install ${npm}` : image ? `docker pull ${image.name}:${image.version}` : null,
    };
  }

  /** How many projects there are, how many are in each other state and, for plugins, how far the Moodle versions they
   *  cover reach. */
  #overview(published, unpublished) {
    const all = [...published, ...unpublished];
    if (!all.length) return "";
    const copy = LISTING_COPY[this.locale];
    const [one, many] = copy.nouns[this.kind];
    const parts = [`<b>${all.length} ${all.length === 1 ? one : many}</b>`];
    const columns = this.kind === "moodle" ? releaseColumns(all.map((row) => row.support)) : [];
    if (columns.length) {
      const first = columns[0];
      const last = columns[columns.length - 1];
      const label = (code) => `<code>${moodleLabel(code)}</code>`;
      parts.push(`Moodle ${first === last ? label(first) : `${label(first)} – ${label(last)}`}`);
    }
    for (const state of ["released", "development"]) {
      const count = unpublished.filter((row) => row.state === state).length;
      if (!count) continue;
      const href = `${this.links.projectPage(this.group.id, this.locale, "unpublished")}#${anchorFor(copy.sections[state])}`;
      parts.push(`<a href="${href}"><b>${count}</b> ${copy.states[state]}</a>`);
    }
    return `<p>${parts.join(" · ")}</p>\n\n---\n\n`;
  }

  /** The projects of one state, under a heading that names it and says how to get them. */
  #stateSection(state, rows) {
    const own = rows.filter((row) => row.state === state);
    if (!own.length) return "";
    const copy = LISTING_COPY[this.locale];
    return `## ${copy.sections[state]}\n\n<sub>${copy.how[this.kind][state]}</sub>\n\n${this.#views(own, "###")}`;
  }

  /** The index, the matrix and the cards of a set of projects, under headings of the given level. */
  #views(rows, level) {
    if (!rows.length) return "";
    const copy = LISTING_COPY[this.locale];
    return `${level} ${copy.find[this.kind]}\n\n${indexTable(this.kind, rows, this.locale)}\n\n${this.#matrix(rows, level)}${this.#details(rows, level)}`;
  }

  /** The matrix as a heading of the page, or under a bold caption where the page already has a heading above it. */
  #matrix(rows, style) {
    if (this.kind !== "moodle") return "";
    const copy = LISTING_COPY[this.locale];
    const columns = releaseColumns(rows.map((row) => row.support));
    const table = compatibilityMatrix(columns, rows, copy.columns.moodle.name);
    if (!table) return "";
    const caption = style === "bold" ? `<p><b>${copy.matrix}</b></p>` : `${style} ${copy.matrix}`;
    return `${caption}\n\n<sub>${copy.matrixNote}</sub>\n\n${table}\n\n`;
  }

  #details(rows, level) {
    const copy = LISTING_COPY[this.locale];
    return `---\n\n${level} ${copy.details}\n\n${rows.map((row) => this.#card(row, `${level}#`)).join("\n\n")}\n\n`;
  }

  #card(row, level) {
    const { project: p, repo: r } = row;
    const copy = LISTING_COPY[this.locale];
    const docs = p.docsUrl || (r.homepage && !/moodle\.org|npmjs\.com/i.test(r.homepage) ? r.homepage : null);
    const links = [
      `<a href="${r.html_url}">GitHub</a>`,
      row.moodleUrl && `<a href="${row.moodleUrl}">Moodle.org</a>`,
      row.npm && `<a href="https://www.npmjs.com/package/${row.npm}">npm</a>`,
      docs && `<a href="${docs}">${copy.docs}</a>`,
      ...(r.apiContracts || []).map((file) =>
        `<a href="${r.html_url}/blob/${r.default_branch || "main"}/docs/api/${file}">${file === "openapi.yaml" ? "OpenAPI" : "AsyncAPI"}</a>`),
      `<a href="${r.html_url}/releases">${copy.releases}</a>`,
    ].filter(Boolean).join(" · ");
    const install = row.install ? `\n\`\`\`bash\n${row.install}\n\`\`\`\n` : "";
    const license = this.kind === "service" && row.license ? `\n<p><b>${copy.license}:</b> ${escapeXml(row.license)}</p>\n` : "";
    const badges = Badges.for({ ...p, npm: row.npm }, r, this.content.theme, {
      kind: this.kind,
      support: row.support,
      php: row.php,
    });

    return `${level} ${escapeXml(row.name)}

<p>${badges}</p>

${row.description ? `${escapeXml(row.description)}\n` : ""}${install}${license}${this.#supported(row)}
<sub>${links}</sub>

---`;
  }

  /** What a plugin supports, from the \`supported\` of the \`version.php\` of each of its lines, every release between the
   *  lowest and the highest listed; and for a package, the lines whose branches still exist. Nothing here is typed by
   *  hand, so nothing can outlive the truth. */
  #supported(row) {
    const scheme = this.group.supportedBranches;
    if (!scheme) return "";

    const labels = row.support ? row.support.labels : row.lines;
    if (!labels.length) return "";

    return `\n<p><b>${scheme.label[this.locale]}:</b> ${labels.map((v) => `<code>${escapeXml(v)}</code>`).join(" · ")}</p>\n`;
  }

  #soon(pending, c, locale) {
    if (!pending.length) return "";
    return `
## ${c.soonHeading[locale]}

<sub>${c.soonNote[locale]}</sub>

${pending.map((p) => `- **${p.name}** — ${p.desc[locale]}`).join("\n")}
`;
  }
}
