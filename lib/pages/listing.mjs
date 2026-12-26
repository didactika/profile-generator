/**
 * The parts of a project listing that are tables: the index a reader scans to find a project, and the matrix that
 * answers "what runs on my Moodle". They are plain functions of the rows, so what they print can be tested without a
 * page around it.
 *
 * A GitHub README cannot run JavaScript or CSS, so findability is built from what markdown has: a table that says the
 * essentials of every project in one line each, anchors to jump to the detail of one, and a matrix to read across.
 */

import { escapeXml } from "../text.mjs";
import { moodleLabel } from "../moodle-plugin.mjs";

/** The words the listing adds around what content.json says, in each language. */
export const LISTING_COPY = {
  en: {
    nouns: { moodle: ["plugin", "plugins"], npm: ["package", "packages"], service: ["service", "services"], other: ["project", "projects"] },
    find: { moodle: "Find a plugin", npm: "Find a package", service: "Find a service", other: "Find a project" },
    columns: {
      moodle: { name: "Plugin", what: "What it does", range: "Moodle", php: "PHP", latest: "Latest" },
      npm: { name: "Package", what: "What it does", latest: "Latest", lines: "Maintained", install: "Install" },
      service: { name: "Service", what: "What it does", latest: "Version", license: "License" },
      other: { name: "Project", what: "What it does", latest: "Latest" },
    },
    matrix: "What runs on my Moodle?",
    matrixNote: "A tick means that Moodle release is inside the range the plugin declares. Every release between the lowest and the highest is listed.",
    details: "Details",
    unpublished: { moodle: "Unpublished plugins", npm: "Unpublished packages", service: "Unpublished services", other: "Unpublished projects" },
    unpublishedNote: {
      moodle: "Not in the Moodle plugins directory yet. They can be installed from their repository.",
      npm: "Not on npm yet. They can be used from their repository.",
      service: "No public container image yet.",
      other: "Not published yet.",
    },
    states: { published: "published", released: "released", development: "in development" },
    sections: { released: "Released on GitHub", development: "In development" },
    how: {
      moodle: {
        published: "Install it from the Moodle plugins directory.",
        released: "Download the GitHub release and install it on your site.",
        development: "No release yet: install it from the repository.",
      },
      npm: {
        published: "Install it from npm.",
        released: "Not on npm: take it from the GitHub release.",
        development: "No release yet: use it from the repository.",
      },
      service: {
        published: "Pull its container image from ghcr.io.",
        released: "No image yet: build it from the GitHub release.",
        development: "No release yet: build it from the repository.",
      },
      other: {
        published: "Get it from its catalogue.",
        released: "Download the GitHub release.",
        development: "No release yet: use it from the repository.",
      },
    },
    license: "License",
    releases: "Releases",
    docs: "Docs",
    none: "—",
  },
  es: {
    nouns: { moodle: ["plugin", "plugins"], npm: ["paquete", "paquetes"], service: ["servicio", "servicios"], other: ["proyecto", "proyectos"] },
    find: { moodle: "Encuentra un plugin", npm: "Encuentra un paquete", service: "Encuentra un servicio", other: "Encuentra un proyecto" },
    columns: {
      moodle: { name: "Plugin", what: "Qué hace", range: "Moodle", php: "PHP", latest: "Última" },
      npm: { name: "Paquete", what: "Qué hace", latest: "Última", lines: "Mantenidas", install: "Instalar" },
      service: { name: "Servicio", what: "Qué hace", latest: "Versión", license: "Licencia" },
      other: { name: "Proyecto", what: "Qué hace", latest: "Última" },
    },
    matrix: "¿Qué funciona en mi Moodle?",
    matrixNote: "Una marca indica que esa versión de Moodle está dentro del rango que declara el plugin. Se listan todas las versiones entre la mínima y la máxima.",
    details: "Detalle",
    unpublished: { moodle: "Plugins sin publicar", npm: "Paquetes sin publicar", service: "Servicios sin publicar", other: "Proyectos sin publicar" },
    unpublishedNote: {
      moodle: "Aún no están en el directorio de plugins de Moodle. Se pueden instalar desde su repositorio.",
      npm: "Aún no están en npm. Se pueden usar desde su repositorio.",
      service: "Aún no tienen imagen de contenedor pública.",
      other: "Aún sin publicar.",
    },
    states: { published: "publicados", released: "con release", development: "en desarrollo" },
    sections: { released: "Con release en GitHub", development: "En desarrollo" },
    how: {
      moodle: {
        published: "Se instala desde el directorio de plugins de Moodle.",
        released: "Descarga el release de GitHub e instálalo en tu sitio.",
        development: "Aún sin release: instálalo desde el repositorio.",
      },
      npm: {
        published: "Se instala desde npm.",
        released: "No está en npm: tómalo del release de GitHub.",
        development: "Aún sin release: úsalo desde el repositorio.",
      },
      service: {
        published: "Descarga su imagen de contenedor de ghcr.io.",
        released: "Aún sin imagen: constrúyela desde el release de GitHub.",
        development: "Aún sin release: constrúyelo desde el repositorio.",
      },
      other: {
        published: "Se obtiene de su catálogo.",
        released: "Descarga el release de GitHub.",
        development: "Aún sin release: úsalo desde el repositorio.",
      },
    },
    license: "Licencia",
    releases: "Versiones",
    docs: "Documentación",
    none: "—",
  },
};

/** The anchor GitHub gives to a heading: lower case, punctuation gone, spaces as hyphens. */
export function anchorFor(text) {
  return String(text).toLowerCase().replace(/[^\p{L}\p{N}_\- ]/gu, "").trim().replace(/ /g, "-");
}

/** The first sentence of a description, cut at a word when it is still long, for a cell that has to stay on one line. */
export function shortDescription(text, limit = 110) {
  const first = String(text || "").trim().split(/(?<=[.!?])\s+/)[0] || "";
  const sentence = first.replace(/[.]$/, "");
  if (sentence.length <= limit) return sentence;
  const cut = sentence.slice(0, limit).replace(/\s+\S*$/, "");
  return `${cut}…`;
}

/** Text that is safe inside a markdown table cell: no HTML, no pipes, no line breaks. */
const cell = (text) => escapeXml(text).replace(/\|/g, "&#124;").replace(/\s*\n\s*/g, " ");

const header = (labels, alignments) => `| ${labels.join(" | ")} |\n|${alignments.join("|")}|`;

/** The range of Moodle releases a plugin supports, as one short text: "4.0 – 5.3", or "5.3" when there is one. */
export function rangeText(support) {
  if (!support) return null;
  return support.first === support.last
    ? moodleLabel(support.first)
    : `${moodleLabel(support.first)} – ${moodleLabel(support.last)}`;
}

/**
 * One row per project, with the facts a reader compares, and a link to its details further down the page.
 *
 * @param rows [{name, anchor, description, support, php, latest: {tag, url}|null, lines: string[], install, license}]
 */
export function indexTable(kind, rows, locale) {
  const copy = LISTING_COPY[locale];
  const columns = copy.columns[kind];
  const none = copy.none;
  const latest = (row) => (row.latest ? `<a href="${row.latest.url}">${escapeXml(row.latest.tag)}</a>` : none);

  if (kind === "moodle") {
    return [
      header([columns.name, columns.what, columns.range, columns.php, columns.latest], [":--", ":--", ":-:", ":-:", ":-:"]),
      ...rows.map((row) => `| <a href="#${row.anchor}"><b>${cell(row.name)}</b></a> | ${cell(shortDescription(row.description)) || none} | ${
        rangeText(row.support) || none} | ${row.php ? cell(row.php) : none} | ${latest(row)} |`),
    ].join("\n");
  }

  const name = (row) => `| <a href="#${row.anchor}"><b>${cell(row.name)}</b></a> | ${cell(shortDescription(row.description)) || none} |`;

  if (kind === "service") {
    return [
      header([columns.name, columns.what, columns.latest, columns.license], [":--", ":--", ":-:", ":-:"]),
      ...rows.map((row) => `${name(row)} ${latest(row)} | ${row.license ? cell(row.license) : none} |`),
    ].join("\n");
  }

  if (kind !== "npm") {
    return [
      header([columns.name, columns.what, columns.latest], [":--", ":--", ":-:"]),
      ...rows.map((row) => `${name(row)} ${latest(row)} |`),
    ].join("\n");
  }

  // A column nobody has anything in is left out altogether.
  const lines = rows.some((row) => row.lines.length);
  const install = rows.some((row) => row.install);
  const labels = [columns.name, columns.what, columns.latest, lines && columns.lines, install && columns.install];
  const alignments = [":--", ":--", ":-:", lines && ":-:", install && ":--"];
  return [
    header(labels.filter(Boolean), alignments.filter(Boolean)),
    ...rows.map((row) => [
      `${name(row)} ${latest(row)} |`,
      lines && ` ${row.lines.map((line) => `<code>${escapeXml(line)}</code>`).join(" ")} |`,
      install && ` ${row.install ? `<code>${escapeXml(row.install)}</code>` : ""} |`,
    ].filter(Boolean).join("")),
  ].join("\n");
}

/**
 * Plugins down the side and every Moodle release across the top, so a reader looks along their own version.
 *
 * @param columns the Moodle release codes to show, lowest first
 * @param label the heading of the first column
 * @param rows [{name, anchor, support}]
 */
export function compatibilityMatrix(columns, rows, label = "") {
  if (!columns.length || !rows.length) return "";
  return [
    header([label, ...columns.map(moodleLabel)], [":--", ...columns.map(() => ":-:")]),
    ...rows.map((row) => `| <a href="#${row.anchor}">${cell(row.name)}</a> | ${columns.map((code) =>
      (row.support?.codes.includes(code) ? "✅" : "·")).join(" | ")} |`),
  ].join("\n");
}
