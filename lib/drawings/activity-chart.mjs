/** Weekly commit activity across the organisation, over the last 52 weeks, as a
 *  line that draws itself. */

import { Drawing, MOTION, NARROW_W } from "./drawing.mjs";

const W = 880;
const TICKS = 8;
const NARROW_TICKS = 4;

export class ActivityChart extends Drawing {
  constructor(theme, timeline, locale, strings, title = "", { narrow = false } = {}) {
    super(theme);
    this.width = narrow ? NARROW_W : W;
    this.ticks = narrow ? NARROW_TICKS : TICKS;
    this.timeline = timeline;
    this.locale = locale;
    this.strings = strings;
    this.title = title;
  }

  render() {
    const th = this.theme;
    const { width } = this;
    const H = this.title ? 170 : 150;
    const m = { top: this.title ? 38 : 16, right: 8, bottom: 28, left: 40 };
    const head = this.title
      ? this.text(0, 16, this.title, { size: 12, weight: 700, fill: th.primary })
      : "";

    if (this.timeline.length < 2) {
      return this.canvas(width, m.top + 50, `<g>${head}
${this.text(width / 2, m.top + 24, this.strings.noData, { size: 12, fill: th.muted, anchor: "middle" })}</g>`);
    }

    const iw = width - m.left - m.right, ih = H - m.top - m.bottom;
    const max = Math.max(...this.timeline.map((w) => w.total), 1);
    // Even, with headroom, so the midpoint tick is whole and the peak does not
    // touch the top gridline.
    const niceMax = Math.max(2, Math.ceil((max * 1.1) / 2) * 2);
    const X = (i) => m.left + (i / (this.timeline.length - 1)) * iw;
    const Y = (v) => m.top + ih - (v / niceMax) * ih;

    const line = this.timeline
      .map((w, i) => `${i === 0 ? "M" : "L"}${X(i).toFixed(1)},${Y(w.total).toFixed(1)}`).join("");
    const area = `${line}L${X(this.timeline.length - 1).toFixed(1)},${Y(0)}L${X(0).toFixed(1)},${Y(0)}Z`;

    return this.canvas(width, H, `${MOTION}
<g>
${head}
${this.#gridlines(m, Y, niceMax)}
<path class="fade" style="--d:.5s" d="${area}" fill="${th.brandSoft}"/>
<path class="draw" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" d="${line}" fill="none" stroke="${th.brand}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
<line x1="${m.left}" y1="${Y(0)}" x2="${width - m.right}" y2="${Y(0)}" stroke="${th.axis}" stroke-width="1"/>
${this.#monthLabels(X, H)}
</g>`);
  }

  #gridlines(m, Y, niceMax) {
    const th = this.theme;
    return [0, niceMax / 2, niceMax].map((v) =>
      `<line x1="${m.left}" y1="${Y(v)}" x2="${this.width - m.right}" y2="${Y(v)}" stroke="${th.grid}" stroke-width="1"/>
${this.text(m.left - 8, Y(v) + 4, String(Math.round(v)), { size: 10, fill: th.muted, anchor: "end" })}`
    ).join("\n");
  }

  /** Evenly spaced ticks. Labelling every month change instead drops whichever
   *  months fall too close together, which reads as a bug rather than thinning. */
  #monthLabels(X, H) {
    const month = new Intl.DateTimeFormat(this.locale, { month: "short" });
    const { ticks } = this;
    return Array.from({ length: ticks }, (_, k) => {
      const i = Math.round((k / (ticks - 1)) * (this.timeline.length - 1));
      const anchor = k === 0 ? "start" : k === ticks - 1 ? "end" : "middle";
      const label = month.format(new Date(this.timeline[i].week * 1000)).replace(".", "");
      return this.text(X(i), H - 8, label, { size: 10, fill: this.theme.muted, anchor });
    }).join("\n");
  }
}
