import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assertSafeOutDir, parseAgentTools, parseArgs, render, rewriteSwarmReferences, validate } from "./build.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist", "pstack");
const UPSTREAM = join(ROOT, "upstream", "pstack");

function walkPaths(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (name === ".DS_Store" || name === "node_modules") return [];
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walkPaths(p) : [p];
  });
}

test("render and validate pass and match dist/pstack on disk (bytes, mode, no extra files)", () => {
  const { files, outSkillNames, classes } = render(UPSTREAM);
  const { errors } = validate(files, outSkillNames, classes, UPSTREAM);
  assert.deepEqual(errors, []);

  const diskRelPaths = new Set(walkPaths(DIST).map((p) => relative(DIST, p).split("\\").join("/")));
  assert.deepEqual([...diskRelPaths].sort(), [...files.keys()].sort());

  for (const [relPath, entry] of files) {
    const absPath = join(DIST, relPath);
    const onDisk = readFileSync(absPath);
    assert.ok(entry.bytes.equals(onDisk), `dist/pstack/${relPath} differs from rendered output`);
    const diskExec = (statSync(absPath).mode & 0o111) !== 0;
    assert.equal(diskExec, entry.executable, `executable bit mismatch for dist/pstack/${relPath}`);
  }
});

test("all upstream skills exist and swarm is renamed to poteto-swarm", () => {
  const upstreamCount = readdirSync(join(UPSTREAM, "skills")).filter((name) =>
    existsSync(join(UPSTREAM, "skills", name, "SKILL.md"))
  ).length;
  const skillsDir = join(DIST, "skills");
  const skills = readdirSync(skillsDir).filter((name) => existsSync(join(skillsDir, name, "SKILL.md")));
  assert.equal(skills.length, upstreamCount);
  assert.ok(skills.includes("poteto-swarm"));
  assert.ok(!skills.includes("swarm"));

  const swarmSkill = readFileSync(join(skillsDir, "poteto-swarm", "SKILL.md"), "utf8");
  assert.match(swarmSkill, /^name:\s*poteto-swarm$/m);
});

test("disable-model-invocation matches upstream and Cursor-only keys are stripped", () => {
  const upstreamSkillsDir = join(UPSTREAM, "skills");
  for (const name of readdirSync(upstreamSkillsDir)) {
    const upPath = join(upstreamSkillsDir, name, "SKILL.md");
    if (!existsSync(upPath)) continue;
    const distName = name === "swarm" ? "poteto-swarm" : name;
    const distPath = join(DIST, "skills", distName, "SKILL.md");
    const upText = readFileSync(upPath, "utf8");
    const distText = readFileSync(distPath, "utf8");
    const upHas = /^disable-model-invocation:\s*true$/m.test(upText);
    const distHas = /^disable-model-invocation:\s*true$/m.test(distText);
    assert.equal(distHas, upHas, `disable-model-invocation mismatch for ${distName}`);
    assert.doesNotMatch(distText.split("---")[1], /^(icon|color|paths):/m);
  }
});

test("agents are converted for Antigravity with explicit tools and workspace-first lookup", () => {
  const potetoAgent = readFileSync(join(DIST, "agents", "poteto-agent.md"), "utf8");
  assert.match(potetoAgent, /^subagent:\s*true$/m);
  assert.match(potetoAgent, /^mainAgent:\s*false$/m);
  assert.match(potetoAgent, /^model:\s*inherit$/m);
  assert.doesNotMatch(potetoAgent, /^is_background:/m);
  assert.doesNotMatch(potetoAgent, /\.cursor\/plugins/);
  assert.match(
    potetoAgent,
    /\.agents\/plugins\/pstack\/skills\/poteto-mode\/SKILL\.md.*~\/\.gemini\/config\/plugins\/pstack\/skills\/poteto-mode\/SKILL\.md/
  );
  assert.deepEqual(parseAgentTools(potetoAgent.split("---")[1]), [
    "read_file",
    "edit_file",
    "write_file",
    "run_command",
    "manage_task",
    "search_web",
  ]);

  const commentSicko = readFileSync(join(DIST, "agents", "comment-sicko.md"), "utf8");
  assert.match(commentSicko, /^subagent:\s*true$/m);
  assert.match(commentSicko, /^mainAgent:\s*false$/m);
  assert.deepEqual(parseAgentTools(commentSicko.split("---")[1]), [
    "read_file",
    "edit_file",
    "run_command",
    "manage_task",
  ]);
});

test("validate rejects invalid agent tools, invalid model, or leftover Cursor plugin paths", () => {
  const { files, outSkillNames, classes } = render(UPSTREAM);
  const badFiles = new Map(files);
  badFiles.set("agents/poteto-agent.md", {
    bytes: Buffer.from(
      `---\nname: poteto-agent\ndescription: x\nsubagent: true\nmainAgent: false\ntools: [read_file, bogus_tool]\n---\n\nSee ~/.cursor/plugins/\n`,
      "utf8"
    ),
    executable: false,
  });
  badFiles.set("agents/comment-sicko.md", {
    bytes: Buffer.from(
      `---\nname: comment-sicko\ndescription: x\nsubagent: true\nmainAgent: false\nmodel: claude-opus-5-5-xhigh-fast\ntools: [read_file]\n---\n\nBody\n`,
      "utf8"
    ),
    executable: false,
  });
  const { errors } = validate(badFiles, outSkillNames, classes);
  assert.ok(errors.some((e) => e.includes("unsupported tool: bogus_tool")));
  assert.ok(errors.some((e) => e.includes("Cursor plugin path references")));
  assert.ok(errors.some((e) => e.includes("unsupported model: claude-opus-5-5-xhigh-fast")));
});

test("plugin.json uses Antigravity schema, bundles logo.png, and allowed fields", () => {
  const manifest = JSON.parse(readFileSync(join(DIST, "plugin.json"), "utf8"));
  assert.equal(manifest.$schema, "https://antigravity.google/schemas/v1/plugin.json");
  assert.equal(manifest.name, "pstack");
  assert.equal(manifest.displayName, "pstack");
  assert.equal(manifest.logo, "assets/logo.png");
  assert.ok(existsSync(join(DIST, "assets", "logo.png")));
  assert.ok(Array.isArray(manifest.suggestedPrompts) && manifest.suggestedPrompts.length <= 3);
});

test("worktree-audit.sh finds hidden Antigravity brain transcripts in live execution", (t) => {
  const scriptPath = join(DIST, "skills", "poteto-mode", "scripts", "worktree-audit.sh");
  const script = readFileSync(scriptPath, "utf8");
  assert.match(script, /rg -l --hidden --no-ignore/);

  const sandbox = mkdtempSync(join(tmpdir(), "pstack-wt-test-"));
  try {
    const repo = join(sandbox, "repo");
    const wt1 = join(sandbox, "wt-1");
    const fakeHome = join(sandbox, "home");
    const logsDir = join(fakeHome, ".gemini", "antigravity", "brain", "conv-1", ".system_generated", "logs");
    mkdirSync(repo, { recursive: true });
    mkdirSync(logsDir, { recursive: true });

    try {
      execFileSync("git", ["init", "-b", "main", repo], { stdio: "pipe" });
    } catch (err) {
      if (err?.code === "EPERM") {
        t.skip("git spawn blocked by sandbox inside node --test");
        return;
      }
      throw err;
    }
    execFileSync("git", ["-C", repo, "config", "user.email", "test@example.com"], { stdio: "pipe" });
    execFileSync("git", ["-C", repo, "config", "user.name", "Test"], { stdio: "pipe" });
    writeFileSync(join(repo, "README.md"), "init\n");
    execFileSync("git", ["-C", repo, "add", "README.md"], { stdio: "pipe" });
    execFileSync("git", ["-C", repo, "commit", "-m", "init"], { stdio: "pipe" });
    execFileSync("git", ["-C", repo, "worktree", "add", "-b", "feat-1", wt1, "main"], { stdio: "pipe" });

    writeFileSync(join(logsDir, "transcript.jsonl"), JSON.stringify({ path: `${realpathSync(wt1)}/README.md` }) + "\n");

    const out = execFileSync("bash", [scriptPath, "-b", "main", repo], {
      env: {
        ...process.env,
        HOME: fakeHome,
        ANTIGRAVITY_APP_DATA_DIR: join(fakeHome, ".gemini", "antigravity"),
      },
      encoding: "utf8",
    });
    assert.match(out, /verify-recent-chat/);
    assert.doesNotMatch(out, /\bsafe\b/);
  } finally {
    rmSync(sandbox, { recursive: true, force: true });
  }
});

test("rewriteSwarmReferences handles edge cases without clobbering URLs, extensions, or swarm workers", () => {
  assert.equal(
    rewriteSwarmReferences("See [swarm](../swarm.) and `/swarm` and **swarm** and `swarm workers`."),
    "See [swarm](../poteto-swarm.) and `/poteto-swarm` and **poteto-swarm** and `swarm workers`."
  );
  assert.equal(
    rewriteSwarmReferences("Keep ../swarm.md and skills/swarm.ts untouched."),
    "Keep ../swarm.md and skills/swarm.ts untouched."
  );
  assert.equal(
    rewriteSwarmReferences("https://github.com/cursor/plugins/blob/main/pstack/skills/swarm/SKILL.md"),
    "https://github.com/cursor/plugins/blob/main/pstack/skills/swarm/SKILL.md"
  );

  const potetoMode = readFileSync(join(DIST, "skills", "poteto-mode", "SKILL.md"), "utf8");
  assert.match(potetoMode, /\*\*poteto-swarm\*\*/);
  assert.match(potetoMode, /`poteto-swarm`/);
  assert.match(potetoMode, /`swarm workers`/);

  const setupPstack = readFileSync(join(DIST, "skills", "setup-pstack", "SKILL.md"), "utf8");
  assert.match(setupPstack, /^swarm workers:/m);
});

test("assertSafeOutDir and parseArgs reject dangerous or malformed arguments", () => {
  assert.throws(() => assertSafeOutDir(ROOT, UPSTREAM), /Refusing unsafe --out/);
  assert.throws(() => assertSafeOutDir("/", UPSTREAM), /Refusing unsafe --out/);
  if (process.env.HOME) {
    assert.throws(() => assertSafeOutDir(process.env.HOME, UPSTREAM), /Refusing unsafe --out/);
  }
  assert.throws(() => assertSafeOutDir(UPSTREAM, UPSTREAM), /Refusing unsafe --out/);
  assert.throws(() => assertSafeOutDir(join(UPSTREAM, "skills"), UPSTREAM), /inside src directory/);
  assert.throws(() => assertSafeOutDir(join(ROOT, "scripts"), UPSTREAM), /protected repo dir/);
  assert.throws(() => assertSafeOutDir(join(ROOT, "adapter"), UPSTREAM), /protected repo dir/);
  assert.throws(() => assertSafeOutDir(join(ROOT, "README.md"), UPSTREAM), /existing non-directory/);

  const scratch = mkdtempSync(join(tmpdir(), "pstack-out-guard-"));
  try {
    const existingFile = join(scratch, "file.txt");
    writeFileSync(existingFile, "important\n");
    assert.throws(() => assertSafeOutDir(existingFile, UPSTREAM), /existing non-directory/);

    const nonPluginDir = join(scratch, "non-plugin");
    mkdirSync(nonPluginDir);
    writeFileSync(join(nonPluginDir, "keep.txt"), "important\n");
    assert.throws(() => assertSafeOutDir(nonPluginDir, UPSTREAM), /without Antigravity pstack plugin\.json/);

    const otherPluginDir = join(scratch, "other-plugin");
    mkdirSync(otherPluginDir);
    writeFileSync(join(otherPluginDir, "plugin.json"), JSON.stringify({ name: "other-plugin" }));
    assert.throws(() => assertSafeOutDir(otherPluginDir, UPSTREAM), /without Antigravity pstack plugin\.json/);

    const cursorPstackDir = join(scratch, "cursor-pstack");
    mkdirSync(cursorPstackDir);
    writeFileSync(join(cursorPstackDir, "plugin.json"), JSON.stringify({ name: "pstack" }));
    assert.throws(() => assertSafeOutDir(cursorPstackDir, UPSTREAM), /without Antigravity pstack plugin\.json/);

    const linkToDist = join(scratch, "dist-link");
    symlinkSync(DIST, linkToDist);
    assert.throws(() => assertSafeOutDir(linkToDist, UPSTREAM), /existing symlink/);

    const linkToScripts = join(scratch, "scripts-link");
    symlinkSync(join(ROOT, "scripts"), linkToScripts);
    assert.throws(() => assertSafeOutDir(linkToScripts, UPSTREAM), /existing symlink|protected repo dir/);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  assert.doesNotThrow(() => assertSafeOutDir(DIST, UPSTREAM));
  assert.equal(statSync(DIST).mode & 0o055, 0o055);
  assert.throws(() => parseArgs(["--src"]), /--src requires a directory argument/);
  assert.throws(() => parseArgs(["--src", "--check"]), /--src requires a directory argument/);
  assert.throws(() => parseArgs(["--out"]), /--out requires a directory argument/);
  assert.throws(() => parseArgs(["--out", "--check"]), /--out requires a directory argument/);
});
