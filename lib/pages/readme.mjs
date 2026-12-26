/**
 * The organisation profile page itself: github.com/<org> renders the English
 * version, and the language switcher at the top links to the Spanish one.
 */

import { escapeXml } from "../text.mjs";
import { GENERATOR_URL } from "../config.mjs";
import { STRINGS } from "../strings.mjs";
import { STATES, groupKind, stateOf } from "../publication.mjs";
import { LISTING_COPY, anchorFor } from "./listing.mjs";

export class ReadmePage {
  constructor({ content, data, links, locale, stamp }) {
    this.content = content;
    this.data = data;
    this.links = links;
    this.locale = locale;
    this.stamp = stamp;
  }

  get filename() {
    return this.locale === "es" ? "README.es.md" : "README.md";
  }

  render() {
    const org = this.content.org;
    const c = this.content.copy;
    const locale = this.locale;
    const other = locale === "en" ? "es" : "en";
    const otherUrl = other === "es" ? this.links.profileEs : this.links.profileEn;

    const sections = [
      this.content.sectionEnabled("about") && this.#about(c, locale),
      this.content.sectionEnabled("projects") && this.#projects(c, locale),
      this.content.sectionEnabled("metrics") && this.#metrics(c, locale),
      this.content.sectionEnabled("contributors") && this.#contributorsSection(c, locale),
      this.content.sectionEnabled("contributing") && this.#contributing(c, locale),
      this.content.sectionEnabled("donations") && this.#donations(c, locale),
      this.content.sectionEnabled("founders") && this.#foundersSection(c, locale),
      this.content.sectionEnabled("memberOrganizations") && this.#memberOrganizationsSection(c, locale),
    ].filter(Boolean).join("\n\n");

    return `<!--
  GENERATED FILE — DO NOT EDIT.
  Rendered from profile/data/content.json + the GitHub API by
  profile-generator, on a schedule. Edit the JSON, not this.
  Last generated: ${this.stamp}
-->

${this.links.tabBar(locale, this.links.profileEn, this.links.profileEs)}

<h1 align="center">${escapeXml(org.name)}${this.content.sectionEnabled("parent") ? this.#parent(locale) : ""}</h1>

<p align="center"><strong>${escapeXml(org.tagline[locale])}</strong></p>

<p align="center">
  ${org.website ? `<a href="${org.website}">${org.website.replace("https://", "")}</a> ·\n  ` : ""}<a href="${this.links.profileEn}">GitHub</a> ·
  <a href="${otherUrl}">${other.toUpperCase()}</a>
</p>

${this.content.sectionEnabled("metrics") ? this.links.picture(`stats-${locale}`, "Organisation statistics") : ""}

${sections}

---

${this.#footer(org, c)}
`;
  }

  #about(c, locale) {
    return `## ${c.about.heading[locale]}\n\n${c.about.body[locale].join("\n\n")}\n\n> ${c.about.quote[locale]}`;
  }

  #projects(c, locale) {
    return `## ${c.projects.heading[locale]}\n\n${this.#projectIndex(locale)}`;
  }

  #metrics(c, locale) {
    const grid = this.links.chartGrid(locale, [
      [{ base: "languages", alt: c.metrics.languages[locale] },
       { base: "licenses", alt: c.metrics.licenses[locale] }],
    ]);
    const full = (base, alt) => this.links.picture(`${base}-${locale}`, alt);
    return [
      `## ${c.metrics.heading[locale]}`,
      grid,
      ...(this.data.commits30d > 0 ? [full("recent", this.#recentAlt())] : []),
      full("activity", c.metrics.activity[locale]),
      full("weekday", c.metrics.weekday[locale]),
    ].join("\n\n");
  }

  #recentAlt() {
    const count = this.data.recent?.rows.length ?? 0;
    const es = this.locale === "es";
    const daily = es ? "Commits por día en los últimos 30 días" : "Commits per day over the last 30 days";
    if (!count) return daily;
    const repositories = count === 1
      ? es ? "del repositorio más reciente" : "the most recently active repository"
      : es ? `de los ${count} repositorios más recientes` : `the ${count} most recently active repositories`;
    return es ? `${daily}, y los días con actividad ${repositories}` : `${daily}, and the days with activity in ${repositories}`;
  }

  #contributorsSection(c, locale) {
    return `## ${c.contributors.heading[locale]}\n\n${this.#contributors()}`;
  }

  #contributing(c, locale) {
    const steps = c.contributing.steps[locale].map((step, index) => `${index + 1}. ${step}`).join("\n");
    return `## ${c.contributing.heading[locale]}\n\n${steps}\n${this.#contributingDocs(c.contributing, locale)}`;
  }

  #donations(c, locale) {
    const donations = c.donations;
    const url = this.content.section("donations").url;

    if (!donations?.heading?.[locale] || !url) return "";

    return `## ${donations.heading[locale]}

  ${donations.body[locale]}

  <p align="center">
    <a href="${url}"><strong>☕ ${donations.button[locale]}</strong></a>
  </p>`;
  }

  #foundersSection(c, locale) {
    return `## ${c.founders.heading[locale]}\n\n${c.founders.intro[locale]}\n\n${this.#founders(locale)}`;
  }

  #memberOrganizationsSection(c, locale) {
    const cards = this.#memberOrganizations(locale);
    if (!cards || !c.memberOrganizations?.heading?.[locale]) return "";
    return `## ${c.memberOrganizations.heading[locale]}\n\n${cards}`;
  }

  /** Compact category cards on the profile — two columns when there is room,
   *  linking out to each detail page. */
  #projectIndex(locale) {
    const showPending = this.content.section("projects").showPending !== false;
    const groups = this.content.groups.map((group) => this.#groupSummary(group))
      // A service nobody can get yet does not earn a card: it is on its listing page.
      .filter((g) => g.kind !== "service" || g.counts.published || g.counts.released);
    return this.#cardTable(groups, (g, span) => this.#groupCard(g, span, showPending, locale));
  }

  /** Cards two to a row. An unpaired last card spans both columns without a
   *  width, which would otherwise resize the columns above it; a card alone in
   *  the table takes the full width.
   *
   *  @param card renders one item, given the attributes that size its cell. */
  #cardTable(items, card) {
    const rows = [];
    for (let index = 0; index < items.length; index += 2) {
      const row = items.slice(index, index + 2);
      const unpaired = items.length === 1 ? 'width="100%"' : 'colspan="2"';
      const size = row.length === 1 ? unpaired : 'width="50%"';
      rows.push(`<tr>\n${row.map((item) => card(item, size)).join("\n")}\n</tr>`);
    }
    return `<table>\n${rows.join("\n")}\n</table>`;
  }

  #groupSummary(group) {
    const kind = groupKind(group);
    const projects = this.content.projectsIn(group.id, this.data.repos);
    const counts = Object.fromEntries(STATES.map((state) => [state, 0]));
    let pending = 0;
    for (const project of projects) {
      const repo = this.content.repositoryFor(this.data.repos, project.repo);
      if (repo) counts[stateOf(kind, repo)] += 1;
      else pending += 1;
    }
    return { group, kind, counts, pending };
  }

  #groupCard({ group, kind, counts, pending }, size, showPending, locale) {
    const c = this.content.copy.projects;
    const copy = LISTING_COPY[locale];
    const states = STATES.filter((state) => counts[state] && !(kind === "service" && state === "development"));
    const word = (state) => (state === "published" ? c.count[locale] : copy.states[state]);
    // Each count is the way in to what it counts.
    const links = states.map((state) => {
      const href = state === "published"
        ? this.links.projectPage(group.id, locale)
        : `${this.links.projectPage(group.id, locale, "unpublished")}#${anchorFor(copy.sections[state])}`;
      return `<a href="${href}"><b>${counts[state]}</b> ${word(state)}</a>`;
    });
    if (showPending && pending) links.push(`<b>${pending}</b> ${c.soonHeading[locale].toLowerCase()}`);
    const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
    const how = states.map((state) => `<b>${capital(word(state))}:</b> ${copy.how[kind][state]}`).join("<br>");
    // GitHub strips styles, so the room around a card is made of paragraphs with a non-breaking space.
    return `<td ${size} valign="top" align="center">
<p>&nbsp;</p>
<h3><a href="${this.links.projectPage(group.id, locale)}">${group.label[locale]}</a></h3>
<p>${group.blurb[locale]}</p>
${links.length ? `<p>${links.join(" · ")}</p>\n` : ""}${how ? `<p><sub>${how}</sub></p>\n` : ""}<p>&nbsp;</p>
</td>`;
  }

  /** The org-wide documents a contributor actually needs, linked rather than
   *  summarised. They live in the .github repository and every repository
   *  without its own copy inherits them, so the profile is the one place a
   *  reader is guaranteed to find them from. Optional: a content.json with no
   *  `docs` block renders nothing rather than an empty heading. */
  #contributingDocs(contributing, locale) {
    if (!contributing.docs?.length) return "";
    const links = contributing.docs
      .map((d) => `<a href="${d.url}">${escapeXml(d.label[locale])}</a>`)
      .join(" · ");
    const intro = contributing.docsIntro?.[locale];
    return `\n${intro ? `${intro}\n\n` : ""}<sub>${links}</sub>\n`;
  }

  #contributors() {
    if (!this.data.contributors.length) return `_${STRINGS[this.locale].noData}_`;
    // Separated with non-breaking spaces: GitHub strips style attributes, so
    // this is the only horizontal spacing that survives sanitisation.
    const avatars = this.data.contributors.map((c) =>
      `<a href="${c.url}" title="${escapeXml(c.login)} · ${c.contributions} commits"><img src="${c.avatar}&s=96" width="64" height="64" alt="${escapeXml(c.login)}"></a>`
    ).join("&nbsp;&nbsp;&nbsp;&nbsp;");
    return `<p>${avatars}</p>`;
  }

  #founders(locale) {
    const defaultRole = this.content.copy.founders.role?.[locale];
    const width = 100 / Math.max(this.content.founders.length, 1);
    const cells = this.content.founders.map((f) => `<td width="${width}%" valign="top">
<b><a href="${f.linkedin}">${escapeXml(f.name)}</a></b> · <a href="https://github.com/${f.github}"><code>@${escapeXml(f.github)}</code></a><br>
${this.#founderRoles(f, defaultRole, locale)}
<p><sub>${escapeXml(f.bio[locale])}</sub></p>
</td>`).join("\n");
    return `<table>\n<tr>\n${cells}\n</tr>\n</table>`;
  }

  #founderRoles(founder, defaultRole, locale) {
    const roles = founder.roles || (defaultRole ? [{ label: { [locale]: defaultRole } }] : []);
    if (!roles.length) return "";
    const lines = roles.map((role) => {
      const label = role.label?.[locale] || role.label || "";
      const name = role.url ? `<a href="${role.url}">${escapeXml(role.name)}</a>` : escapeXml(role.name || "");
      return `<b>${escapeXml(label)}</b>${name ? ` · ${name}` : ""}`;
    });
    return `<sub>${lines.join("<br>")}</sub>`;
  }

  #parent(locale) {
    const parent = this.content.parent;
    if (!parent) return "";
    const label = `${parent.label[locale]} · ${parent.name}`;
    return `<br>${this.links.parentAffiliation(locale, label, parent.url)}`;
  }

  #memberOrganizations(locale) {
    const organizations = this.content.memberOrganizations.map((member) => {
      const profile = (this.data.organizations || []).find((org) =>
        org.login.toLowerCase() === member.login.toLowerCase()
      );
      return profile && { ...profile, ...member, name: member.name || profile.name };
    }).filter(Boolean);
    if (!organizations.length) return "";

    return this.#cardTable(organizations, (org, size) => `<td ${size} valign="top" align="center">
<a href="${org.url}"><img src="${org.avatar}&s=160" width="72" height="72" alt="${escapeXml(org.name)} logo"></a><br>
<h3><a href="${org.url}">${escapeXml(org.name)}</a></h3>
${org.description ? `<p><sub>${escapeXml(org.description)}</sub></p>` : ""}
</td>`);
  }

  #footer(org, c) {
    const locale = this.locale;
    return `<p align="center">
  <em>${c.footer[locale]}</em><br>
  ${org.website ? `<a href="${org.website}">${org.website.replace("https://", "")}</a><br>\n  ` : ""}<sub>Updated ${this.stamp} · generated by ${GENERATOR_URL ? `<a href="${GENERATOR_URL}">profile-generator</a>` : "profile-generator"}</sub>
</p>`;
  }
}
