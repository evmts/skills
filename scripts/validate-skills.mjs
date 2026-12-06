#!/usr/bin/env node
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Directories that are not skill packages (excluded from skill discovery). */
const NON_SKILL_DIRS = new Set([
  ".git",
  ".jj",
  ".github",
  ".smithers",
  "node_modules",
  "scripts",
  "docs",
  "test",
  "bench",
  "verify",
]);

/** Directories excluded when walking documentation & skill markdown files. */
const IGNORED_WALK_DIRS = new Set([
  ".git",
  ".jj",
  ".github",
  ".smithers",
  "node_modules",
  "scripts",
  "test",
  "bench",
  "verify",
]);

/** Default SKILL.md size budget to keep top-level prompts concise and push deep APIs into references/. */
export const DEFAULT_SKILL_BUDGET = Object.freeze({
  maxLines: 500,
  maxBytes: 24 * 1024,
});

/** Lowercase kebab-case skill slug. JS `$` without the `m` flag only matches at end of input. */
export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

/** True iff `name` is a lowercase kebab-case slug (`[a-z0-9][a-z0-9-]*`). */
export function isSkillSlug(name) {
  return typeof name === "string" && SLUG_RE.test(name);
}

/**
 * Counts lines the way `wc -l` plus an unterminated tail does: one per `\n`, plus one
 * when the content does not end in `\n`. An empty string has 0 lines.
 */
export function countLines(content) {
  if (content.length === 0) return 0;
  let newlines = 0;
  for (let i = content.indexOf("\n"); i !== -1; i = content.indexOf("\n", i + 1)) newlines++;
  return content.charCodeAt(content.length - 1) === 10 ? newlines : newlines + 1;
}

/** UTF-8 encoded size of `content` in bytes (lone surrogates encode as U+FFFD, 3 bytes). */
export function utf8ByteLength(content) {
  return Buffer.byteLength(content, "utf8");
}

/** Budget gate: both the line count and the UTF-8 byte count must be within their limits. */
export function isWithinSkillBudget(lineCount, byteCount, maxLines, maxBytes) {
  return lineCount <= maxLines && byteCount <= maxBytes;
}

/**
 * Resolves a relative link against the directory of the file that contains it and decides
 * whether the result leaves the repository root. The check compares whole path segments, so
 * a file named `..notes.md` inside the root does not count as an escape.
 */
export function resolveRelativeLink(repoRoot, fileDir, cleanTarget) {
  const localTarget = resolve(fileDir, cleanTarget);
  const relFromRoot = relative(repoRoot, localTarget);
  const escapes = relFromRoot === ".." || relFromRoot.startsWith(`..${sep}`) || isAbsolute(relFromRoot);
  return { localTarget, relFromRoot, escapes };
}

/** HEAD statuses that some servers return for live pages; the probe retries those with GET. */
export function probeNeedsGetFallback(status) {
  return status === 405 || status === 403;
}

/** A status is live only when it is an integer in 200..299 (after redirects). */
export function isLiveStatus(status) {
  return Number.isInteger(status) && status >= 200 && status <= 299;
}

/**
 * Fail-closed verdict for a URL probe. `getStatus` is `null` when no GET was sent.
 * A 403/405 HEAD is never accepted on its own; it needs a live GET.
 */
export function urlProbeVerdict(headStatus, getStatus = null) {
  if (probeNeedsGetFallback(headStatus)) return getStatus !== null && isLiveStatus(getStatus);
  return isLiveStatus(headStatus);
}

/** Removes trailing `.`, `,`, `;`, `:` from a bare URL in linear time. */
export function trimTrailingUrlPunctuation(url) {
  let end = url.length;
  while (end > 0) {
    const c = url.charCodeAt(end - 1);
    if (c !== 46 && c !== 44 && c !== 59 && c !== 58) break;
    end--;
  }
  return url.slice(0, end);
}

/** Keys that would write to `Object.prototype` machinery instead of an own property. */
const RESERVED_KEYS = new Set(["__proto__"]);

function unquoteScalar(rawVal) {
  const val = rawVal.trim();
  if (val.length === 0) return { value: "", error: null };
  const first = val[0];
  if (first === '"' || first === "'") {
    if (val.length < 2 || val[val.length - 1] !== first) {
      return { value: null, error: `unclosed ${first === '"' ? "double" : "single"}-quoted scalar` };
    }
    return { value: val.slice(1, -1).trim(), error: null };
  }
  return { value: val, error: null };
}

/**
 * Strictly parses leading YAML frontmatter (`---\n...\n---\n`) and returns `{ data, errors }`.
 * Rejects missing/unterminated fences, tab indentation, malformed lines, unclosed quotes,
 * duplicate keys, and empty block scalars.
 */
export function parseFrontmatterStrict(content) {
  if (typeof content !== "string") {
    return { data: null, errors: ["content is not a string"] };
  }
  if (!/^---\r?\n/.test(content)) {
    return { data: null, errors: ["missing opening '---' YAML frontmatter delimiter"] };
  }
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) {
    return { data: null, errors: ["unterminated YAML frontmatter (missing closing '---')"] };
  }

  const raw = match[1];
  const lines = raw.split(/\r?\n/);
  const result = {};
  const errors = [];
  const seenTopKeys = new Set();
  let seenNestedKeys = null;
  let currentNestedKey = null;
  let currentNested = null;
  let multilineKey = null;
  let multilineLines = [];

  const flushMultiline = () => {
    if (multilineKey !== null) {
      const joined = multilineLines.filter((l) => l.length > 0).join(" ").trim();
      if (!joined) {
        errors.push(`empty multiline scalar for key "${multilineKey}"`);
      }
      result[multilineKey] = joined;
      multilineKey = null;
      multilineLines = [];
    }
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNo = idx + 2;
    const line = lines[idx];

    if (/^\t/.test(line) || /^ +\t/.test(line)) {
      errors.push(`line ${lineNo}: tab indentation is not allowed in YAML frontmatter`);
      continue;
    }

    if (multilineKey !== null) {
      if (/^ +/.test(line) || line.trim() === "") {
        multilineLines.push(line.trim());
        continue;
      }
      flushMultiline();
    }

    if (!line.trim() || line.trim().startsWith("#")) continue;

    if (/^ {2,}/.test(line)) {
      if (!currentNested) {
        errors.push(`line ${lineNo}: unexpected indented line outside nested mapping`);
        continue;
      }
      const subMatch = line.trim().match(/^([A-Za-z0-9_-]+):(.*)$/);
      if (!subMatch) {
        errors.push(`line ${lineNo}: malformed nested key/value entry`);
        continue;
      }
      const [, k, rawV] = subMatch;
      if (RESERVED_KEYS.has(k)) {
        errors.push(`line ${lineNo}: reserved nested key "${currentNestedKey}.${k}" is not allowed`);
        continue;
      }
      if (seenNestedKeys.has(k)) {
        errors.push(`line ${lineNo}: duplicate nested key "${currentNestedKey}.${k}"`);
        continue;
      }
      seenNestedKeys.add(k);
      const { value, error } = unquoteScalar(rawV);
      if (error) {
        errors.push(`line ${lineNo}: ${error} for "${currentNestedKey}.${k}"`);
        continue;
      }
      currentNested[k] = value;
      continue;
    }

    if (/^ /.test(line)) {
      errors.push(`line ${lineNo}: invalid single-space indentation`);
      continue;
    }

    currentNested = null;
    currentNestedKey = null;
    seenNestedKeys = null;

    const kv = line.match(/^([A-Za-z0-9_-]+):(.*)$/);
    if (!kv || (kv[2] !== "" && !/^\s/.test(kv[2]))) {
      errors.push(`line ${lineNo}: malformed frontmatter entry`);
      continue;
    }
    const [, key, rawVal] = kv;
    if (RESERVED_KEYS.has(key)) {
      errors.push(`line ${lineNo}: reserved frontmatter key "${key}" is not allowed`);
      continue;
    }
    if (seenTopKeys.has(key)) {
      errors.push(`line ${lineNo}: duplicate frontmatter key "${key}"`);
      continue;
    }
    seenTopKeys.add(key);

    const val = rawVal.trim();
    if (val === ">" || val === "|") {
      multilineKey = key;
      multilineLines = [];
    } else if (val === "") {
      result[key] = {};
      currentNested = result[key];
      currentNestedKey = key;
      seenNestedKeys = new Set();
    } else {
      const { value, error } = unquoteScalar(val);
      if (error) {
        errors.push(`line ${lineNo}: ${error} for "${key}"`);
        continue;
      }
      result[key] = value;
    }
  }
  flushMultiline();

  if (errors.length > 0) {
    return { data: null, errors };
  }
  return { data: result, errors: [] };
}

/**
 * Convenience parser returning parsed frontmatter object or `null` on missing/malformed YAML.
 */
export function parseFrontmatter(content) {
  const { data } = parseFrontmatterStrict(content);
  return data;
}

function walkFiles(dir, out = [], symlinks = []) {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_WALK_DIRS.has(entry)) continue;
    const full = resolve(dir, entry);
    // lstat never follows links, so a dangling link or a link cycle cannot crash or loop the walk.
    const st = lstatSync(full);
    if (st.isSymbolicLink()) {
      symlinks.push(full);
    } else if (st.isDirectory()) {
      walkFiles(full, out, symlinks);
    } else {
      out.push(full);
    }
  }
  return out;
}

function isLineTerminator(code) {
  return code === 10 || code === 13 || code === 0x2028 || code === 0x2029;
}

function isJsWhitespace(code) {
  return (
    (code >= 9 && code <= 13) ||
    code === 32 ||
    code === 0xa0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

/** Next index >= `from` where a line starts with three backticks, or -1. */
function findFenceLine(content, from) {
  for (let idx = content.indexOf("```", from); idx !== -1; idx = content.indexOf("```", idx + 1)) {
    if (idx === 0 || isLineTerminator(content.charCodeAt(idx - 1))) return idx;
  }
  return -1;
}

/**
 * Strips fenced markdown code blocks so example snippets do not trigger false link/URL positives.
 * Every character of a closed fence block except `\n` is removed, so line numbers are preserved.
 * An unclosed fence is left in place (its links stay validated). Runs in linear time.
 */
export function stripCodeFences(content) {
  const n = content.length;
  let out = "";
  let copied = 0;
  let pos = 0;
  while (pos < n) {
    const open = findFenceLine(content, pos);
    if (open === -1) break;
    const openEol = content.indexOf("\n", open + 3);
    if (openEol === -1) break;
    let end = -1;
    for (let close = findFenceLine(content, openEol + 1); close !== -1; close = findFenceLine(content, close + 1)) {
      let e = close + 3;
      while (e < n && (content.charCodeAt(e) === 32 || content.charCodeAt(e) === 9)) e++;
      if (e === n) end = e;
      else if (content.charCodeAt(e) === 10) end = e + 1;
      else if (content.charCodeAt(e) === 13 && content.charCodeAt(e + 1) === 10) end = e + 2;
      else if (isLineTerminator(content.charCodeAt(e))) end = e;
      if (end !== -1) break;
    }
    // No closing fence for this opener means none exists for any later opener either.
    if (end === -1) break;
    let newlines = 0;
    for (let k = content.indexOf("\n", open); k !== -1 && k < end; k = content.indexOf("\n", k + 1)) newlines++;
    out += content.slice(copied, open) + "\n".repeat(newlines);
    copied = end;
    pos = end;
  }
  return copied === 0 ? content : out + content.slice(copied);
}

/** Memoized forward scan: first index >= start whose code unit satisfies `isStop` (or text.length). */
function makeScanner(text, isStop) {
  let from = -1;
  let stop = -1;
  return (start) => {
    if (start < from || start > stop) {
      from = start;
      let p = start;
      while (p < text.length && !isStop(text.charCodeAt(p))) p++;
      stop = p;
    }
    return stop;
  };
}

/**
 * Extracts markdown link targets in linear time:
 *  - inline links and images `[label](target)`, `[label](target "title")`, `[label](<target>)`
 *  - reference definitions `[label]: target`
 * Returns `{ label, target, kind }` records with `kind` of `"inline"` or `"reference"`.
 */
export function extractMarkdownLinks(text) {
  const links = [];
  const n = text.length;
  const destStop = makeScanner(text, (c) => c === 41 || isJsWhitespace(c));
  const angleStop = makeScanner(text, (c) => c === 62 || c === 10);
  const doubleQuoteStop = makeScanner(text, (c) => c === 34 || c === 10);
  const singleQuoteStop = makeScanner(text, (c) => c === 39 || c === 10);
  const skipBlanks = (p) => {
    while (p < n && (text.charCodeAt(p) === 32 || text.charCodeAt(p) === 9)) p++;
    return p;
  };

  const parseDestination = (start) => {
    let target;
    let p;
    if (text.charCodeAt(start) === 60) {
      const gt = angleStop(start + 1);
      if (gt >= n || text.charCodeAt(gt) !== 62) return null;
      target = text.slice(start + 1, gt);
      p = gt + 1;
    } else {
      p = destStop(start);
      target = text.slice(start, p);
    }
    if (text.charCodeAt(p) === 41) return { target, end: p + 1 };
    const q = skipBlanks(p);
    if (q === p) return null;
    const quote = text.charCodeAt(q);
    if (quote !== 34 && quote !== 39) return null;
    const close = (quote === 34 ? doubleQuoteStop : singleQuoteStop)(q + 1);
    if (close >= n || text.charCodeAt(close) !== quote) return null;
    const r = skipBlanks(close + 1);
    return text.charCodeAt(r) === 41 ? { target, end: r + 1 } : null;
  };

  let closeBracket = -1;
  let failedClose = -1;
  let i = text.indexOf("[");
  while (i !== -1) {
    if (closeBracket < i + 1) {
      closeBracket = text.indexOf("]", i + 1);
      if (closeBracket === -1) break;
    }
    let next = i + 1;
    if (closeBracket !== failedClose && text.charCodeAt(closeBracket + 1) === 40) {
      const parsed = parseDestination(closeBracket + 2);
      if (parsed) {
        links.push({ label: text.slice(i + 1, closeBracket), target: parsed.target, kind: "inline" });
        next = parsed.end;
      } else {
        failedClose = closeBracket;
      }
    }
    i = text.indexOf("[", next);
  }

  for (const line of text.split("\n")) {
    const def = line.match(/^ {0,3}\[([^\]]+)\]:[ \t]*(\S*)/);
    if (!def || def[1].startsWith("^")) continue;
    const raw = def[2];
    const target = raw.startsWith("<") && raw.endsWith(">") ? raw.slice(1, -1) : raw;
    links.push({ label: def[1], target, kind: "reference" });
  }
  return links;
}

const BANNED_PATTERNS = [
  { re: /github\.com\/evmts\/voltaire-skills/i, reason: "broken repo URL (use github.com/evmts/skills)" },
  { re: /githubusercontent\.com\/evmts\/voltaire-skills/i, reason: "broken raw URL (use evmts/skills)" },
  { re: /github\.com\/evmts\/voltaire-effect/i, reason: "nonexistent repo URL (use github.com/evmts/voltaire)" },
  { re: /voltaire-effect\.tevm\.sh/i, reason: "dead 404 docs URL (voltaire-effect.tevm.sh)" },
  {
    re: /@tevm\/voltaire\/(Uint256|Uint8|Bytes32|TypedData|Wei|Gwei|Ether|HdWallet|Sha256|Kzg|Bn254|Block)\b/,
    reason: "nonexistent @tevm/voltaire subpath export",
  },
  { re: /\bAddress\.toChecksum\(/, reason: "drifted API (use Address.toChecksummed)" },
  { re: /\bKeccak256\.hashText\(/, reason: "drifted API (use Keccak256.hashString)" },
  { re: /\bProvider\.http\(/, reason: "drifted voltaire-effect v1 API (use HttpProvider)" },
  {
    re: /\bContract\.fromAbi\(/,
    reason: "drifted voltaire-effect v1 API (use Contract(address, abi) or makeContractRegistry)",
  },
];

async function runWithConcurrency(items, limit, fn) {
  const queue = [...items];
  const workers = Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      await fn(item);
    }
  });
  await Promise.all(workers);
}

export async function validateSkills({
  repoRoot = root,
  checkUrls = false,
  maxSkillLines = DEFAULT_SKILL_BUDGET.maxLines,
  maxSkillBytes = DEFAULT_SKILL_BUDGET.maxBytes,
} = {}) {
  const errors = [];
  const externalUrls = new Set();
  const seenSkillNames = new Map();
  const stats = [];

  // Discover skill directories (top-level non-infrastructure dirs)
  const skillDirs = readdirSync(repoRoot)
    .filter((name) => {
      if (NON_SKILL_DIRS.has(name) || name.startsWith(".")) return false;
      // lstat: a symlinked directory is never a skill; the file walk below reports every symlink.
      return lstatSync(resolve(repoRoot, name)).isDirectory();
    })
    .sort();

  if (skillDirs.length === 0) {
    errors.push("No skill directories found");
  }

  for (const dirName of skillDirs) {
    const skillMdPath = resolve(repoRoot, dirName, "SKILL.md");
    if (!existsSync(skillMdPath)) {
      errors.push(`Skill directory "${dirName}" is missing SKILL.md`);
      continue;
    }

    const content = readFileSync(skillMdPath, "utf8");
    const lineCount = countLines(content);
    const byteCount = utf8ByteLength(content);
    stats.push({ skill: dirName, lines: lineCount, bytes: byteCount });

    if (!isWithinSkillBudget(lineCount, byteCount, maxSkillLines, maxSkillBytes)) {
      if (lineCount > maxSkillLines) {
        errors.push(
          `${dirName}/SKILL.md: exceeds line budget (${lineCount} lines > max ${maxSkillLines}); move deep reference material into ${dirName}/references/`
        );
      }
      if (byteCount > maxSkillBytes) {
        errors.push(
          `${dirName}/SKILL.md: exceeds byte budget (${byteCount} bytes > max ${maxSkillBytes}); move deep reference material into ${dirName}/references/`
        );
      }
    }

    const { data: fm, errors: fmErrors } = parseFrontmatterStrict(content);
    if (!fm) {
      errors.push(`${dirName}/SKILL.md: missing or malformed YAML frontmatter (${fmErrors.join("; ")})`);
      continue;
    }

    if (typeof fm.name !== "string" || !fm.name.trim()) {
      errors.push(`${dirName}/SKILL.md: missing required frontmatter field "name"`);
    } else {
      if (!isSkillSlug(fm.name)) {
        errors.push(`${dirName}/SKILL.md: frontmatter name "${fm.name}" must be a lowercase kebab-case slug`);
      }
      const normalizedName = fm.name.toLowerCase();
      if (seenSkillNames.has(normalizedName)) {
        errors.push(
          `${dirName}/SKILL.md: duplicate skill name "${fm.name}" (already declared in "${seenSkillNames.get(normalizedName)}/SKILL.md")`
        );
      } else {
        seenSkillNames.set(normalizedName, dirName);
      }
      if (fm.name !== dirName) {
        errors.push(`${dirName}/SKILL.md: frontmatter name "${fm.name}" must match directory name "${dirName}"`);
      }
    }

    for (const field of ["description", "license", "compatibility"]) {
      if (!fm[field] || typeof fm[field] !== "string" || !fm[field].trim()) {
        errors.push(`${dirName}/SKILL.md: missing required frontmatter field "${field}"`);
      }
    }
    if (!fm.metadata || typeof fm.metadata !== "object") {
      errors.push(`${dirName}/SKILL.md: missing metadata block in frontmatter`);
    } else {
      for (const metaField of ["author", "version", "docs", "github"]) {
        if (!fm.metadata[metaField]) {
          errors.push(`${dirName}/SKILL.md: missing metadata.${metaField}`);
        }
      }
      if (fm.metadata.docs) externalUrls.add(fm.metadata.docs);
      if (fm.metadata.github) externalUrls.add(fm.metadata.github);
    }
  }

  // Check README catalog includes every skill directory
  const readmePath = resolve(repoRoot, "README.md");
  if (!existsSync(readmePath)) {
    errors.push("Missing root README.md");
  } else {
    const readme = readFileSync(readmePath, "utf8");
    for (const dirName of skillDirs) {
      if (!readme.includes(`./${dirName}/SKILL.md`) && !readme.includes(`\`${dirName}\``)) {
        errors.push(`README.md: missing catalog entry for skill "${dirName}"`);
      }
    }
  }

  // Validate all markdown and .mdc files
  const symlinks = [];
  const allFiles = walkFiles(repoRoot, [], symlinks).filter((f) => [".md", ".mdc"].includes(extname(f)));
  for (const link of symlinks) {
    errors.push(`${relative(repoRoot, link)}: symbolic links are not allowed (skills must be self-contained)`);
  }
  const bareUrlRe = /https?:\/\/[^\s)>"'`]+/g;

  for (const filePath of allFiles) {
    const rel = relative(repoRoot, filePath);
    const content = readFileSync(filePath, "utf8");

    if (filePath.endsWith(".mdc")) {
      const { data: fm, errors: fmErrors } = parseFrontmatterStrict(content);
      if (!fm) {
        errors.push(`${rel}: missing or malformed YAML frontmatter in .mdc file (${fmErrors.join("; ")})`);
      } else {
        for (const field of ["description", "globs", "alwaysApply"]) {
          if (fm[field] === undefined || fm[field] === "") {
            errors.push(`${rel}: missing frontmatter field "${field}"`);
          }
        }
        if (fm.alwaysApply !== undefined && fm.alwaysApply !== "true" && fm.alwaysApply !== "false") {
          errors.push(`${rel}: frontmatter field "alwaysApply" must be "true" or "false" (got "${fm.alwaysApply}")`);
        }
      }
    }

    for (const { re, reason } of BANNED_PATTERNS) {
      if (re.test(content)) {
        errors.push(`${rel}: banned stale pattern matched (${reason})`);
      }
    }

    const stripped = stripCodeFences(content);
    for (const { label, target, kind } of extractMarkdownLinks(stripped)) {
      if (kind === "inline" && !label.trim()) {
        errors.push(`${rel}: empty link label for (${target})`);
      }
      if (!target.trim()) {
        errors.push(`${rel}: empty link target for [${label}]`);
        continue;
      }
      if (target.startsWith("http://") || target.startsWith("https://")) {
        externalUrls.add(target);
      } else if (!target.startsWith("#") && !target.startsWith("mailto:")) {
        const cleanTarget = target.split("#")[0].split("?")[0];
        if (!cleanTarget) continue;
        const { localTarget, escapes } = resolveRelativeLink(repoRoot, dirname(filePath), cleanTarget);
        if (escapes) {
          errors.push(`${rel}: relative link "${target}" escapes repository root`);
        } else if (!existsSync(localTarget)) {
          errors.push(`${rel}: broken relative link "${target}"`);
        }
      }
    }

    // Collect bare URLs outside code blocks
    for (const urlMatch of stripped.matchAll(bareUrlRe)) {
      externalUrls.add(trimTrailingUrlPunctuation(urlMatch[0]));
    }
  }

  if (checkUrls) {
    const urlsToCheck = [...externalUrls].filter((url) => {
      if (url.includes("/actions/workflows/") && url.endsWith("/badge.svg")) return false;
      const wfMatch = url.match(/^https:\/\/github\.com\/evmts\/skills\/actions\/workflows\/([^/?#]+)$/);
      if (wfMatch) {
        const localWf = resolve(repoRoot, ".github", "workflows", wfMatch[1]);
        if (!existsSync(localWf)) {
          errors.push(`Workflow URL references missing local workflow: .github/workflows/${wfMatch[1]}`);
        }
        return false;
      }
      return true;
    });

    await runWithConcurrency(urlsToCheck, 8, async (url) => {
      const npmMatch = url.match(/^https:\/\/www\.npmjs\.com\/package\/(.+)$/);
      const probeUrl = npmMatch ? `https://registry.npmjs.org/${npmMatch[1]}` : url;
      try {
        const probe = (method) =>
          fetch(probeUrl, {
            method,
            redirect: "follow",
            headers: { "user-agent": "evmts-skills-validator" },
            signal: AbortSignal.timeout(10000),
          });
        const headRes = await probe("HEAD");
        await headRes.body?.cancel();
        let getStatus = null;
        if (probeNeedsGetFallback(headRes.status)) {
          const getRes = await probe("GET");
          await getRes.body?.cancel();
          getStatus = getRes.status;
        }
        if (!urlProbeVerdict(headRes.status, getStatus)) {
          errors.push(`URL returned HTTP ${getStatus ?? headRes.status}: ${url}`);
        }
      } catch (err) {
        errors.push(`URL check failed for ${url}: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

  return { errors, skillDirs, fileCount: allFiles.length, urlCount: externalUrls.size, stats };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkUrls = process.argv.includes("--check-urls");
  const { errors, skillDirs, fileCount, urlCount, stats } = await validateSkills({ checkUrls });
  if (errors.length > 0) {
    console.error("Skill validation failed:");
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  const budgetSummary = stats.map((s) => `${s.skill}:${s.lines}L/${s.bytes}B`).join(", ");
  console.log(
    `OK: validated ${skillDirs.length} skills (${budgetSummary}), ${fileCount} markdown/mdc files, ${urlCount} external URLs` +
      (checkUrls ? " (live HTTP checks passed)" : " (structural checks passed)")
  );
}
