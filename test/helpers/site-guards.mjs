// Reading helpers for the site guards. The guards used to search page and
// style text for double-quoted substrings, so a single-quoted broken link
// passed, a link in a comment failed, and `10PX` or `position : fixed`
// slipped past the style bans. These helpers read the forms a browser and
// a CSS parser accept: every quoting form, comments and raw-text elements
// skipped, entities and CSS escapes decoded.

import fs from "node:fs";
import path from "node:path";

const NAMED_ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };

export function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]+);/g, (whole, body) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);

// Every start tag outside comments and raw-text content, as
// { name, attrs, text } with lower-case names. Attribute values are
// entity-decoded; a repeated attribute keeps its first value, as in a
// browser. `text` is the raw content of title and textarea tags.
export function htmlTags(html) {
  const tags = [];
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) break;
    if (html.startsWith("<!--", lt)) {
      const end = html.indexOf("-->", lt + 4);
      i = end === -1 ? html.length : end + 3;
      continue;
    }
    const m = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(html.slice(lt, lt + 64));
    if (!m) { i = lt + 1; continue; }
    const name = m[1].toLowerCase();
    let j = lt + m[0].length;
    const attrs = new Map();
    let closed = false;
    while (j < html.length) {
      while (j < html.length && /[\s/]/.test(html[j])) j++;
      if (html[j] === ">") { closed = true; j++; break; }
      const am = /^[^\s/>=]+/.exec(html.slice(j));
      if (!am) break;
      const attr = am[0].toLowerCase();
      j += am[0].length;
      while (j < html.length && /\s/.test(html[j])) j++;
      let value = "";
      if (html[j] === "=") {
        j++;
        while (j < html.length && /\s/.test(html[j])) j++;
        const quote = html[j];
        if (quote === '"' || quote === "'") {
          const end = html.indexOf(quote, j + 1);
          value = end === -1 ? html.slice(j + 1) : html.slice(j + 1, end);
          j = end === -1 ? html.length : end + 1;
        } else {
          const vm = /^[^\s>]*/.exec(html.slice(j));
          value = vm[0];
          j += vm[0].length;
        }
      }
      if (!attrs.has(attr)) attrs.set(attr, decodeEntities(value));
    }
    if (!closed) break;
    const tag = { name, attrs, text: "" };
    tags.push(tag);
    i = j;
    if (RAW_TEXT.has(name)) {
      const close = new RegExp(`</${name}\\s*>`, "i").exec(html.slice(i));
      tag.text = decodeEntities(close ? html.slice(i, i + close.index) : html.slice(i));
      i = close ? i + close.index + close[0].length : html.length;
    }
  }
  return tags;
}

// data-src and data-srt are fetched by loom.js and the soundtrack page.
const URL_ATTRS = ["href", "src", "action", "poster", "formaction", "cite", "background", "longdesc", "usemap", "data", "data-src", "data-srt"];

// srcset candidates: a data URL may contain commas, so split on the
// descriptor boundary instead of every comma.
export function srcsetRefs(value) {
  const refs = [];
  let rest = String(value);
  while (true) {
    rest = rest.replace(/^[\s,]+/, "");
    if (!rest) break;
    const m = /^\S+/.exec(rest);
    let url = m[0];
    rest = rest.slice(m[0].length);
    if (url.endsWith(",")) {
      url = url.replace(/,+$/, "");
    } else {
      // Skip descriptors up to the separating comma.
      const comma = rest.indexOf(",");
      rest = comma === -1 ? "" : rest.slice(comma + 1);
    }
    if (url) refs.push(url);
  }
  return refs;
}

// Every URL a browser would fetch or follow from these tags.
export function urlRefs(tags) {
  const refs = [];
  for (const tag of tags) {
    for (const attr of URL_ATTRS) {
      // `data` is a URL only on <object>; elsewhere it is plain text.
      if (attr === "data" && tag.name !== "object") continue;
      if (tag.attrs.has(attr)) refs.push(tag.attrs.get(attr));
    }
    if (tag.attrs.has("srcset")) refs.push(...srcsetRefs(tag.attrs.get("srcset")));
    if (tag.name === "meta" && (tag.attrs.get("http-equiv") || "").toLowerCase() === "refresh") {
      const m = /url\s*=\s*(.+)$/i.exec(tag.attrs.get("content") || "");
      if (m) refs.push(m[1].trim().replace(/^['"]|['"]$/g, ""));
    }
  }
  return refs;
}

export function isExternal(ref) {
  const clean = String(ref).replace(/^[\u0000-\u0020]+/, "");
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(clean);
}

function inside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith(".." + path.sep) && rel !== ".." && !path.isAbsolute(rel));
}

// A local reference resolves when it names a file (or a folder with an
// index page) inside the repo, after percent-decoding, with symlinks
// followed. A malformed percent escape resolves to nothing.
export function resolvesToFile(repo, from, ref) {
  const clean = String(ref).split("#")[0].split("?")[0];
  if (!clean) return true;
  let decoded;
  try {
    decoded = decodeURIComponent(clean.replace(/\\/g, "/"));
  } catch {
    return false;
  }
  if (decoded.includes("\0")) return false;
  const target = decoded.startsWith("/")
    ? path.join(repo, decoded)
    : path.resolve(path.dirname(from), decoded);
  if (!inside(repo, target)) return false;
  let real;
  try {
    real = fs.realpathSync(target);
  } catch {
    return false;
  }
  let realRepo;
  try {
    realRepo = fs.realpathSync(repo);
  } catch {
    realRepo = repo;
  }
  if (!inside(realRepo, real)) return false;
  if (fs.statSync(real).isFile()) return true;
  const index = path.join(real, "index.html");
  return fs.existsSync(index) && fs.statSync(index).isFile();
}

const STRING = String.raw`(?:"([^"\n]*)"|'([^'\n]*)'|\`([^\`\n$]*)\`)`;

// Relative module and data references in script text: static imports in
// every form, dynamic import, loadCondensed, and fetch with a literal.
export function jsRefs(text) {
  const refs = [];
  const patterns = [
    new RegExp(String.raw`\b(?:from|import)\s+${STRING}`, "g"),
    new RegExp(String.raw`\b(?:import|loadCondensed|fetch)\s*\(\s*${STRING}`, "g"),
  ];
  for (const re of patterns) {
    for (const m of String(text).matchAll(re)) {
      const ref = m[1] ?? m[2] ?? m[3];
      if (ref && (ref.startsWith("./") || ref.startsWith("../") || /^[\w-]+\.json$/.test(ref))) refs.push(ref);
    }
  }
  return refs;
}

// CSS with comments and strings removed and escapes decoded, so the bans
// read what the parser reads: `10PX`, `@MEDIA`, `position : fixed`, and
// `10p\78` are all seen; `10px` in a comment or a string is not.
export function cssCode(css) {
  let out = "";
  let i = 0;
  while (i < css.length) {
    if (css.startsWith("/*", i)) {
      const end = css.indexOf("*/", i + 2);
      i = end === -1 ? css.length : end + 2;
      out += " ";
      continue;
    }
    const ch = css[i];
    if (ch === '"' || ch === "'") {
      i++;
      while (i < css.length && css[i] !== ch) {
        if (css[i] === "\\") i++;
        i++;
      }
      i++;
      out += '""';
      continue;
    }
    out += ch;
    i++;
  }
  return out.replace(/\\([0-9a-fA-F]{1,6})\s?|\\(.)/g, (whole, hex, ch) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : ch);
}

export function cssViolations(css) {
  const code = cssCode(css);
  const found = [];
  if (/\dpx\b/i.test(code)) found.push("absolute px unit");
  // Width queries are breakpoints; other media (print, prefers-reduced-motion)
  // are allowed, as #86 and #142 carry.
  if (/@media[^{]*\((?:min-|max-)?width\b/i.test(code)) found.push("@media width breakpoint");
  if (/\bposition\s*:\s*(?:fixed|absolute|sticky)\b/i.test(code)) found.push("fixed geometry");
  return found;
}

// `uses:` entries outside YAML comments, quotes removed, with the trailing
// comment kept apart from the value.
export function workflowUses(yaml) {
  const uses = [];
  for (const line of String(yaml).split("\n")) {
    const m = /^\s*(?:-\s*)?uses:\s*(.+?)\s*$/.exec(line);
    if (!m) continue;
    let value = m[1];
    let comment = "";
    const hash = value.indexOf(" #");
    if (hash !== -1 && !value.startsWith('"') && !value.startsWith("'")) {
      comment = value.slice(hash + 1);
      value = value.slice(0, hash).trim();
    } else if (value.startsWith('"') || value.startsWith("'")) {
      const quote = value[0];
      const end = value.indexOf(quote, 1);
      if (end !== -1) {
        comment = value.slice(end + 1).trim();
        value = value.slice(1, end);
      }
    }
    uses.push({ ref: value.trim(), comment });
  }
  return uses;
}
