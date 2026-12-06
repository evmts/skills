/**
 * Shared deterministic fuzz targets for the `evmts/skills` validator.
 *
 * Every target takes a seeded RNG and runs one case, throwing an AssertionError on a
 * property violation. `test/adversarial-fuzz.test.mjs` runs fixed iteration counts and
 * `test/fuzz/campaign.mjs` runs long seeded campaigns over the same targets.
 */
import assert from "node:assert/strict";
import {
  countLines,
  extractMarkdownLinks,
  isLiveStatus,
  isSkillSlug,
  isWithinSkillBudget,
  parseFrontmatter,
  parseFrontmatterStrict,
  probeNeedsGetFallback,
  resolveRelativeLink,
  stripCodeFences,
  trimTrailingUrlPunctuation,
  urlProbeVerdict,
  utf8ByteLength,
} from "../../scripts/validate-skills.mjs";

export function makeRng(seed) {
  let state = (seed >>> 0) || 0x9e3779b9;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const int = (min, max) => min + (next() % (max - min + 1));
  const pick = (arr) => arr[next() % arr.length];
  const tokens = (alphabet, min, max) => Array.from({ length: int(min, max) }, () => pick(alphabet));
  return { next, int, pick, tokens, chance: (n) => next() % n === 0 };
}

/** The pre-hardening regex implementations, kept verbatim as differential oracles. */
export const legacy = {
  stripCodeFences: (content) =>
    content.replace(/^```[^\n]*\r?\n[\s\S]*?^```[ \t]*(?:\r?\n|$)/gm, (block) => block.replace(/[^\n]/g, "")),
  inlineLinks: (text) =>
    [...text.matchAll(/\[([^\]]*)\]\(([^)\s]*)\)/g)].map((m) => ({ label: m[1], target: m[2] })),
  trimTrailingUrlPunctuation: (url) => url.replace(/[.,;:]+$/, ""),
};

/** Independent reference models (the same models the Lean 4 specification proves theorems about). */
export const model = {
  countLines: (s) => (s.length === 0 ? 0 : s.split("\n").length - (s.endsWith("\n") ? 1 : 0)),
  isSlug: (s) => {
    if (s.length === 0) return false;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      const head = (c >= 97 && c <= 122) || (c >= 48 && c <= 57);
      if (!(head || (i > 0 && c === 45))) return false;
    }
    return true;
  },
  resolve: (base, link) => {
    const stack = [...base];
    for (const seg of link) {
      if (seg === "" || seg === ".") continue;
      if (seg === "..") stack.pop();
      else stack.push(seg);
    }
    return stack;
  },
  escapes: (root, target) => {
    let common = 0;
    while (common < root.length && common < target.length && root[common] === target[common]) common++;
    const rel = [...Array(root.length - common).fill(".."), ...target.slice(common)];
    return rel[0] === "..";
  },
  probeVerdict: (head, get) => {
    const live = (s) => s >= 200 && s <= 299;
    return head === 403 || head === 405 ? get !== null && live(get) : live(head);
  },
};

const PATH_NAMES = ["a", "b", "c", "skill", "..foo", "...", "x.md", "references"];

/** Random (root, base, link) segment triple; `link` never starts with an empty segment. */
export function genPathCase(rng) {
  const root = rng.tokens(PATH_NAMES, 1, 3);
  const base = rng.chance(5) ? rng.tokens(PATH_NAMES, 0, 4) : [...root, ...rng.tokens(PATH_NAMES, 0, 3)];
  const linkAlphabet = ["..", "..", "..", ".", "", ...PATH_NAMES, ...root];
  const link = rng.tokens(linkAlphabet, 1, 7);
  if (link[0] === "") link[0] = ".";
  return { root, base, link };
}

export function genUnits(rng, maxLen = 24) {
  const interesting = [0, 9, 10, 13, 32, 45, 46, 47, 48, 57, 65, 90, 92, 97, 122, 127, 128, 0x7ff, 0x800,
    0xd7ff, 0xd800, 0xdbff, 0xdc00, 0xdfff, 0xe000, 0xffff, 0x2028];
  return Array.from({ length: rng.int(0, maxLen) }, () =>
    rng.chance(3) ? rng.int(0, 0xffff) : rng.pick(interesting)
  );
}

export function genSlugUnits(rng) {
  const alphabet = [45, 45, 48, 49, 57, 97, 98, 122, 97, 107, 65, 95, 46, 47, 0, 10, 0x131, 0x212a];
  const mostlyValid = [45, 48, 49, 57, 97, 98, 99, 122];
  return rng.tokens(rng.chance(3) ? alphabet : mostlyValid, 0, 12);
}

const unitsToString = (units) => String.fromCharCode(...units);

function serializeScalar(rng, value) {
  const style = rng.int(0, 2);
  if (style === 1 && !value.endsWith('"')) return `"${value}"`;
  if (style === 2 && !value.endsWith("'")) return `'${value}'`;
  return value;
}

function genPlainScalar(rng) {
  const edge = "abcXYZ019";
  const inner = "abcXYZ019 :#/._-\"'>|";
  const len = rng.int(1, 14);
  let out = "";
  for (let i = 0; i < len; i++) out += rng.pick(i === 0 || i === len - 1 ? edge : inner);
  return out;
}

/** Generates a frontmatter document together with the exact object it must parse to. */
export function genFrontmatterDoc(rng) {
  const keyPool = ["name", "description", "license", "compatibility", "metadata", "globs", "alwaysApply", "x-1", "k_2", "Z"];
  const keys = [...new Set(rng.tokens(keyPool, 1, 7))];
  const eol = rng.chance(4) ? "\r\n" : "\n";
  const expected = {};
  const lines = ["---"];
  for (const key of keys) {
    const kind = rng.int(0, 3);
    if (kind === 0) {
      const nestedKeys = [...new Set(rng.tokens(["author", "version", "docs", "github", "n-1"], 0, 4))];
      expected[key] = {};
      lines.push(`${key}:`);
      for (const nk of nestedKeys) {
        const v = genPlainScalar(rng);
        expected[key][nk] = v;
        lines.push(`${" ".repeat(rng.int(2, 4))}${nk}: ${serializeScalar(rng, v)}`);
      }
    } else if (kind === 1) {
      const parts = Array.from({ length: rng.int(1, 3) }, () => genPlainScalar(rng));
      expected[key] = parts.join(" ");
      lines.push(`${key}: ${rng.pick([">", "|"])}`);
      for (const part of parts) lines.push(`${" ".repeat(rng.int(1, 4))}${part}`);
    } else {
      const v = genPlainScalar(rng);
      expected[key] = v;
      lines.push(`${key}:${" ".repeat(rng.int(1, 3))}${serializeScalar(rng, v)}`);
    }
    if (rng.chance(6)) lines.push(rng.pick(["# comment", ""]));
  }
  lines.push("---", "", "# Body [link](./x.md)");
  return { doc: lines.join(eol), expected };
}

const HAVOC_TOKENS = ["__proto__:", "constructor:", "prototype:", "toString:", "\t", " ", " ", "---",
  '"', "'", ">", "|", "\r", "\n", "  ", " ", ":", "#", "name:", "metadata:", "\u0000", "﻿", "é", "\ud800"];

function havoc(rng, doc) {
  let out = doc;
  for (let k = rng.int(1, 4); k > 0; k--) {
    const at = rng.int(0, out.length);
    const op = rng.int(0, 3);
    if (op === 0) out = out.slice(0, at) + rng.pick(HAVOC_TOKENS) + out.slice(at);
    else if (op === 1) out = out.slice(0, at) + out.slice(at + rng.int(1, 6));
    else if (op === 2) out = out.slice(0, at) + String.fromCharCode(rng.int(0, 0xffff)) + out.slice(at + 1);
    else out = out.slice(0, at) + out.slice(at, at + rng.int(1, 12)).repeat(2) + out.slice(at);
  }
  return out;
}

const REQUIRED_FIELDS = ["name", "description", "license", "compatibility", "metadata", "globs", "alwaysApply"];

/** name -> one fuzz case. Each returns nothing and throws on a property violation. */
export const targets = {
  "strip-fences-vs-legacy-regex": (rng) => {
    const doc = rng
      .tokens(["```", "```", "`", "``", "\n", "\n", "\r\n", "\r", " ", " ", " ", "\t", "a", "[x](y)", "js"], 0, 40)
      .join("");
    const stripped = stripCodeFences(doc);
    assert.equal(stripped, legacy.stripCodeFences(doc), `stripCodeFences diverges on ${JSON.stringify(doc)}`);
    assert.equal(stripped.split("\n").length, doc.split("\n").length);
    assert.equal(stripCodeFences(stripped).split("\n").length, stripped.split("\n").length);
  },

  "inline-links-vs-legacy-regex": (rng) => {
    const text = rng
      .tokens(["[", "[", "]", "]", "(", "(", ")", ")", "](", " ", "\n", "\t", "a", "./b.md", "#", "!", " ", "\\", "http://x.y", " "], 0, 40)
      .join("");
    const got = extractMarkdownLinks(text)
      .filter((l) => l.kind === "inline")
      .map(({ label, target }) => ({ label, target }));
    assert.deepEqual(got, legacy.inlineLinks(text), `link extraction diverges on ${JSON.stringify(text)}`);
  },

  "titled-angle-and-reference-links": (rng) => {
    const target = `./${rng.pick(["a", "b-c", "d_e", "refs/x"])}${rng.int(0, 99)}.md`;
    const pad = " ".repeat(rng.int(1, 3));
    const quote = rng.pick(['"', "'"]);
    const form = rng.int(0, 3);
    const text =
      form === 0 ? `pre [lbl](${target}${pad}${quote}a title${quote}) post`
      : form === 1 ? `pre [lbl](<${target}>) post`
      : form === 2 ? `pre ![img](<${target}>${pad}${quote}t${quote}${rng.pick(["", " "])}) post`
      : `text\n${" ".repeat(rng.int(0, 3))}[lbl]:${rng.pick(["", " ", "\t"])}${rng.pick([target, `<${target}>`])}\nmore`;
    const found = extractMarkdownLinks(text).map((l) => l.target);
    assert.ok(found.includes(target), `target ${target} not extracted from ${JSON.stringify(text)}`);
  },

  "trim-url-punctuation-vs-legacy-regex": (rng) => {
    const url = rng.tokens([".", ".", ",", ";", ":", "a", "/", "x"], 0, 24).join("");
    assert.equal(trimTrailingUrlPunctuation(url), legacy.trimTrailingUrlPunctuation(url));
  },

  "count-lines-and-utf8-bounds": (rng) => {
    const s = rng.tokens(["\n", "\n", "\r", "\r\n", "a", "é", " ", "€", "😀", "\ud800", "\udc00", ""], 0, 30).join("");
    const lines = countLines(s);
    const bytes = utf8ByteLength(s);
    assert.equal(bytes, new TextEncoder().encode(s).length);
    assert.equal(lines, model.countLines(s));
    assert.ok(lines <= s.length, "lines <= UTF-16 code units");
    assert.ok(s.length <= bytes && bytes <= 3 * s.length, "units <= utf8 bytes <= 3 * units");
    const ml = rng.int(0, 40);
    const mb = rng.int(0, 120);
    const ok = isWithinSkillBudget(lines, bytes, ml, mb);
    assert.equal(ok, lines <= ml && bytes <= mb);
    if (ok) assert.ok(s.length <= mb, "budget bounds the code-unit length");
    if (3 * s.length <= mb && s.length <= ml) assert.ok(ok, "small files always fit");
  },

  "slug-vs-model": (rng) => {
    const s = unitsToString(genSlugUnits(rng));
    const ok = isSkillSlug(s);
    assert.equal(ok, model.isSlug(s), `slug verdict diverges on ${JSON.stringify(s)}`);
    if (ok) {
      assert.ok(!/[\/\\.\s%\u0000A-Z_]/.test(s), "slug has no path, whitespace, or uppercase characters");
      assert.equal(s.toLowerCase(), s);
      assert.equal(s.toUpperCase().toLowerCase(), s);
      assert.notEqual(s[0], "-");
    }
  },

  "path-containment-vs-model": (rng) => {
    const { root, base, link } = genPathCase(rng);
    const res = resolveRelativeLink(`/${root.join("/")}`, `/${base.join("/")}`, link.join("/"));
    const expected = model.resolve(base, link);
    assert.deepEqual(res.localTarget.split("/").filter(Boolean), expected);
    const escapes = model.escapes(root, expected);
    assert.equal(res.escapes, escapes, `escape verdict diverges for ${JSON.stringify({ root, base, link })}`);
    const inside = expected.length >= root.length && root.every((seg, i) => expected[i] === seg);
    assert.equal(res.escapes, !inside, "escape verdict is exactly 'root is not a prefix of the target'");
  },

  "url-probe-fail-closed": (rng) => {
    const pool = [100, 199, 200, 204, 299, 300, 301, 304, 400, 403, 404, 405, 429, 500, 503, 0, -1, 200.5, NaN];
    const head = rng.chance(4) ? rng.int(0, 700) : rng.pick(pool);
    const get = rng.chance(3) ? null : rng.chance(4) ? rng.int(0, 700) : rng.pick(pool);
    const verdict = urlProbeVerdict(head, get);
    assert.equal(verdict, model.probeVerdict(head, get) && Number.isInteger(probeNeedsGetFallback(head) ? get : head));
    if (verdict) {
      const final = probeNeedsGetFallback(head) ? get : head;
      assert.ok(isLiveStatus(final) && final >= 200 && final <= 299, "accepted probes end on a 2xx status");
    }
    if (probeNeedsGetFallback(head)) assert.ok(!isLiveStatus(head));
  },

  "frontmatter-round-trip": (rng) => {
    const { doc, expected } = genFrontmatterDoc(rng);
    const res = parseFrontmatterStrict(doc);
    assert.deepEqual(res.errors, [], `valid document rejected: ${JSON.stringify(doc)}`);
    assert.deepEqual(res.data, expected, `round-trip mismatch for ${JSON.stringify(doc)}`);
  },

  "frontmatter-havoc": (rng) => {
    const input = havoc(rng, genFrontmatterDoc(rng).doc);
    const res = parseFrontmatterStrict(input);
    assert.ok(Array.isArray(res.errors));
    assert.deepEqual(parseFrontmatterStrict(input), res, "parser is deterministic");
    if (res.data === null) {
      assert.ok(res.errors.length > 0, "a rejection always carries a reason");
      assert.equal(parseFrontmatter(input), null);
      return;
    }
    assert.equal(res.errors.length, 0);
    assert.equal(Object.getPrototypeOf(res.data), Object.prototype, "prototype is never replaced");
    for (const field of REQUIRED_FIELDS) {
      if (res.data[field] !== undefined) assert.ok(Object.hasOwn(res.data, field), `${field} must be an own property`);
    }
    for (const [key, value] of Object.entries(res.data)) {
      assert.notEqual(key, "__proto__");
      if (typeof value === "object") {
        assert.equal(Object.getPrototypeOf(value), Object.prototype);
        for (const nested of Object.values(value)) assert.equal(typeof nested, "string");
      } else {
        assert.equal(typeof value, "string");
      }
    }
  },
};

export const targetNames = Object.keys(targets);
export { unitsToString };
