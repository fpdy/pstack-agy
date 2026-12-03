import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { render, rewriteSwarmReferences, validate } from "./build.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist", "pstack");
const UPSTREAM = join(ROOT, "upstream", "pstack");

test("render and validate pass and match dist/pstack on disk", () => {
  const { files, outSkillNames, classes } = render(UPSTREAM);
  const { errors } = validate(files, outSkillNames, classes);
  assert.deepEqual(errors, []);
  for (const [relPath, entry] of files) {
    const onDisk = readFileSync(join(DIST, relPath));
    assert.ok(entry.bytes.equals(onDisk), `dist/pstack/${relPath} differs from rendered output`);
  }
});

test("59 skills exist and swarm is renamed to poteto-swarm", () => {
  const skillsDir = join(DIST, "skills");
  const skills = readdirSync(skillsDir).filter((name) => existsSync(join(skillsDir, name, "SKILL.md")));
  assert.equal(skills.length, 59);
  assert.ok(skills.includes("poteto-swarm"));
  assert.ok(!skills.includes("swarm"));

  const swarmSkill = readFileSync(join(skillsDir, "poteto-swarm", "SKILL.md"), "utf8");
  assert.match(swarmSkill, /^name:\s*poteto-swarm$/m);
});

test("disable-model-invocation matches upstream across all skills", () => {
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
    assert.doesNotMatch(distText.split("---")[1], /^(icon|color):/m);
  }
});

test("agents are converted for Antigravity", () => {
  const potetoAgent = readFileSync(join(DIST, "agents", "poteto-agent.md"), "utf8");
  assert.match(potetoAgent, /^subagent:\s*true$/m);
  assert.match(potetoAgent, /^mainAgent:\s*false$/m);
  assert.match(potetoAgent, /^model:\s*inherit$/m);
  assert.doesNotMatch(potetoAgent, /^is_background:/m);
  assert.doesNotMatch(potetoAgent, /\.cursor\/plugins/);
  assert.match(potetoAgent, /~\/\.gemini\/config\/plugins\/pstack\/skills\/poteto-mode\/SKILL\.md/);

  const commentSicko = readFileSync(join(DIST, "agents", "comment-sicko.md"), "utf8");
  assert.match(commentSicko, /^subagent:\s*true$/m);
  assert.match(commentSicko, /^mainAgent:\s*false$/m);
});

test("plugin.json uses Antigravity schema and allowed fields", () => {
  const manifest = JSON.parse(readFileSync(join(DIST, "plugin.json"), "utf8"));
  assert.equal(manifest.$schema, "https://antigravity.google/schemas/v1/plugin.json");
  assert.equal(manifest.name, "pstack");
  assert.equal(manifest.displayName, "pstack");
  assert.ok(Array.isArray(manifest.suggestedPrompts) && manifest.suggestedPrompts.length <= 3);
});

test("swarm skill references are rewritten without clobbering swarm workers", () => {
  const potetoMode = readFileSync(join(DIST, "skills", "poteto-mode", "SKILL.md"), "utf8");
  assert.match(potetoMode, /\*\*poteto-swarm\*\*/);
  assert.match(potetoMode, /`poteto-swarm`/);
  assert.match(potetoMode, /`swarm workers`/);

  const setupPstack = readFileSync(join(DIST, "skills", "setup-pstack", "SKILL.md"), "utf8");
  assert.match(setupPstack, /^swarm workers:/m);
});
