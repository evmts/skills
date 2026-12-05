#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IGNORED_DIRS = new Set([".git", ".jj", ".github", ".smithers", "node_modules", "scripts"]);

export function parseFrontmatter(content) {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!match) return null;
  const raw = match[1];
  const lines = raw.split(/\r?\n/);
  const result = {};
  let currentKey = null;
  let currentNested = null;
  let multilineKey = null;
  let multilineLines = [];

  const flushMultiline = () => {
    if (multilineKey) {
      result[multilineKey] = multilineLines.join(" ").trim();
      multilineKey = null;
      multilineLines = [];
    }
  };

  for (const line of lines) {
    if (multilineKey) {
      if (/^\s+/.test(line) || line.trim() === "") {
        multilineLines.push(line.trim());
        continue;
      }
      flushMultiline();
    }

    if (!line.trim() || line.trim().startsWith("#")) continue;

    if (/^\s{2,}/.test(line) && currentNested) {
      const subMatch = line.trim().match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
      if (subMatch) {
        const [, k, v] = subMatch;
        currentNested[k] = v.replace(/^["']|["']$/g, "").trim();
      }
      continue;
    }

    currentNested = null;
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!kv) continue;
    const [, key, rawVal] = kv;
    const val = rawVal.trim();
    currentKey = key;

    if (val === ">" || val === "|") {
      multilineKey = key;
      multilineLines = [];
    } else if (val === "") {
      result[key] = {};
      currentNested = result[key];
    } else {
      result[key] = val.replace(/^["']|["']$/g, "").trim();
    }
  }
  flushMultiline();
  void currentKey;
  return result;
}

function walkFiles(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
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

const BANNED_PATTERNS = [
  { re: /github\.com\/evmts\/voltaire-skills/i, reason: "broken repo URL (use github.com/evmts/skills)" },
  { re: /githubusercontent\.com\/evmts\/voltaire-skills/i, reason: "broken raw URL (use evmts/skills)" },
  { re: /github\.com\/evmts\/voltaire-effect/i, reason: "nonexistent repo URL (use github.com/evmts/voltaire)" },
  { re: /voltaire-effect\.tevm\.sh/i, reason: "dead 404 docs URL (voltaire-effect.tevm.sh)" },
  { re: /@tevm\/voltaire\/(Uint256|Uint8|Bytes32|TypedData|Wei|Gwei|Ether|HdWallet|Sha256|Kzg|Bn254|Block)\b/, reason: "nonexistent @tevm/voltaire subpath export" },
  { re: /\bAddress\.toChecksum\(/, reason: "drifted API (use Address.toChecksummed)" },
  { re: /\bKeccak256\.hashText\(/, reason: "drifted API (use Keccak256.hashString)" },
  { re: /\bProvider\.http\(/, reason: "drifted voltaire-effect v1 API (use HttpProvider)" },
  { re: /\bContract\.fromAbi\(/, reason: "drifted voltaire-effect v1 API (use Contract(address, abi) or makeContractRegistry)" },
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

export async function validateSkills({ repoRoot = root, checkUrls = false } = {}) {
  const errors = [];
  const externalUrls = new Set();

  // Discover skill directories (top-level dirs containing SKILL.md)
  const skillDirs = readdirSync(repoRoot)
    .filter((name) => {
      if (IGNORED_DIRS.has(name) || name.startsWith(".")) return false;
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
    const fm = parseFrontmatter(content);
    if (!fm) {
      errors.push(`${dirName}/SKILL.md: missing or malformed YAML frontmatter`);
      continue;
    }

    if (fm.name !== dirName) {
      errors.push(`${dirName}/SKILL.md: frontmatter name "${fm.name}" must match directory name "${dirName}"`);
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
  const mdLinkRe = /\[([^\]]+)\]\(([^)\s]+)\)/g;
  const bareUrlRe = /https?:\/\/[^\s)>"'`]+/g;

  for (const filePath of allFiles) {
    const rel = relative(repoRoot, filePath);
    const content = readFileSync(filePath, "utf8");

    if (filePath.endsWith(".mdc")) {
      const fm = parseFrontmatter(content);
      if (!fm) {
        errors.push(`${rel}: missing YAML frontmatter in .mdc file`);
      } else {
        for (const field of ["description", "globs", "alwaysApply"]) {
          if (fm[field] === undefined || fm[field] === "") {
            errors.push(`${rel}: missing frontmatter field "${field}"`);
          }
        }
      }
    }

    for (const { re, reason } of BANNED_PATTERNS) {
      if (re.test(content)) {
        errors.push(`${rel}: banned stale pattern matched (${reason})`);
      }
    }

    let match;
    while ((match = mdLinkRe.exec(content)) !== null) {
      const [, label, target] = match;
      if (!label.trim()) {
        errors.push(`${rel}: empty link label for (${target})`);
      }
      if (target.startsWith("http://") || target.startsWith("https://")) {
        externalUrls.add(target);
      } else if (!target.startsWith("#") && !target.startsWith("mailto:")) {
        const localTarget = resolve(dirname(filePath), target.split("#")[0]);
        if (!existsSync(localTarget)) {
          errors.push(`${rel}: broken relative link "${target}"`);
        }
      }
    }

    // Collect bare URLs outside code blocks that are docs links (ignore example RPCs)
    const stripped = content.replace(/```[\s\S]*?```/g, "");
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

  return { errors, skillDirs, fileCount: allFiles.length, urlCount: externalUrls.size };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const checkUrls = process.argv.includes("--check-urls");
  const { errors, skillDirs, fileCount, urlCount } = await validateSkills({ checkUrls });
  if (errors.length > 0) {
    console.error("Skill validation failed:");
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }
  console.log(
    `OK: validated ${skillDirs.length} skills (${skillDirs.join(", ")}), ${fileCount} markdown/mdc files, ${urlCount} external URLs` +
      (checkUrls ? " (live HTTP checks passed)" : " (structural checks passed)")
  );
}
