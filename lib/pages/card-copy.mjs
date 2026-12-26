/** The words of a project card, shared by its drawing and by its alternative text. */

import { LISTING_COPY } from "./listing.mjs";

export function cardCopy(content, { group, kind, counts, states, total }, locale) {
  const copy = LISTING_COPY[locale];
  const word = (state) => (state === "published"
    ? content.copy.projects.count[locale]
    : copy.states[state]);
  return {
    kind,
    name: group.label[locale],
    blurb: group.blurb[locale],
    total: total ? `${total} ${copy.nouns[kind][total === 1 ? 0 : 1]}` : "",
    segments: states.map((state) => ({ state, count: counts[state], word: word(state) })),
  };
}
