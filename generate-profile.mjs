#!/usr/bin/env node
/**
 * Renders a bilingual (EN/ES) GitHub organisation profile from content.json
 * and live GitHub data.
 *
 * This tool renders someone else's `profile/` directory — it does not carry
 * its own. Run it from inside the repository being rendered (or point
 * PROFILE_ROOT at it):
 *
 *   cd path/to/some-org/.github
 *   node path/to/profile-generator/generate-profile.mjs
 *
 * Reads   : profile/data/content.json   (every word, both languages)
 *           the GitHub REST API          (every number)
 * Writes  : profile/README.md            (English — what github.com/<org> shows)
 *           profile/README.es.md         (Spanish)
 *           profile/projects/*.md        (one detail page per project group, per language)
 *           profile/assets/*.svg         (charts, stats and tab icons, light + dark)
 *
 * Nothing here is hand-written prose, so nothing is ever maintained twice.
 * Edit content.json instead.
 *
 * A GitHub profile README cannot run JavaScript, and GitHub publishes no
 * official statistics-image endpoint, so "live" has to mean: a scheduled job
 * recomputes the numbers and commits them.
 *
 * The work lives in lib/:
 *
 *   config          paths, colour schemes, locales, branch
 *   log             console output and the warning tally
 *   theme           the palette, one instance per colour scheme
 *   text            escaping, number formatting
 *   strings         the handful of words the SVGs draw in each language
 *   content         content.json wrapped
 *   publication     which repositories appear, their kind and their state
 *   sources/        GitHubClient, NpmRegistryClient, MoodleDirectoryClient,
 *                   ContainerRegistryClient, ProfileCollector
 *   drawings/       Drawing and its subclasses — one class per picture
 *   pages/          Links, ReadmePage, ProjectPage, Badges
 *   output-directory  writes files and sweeps whatever it did not write
 *   generator       the order of operations, and nothing else
 *
 * Three environment variables help when working on layout:
 *   PROFILE_ROOT=<path>      render this repository instead of the working directory
 *   PROFILE_FIXTURE=<path>   render from a saved snapshot, no API calls
 *   PROFILE_DUMP=<path>      write the snapshot back out
 *   PROFILE_BRANCH=<name>    branch the asset URLs point at (default: main)
 *
 * No dependencies. Node >= 20 (global fetch).
 */

import { readFile, writeFile } from "node:fs/promises";

import { PATHS } from "./lib/config.mjs";
import { log } from "./lib/log.mjs";
import { Content } from "./lib/content.mjs";
import { GitHubClient } from "./lib/sources/github.mjs";
import { MoodleDirectoryClient } from "./lib/sources/moodle-directory.mjs";
import { NpmRegistryClient } from "./lib/sources/npm.mjs";
import { ContainerRegistryClient } from "./lib/sources/ghcr.mjs";
import { ProfileCollector } from "./lib/sources/collector.mjs";
import { ProfileGenerator } from "./lib/generator.mjs";

async function gather(content) {
  if (process.env.PROFILE_FIXTURE) {
    return JSON.parse(await readFile(process.env.PROFILE_FIXTURE, "utf8"));
  }
  const collector = new ProfileCollector({
    github: new GitHubClient({
      token: process.env.GITHUB_TOKEN || process.env.GH_TOKEN,
      log,
      userAgent: `${content.login}-profile-generator`,
    }),
    npm: new NpmRegistryClient({ userAgent: `${content.login}-profile-generator` }),
    moodleDirectory: new MoodleDirectoryClient({ userAgent: `${content.login}-profile-generator` }),
    containerRegistry: new ContainerRegistryClient({ userAgent: `${content.login}-profile-generator` }),
    log,
  });
  return collector.collect(content.metricOrganizations, {
    memberOrganizations: content.memberOrganizations.map((org) => org.login),
    excludeContributors: content.excludedContributors,
    recentRows: content.section("metrics").recentRows,
  });
}

async function main() {
  const content = await Content.load(PATHS.content);
  const data = await gather(content);

  // Rendered before the dump is written, and the dump never allowed to abort
  // the run. PROFILE_DUMP is a debugging aid; collecting the data it would
  // dump costs one API request per repository, and having an unwritable path
  // throw away a collection that has already been paid for — after spending
  // the budget and before rendering anything — is the worst possible order.
  // A path that does not exist is worth a warning, not the whole run.
  await new ProfileGenerator({ content, data, log }).run();

  if (process.env.PROFILE_DUMP) {
    try {
      await writeFile(process.env.PROFILE_DUMP, JSON.stringify(data, null, 2), "utf8");
      log.detail(`Snapshot written to ${process.env.PROFILE_DUMP}`);
    } catch (error) {
      log.warn(`Could not write PROFILE_DUMP to ${process.env.PROFILE_DUMP}: ${error.message}`);
    }
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
