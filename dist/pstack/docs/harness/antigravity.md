# pstack in Antigravity

pstack skills use Cursor names. In Antigravity, read this file once per session before you follow a skill, then map each Cursor name with the tables below. `<pstack>` means the plugin root folder that holds `skills/`, `agents/`, and `docs/`. If a Cursor field has no row, drop it and say so. Never pass a field or value the tool schema rejects.

## Tools

| Cursor | Antigravity |
| --- | --- |
| `Task` | `invoke_subagent` |
| `AskQuestion` | `ask_question` when running interactively; otherwise ask in plain text. |
| Open a todolist, or copy steps into the todolist tool | `update_steps` when carrying out a multi-step plan (3+ steps); otherwise keep progress concise in your reply. |
| Run another pstack skill (`/name` or "the **name** skill") | `read_file` on `<pstack>/skills/<name>/SKILL.md` and follow it. The `swarm` skill is renamed to `poteto-swarm` (`<pstack>/skills/poteto-swarm/SKILL.md`) to avoid colliding with Antigravity's built-in `/swarm`. When telling the user to type a command, write `/<name>` (or `/poteto-swarm`). |
| `Grep`, `Glob` | `run_command` with `rg` / `find` (or `/usr/bin/grep` if needed). |
| `Read`, `Edit`, `Write` | `read_file`, `edit_file`, `write_file`. |

## Subagent fields

| Cursor | Antigravity (`invoke_subagent`) |
| --- | --- |
| `subagent_type: generalPurpose` | `TypeName: "self"` |
| `poteto-agent`, `comment-sicko` | `TypeName: "poteto-agent"`, `TypeName: "comment-sicko"` |
| `readonly: true` | `TypeName: "research"` (read-only sandbox with no network and no MCP servers). If the task needs MCP tools or network access, use `TypeName: "self"` and instruct the subagent not to edit files, then check `git status` afterward. |
| `readonly: false` | `TypeName: "self"` or the named agent. |
| `environment: "cloud"` | `Workspace: "share"` or `Workspace: "branch"` (local worktree/clone isolation). |
| `environment: "local"` | `Workspace: "inherit"` (or omit). |
| `cloud_base_branch: <b>` | Instruct the worker at the top of `Prompt` to check out `<b>` first. |
| `run_in_background: true` | Omit (`invoke_subagent` runs in the background by default and notifies on completion). |
| `resume` | Call `send_message` with the existing subagent's `conversationId`. |
| `file_attachments` | Include the absolute file paths in `Prompt`. |

**Do not confuse `poteto-swarm` with Antigravity's `swarm` tool.** When a pstack playbook or `poteto-swarm` fans out work, use `invoke_subagent` (or `run_workflow` for structured fan-out), never the built-in `swarm` tool unless the user explicitly invoked `/swarm`.

## Models

`invoke_subagent` accepts only `Model: "inherit" | "pro" | "flash" | "flash_lite"`.

| Cursor | Antigravity (`invoke_subagent` `Model`) |
| --- | --- |
| `claude-<family>-<version>-<effort>[-fast]` (e.g., `claude-opus-5-5-xhigh-fast`, `claude-fable-5-2-high`) | `inherit` (or `pro` when explicitly stepping up). |
| `grok-*`, `gpt-*`, `gemini-*` | `inherit` (omit `Model` or pass `"inherit"`). Antigravity runs a single model family per session; when a cross-vendor panel or cross-judge runs on the parent family, note that single-family fallback in one line in your report. |
| `auto`, `inherit-parent` | `inherit` (omit `Model`). |
| `swarm workers` / mechanical edits / verification | `flash` (or `flash_lite` for trivial single-purpose work). |
| `pstack-models.mdc` (`~/.cursor/rules/pstack-models.mdc`) | User-level `~/.gemini/config/rules/pstack-models.md` (or `.agents/rules/pstack-models.md`). Never write inside the plugin directory, which is read-only and overwritten on updates. |

## setup-pstack

When running `setup-pstack` in Antigravity:

- Available model tiers are `inherit`, `pro`, `flash`, and `flash_lite` (not Cursor model slugs).
- Write user preferences to `~/.gemini/config/rules/pstack-models.md` with YAML frontmatter `trigger: always_on`, rather than `~/.cursor/rules/pstack-models.mdc` or the plugin's own directory.

## Paths

| Cursor | Antigravity |
| --- | --- |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/`, `~/.gemini/config/skills/` |
| `~/.cursor/plugins/`, `.cursor-plugin/plugin.json` | `~/.gemini/config/plugins/`, `.agents/plugins/`, `plugin.json` |
| `.cursor/rules/*.mdc`, always-applied rule | `.agents/rules/*.md`, `~/.gemini/config/rules/*.md` (Antigravity does not load `.mdc` files). |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | Read the local copy `<pstack>/<path>` when it exists inside the plugin instead of fetching from GitHub. Give the user the GitHub URL only when sharing an external link. |
| `agent-transcripts`, `~/.cursor/projects/<slug>/agent-transcripts/` | `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` |

## Cursor-only features

Antigravity has no Cursor Automations, Bugbot runner, Cursor cloud agents, or Cursor built-in PR tool. When a step requires one, output one line: `Skipped in Antigravity: <step>. <reason>.` and continue to the next step without stopping or retrying. Leave a named placeholder if a later step depends on its output.

| Cursor-only features | Antigravity |
| --- | --- |
| Cursor Automations (`cursor.sh/automations`, `cursor.com/automations`, `update_state`, webhooks) | Skip with the `Skipped in Antigravity:` line. |
| Bugbot | Read existing Bugbot PR comments with `gh` CLI; skip steps that start, wait for, or configure Bugbot. |
| Cloud Agents (`environment: "cloud"` dashboard / remote VM) | Map `environment: "cloud"` to `Workspace: "share"` / `"branch"`; skip steps that require the Cursor cloud agent dashboard or remote VM itself. |
| `built-in PR tool` | Use `gh` CLI commands (e.g., `gh pr create`, `gh pr view`). Not a skip. |
| `cursor-team-kit` (`control-ui`, `deslop`, `control-cli`) | Map `control-ui` to Antigravity's `browser` subagent; skip `deslop` / `control-cli` if absent or run equivalent local checks. |
