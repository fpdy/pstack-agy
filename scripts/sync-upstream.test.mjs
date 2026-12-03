import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { hasDrift } from "./sync-upstream.mjs";

function git(cwd, ...args) {
  return execFileSync(
    "git",
    ["-c", "user.name=test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args],
    { cwd, stdio: "pipe", encoding: "utf8" }
  ).trim();
}

test("hasDrift only reports changes under the tracked upstream paths", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pstack-sync-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "-q");
  const commit = (path) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), `${path}\n`);
    git(dir, "add", "-A");
    git(dir, "commit", "-q", "-m", path);
    return git(dir, "rev-parse", "HEAD");
  };

  const base = commit("pstack/README.md");
  const unrelated = commit("other-plugin/README.md");
  assert.equal(hasDrift(dir, base, unrelated), false);
  assert.equal(hasDrift(dir, base, base), false);

  const skill = commit("pstack/skills/a/SKILL.md");
  assert.equal(hasDrift(dir, unrelated, skill), true);
  assert.equal(hasDrift(dir, base, skill), true);

  const script = commit("scripts/generate-pstack-harness-trees.mjs");
  assert.equal(hasDrift(dir, skill, script), true);

  const sibling = commit("pstack-other/README.md");
  assert.equal(hasDrift(dir, script, sibling), false, "a path that only shares the pstack prefix is not drift");

  assert.throws(() => hasDrift(dir, base, "f".repeat(40)), /git diff failed/);
});
