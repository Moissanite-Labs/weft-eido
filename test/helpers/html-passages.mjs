// A small Node-side stand-in for extractPassages / extractSections in src/condense.js.
// It reads static HTML (no DOM) and applies the same rule: elements matching
// `blocks`, inside <main>, outside the skip elements, with no paragraph or list item
// inside them, and at least `minWords` words. Text is whitespace-normalised and hashed
// with the module's own hashText, so keys match what a browser computes.
//
// The parser follows the browser where static pages commonly rely on it: omitted
// </p> and </li> end tags, raw-text elements (script, style, textarea, title),
// single-quoted and unquoted attributes, and character references. A named
// reference outside the table below throws instead of hashing the literal text,
// so a page that needs one fails loudly here rather than mismatching in the browser.
import { hashText, normalizeText, countWords } from "../../src/condense.js";

const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const SKIP = new Set(["pre", "code", "button", "label", "form", "figure", "table", "nav", "aside", "script", "style"]);
const OWN = new Set(["cx-sum", "cx-peek", "cx-ui", "cx-eli5-slot", "cx-eli5-float"]);
const BLOCKS = new Set(["p", "li"]);
const RAW_TEXT = new Set(["script", "style", "textarea", "title", "xmp", "iframe", "noembed", "noframes"]);
const RCDATA = new Set(["textarea", "title"]);
// Start tags that close an open <p> in a browser.
const P_CLOSERS = new Set(["address", "article", "aside", "blockquote", "details", "div", "dl", "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hgroup", "hr", "main", "menu", "nav", "ol", "p", "pre", "search", "section", "table", "ul", "li", "dt", "dd"]);
const P_SCOPE_STOP = new Set(["button", "table", "td", "th", "caption", "object", "applet", "marquee", "template", "svg", "math", "select"]);
const NAMED = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", iexcl: "¡", cent: "¢",
  pound: "£", curren: "¤", yen: "¥", brvbar: "¦", sect: "§", uml: "¨", copy: "©",
  ordf: "ª", laquo: "«", not: "¬", shy: "­", reg: "®", macr: "¯", deg: "°",
  plusmn: "±", sup2: "²", sup3: "³", acute: "´", micro: "µ", para: "¶", middot: "·",
  cedil: "¸", sup1: "¹", ordm: "º", raquo: "»", frac14: "¼", frac12: "½", frac34: "¾",
  iquest: "¿", times: "×", divide: "÷", ensp: " ", emsp: " ", thinsp: " ",
  zwnj: "‌", zwj: "‍", lrm: "‎", rlm: "‏", ndash: "–", mdash: "—", lsquo: "‘",
  rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„", dagger: "†",
  Dagger: "‡", bull: "•", hellip: "…", permil: "‰", prime: "′", Prime: "″",
  lsaquo: "‹", rsaquo: "›", oline: "‾", frasl: "⁄", euro: "€", trade: "™",
  larr: "←", uarr: "↑", rarr: "→", darr: "↓", harr: "↔", minus: "−", lowast: "∗",
  radic: "√", prop: "∝", infin: "∞", ang: "∠", and: "∧", or: "∨", cap: "∩",
  cup: "∪", int: "∫", there4: "∴", sim: "∼", cong: "≅", approx: "≈", ne: "≠",
  equiv: "≡", le: "≤", ge: "≥", sub: "⊂", sup: "⊃", nsub: "⊄", sube: "⊆",
  supe: "⊇", oplus: "⊕", otimes: "⊗", perp: "⊥", sdot: "⋅", alpha: "α", beta: "β",
  gamma: "γ", delta: "δ", epsilon: "ε", theta: "θ", lambda: "λ", mu: "μ", pi: "π",
  sigma: "σ", tau: "τ", phi: "φ", omega: "ω", Alpha: "Α", Beta: "Β", Gamma: "Γ",
  Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Omega: "Ω",
  check: "✓", cross: "✗", star: "☆", starf: "★", spades: "♠", clubs: "♣",
  hearts: "♥", diams: "♦", loz: "◊",
};
// Named references a browser also decodes without the trailing semicolon.
const LEGACY = ["amp", "lt", "gt", "quot", "copy", "reg", "nbsp", "deg", "plusmn", "times", "divide", "sect", "para", "middot", "laquo", "raquo", "iexcl", "iquest", "cent", "pound", "yen", "not", "shy", "macr", "acute", "micro", "cedil", "ordf", "ordm", "brvbar", "uml", "curren", "sup1", "sup2", "sup3", "frac14", "frac12", "frac34"];
// Numeric references in the C1 range are remapped by the HTML parser.
const C1 = { 0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152, 0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a, 0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178 };

export function decodeEntities(s) {
  if (typeof s !== "string") throw new TypeError(`decodeEntities expects a string, got ${s === null ? "null" : typeof s}`);
  return s.replace(/&(#(?:[xX][0-9a-fA-F]+|\d+);?|[a-zA-Z][a-zA-Z0-9]*;|[a-zA-Z]+)/g, (m, e) => {
    if (e[0] === "#") {
      const hex = e[1] === "x" || e[1] === "X";
      let cp = parseInt(e.slice(hex ? 2 : 1).replace(/;$/, ""), hex ? 16 : 10);
      if (!cp || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return "�";
      if (C1[cp]) cp = C1[cp];
      return String.fromCodePoint(cp);
    }
    if (e.endsWith(";")) {
      const name = e.slice(0, -1);
      if (name in NAMED) return NAMED[name];
      if (["amp", "lt", "gt", "quot", "copy", "reg"].includes(name.toLowerCase())) return NAMED[name.toLowerCase()];
      throw new Error(`unknown character reference &${name}; add it to NAMED in test/helpers/html-passages.mjs or use a numeric reference`);
    }
    for (const name of LEGACY) {
      if (e.toLowerCase().startsWith(name)) return NAMED[name] + e.slice(name.length);
    }
    return m;
  });
}

const TOKEN = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<![^>]*>|<\?[^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+|<(?![a-zA-Z\/!?]))/g;
const ATTR = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>=`]+)))?/g;

function parseAttrs(attrs) {
  const out = new Map();
  for (const m of attrs.matchAll(ATTR)) {
    const name = m[1].toLowerCase();
    if (out.has(name)) continue; // a browser keeps the first of a repeated attribute
    out.set(name, decodeEntities(m[2] ?? m[3] ?? m[4] ?? ""));
  }
  return out;
}

/**
 * @returns {{ passages: {hash:string, text:string, words:number, section:string|null}[], sections: {id:string, title:string}[] }}
 */
export function parseHtml(html, options = {}) {
  if (typeof html !== "string") throw new TypeError(`parseHtml expects an HTML string, got ${html === null ? "null" : typeof html}`);
  if (!options || typeof options !== "object" || Array.isArray(options)) throw new TypeError("parseHtml options must be an object");
  const { headings = ["h2"], minWords = 4 } = options;
  if (!Array.isArray(headings) || headings.some((h) => typeof h !== "string" || !/^[a-z][a-z0-9]*$/i.test(h))) {
    throw new TypeError("parseHtml headings must be an array of element names");
  }
  if (!Number.isInteger(minWords) || minWords < 0) throw new TypeError(`parseHtml minWords must be a non-negative integer, got ${minWords}`);
  const headingNames = new Set(headings.map((h) => h.toLowerCase()));

  const stack = [];
  const passages = [];
  const sections = [];

  const emit = (f) => {
    if (f.block && !f.nested && !f.skipped && f.inMain) {
      const text = normalizeText(f.text);
      const words = countWords(text);
      if (words >= minWords) passages.push({ hash: hashText(text), text, words, section: f.section });
    }
    if (f.heading && f.sectionFrame) f.sectionFrame.title = normalizeText(f.text);
  };
  const closeThrough = (i) => {
    for (const f of stack.splice(i).reverse()) emit(f);
  };
  const addText = (text) => {
    for (const f of stack) if (f.collect) f.text += text;
  };
  // Close the nearest open element in `names`, unless a boundary element is nearer.
  const closeNearest = (names, boundaries) => {
    for (let i = stack.length - 1; i >= 0; i--) {
      if (names.has(stack[i].name)) { closeThrough(i); return; }
      if (boundaries.has(stack[i].name)) return;
    }
  };

  let m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(html))) {
    if (m[1] !== undefined) { addText(m[1]); continue; } // CDATA section
    if (m[5] !== undefined) { addText(decodeEntities(m[5])); continue; }
    if (!m[3]) continue; // comment, doctype, or processing instruction
    const name = m[3].toLowerCase();
    if (m[2]) {
      // closing tag: pop to the matching frame
      let i = stack.length - 1;
      while (i >= 0 && stack[i].name !== name) i--;
      if (i >= 0) closeThrough(i);
      continue;
    }
    const inForeign = stack.some((f) => f.name === "svg" || f.name === "math");
    if (!inForeign) {
      // Implied end tags, as a browser inserts them.
      if (name === "li") closeNearest(new Set(["li"]), new Set(["ul", "ol", "menu"]));
      else if (name === "dt" || name === "dd") closeNearest(new Set(["dt", "dd"]), new Set(["dl"]));
      else if (name === "tr") closeNearest(new Set(["tr"]), new Set(["table"]));
      else if (name === "td" || name === "th") closeNearest(new Set(["td", "th"]), new Set(["tr", "table"]));
      else if (name === "option") closeNearest(new Set(["option"]), new Set(["select"]));
      else if (name === "optgroup") { closeNearest(new Set(["option"]), new Set(["select"])); closeNearest(new Set(["optgroup"]), new Set(["select"])); }
      if (/^h[1-6]$/.test(name) && /^h[1-6]$/.test(stack[stack.length - 1]?.name || "")) closeThrough(stack.length - 1);
      if (P_CLOSERS.has(name)) closeNearest(new Set(["p"]), P_SCOPE_STOP);
    }
    const attrs = parseAttrs(m[4]);
    const classes = new Set((attrs.get("class") || "").split(/\s+/).filter(Boolean));
    // A trailing slash closes a void element, or an element in svg/math.
    // In HTML content it is ignored: <p/> opens a paragraph.
    const slash = /(^|[\s"'])\/\s*$/.test(m[4]);
    const selfClose = VOID.has(name) || (slash && (inForeign || name === "svg" || name === "math"));
    const parent = stack[stack.length - 1];
    const frame = {
      name, text: "", collect: false, block: false, nested: false,
      id: attrs.get("id"), classes,
      skipped: Boolean(parent?.skipped) || SKIP.has(name) || attrs.has("data-eido-skip") || [...classes].some((c) => OWN.has(c)),
      inMain: Boolean(parent?.inMain) || name === "main",
      section: null,
    };
    // Nearest section inside article.paper
    const art = stack.some((f) => f.name === "article" && f.classes.has("paper"));
    for (let i = stack.length - 1; i >= 0 && art; i--) {
      if (stack[i].name === "section") { frame.section = stack[i].id || (stack[i].classes.has("abstract") ? "abstract" : null); break; }
    }
    if (BLOCKS.has(name)) {
      for (const f of stack) if (f.block) f.nested = true;
      frame.block = true;
      frame.collect = true;
    }
    if (name === "section" && art) {
      const sec = { id: frame.id || (classes.has("abstract") ? "abstract" : ""), title: "", headingSeen: false };
      frame.sectionRec = sec;
      sections.push(sec);
    }
    if (headingNames.has(name) && parent?.name === "section" && parent.sectionRec && !parent.sectionRec.headingSeen) {
      parent.sectionRec.headingSeen = true;
      frame.heading = true;
      frame.sectionFrame = parent.sectionRec;
      frame.collect = true;
    }
    if (selfClose) { emit(frame); continue; }
    stack.push(frame);
    if (RAW_TEXT.has(name) && !inForeign) {
      // Raw text runs to the matching close tag. Tag-like text inside a script
      // string is text, not markup. The close tag itself is tokenised next.
      const rest = html.slice(TOKEN.lastIndex);
      const close = new RegExp(`</${name}(?=[\\s/>])`, "i").exec(rest);
      const raw = close ? rest.slice(0, close.index) : rest;
      addText(RCDATA.has(name) ? decodeEntities(raw) : raw);
      TOKEN.lastIndex += close ? close.index : rest.length;
    }
  }
  closeThrough(0); // elements left open at the end of the file still close
  return {
    passages,
    sections: sections.filter((s) => s.id && s.headingSeen).map(({ id, title }) => ({ id, title })),
  };
}
