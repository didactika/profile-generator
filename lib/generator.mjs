/**
 * The orchestrator: collected data in, a rendered bilingual profile on disk
 * out.
 *
 * It owns the order of operations and nothing else. What each drawing looks
 * like belongs to the drawing, what each page says belongs to the page, and
 * which figures exist belongs to the collector.
 */

import { writeFile } from "node:fs/promises";

import { BRANCH, LOCALES, MODES, PATHS } from "./config.mjs";
import { Theme } from "./theme.mjs";
import { STRINGS } from "./strings.mjs";
import { AssetDirectory, OutputDirectory } from "./output-directory.mjs";
import { Links } from "./pages/links.mjs";
import { ReadmePage } from "./pages/readme.mjs";
import { ProjectPage } from "./pages/project-page.mjs";
import { Tab } from "./drawings/tab.mjs";
import { ParentAffiliation } from "./drawings/parent-affiliation.mjs";
import { KpiStrip } from "./drawings/kpi-strip.mjs";
import { BarChart } from "./drawings/bar-chart.mjs";
import { ActivityChart } from "./drawings/activity-chart.mjs";
import { RecentChart } from "./drawings/recent-chart.mjs";
import { WeekdayChart } from "./drawings/weekday-chart.mjs";
import { ProjectCard } from "./drawings/project-card.mjs";
import { summariseGroups } from "./project-summary.mjs";
import { cardCopy } from "./pages/card-copy.mjs";
import { hasDescription } from "./publication.mjs";

export class ProfileGenerator {
  constructor({ content, data, log, paths = PATHS }) {
    this.content = content;
    this.data = data;
    this.log = log;
    this.paths = paths;
    this.stamp = new Date().toISOString().slice(0, 10);
    this.links = new Links(content.login, BRANCH);
    this.assets = new AssetDirectory(paths.assets, log);
    this.projects = new OutputDirectory(paths.projects, log);
  }

  async run() {
    this.warnUndescribed();
    await this.#drawAssets();
    await this.#renderPages();
    await this.assets.prune();
    await this.projects.prune();
    this.#summarise();
  }

  /** Every listed public project is expected to say what it does. */
  warnUndescribed() {
    const names = new Set();
    for (const group of this.content.groups) {
      for (const project of this.content.projectsIn(group.id, this.data.repos)) {
        const repo = this.content.repositoryFor(this.data.repos, project.repo);
        if (!repo) continue;
        const own = [project.name, repo.name];
        if (LOCALES.every((locale) => hasDescription(project.desc?.[locale], own))) continue;
        names.add(repo.full_name);
      }
    }
    for (const name of names) this.log.warn(`${name} has no description`);
  }

  async #drawAssets() {
    this.log.step("Rendering assets …");
    for (const mode of MODES) {
      const theme = new Theme(mode, this.content.theme);
      await this.#drawTabs(theme, mode);
      if (this.content.sectionEnabled("parent") && this.content.parent) {
        await this.#drawParentAffiliations(theme, mode);
      }
      if (this.content.sectionEnabled("projects")) {
        for (const locale of LOCALES) {
          await this.#drawProjectCards(theme, mode, locale);
        }
      }
      if (this.content.sectionEnabled("metrics")) {
        for (const locale of LOCALES) {
          await this.#drawCharts(theme, mode, locale);
        }
      }
    }
  }

  /** One fixed-size parent label per locale and colour scheme. */
  async #drawParentAffiliations(theme, mode) {
    const parent = this.content.parent;
    for (const locale of LOCALES) {
      const label = `${parent.label[locale]} · ${parent.name}`;
      const drawing = new ParentAffiliation(theme, label);
      await this.assets.write(`parent-${locale}-${mode}.svg`, drawing.render());
    }
  }

  /** Four tab states per mode: each language's own icon, active or not. */
  async #drawTabs(theme, mode) {
    for (const lang of LOCALES) {
      for (const active of [true, false]) {
        const drawing = new Tab(theme, lang.toUpperCase(), active);
        await this.assets.write(`tab-${lang}-${active ? "on" : "off"}-${mode}.svg`, drawing.render());
      }
    }
  }

  /** A card per group. A group that is alone gets a wide one, and a second,
   *  narrower drawing for screens the wide one would be unreadable on. */
  async #drawProjectCards(theme, mode, locale) {
    const summaries = summariseGroups(this.content, this.data);
    const rows = Math.max(1, ...summaries.map((summary) => summary.states.length));
    for (const summary of summaries) {
      const card = cardCopy(this.content, summary, locale);
      const name = `card-${summary.group.id}`;
      if (summaries.length > 1) {
        await this.assets.writeDrawing(name, locale, mode, new ProjectCard(theme, card, { rows }));
        continue;
      }
      await this.assets.writeDrawing(name, locale, mode, new ProjectCard(theme, card, { width: 560, inline: true }));
      await this.assets.writeDrawing(`${name}-narrow`, locale, mode, new ProjectCard(theme, card, { width: 360, rows }));
    }
  }

  /** The charts that span the page are drawn twice, because a phone would shrink
   *  the wide ones past reading. */
  async #drawCharts(theme, mode, locale) {
    const strings = STRINGS[locale];
    const m = this.content.copy.metrics;
    const d = this.data;
    const days = this.#weekdayItems(locale);

    // Both tiles in a grid row are rendered at a shared height so they line up.
    const rowA = Math.max(d.languages.length, d.licenses.length);
    const spanning = async (name, draw) => {
      await this.assets.writeDrawing(name, locale, mode, draw({}));
      await this.assets.writeDrawing(`${name}-narrow`, locale, mode, draw({ narrow: true }));
    };
    await spanning("stats", (size) => new KpiStrip(theme, this.#tiles(strings), size));
    await this.assets.writeDrawing("languages", locale, mode,
      new BarChart(theme, d.languages, strings, { title: m.languages[locale], rows: rowA }));
    await this.assets.writeDrawing("licenses", locale, mode,
      new BarChart(theme, d.licenses, strings, { unit: "count", title: m.licenses[locale], rows: rowA }));
    if (d.commits30d > 0) {
      await spanning("recent", (size) =>
        new RecentChart(theme, d.recent, locale, strings, m.recent?.[locale] || strings.recent, size));
    }
    await spanning("weekday", (size) => new WeekdayChart(theme, days, m.weekday[locale], size));
    await spanning("activity", (size) =>
      new ActivityChart(theme, d.timeline, locale, strings, m.activity[locale], size));
  }

  #tiles(strings) {
    const d = this.data;
    return [
      [d.repositoryCount ?? d.repos.length, strings.repos],
      [d.contributors.length, strings.contributors],
      ...(d.commits30d > 0 ? [[d.commits30d, strings.commits30d]] : []),
      [d.commits12mo, strings.commits],
      [d.stars, strings.stars],
      [d.releases, strings.releases],
    ];
  }

  /** GitHub returns weekday buckets Sunday-first; present them Monday-first,
   *  with each day named in the page's own language. */
  #weekdayItems(locale) {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: "short" });
    // 2024-01-07 was a Sunday, so +d lands on weekday d.
    return [1, 2, 3, 4, 5, 6, 0].map((d) => ({
      name: fmt.format(new Date(Date.UTC(2024, 0, 7 + d))).replace(".", ""),
      value: this.data.weekdays[d] || 0,
    }));
  }

  async #renderPages() {
    this.log.step("Rendering pages …");
    for (const locale of LOCALES) {
      const shared = { content: this.content, data: this.data, links: this.links, locale, stamp: this.stamp };

      const readme = new ReadmePage(shared);
      await writeFile(this.paths.readme(locale), readme.render(), "utf8");

      if (this.content.sectionEnabled("projects")) {
        for (const group of this.content.groups) {
          for (const view of ["published", "unpublished"]) {
            const page = new ProjectPage({ ...shared, group, view });
            if (page.hasContent) await this.projects.write(page.filename, page.render());
          }
        }
      }
    }
  }

  #summarise() {
    const d = this.data;
    this.log.step(`\nDone. ${d.repositoryCount ?? d.repos.length} repos · ${d.contributors.length} contributors · ${d.commits12mo} commits/12mo · ${d.stars} stars · ${d.releases} releases`);
    if (this.log.warnings.length) {
      this.log.step(`${this.log.warnings.length} warning(s) above.`);
    }
  }
}
