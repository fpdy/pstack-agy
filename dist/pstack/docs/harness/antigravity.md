# pstack in Antigravity

pstack skills use Cursor names. In Antigravity, read this file once per session before you follow a skill, then map each Cursor name with the tables below. `<pstack>` means the plugin root folder that holds `skills/`, `agents/`, and `docs/`. If a Cursor field has no row, drop it and say so. Never pass a field or value the tool schema rejects.

## Tools

| Cursor | Antigravity |
| --- | --- |
| `Task` | `invoke_subagent` |
| `AskQuestion` | `ask_question` when running interactively; otherwise ask in plain text. |
| Open a todolist, or copy steps into the todolist tool | `update_steps` when carrying out a multi-step plan (3+ steps); otherwise keep progress concise in your reply. |
| Run another pstack skill (`/name` or "the **name** skill") | `read_file` on `<pstack>/skills/<name>/SKILL.md` and follow it. The `swarm` skill is renamed to `poteto-swarm` (`<pstack>/skills/poteto-swarm/SKILL.md`) to avoid confusion with Antigravity's built-in `/swarm` command and `swarm` tool. When telling the user to type a command, write `/<name>` (or `/poteto-swarm`). |
| `Grep`, `Glob` | `run_command` with `rg` / `find` (or `/usr/bin/grep` if needed). |
| `Read`, `Edit`, `Write` | `read_file`, `edit_file`, `write_file`. |
| `/loop` | Use Antigravity's `schedule` tool (recurring cron or one-shot timer) or suggest `/goal` for long-running loops. Cursor's `/loop <predicate>` syntax does not exist natively. |
| `create-skill` | Read Antigravity's built-in `agy-customizations` skill (`skills.md` reference) and author `skills/<name>/SKILL.md` directly. |
| `Plan Mode`, `Custom Modes` | Antigravity has `/plan` for planning, but no Cursor Custom Modes (`Option+Enter` persistent skill mode). Invoke `/poteto-mode` per task or keep it active in the current thread. |
| `Project worker` | Map to an isolated `invoke_subagent` worker (`TypeName: "poteto-agent"` or `"self"`, `Workspace: "share"` or `"branch"`). |

## Subagent fields

| Cursor | Antigravity (`invoke_subagent`) |
| --- | --- |
| `subagent_type: generalPurpose` | `TypeName: "self"` |
| `poteto-agent`, `comment-sicko` | `TypeName: "poteto-agent"`, `TypeName: "comment-sicko"`. Note: in Antigravity `agents/poteto-agent.md` uses `model: inherit` (not Opus 5.5), so `poteto-mode`'s remark `"because poteto-agent defaults to Opus 5.5"` does not apply. |
| `readonly: true` | `TypeName: "research"` (read-only sandbox with no network and no MCP servers). When both `subagent_type: generalPurpose` and `readonly: true` are specified (e.g., the `how` skill), **`readonly: true` takes precedence**. If the task needs MCP tools or network access, use `TypeName: "self"` and instruct the subagent not to edit files, then check `git status` afterward. |
| `readonly: false` | `TypeName: "self"` or the named agent. |
| `environment: "cloud"` | `Workspace: "share"` or `Workspace: "branch"` (local worktree/clone isolation). |
| `environment: "local"` | `Workspace: "inherit"` (or omit). |
| `cloud_base_branch: <b>` | Instruct each worker at the top of `Prompt` to fetch without updating shared remote-tracking refs and branch off `FETCH_HEAD` (`git fetch --refmap= origin <b> && git switch -c <unique-worker-branch> FETCH_HEAD`) instead of checking out `<b>` directly, so remote-only pushed branches resolve and parallel `Workspace: "share"` worktrees never collide on `refs/remotes/origin/<b>` locks or the same branch. |
| `run_in_background: true` | Omit (`invoke_subagent` runs in the background by default and notifies on completion). |
| `resume` | Call `send_message` with the existing subagent's `conversationId`. |
| `file_attachments` | Include the absolute file paths in `Prompt`. |

**Do not confuse `poteto-swarm` with Antigravity's `swarm` tool.** When a pstack playbook or `poteto-swarm` fans out work, use `invoke_subagent` (or `run_workflow` for structured fan-out), never the built-in `swarm` tool unless the user explicitly invoked `/swarm`.

## Models

`invoke_subagent` only accepts model tier aliases (`Model: "inherit" | "pro" | "flash" | "flash_lite"`), not cross-vendor model IDs (even though Antigravity itself supports multiple model families in the model picker and `/swarm`). By default, omit `Model` or pass `"inherit"` so every subagent runs on the parent session's model. Use `"flash"` or `"flash_lite"` only when configured in `pstack-models.md` or when the user explicitly opts into a lower tier for mechanical `swarm workers` edits — never silently downgrade verification or review roles.

| Cursor | Antigravity (`invoke_subagent` `Model`) |
| --- | --- |
| `claude-<family>-<version>-<effort>[-fast]` (e.g., `claude-opus-5-5-xhigh-fast`, `claude-fable-5-2-high`) | `inherit` (omit `Model`; use `"pro"` only if the user configured `pro` in `pstack-models.md`). |
| `grok-*`, `gpt-*`, `gemini-*` | `inherit` (omit `Model`). For multi-runner review panels (`interrogate`), diversify by assigning each runner a distinct lens or focus angle; for `arena`, keep the exact same prompt across all Phase B candidates (preserving `arena` Phase A's contract) and note the single-family limitation in the synthesis report. |
| `arena` Phase C cross-judge | **Skip the cross-judge and state that Phase C skipped the judge** in the synthesis report (matching `arena`'s rule when no distinct vendor is available). |
| `auto`, `inherit-parent` | `inherit` (omit `Model`). |
| `swarm workers` | `inherit` by default (`flash` only when configured in `pstack-models.md` for mechanical edits; never downgrade verification or review roles). |
| `pstack-models.mdc` (`~/.cursor/rules/pstack-models.mdc`) | User-level `~/.gemini/config/rules/pstack-models.md` (or `.agents/rules/pstack-models.md`). Never write inside the plugin directory, which is read-only and overwritten on updates. |

## setup-pstack

When running `setup-pstack` in Antigravity:

- **Detect**: Available model tiers for `invoke_subagent` are `inherit`, `pro`, `flash`, and `flash_lite` (plus the `inherit-parent` and `auto` aliases, which map to `inherit`).
- **Defaults**: Map all upstream defaults (`claude-opus-5-5-xhigh-fast`, `claude-opus-5-5-high-fast`, `claude-fable-5-2-high`, `gemini-4-neon-xhigh`) to `inherit` (or `pro` for code/judgment roles when opting into `large` step-up).
- **Budget & effort**: Antigravity uses tier names rather than `-xhigh`/`-high`/`-medium`/`-low` suffixes. In Antigravity, **`medium`** (`inherit` for all roles) matches the skill defaults (tell the user this instead of `large`). Map:
  - `large`: `pro` for code/judgment roles (`feature, refactoring`, `bug-fix`, `perf-issue`, `hillclimb`, `judgment and prose`); `inherit` for panel roles and `swarm workers`.
  - `medium`: `inherit` for all roles (matches the Antigravity skill defaults).
  - `small`: `flash` for `swarm workers` mechanical edits only; keep `inherit` for code, judgment, verification, and review roles (in `poteto-mode`, verification runs at `inherit` even when `swarm workers` is `flash`, unless the user explicitly asks to downgrade verification).
- **Write**: Write `~/.gemini/config/rules/pstack-models.md` with YAML frontmatter `trigger: always_on` (replacing Cursor's `alwaysApply: true`), preserving the `# defaults: 3`, `# budget`, and per-role lines.

## Paths

| Cursor | Antigravity |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/`, `~/.gemini/config/skills/` |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `.agents/plugins/`, `~/.gemini/config/plugins/`, `plugin.json` |
| `.cursor/rules/*.mdc`, always-applied rule | `.agents/rules/*.md`, `~/.gemini/config/rules/*.md` (Antigravity does not load `.mdc` files; use `trigger: always_on` instead of `alwaysApply: true`). |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | Read the local copy `<pstack>/<path>` when it exists inside the plugin instead of fetching from GitHub. Give the user the GitHub URL only when sharing an external link. |
| `agent-transcripts`, `~/.cursor/projects/<slug>/agent-transcripts/` | App: `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`; CLI: `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` (or `$ANTIGRAVITY_APP_DATA_DIR/brain/...`). Read `transcript_full.jsonl` when `transcript.jsonl` contains `truncated_fields`. Current conversation ID is `$ANTIGRAVITY_CONVERSATION_ID`. Because `brain/` is not grouped by workspace, use `$ANTIGRAVITY_PROJECT_ID` with Antigravity's built-in `conversations` skill (`ListConversations` filtered by `projectId`) to avoid reading transcripts from other projects. |

## Cursor-only features

Antigravity has no Cursor Automations, Bugbot runner, Cursor cloud agents, or Cursor built-in PR tool. When a step requires one, output one line: `Skipped in Antigravity: <step>. <reason>.` and continue to the next step without stopping or retrying. Leave a named placeholder if a later step depends on its output.

| Cursor-only features | Antigravity |
| --- | --- |
| Cursor Automations (`cursor.sh/automations`, `cursor.com/automations`, `routines`, `update_state`, `SendToUser`, webhooks) | Skip with the `Skipped in Antigravity:` line. |
| Bugbot | Bugbot comments on a GitHub PR are ordinary review threads; triage them with `gh` CLI. Skip a step that starts, waits for, or configures Bugbot **only when the PR has no Bugbot check or comment**. |
| Cloud Agents (`environment: "cloud"` dashboard / remote VM) | Map `environment: "cloud"` to `Workspace: "share"` / `"branch"`; skip steps that require the Cursor cloud agent dashboard or remote VM itself. |
| `built-in PR tool` | Use `gh` CLI commands (e.g., `gh pr create`, `gh pr view`). Not a skip. |
| `cursor-team-kit` (`control-ui`, `deslop`, `control-cli`) | Map `control-ui` to Antigravity's `browser` subagent (in Antigravity CLI or on business/enterprise accounts, invoke `/browser`); skip `deslop` / `control-cli` if absent or run equivalent local checks. |
