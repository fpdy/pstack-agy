English | [日本語](./README.ja.md)

# pstack-agy

`pstack-agy` packages and adapts [`cursor/plugins`'s `pstack`](https://github.com/cursor/plugins/tree/main/pstack) as a native Google Antigravity plugin. The pinned upstream commit is recorded in [`upstream.json`](./upstream.json).

The generated plugin in [`dist/pstack/`](./dist/pstack/) includes **60 skills**, **2 subagents** (`poteto-agent`, `comment-sicko`), and an on-demand harness adapter ([`dist/pstack/docs/harness/antigravity.md`](./dist/pstack/docs/harness/antigravity.md)).

## Quick Install

Clone this repository, then install [`dist/pstack/`](./dist/pstack/) into Antigravity via the `agy` CLI:

```bash
agy plugin install ./dist/pstack
```

Verify installation with `agy plugin list` or open `customization://pstack` in Antigravity.

### Updating

`agy plugin install` copies the plugin into `~/.gemini/config/plugins/pstack`. After pulling updates to this repository, reinstall the plugin to apply them:

```bash
git pull
agy plugin uninstall pstack
agy plugin install ./dist/pstack
```

> **Note:** Do not symlink `~/.gemini/config/plugins/pstack` to `./dist/pstack`. Antigravity discovers symlinked skills, but `read_file` rejects reads across symlink boundaries outside `~/.gemini/config/plugins/`.

## Getting Started

1. Run `/setup-pstack` to configure your reasoning budget and model tier preferences.
2. Run `/poteto-mode` when starting a task that requires rigorous engineering workflows.
3. Run `/poteto-help` if you are unsure which skill or playbook fits your task.

See the bundled [pstack guide](./dist/pstack/docs/guide/README.md) for a walkthrough of a typical workflow, and [`dist/pstack/docs/harness/antigravity.md`](./dist/pstack/docs/harness/antigravity.md) for the full Cursor-to-Antigravity mapping table.

## Key Adaptations & Differences from Cursor

- **Skill rename (`swarm` → `poteto-swarm`)**: Upstream `skills/swarm/` is renamed to `skills/poteto-swarm/` (`/poteto-swarm`) to avoid confusion and collision with Antigravity's built-in `/swarm` command and `swarm` tool.
- **Flat `skills/` layout & `disable-model-invocation`**: All 60 skills stay in a flat `skills/` directory with upstream `disable-model-invocation` settings preserved verbatim. Cursor-only frontmatter keys (`icon`, `color`, `paths`) are stripped, and a 1-line adapter reference is injected after the H1 heading in the 23 skills that reference Cursor-specific names.
- **Adapted subagents (`agents/*.md`)**: `poteto-agent.md` and `comment-sicko.md` use `model: inherit`, workspace-first skill lookup (`.agents/plugins/pstack/` before `~/.gemini/config/plugins/pstack/`), and explicit `tools` lists validated against Antigravity's documented built-in tool allowlist.
- **Platform differences & omitted Cursor-only features**:
  - `invoke_subagent` only accepts four model tiers (`inherit`, `pro`, `flash`, `flash_lite`), so cross-vendor judging in `arena` (Phase C) is skipped and noted in the synthesis report.
  - Cursor-only features—such as `automations/benny/`, triggering or waiting on Bugbot, Cursor Cloud Agents, and `cursor-team-kit` tools (`/deslop`, `control-cli`)—are omitted or skipped (`control-ui` browser checks use Antigravity's built-in `browser` subagent).

## Repository Structure

```text
pstack-agy/
├── .github/workflows/
│   ├── ci.yml                 # Build check and tests on pull requests and main
│   └── upstream-sync.yml      # Daily upstream drift check that opens a draft PR
├── README.md                  # English README (this file)
├── README.ja.md               # Japanese README
├── LICENSE                    # Repository MIT license
├── NOTICE                     # Upstream attribution (cursor/plugins)
├── upstream.json              # Pinned upstream repository & commit SHA
├── adapter/
│   └── antigravity.md         # Source harness adapter copied to dist/pstack/docs/harness/antigravity.md
├── scripts/
│   ├── fetch-upstream.mjs     # Checks out the pinned commit from upstream.json into upstream/
│   ├── sync-upstream.mjs      # Moves the pin to upstream HEAD when pstack/ changed
│   ├── build.mjs              # Transforms upstream/pstack -> dist/pstack and runs static validation
│   ├── build.test.mjs         # Unit & regression tests (node:test)
│   └── sync-upstream.test.mjs # Tests for sync-upstream.mjs (node:test)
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
node --test scripts/build.test.mjs scripts/sync-upstream.test.mjs

# 5. Run Antigravity's strict plugin validator directly
agy plugin validate --strict ./dist/pstack
```

### Syncing with Upstream Updates

[`.github/workflows/upstream-sync.yml`](./.github/workflows/upstream-sync.yml) runs daily at 06:17 JST and on manual dispatch. When `cursor/plugins` changes `pstack/` or `scripts/generate-pstack-harness-trees.mjs`, it opens or updates a **draft** pull request from the `upstream-sync` branch with the new pin, the rebuilt `dist/pstack`, the upstream commits, and check results. Commits elsewhere in `cursor/plugins` do not open a PR. If the build or tests fail, the PR still opens with the `needs-adapter` label and the failing output.

Marking the PR ready for review and merging it stay manual:

1. Review the PR body and the `dist/pstack` diff. If checks failed, update [`adapter/antigravity.md`](./adapter/antigravity.md) or [`scripts/build.mjs`](./scripts/build.mjs) on the `upstream-sync` branch and rebuild.
2. Run `agy plugin validate --strict ./dist/pstack` locally, and update the skill and subagent counts in both READMEs if the PR body marks a change.
3. Mark the PR ready for review and merge it once `ci` passes.

Once the PR is ready for review or has commits from people, the scheduled run leaves it untouched. To catch up by hand, on that branch or any other:

```bash
node scripts/sync-upstream.mjs   # Moves the pin in upstream.json to upstream HEAD if pstack/ changed
node scripts/build.mjs
node --test scripts/build.test.mjs scripts/sync-upstream.test.mjs
```

The workflow needs **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests**. In a public repository, GitHub disables scheduled workflows after 60 days without repository activity; re-enable `upstream-sync` from the Actions tab if that happens.

## License & Attribution

- This repository is licensed under the MIT License ([`LICENSE`](./LICENSE)).
- Upstream `pstack` is Copyright (c) 2026 Lauren Tan and licensed under the MIT License (see [`NOTICE`](./NOTICE) and [`dist/pstack/LICENSE`](./dist/pstack/LICENSE)).
