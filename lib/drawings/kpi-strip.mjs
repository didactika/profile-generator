/** The row of headline figures across the top of the profile. */

import { Drawing, MOTION, NARROW_W } from "./drawing.mjs";
import { formatCount } from "../text.mjs";

const W = 880;
/** H must clear the tallest glyph plus the label: the value sits on a baseline
 *  at y=50 with a 34px face and the label baseline at y=72, so anything under
 *  ~86 clips the numbers top and bottom. */
const H = 86;
const PAD = 4;
const NARROW_COLUMNS = 3;
const NARROW_ROW_H = 72;

export class KpiStrip extends Drawing {
  /** @param tiles [count, label] pairs, in the order they should read.
   *  @param narrow three to a row, a shorter last row centred. */
  constructor(theme, tiles, { narrow = false } = {}) {
    super(theme);
    this.tiles = tiles;
    this.width = narrow ? NARROW_W : W;
    this.columns = narrow ? NARROW_COLUMNS : tiles.length;
    this.rowHeight = narrow ? NARROW_ROW_H : H;
  }

  render() {
    const th = this.theme;
    const { columns, rowHeight } = this;
    const cw = (this.width - PAD * 2) / columns;
    const rows = Math.ceil(this.tiles.length / columns);

    const body = this.tiles.map(([count, label], i) => {
      const row = Math.floor(i / columns), column = i % columns;
      const inRow = Math.min(columns, this.tiles.length - row * columns);
      const left = PAD + ((columns - inRow) * cw) / 2 + cw * column;
      const top = row * rowHeight;
      const cx = left + cw / 2;
      const divider = column === 0 ? ""
        : `<line x1="${left}" y1="${top + 24}" x2="${left}" y2="${top + rowHeight - 24}" stroke="${th.grid}" stroke-width="1"/>`;
      return `${divider}
<g class="rise" style="${this.delay(i)}">
${this.text(cx, top + 50, formatCount(count), { size: 34, weight: 700, fill: th.primary, anchor: "middle" })}
${this.text(cx, top + 72, label.toUpperCase(), { size: 10, weight: 600, fill: th.muted, anchor: "middle" })}
</g>`;
    }).join("\n");

    return this.canvas(this.width, (rows - 1) * rowHeight + H, `${MOTION}\n${body}`);
  }
}
