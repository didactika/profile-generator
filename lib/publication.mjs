/**
 * The publication rules, all of them: which repositories may appear, what kind of
 * project each one is, and how far it has got towards the people who install it.
 *
 * - Only public repositories that are not archived, not forks and not the
 *   organisation's own profile tooling ever appear.
 * - The kind is the `project-type` custom property and, where that is empty, what
 *   the repository itself shows: a `version.php` that reads as a plugin, or a
 *   public package on npm that points back to it.
 * - A project is `published` when it is in the catalogue people install from (the
 *   Moodle plugins directory, npm, or for a service a public container image),
 *   `released` when it only has a GitHub release, and in `development` otherwise.
 */

import { isUnfilledTemplate } from "./moodle-plugin.mjs";

/** The states, from the furthest along. */
export const STATES = ["published", "released", "development"];

/** Repositories that are the organisation's own tooling, not projects. */
const INFRASTRUCTURE = new Set([".github", "profile-generator"]);

/** Whether a repository may appear anywhere on the profile, counts included. */
export function isEligible(repo) {
  return !repo.private && !repo.archived && !repo.fork && !INFRASTRUCTURE.has(repo.name);
}

export function declaredKind(repo) {
  return repo?.custom_properties?.["project-type"] || null;
}

/** The `project-type` of a repository: the property, or what the collector found evidence for. */
export function kindOf(repo) {
  return declaredKind(repo) || repo?.kind || null;
}

/**
 * The kind of a repository whose property is empty, from its evidence.
 *
 * @param version the parsed `version.php` of its default branch, or null
 */
export function evidencedKind(repo, version) {
  if (version?.component && !isUnfilledTemplate({ moodleLines: [version] })) return "moodle-plugin";
  return repo.packages?.npm ? "npm-package" : null;
}

/** What a group of content.json lists, which decides its catalogue and its wording. */
export function groupKind(group) {
  const types = group?.projectTypes || [];
  if (group?.supportedBranches?.style === "moodle" || types.includes("moodle-plugin")) return "moodle";
  if (types.includes("service")) return "service";
  if (types.includes("npm-package") || group?.discover?.npm) return "npm";
  return "other";
}

/** @param kind a {@link groupKind} @param repo the repository as the collector returned it */
export function isPublished(kind, repo) {
  if (kind === "moodle") return Boolean(repo?.moodleDirectory);
  if (kind === "npm") return Boolean(repo?.packages?.npm);
  if (kind === "service") return Boolean(repo?.containerImage);
  return false;
}

export function stateOf(kind, repo) {
  if (isPublished(kind, repo)) return "published";
  return repo?.latestRelease || repo?.releaseCount > 0 ? "released" : "development";
}

/** A description that only repeats the name of the project says nothing. */
export function hasDescription(text, names) {
  return Boolean(text?.trim()) && !names.includes(text);
}
