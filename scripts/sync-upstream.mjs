#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath } from "node:url";
import { UPSTREAM_PATHS, render } from "./build.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PIN_PATH = join(ROOT, "upstream.json");
const UPSTREAM_DIR = join(ROOT, "upstream");
const UPSTREAM_SRC = join(UPSTREAM_DIR, "pstack");

const runGit = (args) => execFileSync("git", args, { stdio: "inherit" });
const readGit = (args) => execFileSync("git", args, { stdio: "pipe", encoding: "utf8" }).trim();
const short = (commit) => commit.slice(0, 7);

function hasDrift(repoDir, from, to) {
  try {
    execFileSync("git", ["-C", repoDir, "diff", "--quiet", from, to, "--", ...UPSTREAM_PATHS], { stdio: "pipe" });
    return false;
  } catch (err) {
    if (err.status === 1) return true;
    throw new Error(`git diff failed: ${err.stderr?.toString().trim() || err.message}`);
  }
}

function toWebUrl(repository) {
  const slug = repository.match(/github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1];
  if (!slug) throw new Error(`upstream.json repository is not a GitHub URL: ${repository}`);
  return { slug, webUrl: `https://github.com/${slug}` };
}

function readVersion() {
  return JSON.parse(readFileSync(join(UPSTREAM_SRC, "plugin.json"), "utf8")).version;
}

function countOutputs(srcDir) {
  try {
    const { files, outSkillNames, classes } = render(srcDir);
    return {
      skills: outSkillNames.length,
      subagents: [...files.keys()].filter((path) => /^agents\/[^/]+\.md$/.test(path)).length,
      "skills with adapter line": [...classes.values()].filter(({ wrap }) => wrap).length,
    };
  } catch (err) {
    return { error: err.message };
  }
}

function formatReport({ webUrl, oldCommit, newCommit, oldVersion, newVersion, before, after }) {
  const link = (commit) => `[\`${short(commit)}\`](${webUrl}/commit/${commit})`;
  const lines = [
    "## Upstream drift",
    "",
    `\`pstack\` moved from \`v${oldVersion}\` (${link(oldCommit)}) to \`v${newVersion}\` (${link(newCommit)}): [compare](${webUrl}/compare/${oldCommit}...${newCommit}).`,
    "",
    "### README counts",
    "",
  ];
  if (before.error || after.error) {
    lines.push(`Counts unavailable: ${after.error ?? before.error}`);
  } else {
    lines.push("| | Before | After |", "| --- | --- | --- |");
    for (const key of Object.keys(after)) {
      lines.push(`| ${key} | ${before[key]} | ${after[key]}${before[key] === after[key] ? "" : " (changed)"} |`);
    }
    if (Object.keys(after).some((key) => before[key] !== after[key])) {
      lines.push("", "Update the counts in `README.md` and `README.ja.md`.");
    }
  }
  return `${lines.join("\n")}\n`;
}

function setOutputs(outputs) {
  const text = Object.entries(outputs)
    .map(([key, value]) => `${key}=${value}\n`)
    .join("");
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, text);
  else process.stdout.write(text);
}

function parseArgs(argv) {
  let report = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--report" && argv[i + 1] && !argv[i + 1].startsWith("--")) {
      report = argv[++i];
    } else {
      throw new Error(`Unknown or incomplete argument: ${argv[i]}`);
    }
  }
  return { report };
}

function main() {
  const { report } = parseArgs(process.argv.slice(2));
  execFileSync(process.execPath, [join(ROOT, "scripts", "fetch-upstream.mjs")], { stdio: "inherit" });

  const pin = JSON.parse(readFileSync(PIN_PATH, "utf8"));
  const { slug, webUrl } = toWebUrl(pin.repository);
  const oldVersion = readVersion();
  const before = countOutputs(UPSTREAM_SRC);

  const fetchArgs = ["-C", UPSTREAM_DIR, "fetch"];
  if (readGit(["-C", UPSTREAM_DIR, "rev-parse", "--is-shallow-repository"]) === "true") fetchArgs.push("--depth", "1");
  runGit([...fetchArgs, "origin", "HEAD"]);
  const head = readGit(["-C", UPSTREAM_DIR, "rev-parse", "FETCH_HEAD"]);

  if (!hasDrift(UPSTREAM_DIR, pin.commit, head)) {
    console.log(`No upstream drift in ${UPSTREAM_PATHS.join(", ")} between ${short(pin.commit)} and ${short(head)}.`);
    setOutputs({ changed: "false" });
    return;
  }

  runGit(["-C", UPSTREAM_DIR, "checkout", "--detach", head]);
  const committedAt = readGit(["-C", UPSTREAM_DIR, "show", "-s", "--format=%cI", head]);
  const newVersion = readVersion();

  writeFileSync(PIN_PATH, `${JSON.stringify({ ...pin, commit: head, committedAt }, null, 2)}\n`);
  if (report) {
    const after = countOutputs(UPSTREAM_SRC);
    writeFileSync(report, formatReport({ webUrl, oldCommit: pin.commit, newCommit: head, oldVersion, newVersion, before, after }));
  }

  console.log(`Pinned ${slug} ${short(pin.commit)} (v${oldVersion}) -> ${short(head)} (v${newVersion}).`);
  setOutputs({
    changed: "true",
    upstream_slug: slug,
    upstream_paths: UPSTREAM_PATHS.join(" "),
    old_commit: pin.commit,
    old_committed_at: pin.committedAt,
    new_commit: head,
    new_short: short(head),
    new_version: newVersion,
  });
}

export { hasDrift };

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(resolvePath(process.argv[1]))) {
  try {
    main();
  } catch (err) {
    console.error(`FAIL ${err.message}`);
    process.exit(1);
  }
}
