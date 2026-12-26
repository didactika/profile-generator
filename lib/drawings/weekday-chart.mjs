/** Commits by day of week over the last 52 weeks: seven short columns, the
 *  busiest one at full strength. */

import { Drawing, MOTION, NARROW_W } from "./drawing.mjs";
import { formatCount } from "../text.mjs";

const W = 880;
const H = 150;
const BASE = 126;
const PLOT_H = 74;
const COLUMN_W = 64;
const NARROW_COLUMN_W = 34;
const RADIUS = 5;

export class WeekdayChart extends Drawing {
  /** @param days `{ name, value }` for each day, in reading order. */
  constructor(theme, days, title, { narrow = false } = {}) {
    super(theme);
    this.width = narrow ? NARROW_W : W;
    this.columnWidth = narrow ? NARROW_COLUMN_W : COLUMN_W;
    this.days = days;
    this.title = title;
  }

  render() {
    const th = this.theme;
    const max = Math.max(...this.days.map((d) => d.value), 1);
    const { width, columnWidth } = this;
    const slot = width / this.days.length;

    const columns = this.days.map(({ name, value }, i) => {
      const center = slot * i + slot / 2;
      const height = value ? Math.max(RADIUS, (value / max) * PLOT_H) : 0;
      const top = BASE - height;
      const x = center - columnWidth / 2;
      const column = value
        ? `<path class="column" style="${this.delay(i)}" d="M${x},${BASE}V${(top + RADIUS).toFixed(1)}Q${x},${top.toFixed(1)} ${x + RADIUS},${top.toFixed(1)}H${x + columnWidth - RADIUS}Q${x + columnWidth},${top.toFixed(1)} ${x + columnWidth},${(top + RADIUS).toFixed(1)}V${BASE}Z" fill="${th.brand}"${value === max ? "" : ' fill-opacity="0.5"'}/>`
        : "";
      return `${column}
${this.text(center, (top - 6).toFixed(1), formatCount(value), { size: 11, weight: 600, fill: th.secondary, anchor: "middle" })}
${this.text(center, BASE + 18, name, { size: 11, fill: th.muted, anchor: "middle" })}`;
    }).join("\n");

    return this.canvas(width, H, `${MOTION}
<style>
@keyframes grow-up{from{transform:scaleY(0)}}
.column{transform-box:fill-box;transform-origin:center bottom;animation:grow-up .9s cubic-bezier(.22,1,.36,1) var(--d,0s) both}
@media (prefers-reduced-motion:reduce){.column{animation:none;transform:none}}
</style>
${this.text(0, 16, this.title, { size: 12, weight: 700, fill: th.primary })}
<line x1="0" y1="${BASE}" x2="${width}" y2="${BASE}" stroke="${th.axis}" stroke-width="1"/>
${columns}`);
  }
}
