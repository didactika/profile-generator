/**
 * One project group as a card: what it is, how many projects it holds and how
 * far along they are.
 *
 * The states are told apart by the words of the legend; the three fills of the
 * bar (solid, half-strength, outline) only repeat it.
 */

import { Drawing, MOTION } from "./drawing.mjs";
import { clipLabel, wrapText } from "../text.mjs";

/** The margin around the card, so cards placed side by side do not touch. */
const INSET = 4;
const PAD = 18;
const RADIUS = 12;
const ICON_BOX = 36;
const BLURB_LINES = 3;
const BLURB_LINE = 19;
const BAR_H = 8;
const BAR_GAP = 2;
const MIN_SEGMENT = 8;
const LEGEND_LINE = 20;
const SWATCH = 10;

/** 24-unit line icons, by the kind of the group. */
const ICONS = {
  moodle: "M10 5a2 2 0 1 1 4 0v1h4a1 1 0 0 1 1 1v4h-1a2 2 0 1 0 0 4h1v4a1 1 0 0 1-1 1h-4v-1a2 2 0 1 0-4 0v1H6a1 1 0 0 1-1-1v-4h1a2 2 0 1 0 0-4H5V7a1 1 0 0 1 1-1h4z",
  npm: "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
  service: "M4 4h16v7H4zM4 13h16v7H4zM7.5 7.5h.5M7.5 16.5h.5M12 7.5h5M12 16.5h5",
  other: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
};

export class ProjectCard extends Drawing {
  /**
   * @param card  `{ kind, name, blurb, total, segments }`, where `total` is the
   *              sentence under the name ("7 packages") and `segments` is a
   *              `{ state, count, word }` for each state that has projects.
   * @param width of the canvas, margin included.
   * @param rows  legend rows to reserve, so the cards of a run are equally tall.
   *              An inline card, the only one of its run, sets its legend in one
   *              row and is no taller than its blurb.
   */
  constructor(theme, card, { width = 272, rows = 1, inline = false } = {}) {
    super(theme);
    this.card = card;
    this.width = width;
    this.inline = inline;
    this.rows = inline ? 1 : Math.max(rows, 1);
  }

  render() {
    const th = this.theme;
    const { kind, name, blurb, total, segments } = this.card;
    const left = INSET + PAD;
    const inner = this.width - 2 * left;
    const textX = left + ICON_BOX + 12;
    const blurbY = INSET + PAD + ICON_BOX + 28;
    const wrapped = wrapText(blurb, inner, 13, BLURB_LINES);
    const reserved = this.inline ? wrapped.length : BLURB_LINES;
    const barY = blurbY + (reserved - 1) * BLURB_LINE + 18;
    const legendY = barY + BAR_H + 22;
    const height = legendY + (this.rows - 1) * LEGEND_LINE + PAD + INSET;

    const lines = wrapped
      .map((line, i) => this.text(left, blurbY + i * BLURB_LINE, line, { size: 13, fill: th.secondary }))
      .join("\n");

    return this.canvas(this.width, height, `${MOTION}
<rect x="${INSET + 0.5}" y="${INSET + 0.5}" width="${this.width - 2 * INSET - 1}" height="${height - 2 * INSET - 1}" rx="${RADIUS}" fill="${th.card}" stroke="${th.border}"/>
<rect x="${left}" y="${INSET + PAD}" width="${ICON_BOX}" height="${ICON_BOX}" rx="9" fill="${th.brandSoft}"/>
<path transform="translate(${left + 6},${INSET + PAD + 6})" d="${ICONS[kind] || ICONS.other}" fill="none" stroke="${th.brand}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
${this.text(textX, INSET + PAD + 15, clipLabel(name, (this.width - left - textX) * 0.74), { size: 15, weight: 700, fill: th.primary })}
${total ? this.text(textX, INSET + PAD + 33, total, { size: 13, fill: th.muted }) : ""}
${lines}
${this.#bar(segments, left, barY, inner)}
${this.#legend(segments, left, legendY)}`);
  }

  #paint(state) {
    const th = this.theme;
    if (state === "development") return `fill="none" stroke="${th.muted}" stroke-width="1"`;
    return `fill="${th.brand}"${state === "released" ? ' fill-opacity="0.5"' : ""}`;
  }

  /** A rectangle painted for a state; an outline is drawn inside its box. */
  #mark(state, x, y, width, height, rx) {
    const inset = state === "development" ? 0.5 : 0;
    return `<rect x="${(x + inset).toFixed(1)}" y="${y + inset}" width="${(width - 2 * inset).toFixed(1)}" height="${height - 2 * inset}" rx="${rx}" ${this.#paint(state)}/>`;
  }

  #bar(segments, x, y, width) {
    if (!segments.length) return this.#mark("development", x, y, width, BAR_H, 4);
    const total = segments.reduce((sum, s) => sum + s.count, 0);
    const free = width - BAR_GAP * (segments.length - 1) - MIN_SEGMENT * segments.length;
    let at = x;
    const marks = segments.map((segment) => {
      const size = MIN_SEGMENT + (segment.count / total) * free;
      const mark = this.#mark(segment.state, at, y, size, BAR_H, 4);
      at += size + BAR_GAP;
      return mark;
    });
    return `<g class="bar">${marks.join("")}</g>`;
  }

  #legend(segments, x, y) {
    let at = x;
    return segments.map(({ state, count, word }, i) => {
      const label = `${count} ${word}`;
      const [left, base] = this.inline ? [at, y] : [x, y + i * LEGEND_LINE];
      at += SWATCH + 8 + label.length * 6.6 + 18;
      return `${this.#mark(state, left, base - 9, SWATCH, SWATCH, 3)}
${this.text(left + SWATCH + 8, base, label, { size: 12, fill: this.theme.secondary })}`;
    }).join("\n");
  }
}
