# pstack-agy 設計ドキュメント

`cursor/plugins` の `pstack` を Google Antigravity 向けネイティブプラグインとして Port するための設計書。
本家の `scripts/generate-pstack-harness-trees.mjs`（Claude Code 向け変換）と同様の生成パイプライン方式を採用し、コンテキスト消費と誤発火を抑えつつ upstream の更新へ継続的に追従できる構成を定義する。

---

## 1. 概要・目的とスコープ

### 1.1 Upstream の構成と特徴

- Upstream: `https://github.com/cursor/plugins/tree/main/pstack`
- 実体: `plugin.json`、`skills/`（59 個）、`agents/`（2 個：`poteto-agent.md`, `comment-sicko.md`）、`docs/guide/`
- **MCP サーバーおよび Hooks への依存なし**（`automations/benny/` は Cursor Automations 専用の別枠機能）

### 1.2 目的

1. Antigravity のプラグイン仕様（`~/.gemini/config/plugins/pstack/`）に適合したバンドルを自動生成する。
2. プラグインの有効/無効を Antigravity UI（`customization://pstack`）および CLI（`agy plugin`）から 1 単位で切り替えられるようにする。
3. Upstream の `pstack` 更新を変換スクリプトの再実行のみで取り込めるようにする。

### 1.3 スコープ外・Cursor との既知の差異

以下の機能は Antigravity 側のプラットフォーム制約により Cursor と完全同等にはならず、設計上の前提として割り切る。

- **異種ベンダーモデル混在のクロスジャッジ**:
  - `pstack` 本家は Opus 5.5 / Fable 5.2 / Gemini 4 Neon をサブエージェント単位で混在させるが、Antigravity の `invoke_subagent` で指定できる `Model` は `inherit` / `pro` / `flash` / `flash_lite` の 4 段階のみ（Antigravity 本体自体はモデルピッカーや `/swarm` で複数モデル系を扱えるが、`invoke_subagent` のパラメータがティア指定のみ）。
  - `arena` の Phase C（cross-judge）は `arena/SKILL.md` の仕様（「親と別ベンダーのモデルが使えない場合はスキップしてその旨を記載」）に従い、スキップして合成レポートに明記する。`interrogate` 等のレビューパネルは `inherit` で動作させる。
- **Cursor 専用機能**:
  - `automations/benny/`（Cursor Automations 連携）、Bugbot の起動・待機・設定、Cursor Cloud Agents（`environment: "cloud"` の専用 VM 管理）はスキップ扱いとする（PR 上の既存コメントを `gh` で読む、ローカル worktree として `Workspace: "share"` / `"branch"` を使う代替は可）。
- **別プラグイン `cursor-team-kit` への依存**:
  - `poteto-mode` が参照する `/deslop`、`control-ui`、`control-cli` は `pstack` 本体に含まれない。`control-ui` 相当のブラウザ検証は Antigravity 標準の `browser` サブエージェントで代替する。

---

## 2. スキル配置と `disable-model-invocation` の仕様整理

### 2.1 Antigravity のスキル仕様と本家仕様との整合

- Antigravity のプラグイン仕様（`https://antigravity.google/docs/build-plugins#agent-skills`）では、`SKILL.md` frontmatter の `disable-model-invocation: true` が**正式にサポートされている**（ビルトインスキル `native_swarm/SKILL.md` でも利用されており、`true` のスキルは毎ターンのシステムプロンプト `<skills>` カタログから除外され、モデルによる自動発火が抑制される）。
- そのため、`skills/` と非公開ディレクトリ（`catalog/` 等）に分離する構成や独自の公開ホワイトリスト管理は不要であり、**本家と同じフラットな `skills/` 構成（59 スキルをそのまま配置）を採用する**。
- **本家仕様への準拠**:
  - 各スキルの `disable-model-invocation` 設定は本家の記述をそのまま維持する（強制付与も削除もしない）。
  - `disable-model-invocation: true` のスキルはモデルの `<skills>` カタログには並ばないが、ユーザーの `/` スラッシュコマンド補完メニューには表示される（59 個すべてが補完候補に出る挙動は本家 Cursor / Claude Code と同等であり許容する）。
  - Cursor 固有の frontmatter フィールド（`icon`, `color`, `paths`）のみビルド時に除去する（`typescript-best-practices` の `paths:` は Antigravity の `SKILL.md` で無視されるため削除し、`rules/` の `trigger: glob` への自動変換は `disable-model-invocation: true` の手動呼び出し意図を変えるため行わない）。

### 2.2 ビルトインスキル `/swarm` との混同・衝突回避

Antigravity のビルトインスキルと `pstack` の 59 スキルを突合すると、**`swarm` のみが名前一致する**（Antigravity ビルトイン `native_swarm/SKILL.md` の `name` が `swarm`）。

`docs/customization-discovery` ではプラグイン由来スキルは `<plugin>:<skill>` で名前衝突しないと記載されている一方、`docs/build-plugins` / `docs/plugins` および実機のシステムプロンプト・スラッシュコマンド補完ではプラグインスキルも接頭辞なしの `/<name>` として公開される挙動が見られる。また、同名のビルトイン `/swarm` コマンドや `swarm` ツールとの取り違え（エージェントが `poteto-swarm` スキル手順の代わりにビルトイン `swarm` ツールを誤起動するリスク）を防ぐ目的もあるため、ビルド時に以下のリネームを行う。

1. ディレクトリを `skills/swarm/` → `skills/poteto-swarm/` へリネームする。
2. `skills/poteto-swarm/SKILL.md` の frontmatter `name` を `poteto-swarm` に書き換える。
3. 全 `.md` ファイル内のスキル参照（`../swarm/`、`` `/swarm` ``、`the **swarm** skill`、および独立したスキル名参照 `**swarm**`）を `poteto-swarm` へ置換する。
   - **注意**: モデル設定ロール名である `swarm workers`（`poteto-mode` や `setup-pstack` 内の記述）や一般名詞の swarm は誤って置換しないよう境界・文脈を限定する。

---

## 3. リポジトリ構成と生成プラグイン構造

### 3.1 `pstack-agy` リポジトリ構成

```text
pstack-agy/
├── DESIGN.md                  # 本設計書
├── NOTICE                     # upstream (cursor/plugins, MIT) の派生元表示
├── upstream.json              # upstream 取得元リポジトリ・固定コミットハッシュ
├── adapter/
│   └── antigravity.md         # Antigravity 用ツール・パス・モデル対応表（生成先: docs/harness/antigravity.md）
├── scripts/
│   ├── build.mjs              # upstream pstack -> dist/pstack 変換 & 静的検証スクリプト
│   ├── build.test.mjs         # node:test によるユニット・回帰テスト
│   └── fetch-upstream.mjs     # upstream.json の固定コミットを取得するスクリプト
├── upstream/                  # .gitignore 対象（upstream.json の commit を取得する作業キャッシュ）
└── dist/
    └── pstack/                # 生成された Antigravity ネイティブプラグイン一式
```

### 3.2 生成されるプラグイン構造（`dist/pstack/` → `~/.gemini/config/plugins/pstack/`）

```text
dist/pstack/
├── plugin.json                # Antigravity スキーマ準拠のマニフェスト（logo 指定含む）
├── README.md                  # Antigravity 向け導入手順を追記したドキュメント
├── LICENSE
├── assets/
│   └── logo.png               # upstream/pstack/assets/logo.png から同梱（512x512）
├── agents/
│   ├── poteto-agent.md        # AGY 向け frontmatter・パス探索先へ変換済み
│   └── comment-sicko.md       # AGY 向け frontmatter へ変換済み
├── skills/                    # 本家と同じフラット構成（59 スキル）
│   ├── poteto-mode/
│   │   ├── SKILL.md           # H1 直下にアダプタ参照行を注入、poteto-swarm 参照へ置換済み
│   │   ├── playbooks/
│   │   ├── references/
│   │   ├── scripts/
│   │   └── worker.md
│   ├── poteto-swarm/          # ★ upstream の skills/swarm/ からリネーム
│   │   └── SKILL.md           # name: poteto-swarm
│   ├── unslop/SKILL.md
│   ├── why/SKILL.md
│   └── ...
└── docs/
    ├── guide/                 # リンク切れ防止のため同梱
    └── harness/
        └── antigravity.md     # ★ adapter/antigravity.md から配置（必要時のみオンデマンド読込）
```

### 3.3 `plugin.json` のフィールド制約

Antigravity の公式プラグインスキーマ（`https://antigravity.google/schemas/v1/plugin.json`）では `additionalProperties: false` が指定されており、未知のトップレベルフィールドはローダーで無視（または `agy plugin validate` で警告）される。

upstream の `plugin.json` から以下の公式対応フィールドを抽出・整形して出力し、Cursor 固有フィールド（`category`, `tags`, `agents` 等）は除外する。

- `$schema`: `"https://antigravity.google/schemas/v1/plugin.json"` へ差し替え
- `name`: `"pstack"`
- `displayName`: `"pstack"`
- `version`: upstream から継承
- `description`: upstream から継承
- `author`: upstream から継承
- `homepage`: upstream から継承
- `repository`: upstream から継承（文字列 URL）
- `license`: upstream から継承
- `keywords`: upstream から継承
- `logo` / `suggestedPrompts`（最大 3 件）: 同梱・設定する場合のみ出力

---

## 4. Antigravity アダプタ設計（`docs/harness/antigravity.md`）

### 4.1 オンデマンド参照方式の採用（`rules/AGENTS.md` を使わない理由）

プラグインの `rules/AGENTS.md` にアダプタを置くと、**pstack を使わない通常会話でも毎ターン常時ロードされ、Rules Budget（20,000 トークン）を消費する**。

本家 `scripts/generate-pstack-harness-trees.mjs` が Claude Code 向けアダプタを `docs/harness/claude-code.md` に配置し、Cursor 用語を含む `SKILL.md` の H1 直下に参照 1 行を自動注入しているのと同様に、本設計でも **`adapter/antigravity.md` を `dist/pstack/docs/harness/antigravity.md` へ配置し、対象 `SKILL.md` の H1 直下に以下を注入する**。

```markdown
In Antigravity, read [the Antigravity adapter](../../docs/harness/antigravity.md) once per session before you follow this skill. It maps the Cursor names in pstack skills to Antigravity.
```

これにより、通常会話のコンテキスト消費をゼロに保ちつつ、スキル本文の Cursor 用語を無理に全置換せず安全にマッピングできる。

### 4.2 ツール対応表

| pstack (Cursor) | Antigravity |
| :--- | :--- |
| `Task` | `invoke_subagent` |
| `AskQuestion` | `ask_question`（非対話環境でない限り使用。使えない場合はテキストで質問） |
| `todolist` / `todo list` | `update_steps`（3 ステップ以上の計画時） |
| 他スキル呼び出し（`/name` または `the **name** skill`） | `read_file` で `<pstack>/skills/<name>/SKILL.md` を読んで従う（`swarm` は `poteto-swarm` を読む。ユーザーに案内する際は `/<name>`） |
| `Grep`, `Glob` | `run_command` 内の `rg` / `find` |
| `Read`, `Edit`, `Write` | `read_file`, `edit_file`, `write_file` |
| `/loop` | `schedule` ツール（定期 cron / ワンショットタイマー）または `/goal` を案内（Cursor の `/loop <predicate>` 構文は非対応） |
| `create-skill` | Antigravity ビルトイン `agy-customizations` スキルを参照して `skills/<name>/SKILL.md` を作成 |
| `Plan Mode` / `Custom Modes` | `/plan` で代替（Cursor の `Option+Enter` 常駐 Custom Mode は非対応のためタスクごとに `/poteto-mode` を呼ぶ） |
| `Project worker` | 隔離された `invoke_subagent` ワーカー（`TypeName: "poteto-agent"` または `"self"`, `Workspace: "share"` / `"branch"`） |

### 4.3 サブエージェント対応表

| pstack (Cursor) | Antigravity (`invoke_subagent`) |
| :--- | :--- |
| `subagent_type: "generalPurpose"` | `TypeName: "self"` |
| `subagent_type: "poteto-agent"` | `TypeName: "poteto-agent"`（プラグイン同梱 `agents/poteto-agent.md`、`model: inherit` のため `poteto-mode` の Opus 5.5 既定注記は非該当） |
| `subagent_type: "comment-sicko"` | `TypeName: "comment-sicko"`（プラグイン同梱 `agents/comment-sicko.md`） |
| `readonly: true` | `TypeName: "research"`（`generalPurpose` と併記時は `readonly: true` 優先。MCP/ネットワークが必要な場合のみ `self` + 編集禁止指示 + `git status` 確認） |
| `readonly: false` | `TypeName: "self"` または対象エージェント |
| `environment: "cloud"` | `Workspace: "share"` または `"branch"`（ローカルで worktree / クローン隔離） |
| `environment: "local"` | `Workspace: "inherit"`（省略可） |
| `cloud_base_branch: <b>` | 並列 worktree 間の ref ロック競合やリモート専用ブランチ失敗を防ぐため、`git fetch --refmap= origin <b> && git switch -c <unique-worker-branch> FETCH_HEAD` で派生ブランチを作成するよう指示 |
| `run_in_background: true` | 省略（`invoke_subagent` はデフォルトでバックグラウンド実行） |
| `resume` | 既存の `conversationId` に対して `send_message` を呼ぶ |
| `file_attachments` | `Prompt` 内に絶対パスを記載する |

> [!WARNING]
> **Antigravity ビルトイン `swarm` ツールとの混同禁止**:
> `pstack` 内の `poteto-swarm`（旧 `swarm`）スキルやプレイブックの並列ファンアウト指示を実行する際、Antigravity の `swarm` ツール（明示的な `/swarm` 指示なしでの呼び出しが禁止されている）を呼ばないこと。必ず `invoke_subagent`（または `run_workflow`）で並列実行する。

### 4.4 モデルマッピング規約

`invoke_subagent` の `Model` に渡せる値は `inherit` / `pro` / `flash` / `flash_lite` の 4 段階のみであるため、すべてのロールの既定値を `inherit`（`invoke_subagent` の既定と一致）とし、検証・レビュー役を暗黙に `flash` へ落とさない。

| pstack の指定 | Antigravity (`invoke_subagent` の `Model`) | 備考 |
| :--- | :--- | :--- |
| `claude-*`（`xhigh` / `high` 等すべて） | `inherit`（省略可） | `pstack-models.md` で `pro` 指定時のみ `pro` |
| `grok-*`, `gpt-*`, `gemini-*` | `inherit`（省略可） | `interrogate` 等のレビューパネル時は観点分散で多様化。`arena` は Phase A の同一プロンプト契約を保ち、同系統実行を合成レポートに注記 |
| `arena` Phase C cross-judge | 実行せずスキップ | `arena/SKILL.md` の規則に従い、スキップした旨を合成レポートに明記 |
| `auto` / `inherit-parent` | `inherit`（省略可） | 親セッションモデルをそのまま使用 |
| `swarm workers` | 既定 `inherit`（`pstack-models.md` 指定時のみ `flash`） | 機械的編集専用。検証・レビュー役には `flash` を自動適用しない |
| `pstack-models.mdc`（`~/.cursor/rules/pstack-models.mdc`） | ユーザー設定領域の `~/.gemini/config/rules/pstack-models.md`（プラグイン内は更新で上書きされるため保存先にしない） |

### 4.5 パス・トランスクリプト・ルール・`setup-pstack` 対応表

| pstack (Cursor) | Antigravity |
| :--- | :--- |
| `~/.cursor/plugins/` | `.agents/plugins/`, `~/.gemini/config/plugins/` |
| `.cursor/skills/`, `~/.cursor/skills/` | `.agents/skills/`, `~/.gemini/config/skills/` |
| `.cursor/rules/*.mdc` / always-applied rule | `.agents/rules/*.md` / `~/.gemini/config/rules/*.md`（`alwaysApply: true` の代わりに `trigger: always_on` を使用） |
| `pstack-models.mdc`（`~/.cursor/rules/pstack-models.mdc`） | ユーザー設定領域の `~/.gemini/config/rules/pstack-models.md`（`/setup-pstack` 実行時のみ生成される十数行のルールであり、upstream の設計に合わせて意図的に `trigger: always_on` とする） |
| `~/.cursor/projects/<slug>/agent-transcripts/` | App: `~/.gemini/antigravity/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` / CLI: `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/transcript.jsonl`（または `$ANTIGRAVITY_APP_DATA_DIR/brain/...`）。省略行がある場合は `transcript_full.jsonl` を参照。現在会話は `$ANTIGRAVITY_CONVERSATION_ID`、他プロジェクト除外は `$ANTIGRAVITY_PROJECT_ID` と `conversations` スキルの `ListConversations` を併用する |
| `https://github.com/cursor/plugins/blob/main/pstack/<path>` | プラグイン内にファイルが存在する場合は `<pstack>/<path>` を優先してローカル参照する |

- **`setup-pstack` の扱い**: `setup-pstack` を実行する場合、検出可能なモデルティアは `inherit` / `pro` / `flash` / `flash_lite`（および `inherit-parent` / `auto`）とし、Antigravity では **`medium`（全ロール `inherit`）がスキル既定値にあたる**旨を案内する（`large` は実装・判断ロールを `pro` に引き上げ、`small` は機械的 `swarm workers` のみ `flash`・検証/レビュー役は `inherit` 維持）。設定は `~/.gemini/config/rules/pstack-models.md`（frontmatter `trigger: always_on`）へ書き出す。

### 4.6 Cursor 固有機能の扱い

- **Cursor Automations / Cloud Agents 管理**:
  - 実行不可のため `Skipped in Antigravity: <step>. <reason>.` を 1 行出力して次へ進む。
- **Bugbot**:
  - PR の既存 Bugbot コメントは `gh` CLI で確認・対応する。Bugbot の起動・待機・設定ステップは **PR に Bugbot の check もコメントも存在しない場合のみ**スキップする。
- **built-in PR tool**:
  - `gh pr create` 等の CLI コマンドで実行する（スキップ対象ではない）。
- **`control-ui`（`cursor-team-kit`）**:
  - Antigravity 標準の `browser` サブエージェントへ読み替えて検証する。
- **`deslop` / `control-cli`（`cursor-team-kit`）**:
  - 未導入の場合はスキップを明記するか、同等のローカル検査コマンドで代替する。

---

## 5. `agents/*.md` の変換仕様

Antigravity のカスタムサブエージェント仕様（`https://antigravity.google/docs/build-plugins#subagents` および `https://antigravity.google/docs/subagents`）に合わせるため、`agents/poteto-agent.md` と `agents/comment-sicko.md` を以下の通り変換する。

### 5.1 共通の frontmatter 調整

- `subagent: true` と `mainAgent: false` を明示する。
  - Antigravity では `mainAgent` のデフォルトが `true` のため、無指定だと `poteto-agent` や `comment-sicko` が App/CLI のプライマリエージェント選択 UI（`/agents`）に露出してしまうのを防ぐ。
- **`tools` フィールドの扱い**:
  - Antigravity の公式ドキュメント間で `tools` 省略時のデフォルト挙動に記述揺れがあり（`build-plugins` は全ツール、`subagents` は `[]`、同梱 `migrate-agent-settings` スキルは「省略すると読み取り専用の小さなセットになるため必ず明示せよ」）、かつ存在しないツール名を記載するとサブエージェントがハングする既知の不具合が報告されている。
  - そのため、`tools` は省略せず、ドキュメントで確認された組み込みツール名のみを含む許可リスト（`ALLOWED_AGENT_TOOLS`）で検証済みの最小有効ツールセットを明示的に出力する（実環境へのプラグイン導入後のライブサブエージェント起動確認は別途運用確認事項として残す）。

### 5.2 `poteto-agent.md` の変換

1. Cursor 固有フィールド `is_background: true` を削除する。
2. `model: claude-opus-5-5-xhigh-fast` を `model: inherit` に書き換える。
3. `tools: [read_file, edit_file, write_file, run_command, manage_task, search_web]` を明示する。
4. 本文中の探索パスとバージョン比較ロジック（`~/.cursor/plugins/` および `.cursor-plugin/plugin.json`）を、Antigravity の優先順位に従ってワークスペース先行（`.agents/plugins/pstack/skills/poteto-mode/SKILL.md` → `~/.gemini/config/plugins/pstack/skills/poteto-mode/SKILL.md`）に書き換え、置換漏れを静的検証で検出する。

### 5.3 `comment-sicko.md` の変換

1. frontmatter に `subagent: true` / `mainAgent: false` を追加する。
2. コメント削除と diff 作成（`no-comments/SKILL.md` の実運用）に必要な `tools: [read_file, edit_file, run_command, manage_task]` を明示する。
3. 未知の `agents/*.md` が upstream に追加された場合はビルド時検証でエラーとして検出し、無変換の素通りを防ぐ。

---

## 6. 変換スクリプト（`scripts/build.mjs`）の仕様と静的検証

本家の `scripts/generate-pstack-harness-trees.mjs` を参考に、Node.js（標準モジュールのみ）で冪等にビルド・検証できるスクリプトを実装する。

### 6.1 CLI インターフェース

```bash
# ビルド実行（upstream ディレクトリを指定、またはデフォルト ./upstream/pstack）
node scripts/build.mjs --src <path-to-upstream-pstack>

# CI / 差分確認用チェックモード（書き込みせず検証のみ）
node scripts/build.mjs --src <path-to-upstream-pstack> --check
```

### 6.2 変換パイプライン

1. **スキルのコピーと `swarm` リネーム**:
   - `skills/` 配下の全 59 スキルを `dist/pstack/skills/` へコピーする。その際 `skills/swarm/` は `skills/poteto-swarm/` へリネームする。
   - 各 `SKILL.md` の frontmatter から Cursor 固有フィールド（`icon`, `color`, `paths`）を削除する（`disable-model-invocation` は upstream の値をそのまま保持）。
   - `skills/poteto-swarm/SKILL.md` の frontmatter `name` を `poteto-swarm` に更新する。
2. **スキル間参照（`swarm` → `poteto-swarm`）の書き換え**:
   - 全 `.md` ファイル内の `../swarm/`、`` `/swarm` ``、`the **swarm** skill` 等を `poteto-swarm` へ置換する（`swarm workers` 等のモデル設定ロール名は置換対象外とする）。
3. **アダプタ参照行の注入**:
   - 本家の `TERMS` + `ROUTE_KEY` 相当の判定ロジックを実行し、Cursor 用語を含むスキルの `SKILL.md` の H1 見出し直下に `docs/harness/antigravity.md` への参照 1 行を注入する（`../../docs/harness/antigravity.md`）。
4. **`agents/` と `worktree-audit.sh` の変換**:
   - §5 のルールに従って `agents/poteto-agent.md` および `agents/comment-sicko.md` を変換し `dist/pstack/agents/` へ出力する。
   - `skills/poteto-mode/scripts/worktree-audit.sh` のトランスクリプト探索先を Antigravity App/CLI の `brain` ディレクトリ（`$ANTIGRAVITY_APP_DATA_DIR/brain`, `~/.gemini/antigravity-cli/brain`）優先＋Cursor フォールバックへ書き換える。
5. **固定資産・マニフェスト出力**:
   - `adapter/antigravity.md` を `dist/pstack/docs/harness/antigravity.md` へコピー。
   - `assets/logo.png` を同梱し、`plugin.json` から許可フィールドのみを抽出・`$schema` / `logo` を設定して出力。
   - `docs/guide/`, `README.md`（Antigravity 導入手順を追記）, `LICENSE` をコピーし、範囲外（`automations/` 等）へのリンクは本家同様 GitHub URL へ変換する。
   - 出力時は `--out` の安全検証（`/`・`$HOME`・リポジトリルート・`src` 祖先を拒否）を行った上で一時ディレクトリに生成し、`agy plugin validate --strict` 成功後に原子的に置換する。

### 6.3 静的検証（`--check` およびビルド時検証）

ビルドの最後に以下を自動検証し、エラーが 1 件でもあれば終了コード 1 で失敗させる（`description > 1,024` 文字や `skills/` 直下の非スキルエントリは `WARN` を出力する）。

1. **リンク切れチェック**: `dist/pstack/` 内のすべての `.md` の相対リンクが `dist/pstack/` 内に実在すること。
2. **スキル名整合性・衝突チェック**:
   - 各 `SKILL.md` の frontmatter `name` がディレクトリ名と一致し、`^[a-z0-9]+(?:-[a-z0-9]+)*$`（64 文字以内）を満たすこと。
   - すべてのスキル名が Antigravity のビルトインスキル名（`swarm` 等）と衝突していないこと。
3. **サイズ制限チェック**:
   - 各 `SKILL.md` の `description` が推奨上限（1,024 文字）を大きく超えていないか、本文がプリロード上限（24 KB）を超過していないかを警告/検査する。
4. **Cursor 用語カバレッジチェック**:
   - 本家の `TERMS` 正規表現リスト（`cloud_base_branch`, `grok-`, `gpt-`, `inherit-parent`, `built-in PR tool`, `/loop`, `create-skill`, `Plan Mode`, `Project worker` 含む）＋ `ROUTE_KEY` を用い、定義済み `TERMS`・`ROUTE_KEY` リストに対する `docs/harness/antigravity.md` 対応表の網羅性を保証する（upstream の `generate-pstack-harness-trees.mjs` 側で `TERMS` が増えた場合もエラーで検出）。
5. **マニフェスト検証**:
   - `dist/pstack/plugin.json` に Antigravity 非対応のトップレベルフィールドが混入していないこと。
6. **Antigravity 公式バリデータ検証**:
   - `agy plugin validate --strict ./dist/pstack` を実行し、エラー・警告がゼロであることを確認する（`agy` が存在する環境 / CI で実行）。

---

## 7. 導入・運用・Upstream 追従フロー

### 7.1 ローカル導入（Antigravity へのインストール）

ビルド済みの `dist/pstack/` を Antigravity へ導入する。

- **公式 CLI でインストールする場合（コピー配置）**:
  ```bash
  agy plugin install ./dist/pstack
  ```
- **開発中にシンボリックリンクで即時反映させる場合**:
  ```bash
  ln -s "$(pwd)/dist/pstack" ~/.gemini/config/plugins/pstack
  ```

配置後、Antigravity の Customizations 画面（`customization://pstack`）または `agy plugin list` で認識・有効化され、次ターンからスキル群および `agents/` が利用可能になる。

### 7.2 Upstream 更新への追従手順

1. 初回またはピン留め再現時は `node scripts/fetch-upstream.mjs` で `upstream.json` に固定されたコミットを `upstream/` へチェックアウトする。upstream を最新 `main` へ進める場合は `upstream/` を更新した上で `upstream.json` の `commit` と `committedAt` を更新する。
2. `node scripts/build.mjs` を実行して `dist/pstack/` を再生成する。
3. 静的検証・`node --test scripts/build.test.mjs`・`agy plugin validate --strict ./dist/pstack` が通ることを確認する（新スキルや新 Cursor 用語、未知の `agents/*.md` が追加されていれば `adapter/antigravity.md` や `scripts/build.mjs` を更新して再ビルド）。
4. `git diff dist/pstack` で差分を確認し、コミットする。
