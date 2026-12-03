#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PIN_PATH = join(ROOT, "upstream.json");
const UPSTREAM_DIR = join(ROOT, "upstream");

const runGit = (args) => execFileSync("git", args, { stdio: "inherit" });
const readGit = (args) => execFileSync("git", args, { stdio: "pipe", encoding: "utf8" }).trim();

try {
  const { repository, commit } = JSON.parse(readFileSync(PIN_PATH, "utf8"));
  if (!repository || !commit) {
    throw new Error(`Invalid upstream.json: expected repository and commit in ${PIN_PATH}`);
  }

  if (!existsSync(join(UPSTREAM_DIR, ".git"))) {
    runGit(["clone", "--depth", "1", repository, UPSTREAM_DIR]);
  } else {
    const originUrl = readGit(["-C", UPSTREAM_DIR, "remote", "get-url", "origin"]);
    if (originUrl && originUrl !== repository) {
      console.warn(`WARN upstream/ origin (${originUrl}) differs from upstream.json (${repository})`);
    }
    const status = readGit(["-C", UPSTREAM_DIR, "status", "--porcelain"]);
    if (status) {
      throw new Error(`upstream/ has uncommitted changes; clean or stash them before fetching:\n${status}`);
    }
  }

  const isShallow = readGit(["-C", UPSTREAM_DIR, "rev-parse", "--is-shallow-repository"]) === "true";
  const fetchArgs = ["-C", UPSTREAM_DIR, "fetch"];
  if (isShallow) fetchArgs.push("--depth", "1");
  fetchArgs.push("origin", commit);

  runGit(fetchArgs);
  runGit(["-C", UPSTREAM_DIR, "checkout", "--detach", commit]);
  console.log(`Checked out ${repository} at ${commit} -> upstream/`);
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(1);
}
