/** String helpers shared by the drawings and the markdown. */

/** Escapes for both XML and the HTML GitHub allows in markdown — the same five
 *  characters matter in each, so one function covers both. */
export const escapeXml = (s) => String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/** 1959 → "2k", 621 → "621". Thousands are rounded to one decimal below ten
 *  thousand and to none above, because a tile is read at a glance and the extra
 *  digit buys nothing at that size. */
export const formatCount = (n) => n >= 1000
  ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`.replace(".0k", "k")
  : String(Math.round(n));

/** A label cut to what fits `width` units at 11px: a long name would otherwise
 *  run into whatever sits beside it. */
export function clipLabel(s, width) {
  const maxChars = Math.max(6, Math.floor((width - 8) / 6.1));
  return s.length > maxChars ? `${s.slice(0, maxChars - 1)}…` : s;
}

/** Words wrapped into lines that fit `width` units at `size`, estimated from an
 *  average glyph; text beyond `maxLines` ends the last one with an ellipsis. */
export function wrapText(s, width, size, maxLines) {
  const maxChars = Math.floor(width / (size * 0.5));
  const lines = [];
  for (const word of String(s).split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && `${last} ${word}`.length <= maxChars) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = `${kept[maxLines - 1].slice(0, maxChars - 1).replace(/[\s.,;:]+$/, "")}…`;
  return kept;
}
