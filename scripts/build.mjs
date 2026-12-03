#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, posix, relative, resolve as resolvePath, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_SRC = join(ROOT, "upstream", "pstack");
const DEFAULT_OUT = join(ROOT, "dist", "pstack");
const ADAPTER_SRC = join(ROOT, "adapter", "antigravity.md");
const ADAPTER_DEST = "docs/harness/antigravity.md";
const UPSTREAM_PIN = join(ROOT, "upstream.json");
// Upstream paths this repo tracks: the plugin source and the script build.mjs is adapted from.
const UPSTREAM_PATHS = ["pstack", "scripts/generate-pstack-harness-trees.mjs"];
const GUIDE = "docs/guide";
const GITHUB = "https://github.com/cursor/plugins";
const LINK_RE = /\]\(([^)\s]+)(\s+(?:"[^"]*"|'[^']*'))?\)/g;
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

const ALLOWED_AGENT_TOOLS = new Set([
  "read_file",
  "edit_file",
  "write_file",
  "run_command",
  "manage_task",
  "search_web",
  "send_message",
]);

const ALLOWED_AGENT_MODELS = new Set(["inherit", "pro", "flash", "flash_lite"]);

const CURSOR_ONLY_ROW_TOKENS = [
  "Cursor Automations",
  "Bugbot",
  "Cloud Agents",
  "built-in PR tool",
];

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
  { key: "`/loop`", re: /`\/loop\b|(?<![A-Za-z0-9_/-])\/loop(?=$|[\s.,;:!?`])/ },
  { key: "`create-skill`", re: /\bcreate-skill\b/ },
  { key: "`Plan Mode`", re: /\b(?:plan mode|custom modes?)\b/i },
  { key: "`Project worker`", re: /\bProject workers?\b/ },
  { key: "Cursor-only features", re: /Bugbot|Cursor [Aa]utomation|cursor\.(sh|com)\/automations|[Cc]loud [Aa]gent|built-in PR tool/ },
];
const ROUTE_KEY = "Run another pstack skill";

function parseArgs(argv) {
  let src = DEFAULT_SRC;
  let out = DEFAULT_OUT;
  let check = false;
  let requireAgy = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--src") {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("-")) {
        throw new Error("--src requires a directory argument");
      }
      src = resolvePath(argv[++i]);
    } else if (arg === "--out") {
      if (i + 1 >= argv.length || argv[i + 1].startsWith("-")) {
        throw new Error("--out requires a directory argument");
      }
      out = resolvePath(argv[++i]);
    } else if (arg === "--check") {
      check = true;
    } else if (arg === "--require-agy") {
      requireAgy = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { src, out, check, requireAgy };
}

function resolveRealPath(targetPath) {
  const abs = resolvePath(targetPath);
  try {
    return realpathSync(abs);
  } catch {
    const parent = dirname(abs);
    if (parent === abs) return abs;
    return join(resolveRealPath(parent), basename(abs));
  }
}

function assertSafeOutDir(outDir, srcDir) {
  const resolvedOut = resolveRealPath(outDir);
  const resolvedRoot = resolveRealPath(ROOT);
  const resolvedSrc = resolveRealPath(srcDir);
  const home = process.env.HOME ? resolveRealPath(process.env.HOME) : null;

  if (dirname(resolvedOut) === resolvedOut) {
    throw new Error(`Refusing unsafe --out path (filesystem root): ${resolvedOut}`);
  }
  if (home && resolvedOut === home) {
    throw new Error(`Refusing unsafe --out path (HOME directory): ${resolvedOut}`);
  }
  if (resolvedOut === resolvedRoot || resolvedOut === resolvedSrc) {
    throw new Error(`Refusing unsafe --out path (matches repo root or src): ${resolvedOut}`);
  }
  const isAncestor = (parent, child) => child === parent || child.startsWith(`${parent}${sep}`);
  if (isAncestor(resolvedOut, resolvedRoot) || isAncestor(resolvedOut, resolvedSrc)) {
    throw new Error(`Refusing unsafe --out path (ancestor of repo root or src): ${resolvedOut}`);
  }
  if (isAncestor(resolvedSrc, resolvedOut)) {
    throw new Error(`Refusing unsafe --out path (inside src directory): ${resolvedOut}`);
  }
  for (const protectedDir of ["scripts", "adapter", ".git", "upstream"]) {
    const protectedPath = resolveRealPath(join(resolvedRoot, protectedDir));
    if (isAncestor(protectedPath, resolvedOut)) {
      throw new Error(`Refusing unsafe --out path (inside protected repo dir ${protectedDir}): ${resolvedOut}`);
    }
  }

  let lstat = null;
  try {
    lstat = lstatSync(resolvePath(outDir));
  } catch {
    lstat = null;
  }
  if (lstat) {
    if (lstat.isSymbolicLink()) {
      throw new Error(`Refusing unsafe --out path (existing symlink): ${outDir}`);
    }
    if (!lstat.isDirectory()) {
      throw new Error(`Refusing unsafe --out path (existing non-directory): ${outDir}`);
    }
    const entries = readdirSync(resolvedOut);
    if (entries.length > 0) {
      const manifestPath = join(resolvedOut, "plugin.json");
      let manifest = null;
      if (existsSync(manifestPath)) {
        try {
          manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
        } catch {
          manifest = null;
        }
      }
      if (
        manifest?.name !== "pstack" ||
        manifest?.$schema !== "https://antigravity.google/schemas/v1/plugin.json"
      ) {
        throw new Error(`Refusing unsafe --out path (non-empty directory without Antigravity pstack plugin.json): ${outDir}`);
      }
    }
  }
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
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*)|$)/);
  if (!match) return { frontmatter: null, body: text };
  return { frontmatter: match[1], body: match[2] ?? "" };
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
    let end = idx + 1;
    while (end < lines.length && !/^[A-Za-z0-9_-]+:/.test(lines[end])) {
      end++;
    }
    lines.splice(idx, end - idx, formatted);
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
    if (/^[>|][+-]?$/.test(raw)) {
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

function parseAgentTools(frontmatter) {
  if (!frontmatter) return null;
  const lines = frontmatter.split(/\r?\n/);
  const idx = lines.findIndex((l) => /^tools:/.test(l));
  if (idx < 0) return null;
  const inline = lines[idx].slice("tools:".length).trim();
  if (inline.startsWith("[") && inline.endsWith("]")) {
    return inline
      .slice(1, -1)
      .split(",")
      .map((s) => s.trim().replace(/^(["'])(.*)\1$/, "$2"))
      .filter(Boolean);
  }
  const items = [];
  for (let i = idx + 1; i < lines.length; i++) {
    const line = lines[i];
    if (/^[A-Za-z0-9_-]+:/.test(line)) break;
    const m = line.match(/^\s*-\s+(.+?)\s*$/);
    if (m) items.push(m[1].replace(/^(["'])(.*)\1$/, "$2"));
  }
  return items;
}

function rewriteSwarmReferences(text) {
  return text
    .replace(/(?<!https?:\/\/[^\s)]*)(?<![A-Za-z0-9_-])(\.\.\/|skills\/)swarm(\/|(?=\.(?!\w)|["'`)\s,;:!?]|$))/g, "$1poteto-swarm$2")
    .replace(/`\/swarm`/g, "`/poteto-swarm`")
    .replace(/(^|[\s([`"'])\/swarm(?=$|[\s.,;:!?)\]`"'])/gm, "$1/poteto-swarm")
    .replace(/\b(the \*\*)swarm(\*\* skill)\b/gi, "$1poteto-swarm$2")
    .replace(/\*\*swarm\*\*/g, "**poteto-swarm**")
    .replace(/`swarm`(?!\s*workers)/g, "`poteto-swarm`");
}

function matchFenceOpen(line) {
  const m = line.match(/^\s*(`{3,}|~{3,})/);
  return m ? { char: m[1][0], len: m[1].length } : null;
}

function matchFenceClose(line, fence) {
  const re = new RegExp(`^\\s*${fence.char}{${fence.len},}\\s*$`);
  return re.test(line);
}

function injectAdapterAfterH1(body, adapterLine) {
  const lines = body.split(/\r?\n/);
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (matchFenceClose(line, fence)) fence = null;
      continue;
    }
    const open = matchFenceOpen(line);
    if (open) {
      fence = open;
      continue;
    }
    if (/^# /.test(line)) {
      let next = i + 1;
      while (next < lines.length && lines[next].trim() === "") next++;
      const before = lines.slice(0, i + 1);
      const after = lines.slice(next);
      return [...before, "", adapterLine, "", ...after].join("\n");
    }
  }
  return null;
}

function stripMarkdownFences(text) {
  const lines = text.split(/\r?\n/);
  const out = [];
  let fence = null;
  for (const line of lines) {
    if (fence) {
      if (matchFenceClose(line, fence)) fence = null;
      continue;
    }
    const open = matchFenceOpen(line);
    if (open) {
      fence = open;
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}

function transformSkillFile(text, isSwarmSkill) {
  const { frontmatter, body } = splitFrontmatter(text);
  if (frontmatter === null) return rewriteSwarmReferences(text);
  let fm = stripFrontmatterKeys(frontmatter, new Set(["icon", "color", "paths"]));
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
  fm = upsertFrontmatterKey(fm, "tools", "[read_file, edit_file, write_file, run_command, manage_task, search_web]");

  const pattern =
    /With no path, before any other work, search `~\/\.cursor\/plugins\/` for a file whose path ends in `skills\/poteto-mode\/SKILL\.md`\. If more than one file matches, use the copy whose `\.cursor-plugin\/plugin\.json` has the highest `version`\./;
  if (!pattern.test(body)) {
    throw new Error("poteto-agent.md did not match expected upstream ~/.cursor/plugins/ lookup sentence");
  }
  const updatedBody = rewriteSwarmReferences(body).replace(
    pattern,
    "With no path, before any other work, check `.agents/plugins/pstack/skills/poteto-mode/SKILL.md` in the workspace first, then `~/.gemini/config/plugins/pstack/skills/poteto-mode/SKILL.md`."
  );
  return `---\n${fm}\n---\n${updatedBody}`;
}

function transformCommentSicko(text) {
  const { frontmatter, body } = splitFrontmatter(text);
  let fm = upsertFrontmatterKey(frontmatter, "subagent", "true");
  fm = upsertFrontmatterKey(fm, "mainAgent", "false");
  fm = upsertFrontmatterKey(fm, "tools", "[read_file, edit_file, run_command, manage_task]");
  return `---\n${fm}\n---\n${rewriteSwarmReferences(body)}`;
}

function patchWorktreeAuditScript(text) {
  const oldBlock = `# Transcripts dir: ~/.cursor/projects/<slugified-repo-path>/agent-transcripts.
slug=$(printf '%s' "$main_wt" | sed 's#^/##; s#/#-#g')
transcripts="$HOME/.cursor/projects/$slug/agent-transcripts"`;

  const oldSearch = `\tif [ -d "$transcripts" ]; then
\t\tf=$(rg -l -e "\${wt}/" -e "\${wt}\\"" "$transcripts" 2>/dev/null \\
\t\t\t| xargs stat "\${stat_fmt[@]}" 2>/dev/null | sort -rn | head -1)
\t\tif [ -n "$f" ]; then last_ts=$(echo "$f" | awk '{print $1}')
\t\t\tlast=$(fmt_day "$last_ts" 2>/dev/null); fi
\tfi`;

  if (!text.includes(oldBlock) || !text.includes(oldSearch)) {
    throw new Error("worktree-audit.sh did not match expected upstream transcript lookup block");
  }

  const newBlock = `# Transcript dirs: Antigravity App/CLI brain logs, with Cursor transcripts as fallback.
slug=$(printf '%s' "$main_wt" | sed 's#^/##; s#/#-#g')
transcript_dirs=()
for agy_root in "\${ANTIGRAVITY_APP_DATA_DIR:-}" "$HOME/.gemini/antigravity" "$HOME/.gemini/antigravity-cli"; do
\t[ -n "$agy_root" ] && [ -d "$agy_root/brain" ] || continue
\tcase " \${transcript_dirs[*]:-} " in *" $agy_root/brain "*) continue ;; esac
\ttranscript_dirs+=("$agy_root/brain")
done
[ -d "$HOME/.cursor/projects/$slug/agent-transcripts" ] && transcript_dirs+=("$HOME/.cursor/projects/$slug/agent-transcripts")`;

  const newSearch = `\tif [ \${#transcript_dirs[@]} -gt 0 ]; then
\t\tmatches=$(rg -l --hidden --no-ignore -e "\${wt}/" -e "\${wt}\\"" "\${transcript_dirs[@]}" 2>/dev/null)
\t\trg_rc=$?
\t\tif [ "$rg_rc" -gt 1 ]; then
\t\t\tmatches=$(grep -rlF -e "\${wt}/" -e "\${wt}\\"" "\${transcript_dirs[@]}" 2>/dev/null || true)
\t\tfi
\t\tf=$(printf '%s\\n' "$matches" | sed '/^$/d' | xargs stat "\${stat_fmt[@]}" 2>/dev/null | sort -rn | head -1)
\t\tif [ -n "$f" ]; then last_ts=$(echo "$f" | awk '{print $1}')
\t\t\tlast=$(fmt_day "$last_ts" 2>/dev/null); fi
\tfi`;

  return text.replace(oldBlock, newBlock).replace(oldSearch, newSearch);
}

function patchReadme(text) {
  const rewritten = rewriteSwarmReferences(text);
  const antigravitySection = `
in antigravity:

\`\`\`bash
agy plugin install <path-to-pstack-plugin>
# or symlink for local development:
ln -s <path-to-pstack-plugin> ~/.gemini/config/plugins/pstack
\`\`\`

the [antigravity adapter](./docs/harness/antigravity.md) maps cursor names in pstack skills to antigravity. note that \`swarm\` is renamed to \`/poteto-swarm\` to avoid confusion with antigravity's built-in \`/swarm\` command.
`;
  const marker = "\nclaude code installs a generated copy";
  if (rewritten.includes(marker)) {
    return rewritten.replace(marker, `${antigravitySection}${marker}`);
  }
  const fallback = /^## get started$/m;
  if (fallback.test(rewritten)) {
    return rewritten.replace(fallback, `${antigravitySection}\n## get started`);
  }
  throw new Error("README.md did not match expected install section marker");
}

function buildManifest(srcManifestPath, hasLogo) {
  const raw = JSON.parse(readFileSync(srcManifestPath, "utf8"));
  const manifest = {
    $schema: "https://antigravity.google/schemas/v1/plugin.json",
    name: raw.name ?? "pstack",
    displayName: "pstack",
    version: raw.version,
    description: raw.description,
    logo: hasLogo ? "assets/logo.png" : undefined,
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

function decodeTarget(href) {
  const raw = href.replace(/[#?].*/, "");
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function resolveUpstreamTarget(srcDir, fromRelPath, href) {
  const target = decodeTarget(href);
  if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) return undefined;
  const upstreamFrom = fromRelPath.replace(/^skills\/poteto-swarm\//, "skills/swarm/");
  const joined = posix.join(posix.dirname(upstreamFrom), target).replace(/\/$/, "");
  return existsSync(join(srcDir, joined)) ? joined : undefined;
}

function resolveDistTarget(files, fromRelPath, href) {
  const target = decodeTarget(href);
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
    if (text.split(/\r?\n/).some(namesBareSkill)) usesCursorNames.add(ROUTE_KEY);
  }
  const skillMd = files.get(`skills/${skillDirRel}/SKILL.md`).bytes.toString("utf8");
  const { body } = splitFrontmatter(skillMd);
  const wrap = usesCursorNames.size > 0 && injectAdapterAfterH1(body, "") !== null;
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
      } else if (outRel === "skills/poteto-mode/scripts/worktree-audit.sh") {
        const transformed = patchWorktreeAuditScript(entry.bytes.toString("utf8"));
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
    if (!outRel.endsWith(".md")) {
      files.set(outRel, entry);
      continue;
    }
    const rawText = entry.bytes.toString("utf8");
    const transformed =
      name === "poteto-agent.md"
        ? transformPotetoAgent(rawText)
        : name === "comment-sicko.md"
          ? transformCommentSicko(rawText)
          : rawText;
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

  const logoSrc = join(srcDir, "assets", "logo.png");
  const hasLogo = existsSync(logoSrc);
  if (hasLogo) {
    files.set("assets/logo.png", readEntry(logoSrc));
  }

  files.set(ADAPTER_DEST, readEntry(ADAPTER_SRC));
  files.set("README.md", {
    bytes: Buffer.from(patchReadme(readFileSync(join(srcDir, "README.md"), "utf8")), "utf8"),
    executable: false,
  });
  files.set("LICENSE", readEntry(join(srcDir, "LICENSE")));
  files.set("plugin.json", {
    bytes: Buffer.from(buildManifest(join(srcDir, "plugin.json"), hasLogo), "utf8"),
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
    const { frontmatter, body } = splitFrontmatter(text);
    const updatedBody = injectAdapterAfterH1(body, adapterLine);
    if (updatedBody === null) {
      throw new Error(`Failed to inject adapter line after H1 in ${path}`);
    }
    entry.bytes = Buffer.from(frontmatter === null ? updatedBody : `---\n${frontmatter}\n---\n${updatedBody}`, "utf8");
  }

  for (const [path, entry] of files) {
    if (!path.endsWith(".md")) continue;
    const text = entry.bytes.toString("utf8").replace(LINK_RE, (link, href, title = "") => {
      if (resolveDistTarget(files, path, href)) return link;
      const upstreamTarget = resolveUpstreamTarget(srcDir, path, href);
      if (!upstreamTarget || upstreamTarget.split("/")[0] === "..") return link;
      const kind = statSync(join(srcDir, upstreamTarget)).isDirectory() ? "tree" : "blob";
      const suffix = href.slice(href.search(/[#?]|$/));
      const encodedTarget = upstreamTarget.split("/").map(encodeURIComponent).join("/");
      return `](${GITHUB}/${kind}/main/pstack/${encodedTarget}${suffix}${title})`;
    });
    entry.bytes = Buffer.from(text, "utf8");
  }

  return { files, outSkillNames, classes };
}

function validate(files, outSkillNames, classes, srcDir = null) {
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
      errors.push(`skills/${skill}/SKILL.md body exceeds 24,000 bytes`);
    }
  }

  for (const [path, entry] of files) {
    if (!path.startsWith("agents/") || !path.endsWith(".md")) continue;
    const name = path.slice("agents/".length);
    if (name !== "poteto-agent.md" && name !== "comment-sicko.md") {
      errors.push(`Unknown upstream agent file: ${path} — add an explicit Antigravity conversion rule`);
    }
    const text = entry.bytes.toString("utf8");
    const { frontmatter, body } = splitFrontmatter(text);
    const subagent = frontmatter ? extractFrontmatterField(frontmatter, "subagent") : undefined;
    const mainAgent = frontmatter ? extractFrontmatterField(frontmatter, "mainAgent") : undefined;
    const model = frontmatter ? extractFrontmatterField(frontmatter, "model") : undefined;
    const tools = parseAgentTools(frontmatter);

    if (subagent !== "true" || mainAgent !== "false") {
      errors.push(`${path} must declare subagent: true and mainAgent: false`);
    }
    if (model !== undefined && !ALLOWED_AGENT_MODELS.has(model)) {
      errors.push(`${path} declares unsupported model: ${model}`);
    }
    if (!tools || tools.length === 0) {
      errors.push(`${path} must declare a non-empty tools allowlist`);
    } else {
      for (const tool of tools) {
        if (!ALLOWED_AGENT_TOOLS.has(tool)) {
          errors.push(`${path} declares unsupported tool: ${tool}`);
        }
      }
    }
    if (/\.cursor\/plugins|\.cursor-plugin/.test(body)) {
      errors.push(`${path} still contains Cursor plugin path references`);
    }
  }

  const adapterText = files.get(ADAPTER_DEST).bytes.toString("utf8");
  const tableRows = adapterText
    .split(/\r?\n/)
    .filter((line) => /^\|.*\|$/.test(line.trim()))
    .join("\n");

  for (const [key, using] of users) {
    if (key === "Cursor-only features") {
      for (const token of CURSOR_ONLY_ROW_TOKENS) {
        if (!tableRows.includes(token)) {
          errors.push(`Antigravity adapter table has no row for ${token}, used by ${using.join(", ")}`);
        }
      }
      continue;
    }
    if (!tableRows.includes(key)) {
      errors.push(`Antigravity adapter table has no row for ${key}, used by ${using.join(", ")}`);
    }
  }

  if (srcDir) {
    for (const entry of readdirSync(join(srcDir, "skills"))) {
      if (entry === ".DS_Store") continue;
      if (!existsSync(join(srcDir, "skills", entry, "SKILL.md"))) {
        warnings.push(`Ignoring non-skill entry in upstream skills/: ${entry}`);
      }
    }
    const upstreamGen = join(srcDir, "..", "scripts", "generate-pstack-harness-trees.mjs");
    if (existsSync(upstreamGen)) {
      const genText = readFileSync(upstreamGen, "utf8");
      const localKeys = new Set(TERMS.map((t) => t.key));
      for (const m of genText.matchAll(/\{\s*key:\s*(["'`])(.+?)\1\s*,/g)) {
        const key = m[2].replace(/\\(["'])/g, "$1");
        if (!localKeys.has(key)) {
          errors.push(`Upstream generator added TERMS key ${JSON.stringify(key)} not in scripts/build.mjs`);
        }
      }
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
    const stripped = stripMarkdownFences(entry.bytes.toString("utf8"));
    for (const [, href] of stripped.matchAll(LINK_RE)) {
      const target = decodeTarget(href);
      if (!target || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      const joined = posix.join(posix.dirname(path), target).replace(/\/$/, "");
      if (!hasPath(files, joined)) {
        errors.push(`${path} links to ${href}, which does not exist in dist/pstack`);
      }
    }
  }

  return { errors, warnings };
}

function checkUpstreamPin(srcDir, { strict = false } = {}) {
  if (!existsSync(UPSTREAM_PIN)) return;
  const repoDir = join(srcDir, "..");
  if (!existsSync(join(repoDir, ".git"))) {
    console.warn(`WARN upstream pin check skipped (${srcDir} is not inside a git repo)`);
    return;
  }
  let pinned;
  let actual;
  let dirty;
  try {
    pinned = JSON.parse(readFileSync(UPSTREAM_PIN, "utf8")).commit;
    actual = execFileSync("git", ["-C", repoDir, "rev-parse", "HEAD"], { stdio: "pipe" })
      .toString("utf8")
      .trim();
    dirty = execFileSync(
      "git",
      ["-C", repoDir, "status", "--porcelain", "--", ...UPSTREAM_PATHS],
      { stdio: "pipe" }
    )
      .toString("utf8")
      .trim();
  } catch {
    return;
  }
  if (dirty) {
    const msg = `upstream working tree has uncommitted changes`;
    if (strict) {
      throw new Error(`${msg}. Clean upstream/ or run 'node scripts/fetch-upstream.mjs'.`);
    }
    console.warn(`WARN ${msg}`);
  }
  if (pinned && actual && pinned !== actual) {
    const msg = `upstream HEAD (${actual.slice(0, 7)}) differs from upstream.json (${pinned.slice(0, 7)})`;
    if (strict) {
      throw new Error(`${msg}. Run 'node scripts/fetch-upstream.mjs' or update upstream.json.`);
    }
    console.warn(`WARN ${msg}`);
  }
}

function runAgyValidate(outDir, { requireAgy = false, displayDir = outDir } = {}) {
  try {
    execFileSync("agy", ["plugin", "validate", "--strict", outDir], { stdio: "pipe" });
    return { skipped: false };
  } catch (err) {
    if (err?.code === "ENOENT" || err?.code === "EPERM") {
      if (requireAgy) {
        throw new Error(`agy plugin validate --strict could not run (${err.code})`);
      }
      console.warn(`WARN agy plugin validate skipped (${err.code}); run 'agy plugin validate --strict ${displayDir}' manually`);
      return { skipped: true };
    }
    const output = `${err.stdout?.toString() ?? ""}${err.stderr?.toString() ?? ""}`.trim();
    throw new Error(`agy plugin validate --strict failed:\n${output}`);
  }
}

export { UPSTREAM_PATHS, assertSafeOutDir, parseAgentTools, parseArgs, render, rewriteSwarmReferences, validate };

function main() {
  const { src, out, check, requireAgy } = parseArgs(process.argv.slice(2));
  assertSafeOutDir(out, src);
  checkUpstreamPin(src, { strict: check });

  const { files, outSkillNames, classes } = render(src);
  const { errors, warnings } = validate(files, outSkillNames, classes, src);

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
      console.error(`${relative(ROOT, out) || out} is out of date. Run \`node scripts/build.mjs\`.`);
      process.exit(1);
    }
    const { skipped } = runAgyValidate(out, { requireAgy, displayDir: out });
    console.log(
      `OK: ${outSkillNames.length} skills verified and up to date${skipped ? " (agy validate skipped)" : ""}.`
    );
  } else {
    mkdirSync(dirname(out), { recursive: true });
    const stagingDir = mkdtempSync(join(dirname(out), ".pstack-build-"));
    try {
      for (const [relPath, { bytes, executable }] of files) {
        const dest = join(stagingDir, relPath);
        mkdirSync(dirname(dest), { recursive: true });
        writeFileSync(dest, bytes);
        chmodSync(dest, executable ? 0o755 : 0o644);
      }
      runAgyValidate(stagingDir, { requireAgy, displayDir: out });
      chmodSync(stagingDir, 0o755);
      rmSync(out, { recursive: true, force: true });
      renameSync(stagingDir, out);
    } catch (err) {
      rmSync(stagingDir, { recursive: true, force: true });
      throw err;
    }
    const wrapped = [...classes.values()].filter(({ wrap }) => wrap).length;
    console.log(`Built ${outSkillNames.length} skills (${wrapped} with adapter line) -> ${relative(ROOT, out)}`);
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolvePath(process.argv[1]))) {
  try {
    main();
  } catch (err) {
    console.error(`FAIL ${err.message}`);
    process.exit(1);
  }
}
