import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { assertSafeOutDir, parseAgentTools, render, rewriteSwarmReferences, validate } from "./build.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist", "pstack");
const UPSTREAM = join(ROOT, "upstream", "pstack");

test("render and validate pass and match dist/pstack on disk", () => {
  const { files, outSkillNames, classes } = render(UPSTREAM);
  const { errors } = validate(files, outSkillNames, classes, UPSTREAM);
  assert.deepEqual(errors, []);
  for (const [relPath, entry] of files) {
    const onDisk = readFileSync(join(DIST, relPath));
    assert.ok(entry.bytes.equals(onDisk), `dist/pstack/${relPath} differs from rendered output`);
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

test("validate rejects invalid agent tools or leftover Cursor plugin paths", () => {
  const { files, outSkillNames, classes } = render(UPSTREAM);
  const badFiles = new Map(files);
  badFiles.set("agents/poteto-agent.md", {
    bytes: Buffer.from(
      `---\nname: poteto-agent\ndescription: x\nsubagent: true\nmainAgent: false\ntools: [read_file, bogus_tool]\n---\n\nSee ~/.cursor/plugins/\n`,
      "utf8"
    ),
    executable: false,
  });
  const { errors } = validate(badFiles, outSkillNames, classes);
  assert.ok(errors.some((e) => e.includes("unsupported tool: bogus_tool")));
  assert.ok(errors.some((e) => e.includes("Cursor plugin path references")));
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

test("worktree-audit.sh searches Antigravity brain directories", () => {
  const script = readFileSync(join(DIST, "skills", "poteto-mode", "scripts", "worktree-audit.sh"), "utf8");
  assert.match(script, /ANTIGRAVITY_APP_DATA_DIR/);
  assert.match(script, /\.gemini\/antigravity-cli/);
  assert.match(script, /transcript_dirs/);
});

test("rewriteSwarmReferences handles edge cases without clobbering URLs or swarm workers", () => {
  assert.equal(
    rewriteSwarmReferences("See [swarm](../swarm.) and `/swarm` and **swarm** and `swarm workers`."),
    "See [swarm](../poteto-swarm.) and `/poteto-swarm` and **poteto-swarm** and `swarm workers`."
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

test("assertSafeOutDir rejects dangerous output paths", () => {
  assert.throws(() => assertSafeOutDir(ROOT, UPSTREAM), /Refusing unsafe --out/);
  assert.throws(() => assertSafeOutDir("/", UPSTREAM), /Refusing unsafe --out/);
  if (process.env.HOME) {
    assert.throws(() => assertSafeOutDir(process.env.HOME, UPSTREAM), /Refusing unsafe --out/);
  }
  assert.throws(() => assertSafeOutDir(UPSTREAM, UPSTREAM), /Refusing unsafe --out/);
  assert.doesNotThrow(() => assertSafeOutDir(DIST, UPSTREAM));
});
