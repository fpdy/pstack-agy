#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, posix, relative, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_SRC = join(ROOT, "upstream", "pstack");
const DEFAULT_OUT = join(ROOT, "dist", "pstack");
const ADAPTER_SRC = join(ROOT, "adapter", "antigravity.md");
const ADAPTER_DEST = "docs/harness/antigravity.md";
const GUIDE = "docs/guide";
const GITHUB = "https://github.com/cursor/plugins";
const LINK_RE = /\]\(([^)\s]+)\)/g;
const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const BUILTIN_SKILL_NAMES = new Set([
  "agy-customizations",
  "antigravity-guide",
  "automation",
  "conversations",
  "generative_ui",
  "mcp-app-development",
  "migrate-agent-settings",
  "migrate-workflows",
  "permissioned-github",
  "plugin",
  "run-workflow",
  "swarm",
  "swarm_monitor",
  "swarm_narrator",
  "swarm_pane",
  "ui-plugin-navigation",
]);

const ALLOWED_MANIFEST_KEYS = new Set([
  "$schema",
  "name",
  "displayName",
  "version",
  "description",
  "disabled",
  "logo",
  "suggestedPrompts",
  "skills",
  "author",
  "homepage",
  "repository",
  "license",
  "keywords",
  "extensions",
]);

const TERMS = [
  { key: "`Task`", re: /`Task`|\bTask (tool|subagent|call)/ },
  { key: "`AskQuestion`", re: /AskQuestion/ },
  { key: "todolist", re: /\btodo ?list\b/i },
  { key: "generalPurpose", re: /generalPurpose/ },
  { key: "poteto-agent", re: /poteto-agent/ },
  { key: "comment-sicko", re: /comment-sicko/ },
  { key: "`readonly: true`", re: /readonly: (true|false)|readonly\/Ask/ },
  { key: '`environment: "cloud"`', re: /environment: "(cloud|local)"/ },
  { key: "cloud_base_branch", re: /cloud_base_branch/ },
  { key: "`run_in_background: true`", re: /run_in_background/ },
  { key: "`resume`", re: /`resume`/ },
  { key: "`file_attachments`", re: /file_attachments/ },
  { key: "claude-", re: /\bclaude-[a-z]+-\d/ },
  { key: "grok-", re: /\bgrok-\d/ },
  { key: "gpt-", re: /\bgpt-\d/ },
  { key: "inherit-parent", re: /inherit-parent/ },
  { key: "pstack-models.mdc", re: /pstack-models\.mdc/ },
  { key: ".cursor/skills/", re: /\.cursor\/skills/ },
  { key: "~/.cursor/plugins/", re: /\.cursor\/plugins|\.cursor-plugin/ },
  { key: ".cursor/rules/", re: /\.cursor\/rules|always-applied rule/ },
  { key: "agent-transcripts", re: /agent-transcripts|\.cursor\/projects/ },
  { key: "Cursor-only features", re: /Bugbot|Cursor [Aa]utomation|cursor\.(sh|com)\/automations|[Cc]loud [Aa]gent|built-in PR tool/ },
];
const ROUTE_KEY = "Run another pstack skill";

function parseArgs(argv) {
  let src = DEFAULT_SRC;
  let out = DEFAULT_OUT;
  let check = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--src") src = resolvePath(argv[++i]);
    else if (arg === "--out") out = resolvePath(argv[++i]);
    else if (arg === "--check") check = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return { src, out, check };
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (name === ".DS_Store" || name === "node_modules") return [];
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

function readEntry(path) {
  return { bytes: readFileSync(path), executable: (statSync(path).mode & 0o111) !== 0 };
}

function splitFrontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) return { frontmatter: null, body: text };
  return { frontmatter: match[1], body: match[2] };
}

function stripFrontmatterKeys(frontmatter, keysToStrip) {
  const lines = frontmatter.split(/\r?\n/);
  const result = [];
  let skipping = false;
  for (const line of lines) {
    if (/^[A-Za-z0-9_-]+:/.test(line)) {
      const key = line.slice(0, line.indexOf(":"));
      if (keysToStrip.has(key)) {
        skipping = true;
        continue;
      }
      skipping = false;
      result.push(line);
    } else if (!skipping) {
      result.push(line);
    }
  }
  return result.join("\n");
}

function upsertFrontmatterKey(frontmatter, key, value) {
  const lines = frontmatter.split(/\r?\n/);
  const idx = lines.findIndex((l) => l.startsWith(`${key}:`));
  const formatted = `${key}: ${value}`;
  if (idx >= 0) {
    lines[idx] = formatted;
  } else {
    lines.push(formatted);
  }
  return lines.join("\n");
}

function extractFrontmatterField(frontmatter, key) {
  const lines = frontmatter.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.startsWith(`${key}:`)) continue;
    const raw = line.slice(key.length + 1).trim();
    if (raw === ">-" || raw === ">" || raw === "|-" || raw === "|") {
      const block = [];
      for (let j = i + 1; j < lines.length; j++) {
        if (/^[A-Za-z0-9_-]+:/.test(lines[j])) break;
        block.push(lines[j].replace(/^\s+/, ""));
      }
      return block.join(" ").trim();
    }
    return raw.replace(/^(["'])(.*)\1$/, "$2");
  }
  return undefined;
}

function rewriteSwarmReferences(text) {
  return text
    .replace(/(?<![A-Za-z0-9_-])(\.\.\/|skills\/)swarm(\/|(?=["'`)\s]|$))/g, "$1poteto-swarm$2")
    .replace(/`\/swarm`/g, "`/poteto-swarm`")
    .replace(/(^|[\s([`"'])\/swarm(?=$|[\s.,;:!?)\]`"'])/gm, "$1/poteto-swarm")
    .replace(/\b(the \*\*)swarm(\*\* skill)\b/gi, "$1poteto-swarm$2")
    .replace(/\*\*swarm\*\*/g, "**poteto-swarm**")
    .replace(/`swarm`(?!\s*workers)/g, "`poteto-swarm`");
}

function transformSkillFile(text, isSwarmSkill) {
  const { frontmatter, body } = splitFrontmatter(text);
  if (frontmatter === null) return rewriteSwarmReferences(text);
  let fm = stripFrontmatterKeys(frontmatter, new Set(["icon", "color"]));
  fm = rewriteSwarmReferences(fm);
  if (isSwarmSkill) {
    fm = upsertFrontmatterKey(fm, "name", "poteto-swarm");
  }
  return `---\n${fm}\n---\n${rewriteSwarmReferences(body)}`;
}

function transformPotetoAgent(text) {
  const { frontmatter, body } = splitFrontmatter(text);
  let fm = stripFrontmatterKeys(frontmatter, new Set(["is_background"]));
  fm = upsertFrontmatterKey(fm, "model", "inherit");
  fm = upsertFrontmatterKey(fm, "subagent", "true");
  fm = upsertFrontmatterKey(fm, "mainAgent", "false");

  const updatedBody = rewriteSwarmReferences(body).replace(
    /With no path, before any other work, search `~\/\.cursor\/plugins\/` for a file whose path ends in `skills\/poteto-mode\/SKILL\.md`\. If more than one file matches, use the copy whose `\.cursor-plugin\/plugin\.json` has the highest `version`\./,
    "With no path, before any other work, check `~/.gemini/config/plugins/pstack/skills/poteto-mode/SKILL.md` (or `.agents/plugins/pstack/skills/poteto-mode/SKILL.md` in the workspace)."
  );
  return `---\n${fm}\n---\n${updatedBody}`;
}

function transformCommentSicko(text) {
  const { frontmatter, body } = splitFrontmatter(text);
  let fm = upsertFrontmatterKey(frontmatter, "subagent", "true");
  fm = upsertFrontmatterKey(fm, "mainAgent", "false");
  return `---\n${fm}\n---\n${rewriteSwarmReferences(body)}`;
}

function buildManifest(srcManifestPath) {
  const raw = JSON.parse(readFileSync(srcManifestPath, "utf8"));
  const manifest = {
    $schema: "https://antigravity.google/schemas/v1/plugin.json",
    name: raw.name ?? "pstack",
    displayName: "pstack",
    version: raw.version,
    description: raw.description,
    author: raw.author,
    homepage: raw.homepage,
    repository: typeof raw.repository === "string" ? raw.repository : raw.repository?.url,
    license: raw.license,
    keywords: raw.keywords,
    suggestedPrompts: [
      "Use /poteto-mode to implement a feature with verified end-to-end proof",
      "Use /why to investigate the design history behind a module",
      "Use /poteto-help to choose the right pstack skill or playbook",
    ],
  };
  for (const key of Object.keys(manifest)) {
    if (manifest[key] === undefined) delete manifest[key];
  }
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function resolveUpstreamTarget(srcDir, fromRelPath, href) {
  const target = href.replace(/[#?].*/, "");
  if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) return undefined;
  const upstreamFrom = fromRelPath.replace(/^skills\/poteto-swarm\//, "skills/swarm/");
  const joined = posix.join(posix.dirname(upstreamFrom), target).replace(/\/$/, "");
  return existsSync(join(srcDir, joined)) ? joined : undefined;
}

function resolveDistTarget(files, fromRelPath, href) {
  const target = href.replace(/[#?].*/, "");
  if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) return undefined;
  const joined = posix.join(posix.dirname(fromRelPath), target).replace(/\/$/, "");
  return hasPath(files, joined) ? joined : undefined;
}

function hasPath(files, path) {
  return files.has(path) || [...files.keys()].some((key) => key.startsWith(`${path}/`));
}

function classifySkill(skillDirRel, files, allSkillNames) {
  const others = allSkillNames.filter((name) => name !== skillDirRel).join("|");
  const routeRe = new RegExp(`the \\*\\*(?<bold>${others})\\*\\* skill|\`/(?<command>${others})\``, "g");
  const linksToSkill = (line, name) => line.includes(`(../${name}/`);
  const namesBareSkill = (line) =>
    [...line.matchAll(routeRe)].some(({ groups }) => !linksToSkill(line, groups.bold ?? groups.command));

  const usesCursorNames = new Set();
  for (const [path, entry] of files) {
    if (!path.startsWith(`skills/${skillDirRel}/`) || !path.endsWith(".md")) continue;
    const text = entry.bytes.toString("utf8");
    for (const term of TERMS) {
      if (term.re.test(text)) usesCursorNames.add(term.key);
    }
    if (text.split("\n").some(namesBareSkill)) usesCursorNames.add(ROUTE_KEY);
  }
  const skillMd = files.get(`skills/${skillDirRel}/SKILL.md`).bytes.toString("utf8");
  const wrap = usesCursorNames.size > 0 && /^# /m.test(skillMd);
  return { usesCursorNames, wrap };
}

function render(srcDir) {
  if (!existsSync(join(srcDir, "skills"))) {
    throw new Error(`Upstream pstack skills directory not found: ${join(srcDir, "skills")}`);
  }
  if (!existsSync(ADAPTER_SRC)) {
    throw new Error(`Adapter file not found: ${ADAPTER_SRC}`);
  }

  const files = new Map();
  const skillDirs = readdirSync(join(srcDir, "skills")).filter((name) =>
    existsSync(join(srcDir, "skills", name, "SKILL.md"))
  );

  for (const origSkill of skillDirs) {
    const outSkill = origSkill === "swarm" ? "poteto-swarm" : origSkill;
    const srcSkillDir = join(srcDir, "skills", origSkill);
    for (const absPath of walk(srcSkillDir)) {
      const innerRel = relative(srcSkillDir, absPath).split("\\").join("/");
      const outRel = `skills/${outSkill}/${innerRel}`;
      const entry = readEntry(absPath);
      if (innerRel === "SKILL.md") {
        const transformed = transformSkillFile(entry.bytes.toString("utf8"), origSkill === "swarm");
        files.set(outRel, { bytes: Buffer.from(transformed, "utf8"), executable: entry.executable });
      } else if (outRel.endsWith(".md")) {
        const transformed = rewriteSwarmReferences(entry.bytes.toString("utf8"));
        files.set(outRel, { bytes: Buffer.from(transformed, "utf8"), executable: entry.executable });
      } else {
        files.set(outRel, entry);
      }
    }
  }

  for (const absPath of walk(join(srcDir, "agents"))) {
    const name = relative(join(srcDir, "agents"), absPath).split("\\").join("/");
    const outRel = `agents/${name}`;
    const entry = readEntry(absPath);
    const rawText = entry.bytes.toString("utf8");
    const transformed =
      name === "poteto-agent.md"
        ? transformPotetoAgent(rawText)
        : name === "comment-sicko.md"
          ? transformCommentSicko(rawText)
          : rewriteSwarmReferences(rawText);
    files.set(outRel, { bytes: Buffer.from(transformed, "utf8"), executable: entry.executable });
  }

  for (const absPath of walk(join(srcDir, GUIDE))) {
    const rel = relative(srcDir, absPath).split("\\").join("/");
    const entry = readEntry(absPath);
    if (rel.endsWith(".md")) {
      files.set(rel, { bytes: Buffer.from(rewriteSwarmReferences(entry.bytes.toString("utf8")), "utf8"), executable: entry.executable });
    } else {
      files.set(rel, entry);
    }
  }

  files.set(ADAPTER_DEST, readEntry(ADAPTER_SRC));
  files.set("README.md", {
    bytes: Buffer.from(rewriteSwarmReferences(readFileSync(join(srcDir, "README.md"), "utf8")), "utf8"),
    executable: false,
  });
  files.set("LICENSE", readEntry(join(srcDir, "LICENSE")));
  files.set("plugin.json", {
    bytes: Buffer.from(buildManifest(join(srcDir, "plugin.json")), "utf8"),
    executable: false,
  });

  const outSkillNames = skillDirs.map((s) => (s === "swarm" ? "poteto-swarm" : s));
  const classes = new Map(outSkillNames.map((skill) => [skill, classifySkill(skill, files, outSkillNames)]));
  const adapterLine =
    `In Antigravity, read [the Antigravity adapter](../../${ADAPTER_DEST}) once per session before you follow this skill. ` +
    "It maps the Cursor names in pstack skills to Antigravity.";

  for (const [skill, { wrap }] of classes) {
    if (!wrap) continue;
    const path = `skills/${skill}/SKILL.md`;
    const entry = files.get(path);
    const text = entry.bytes.toString("utf8");
    entry.bytes = Buffer.from(text.replace(/^(# .*)\n+/m, `$1\n\n${adapterLine}\n\n`), "utf8");
  }

  for (const [path, entry] of files) {
    if (!path.endsWith(".md")) continue;
    const text = entry.bytes.toString("utf8").replace(LINK_RE, (link, href) => {
      if (resolveDistTarget(files, path, href)) return link;
      const upstreamTarget = resolveUpstreamTarget(srcDir, path, href);
      if (!upstreamTarget || upstreamTarget.split("/")[0] === "..") return link;
      const kind = statSync(join(srcDir, upstreamTarget)).isDirectory() ? "tree" : "blob";
      const suffix = href.slice(href.search(/[#?]|$/));
      return `](${GITHUB}/${kind}/main/pstack/${upstreamTarget}${suffix})`;
    });
    entry.bytes = Buffer.from(text, "utf8");
  }

  return { files, outSkillNames, classes };
}

function validate(files, outSkillNames, classes) {
  const errors = [];
  const warnings = [];
  const users = new Map();

  for (const [skill, { usesCursorNames, wrap }] of classes) {
    if (usesCursorNames.size > 0 && !wrap) {
      errors.push(`skills/${skill}/SKILL.md uses Cursor names but has no H1`);
    }
    for (const key of usesCursorNames) {
      users.set(key, [...(users.get(key) ?? []), skill]);
    }

    const skillText = files.get(`skills/${skill}/SKILL.md`).bytes.toString("utf8");
    const { frontmatter, body } = splitFrontmatter(skillText);
    const name = frontmatter ? extractFrontmatterField(frontmatter, "name") : undefined;
    const desc = frontmatter ? extractFrontmatterField(frontmatter, "description") : undefined;

    if (name !== skill) {
      errors.push(`skills/${skill}/SKILL.md has name ${JSON.stringify(name ?? "")}, not its folder name ${skill}`);
    }
    if (!SKILL_NAME_RE.test(skill) || skill.length > 64) {
      errors.push(`skills/${skill} is not lowercase kebab-case <= 64 chars`);
    }
    if (BUILTIN_SKILL_NAMES.has(skill)) {
      errors.push(`skills/${skill} collides with Antigravity built-in skill ${skill}`);
    }
    if (desc && desc.length > 1024) {
      warnings.push(`skills/${skill}/SKILL.md description is ${desc.length} chars (> 1024 recommended)`);
    }
    if (Buffer.byteLength(body, "utf8") > 24000) {
      warnings.push(`skills/${skill}/SKILL.md body exceeds 24,000 bytes`);
    }
  }

  const adapterText = files.get(ADAPTER_DEST).bytes.toString("utf8");
  for (const [key, using] of users) {
    if (!adapterText.includes(key)) {
      errors.push(`Antigravity adapter has no row for ${key}, used by ${using.join(", ")}`);
    }
  }

  const manifest = JSON.parse(files.get("plugin.json").bytes.toString("utf8"));
  for (const key of Object.keys(manifest)) {
    if (!ALLOWED_MANIFEST_KEYS.has(key)) {
      errors.push(`plugin.json contains unsupported field: ${key}`);
    }
  }

  for (const [path, entry] of files) {
    if (!path.endsWith(".md")) continue;
    for (const [, href] of entry.bytes.toString("utf8").matchAll(LINK_RE)) {
      const target = href.replace(/[#?].*/, "");
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const joined = posix.join(posix.dirname(path), target).replace(/\/$/, "");
      if (!hasPath(files, joined)) {
        errors.push(`${path} links to ${href}, which does not exist in dist/pstack`);
      }
    }
  }

  return { errors, warnings };
}

function runAgyValidate(outDir) {
  try {
    execFileSync("agy", ["plugin", "validate", "--strict", outDir], { stdio: "pipe" });
  } catch (err) {
    if (err?.code === "ENOENT" || err?.code === "EPERM") return;
    const output = `${err.stdout?.toString() ?? ""}${err.stderr?.toString() ?? ""}`.trim();
    throw new Error(`agy plugin validate --strict failed:\n${output}`);
  }
}

export { render, rewriteSwarmReferences, validate };

function main() {
  const { src, out, check } = parseArgs(process.argv.slice(2));
  const { files, outSkillNames, classes } = render(src);
  const { errors, warnings } = validate(files, outSkillNames, classes);

  for (const w of warnings) console.warn(`WARN ${w}`);
  for (const e of errors) console.error(`FAIL ${e}`);
  if (errors.length > 0) process.exit(1);

  if (check) {
    const onDisk = new Map(existsSync(out) ? walk(out).map((p) => [relative(out, p).split("\\").join("/"), readEntry(p)]) : []);
    const drifted = [...new Set([...files.keys(), ...onDisk.keys()])].sort().filter((path) => {
      const want = files.get(path);
      const have = onDisk.get(path);
      return !want || !have || !want.bytes.equals(have.bytes) || want.executable !== have.executable;
    });
    for (const p of drifted.slice(0, 20)) console.error(`DRIFT ${p}`);
    if (drifted.length > 0) {
      console.error("dist/pstack is out of date. Run `node scripts/build.mjs`.");
      process.exit(1);
    }
    runAgyValidate(out);
    console.log(`OK: ${outSkillNames.length} skills verified and up to date.`);
  } else {
    rmSync(out, { recursive: true, force: true });
    for (const [relPath, { bytes, executable }] of files) {
      const dest = join(out, relPath);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes);
      chmodSync(dest, executable ? 0o755 : 0o644);
    }
    runAgyValidate(out);
    const wrapped = [...classes.values()].filter(({ wrap }) => wrap).length;
    console.log(`Built ${outSkillNames.length} skills (${wrapped} with adapter line) -> ${relative(ROOT, out)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
