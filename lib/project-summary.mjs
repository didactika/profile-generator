/** What each project group holds, counted by state: the figures its card shows. */

import { STATES, groupKind, stateOf } from "./publication.mjs";

/** One summary per group that earns a card. A project that has no repository yet
 *  counts as in development when `sections.projects.showPending` allows it, and a
 *  service group only counts what can already be had. */
export function summariseGroups(content, data) {
  const showPending = content.section("projects").showPending !== false;

  return content.groups.map((group) => {
    const kind = groupKind(group);
    const counts = Object.fromEntries(STATES.map((state) => [state, 0]));
    for (const project of content.projectsIn(group.id, data.repos)) {
      const repo = content.repositoryFor(data.repos, project.repo);
      if (repo) counts[stateOf(kind, repo)] += 1;
      else if (showPending) counts.development += 1;
    }
    if (kind === "service") counts.development = 0;
    const states = STATES.filter((state) => counts[state]);
    const total = states.reduce((sum, state) => sum + counts[state], 0);
    return { group, kind, counts, states, total };
  }).filter((summary) => summary.kind !== "service" || summary.total);
}
