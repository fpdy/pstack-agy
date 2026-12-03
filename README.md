English | [日本語](./README.ja.md)

# pstack-agy

`pstack-agy` packages and adapts [`cursor/plugins`'s `pstack`](https://github.com/cursor/plugins/tree/main/pstack) (currently `v0.15.50`, pinned at commit [`ee0b0d8`](https://github.com/cursor/plugins/commit/ee0b0d82edfc0b352f78943a4703b7866d0f98e6) in [`upstream.json`](./upstream.json)) as a native Google Antigravity plugin.

The generated plugin in [`dist/pstack/`](./dist/pstack/) includes **59 skills**, **2 subagents** (`poteto-agent`, `comment-sicko`), and an on-demand harness adapter ([`dist/pstack/docs/harness/antigravity.md`](./dist/pstack/docs/harness/antigravity.md)).

## Quick Install

Clone this repository, then install [`dist/pstack/`](./dist/pstack/) into Antigravity using either method:

### Install via `agy` CLI (copy)

```bash
agy plugin install ./dist/pstack
```

### Symlink for local development

```bash
ln -s "$(pwd)/dist/pstack" ~/.gemini/config/plugins/pstack
```

Verify installation with `agy plugin list` or open `customization://pstack` in Antigravity.

## Getting Started

1. Run `/setup-pstack` to configure your reasoning budget and model tier preferences.
2. Run `/poteto-mode` when starting a task that requires rigorous engineering workflows.
3. Run `/poteto-help` if you are unsure which skill or playbook fits your task.

See the bundled [pstack guide](./dist/pstack/docs/guide/README.md) for a walkthrough of a typical workflow, and [`dist/pstack/docs/harness/antigravity.md`](./dist/pstack/docs/harness/antigravity.md) for the full Cursor-to-Antigravity mapping table.

## Key Adaptations & Differences from Cursor

- **Skill rename (`swarm` → `poteto-swarm`)**: Upstream `skills/swarm/` is renamed to `skills/poteto-swarm/` (`/poteto-swarm`) to avoid confusion and collision with Antigravity's built-in `/swarm` command and `swarm` tool.
- **Flat `skills/` layout & `disable-model-invocation`**: All 59 skills stay in a flat `skills/` directory with upstream `disable-model-invocation` settings preserved verbatim. Cursor-only frontmatter keys (`icon`, `color`, `paths`) are stripped, and a 1-line adapter reference is injected after the H1 heading in the 22 skills that reference Cursor-specific names.
- **Adapted subagents (`agents/*.md`)**: `poteto-agent.md` and `comment-sicko.md` use `model: inherit`, workspace-first skill lookup (`.agents/plugins/pstack/` before `~/.gemini/config/plugins/pstack/`), and explicit `tools` lists validated against Antigravity's documented built-in tool allowlist.
- **Platform differences & omitted Cursor-only features**:
  - `invoke_subagent` only accepts four model tiers (`inherit`, `pro`, `flash`, `flash_lite`), so cross-vendor judging in `arena` (Phase C) is skipped and noted in the synthesis report.
  - Cursor-only features—such as `automations/benny/`, triggering or waiting on Bugbot, Cursor Cloud Agents, and `cursor-team-kit` tools (`/deslop`, `control-cli`)—are omitted or skipped (`control-ui` browser checks use Antigravity's built-in `browser` subagent).

## Repository Structure

```text
pstack-agy/
├── README.md                  # English README (this file)
├── README.ja.md               # Japanese README
├── LICENSE                    # Repository MIT license
├── NOTICE                     # Upstream attribution (cursor/plugins)
├── upstream.json              # Pinned upstream repository & commit SHA
├── adapter/
│   └── antigravity.md         # Source harness adapter copied to dist/pstack/docs/harness/antigravity.md
├── scripts/
│   ├── fetch-upstream.mjs     # Checks out the pinned commit from upstream.json into upstream/
│   ├── build.mjs              # Transforms upstream/pstack -> dist/pstack and runs static validation
│   └── build.test.mjs         # Unit & regression tests (node:test)
└── dist/
    └── pstack/                # Generated Antigravity native plugin
```

## Build, Verification & Upstream Sync

### Prerequisites

- **Node.js** (ESM, standard library only — no npm dependencies)
- **`git`**
- **`agy` CLI** (optional for `--check` unless `--require-agy` is passed; used for `agy plugin validate --strict`)

### Commands

```bash
# 1. Fetch the pinned upstream commit into ./upstream/
node scripts/fetch-upstream.mjs

# 2. Build ./dist/pstack from ./upstream/pstack
node scripts/build.mjs
# Options: --src <dir>  --out <dir>  --check  --require-agy

# 3. Verify ./dist/pstack matches a fresh build and passes static checks
node scripts/build.mjs --check

# 4. Run unit and regression tests
node --test scripts/build.test.mjs

# 5. Run Antigravity's strict plugin validator directly
agy plugin validate --strict ./dist/pstack
```

### Syncing with Upstream Updates

1. Update `./upstream/` to the target commit of `cursor/plugins`.
2. Update `commit` and `committedAt` in [`upstream.json`](./upstream.json).
3. Run `node scripts/build.mjs` and `node --test scripts/build.test.mjs` (update [`adapter/antigravity.md`](./adapter/antigravity.md) or [`scripts/build.mjs`](./scripts/build.mjs) if new Cursor terms, skills, or agents were introduced).
4. Inspect `git diff dist/pstack` and commit the updated files.

## License & Attribution

- This repository is licensed under the MIT License ([`LICENSE`](./LICENSE)).
- Upstream `pstack` is Copyright (c) 2026 Lauren Tan and licensed under the MIT License (see [`NOTICE`](./NOTICE) and [`dist/pstack/LICENSE`](./dist/pstack/LICENSE)).
