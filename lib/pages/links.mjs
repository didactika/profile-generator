/**
 * Every URL the generated markdown emits, and the picture element that carries
 * a light and a dark drawing behind one <img>.
 *
 * The profile lives in the special `.github` repository, at
 * github.com/<org> for English and github.com/<org>/.github/blob/<branch>/…
 * for everything reached by a link rather than shown at the root — Spanish,
 * and every project detail page.
 */

import { escapeXml } from "../text.mjs";

export class Links {
  constructor(login, branch) {
    this.login = login;
    this.branch = branch;
  }

  /** Raw asset URLs, absolute and branch-pinned: the profile is read from
   *  github.com/<org>, where a relative path resolves to nothing useful. */
  get assets() {
    return `https://raw.githubusercontent.com/${this.login}/.github/${this.branch}/profile/assets`;
  }

  blob(path) {
    return `https://github.com/${this.login}/.github/blob/${this.branch}/profile/${path}`;
  }

  get profileEn() {
    return `https://github.com/${this.login}`;
  }

  get profileEs() {
    return this.blob("README.es.md");
  }

  /** The page for one project group, in one language: the published projects, or the unpublished ones. */
  projectPage(groupId, locale, view = "published") {
    return this.blob(`projects/${groupId}${view === "unpublished" ? "-unpublished" : ""}${locale === "es" ? ".es" : ""}.md`);
  }

  picture(base, alt, width = "100%") {
    return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="${this.assets}/${base}-dark.svg">
  <img alt="${escapeXml(alt)}" src="${this.assets}/${base}-light.svg" width="${width}">
</picture>`;
  }

  /** A drawing at a fixed width, on one line so it can sit inside a link. */
  inlinePicture(base, alt, width) {
    return `<picture><source media="(prefers-color-scheme: dark)" srcset="${this.assets}/${base}-dark.svg"><img alt="${escapeXml(alt)}" src="${this.assets}/${base}-light.svg" width="${width}"></picture>`;
  }

  /** As {@link inlinePicture}, with another drawing for narrow screens. */
  responsivePicture(base, narrow, alt, width) {
    const narrowScreen = "(max-width: 600px)";
    return `<picture><source media="${narrowScreen} and (prefers-color-scheme: dark)" srcset="${this.assets}/${narrow}-dark.svg"><source media="${narrowScreen}" srcset="${this.assets}/${narrow}-light.svg">${this.inlinePicture(base, alt, width).slice("<picture>".length)}`;
  }

  /** A fixed-height image avoids inheriting GitHub's <h1> font size. */
  parentAffiliation(locale, label, url) {
    return `<a href="${url}"><picture><source media="(prefers-color-scheme: dark)" srcset="${this.assets}/parent-${locale}-dark.svg"><img alt="${escapeXml(label)}" src="${this.assets}/parent-${locale}-light.svg" height="12"></picture></a>`;
  }

  /** Two charts per row, which stack on a narrow screen. Plain images rather
   *  than a table: GitHub draws a border around every table, which would box
   *  each chart in a frame. Non-breaking spaces make up the gutter, the only
   *  spacing its sanitiser keeps. */
  chartGrid(locale, pairs) {
    return pairs.map(([a, b]) => `<p>
${this.picture(`${a.base}-${locale}`, a.alt, "408")}&nbsp;&nbsp;&nbsp;&nbsp;
${this.picture(`${b.base}-${locale}`, b.alt, "408")}
</p>`).join("\n\n");
  }

  /** One line, no whitespace between the anchors, so the two flags butt
   *  together into a single bar instead of being spaced apart.
   *
   *  @param enHref/esHref where each flag points — the sibling of *this*
   *  page in the other language, not always the org README. A project page's
   *  switcher has to stay on that project; only the README's switches between
   *  README.md and README.es.md. */
  tabBar(locale, enHref, esHref) {
    const img = (name, alt) =>
      `<picture><source media="(prefers-color-scheme: dark)" srcset="${this.assets}/${name}-dark.svg"><img alt="${alt}" src="${this.assets}/${name}-light.svg" height="32"></picture>`;
    const en = locale === "en" ? "tab-en-on" : "tab-en-off";
    const es = locale === "es" ? "tab-es-on" : "tab-es-off";
    return `<a href="${enHref}">${img(en, "EN")}</a><a href="${esHref}">${img(es, "ES")}</a>`;
  }
}
