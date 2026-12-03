#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PIN_PATH = join(ROOT, "upstream.json");
const UPSTREAM_DIR = join(ROOT, "upstream");

const { repository, commit } = JSON.parse(readFileSync(PIN_PATH, "utf8"));
if (!repository || !commit) {
  throw new Error(`Invalid upstream.json: expected repository and commit in ${PIN_PATH}`);
}

const runGit = (args) => execFileSync("git", args, { stdio: "inherit" });

if (!existsSync(join(UPSTREAM_DIR, ".git"))) {
  runGit(["clone", "--depth", "1", repository, UPSTREAM_DIR]);
}
runGit(["-C", UPSTREAM_DIR, "fetch", "--depth", "1", "origin", commit]);
runGit(["-C", UPSTREAM_DIR, "checkout", "--detach", commit]);
console.log(`Checked out ${repository} at ${commit} -> upstream/`);
