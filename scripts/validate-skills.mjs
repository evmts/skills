#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, relative, resolve } from "node:path";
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
]);

/** Default SKILL.md size budget to keep top-level prompts concise and push deep APIs into references/. */
export const DEFAULT_SKILL_BUDGET = Object.freeze({
  maxLines: 500,
  maxBytes: 24 * 1024,
});

const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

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
      const subMatch = line.trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (!subMatch) {
        errors.push(`line ${lineNo}: malformed nested key/value entry`);
        continue;
      }
      const [, k, rawV] = subMatch;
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

    const kv = line.match(/^([A-Za-z0-9_-]+):(?:\s+(.*)|\s*)$/);
    if (!kv) {
      errors.push(`line ${lineNo}: malformed frontmatter entry`);
      continue;
    }
    const [, key, rawVal = ""] = kv;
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

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_WALK_DIRS.has(entry)) continue;
    const full = resolve(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      walkFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

/** Strips fenced markdown code blocks so example snippets do not trigger false link/URL positives. */
export function stripCodeFences(content) {
  return content.replace(/^```[^\n]*\r?\n[\s\S]*?^```[ \t]*(?:\r?\n|$)/gm, (block) =>
    block.replace(/[^\n]/g, "")
  );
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
      const full = resolve(repoRoot, name);
      return statSync(full).isDirectory();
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
    const lineCount = content.length === 0 ? 0 : content.split(/\r?\n/).length;
    const byteCount = Buffer.byteLength(content, "utf8");
    stats.push({ skill: dirName, lines: lineCount, bytes: byteCount });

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

    const { data: fm, errors: fmErrors } = parseFrontmatterStrict(content);
    if (!fm) {
      errors.push(`${dirName}/SKILL.md: missing or malformed YAML frontmatter (${fmErrors.join("; ")})`);
      continue;
    }

    if (typeof fm.name !== "string" || !fm.name.trim()) {
      errors.push(`${dirName}/SKILL.md: missing required frontmatter field "name"`);
    } else {
      if (!SLUG_RE.test(fm.name)) {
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
  const allFiles = walkFiles(repoRoot).filter((f) => [".md", ".mdc"].includes(extname(f)));
  const mdLinkRe = /\[([^\]]*)\]\(([^)\s]*)\)/g;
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
    mdLinkRe.lastIndex = 0;
    let match;
    while ((match = mdLinkRe.exec(stripped)) !== null) {
      const [, label, target] = match;
      if (!label.trim()) {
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
        const localTarget = resolve(dirname(filePath), cleanTarget);
        const relFromRoot = relative(repoRoot, localTarget);
        if (relFromRoot.startsWith("..") || relFromRoot === "..") {
          errors.push(`${rel}: relative link "${target}" escapes repository root`);
        } else if (!existsSync(localTarget)) {
          errors.push(`${rel}: broken relative link "${target}"`);
        }
      }
    }

    // Collect bare URLs outside code blocks
    for (const urlMatch of stripped.matchAll(bareUrlRe)) {
      const cleaned = urlMatch[0].replace(/[.,;:]+$/, "");
      externalUrls.add(cleaned);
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
        const res = await fetch(probeUrl, {
          method: "HEAD",
          redirect: "follow",
          headers: { "user-agent": "evmts-skills-validator" },
          signal: AbortSignal.timeout(10000),
        });
        if (res.status === 405 || res.status === 403) {
          const getRes = await fetch(probeUrl, {
            method: "GET",
            redirect: "follow",
            headers: { "user-agent": "evmts-skills-validator" },
            signal: AbortSignal.timeout(10000),
          });
          await getRes.body?.cancel();
          if (!getRes.ok) {
            errors.push(`URL returned HTTP ${getRes.status}: ${url}`);
          }
        } else {
          await res.body?.cancel();
          if (!res.ok) {
            errors.push(`URL returned HTTP ${res.status}: ${url}`);
          }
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
