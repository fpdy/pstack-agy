[English](./README.md) | 日本語

# pstack-agy

`pstack-agy` は、[`cursor/plugins` の `pstack`](https://github.com/cursor/plugins/tree/main/pstack)（現在 `v0.15.50`、[`upstream.json`](./upstream.json) にてコミット [`ee0b0d8`](https://github.com/cursor/plugins/commit/ee0b0d82edfc0b352f78943a4703b7866d0f98e6) に固定）を Google Antigravity 向けネイティブプラグインとしてパッケージ化・変換するリポジトリです。

[`dist/pstack/`](./dist/pstack/) に生成されるプラグインには、**59 個のスキル**、**2 個のサブエージェント**（`poteto-agent`、`comment-sicko`）、およびオンデマンド参照用のハーネスアダプタ（[`dist/pstack/docs/harness/antigravity.md`](./dist/pstack/docs/harness/antigravity.md)）が含まれます。

## インストール

本リポジトリをクローンした上で、以下のいずれかの方法で [`dist/pstack/`](./dist/pstack/) を Antigravity に導入します。

### `agy` CLI でインストール（コピー配置）

```bash
agy plugin install ./dist/pstack
```

### ローカル開発用シンボリックリンク

```bash
ln -s "$(pwd)/dist/pstack" ~/.gemini/config/plugins/pstack
```

導入後は `agy plugin list` または Antigravity 内の `customization://pstack` から有効化・確認できます。

## 使い方（クイックスタート）

1. `/setup-pstack` を実行し、推論予算やモデルティアの既定値を選択します。
2. 厳密なエンジニアリングワークフローで作業したいときは `/poteto-mode` を起動します。
3. どのスキルやプレイブックを使うべきか迷ったときは `/poteto-help` を実行します。

全体的な進め方は同梱の [pstack ガイド](./dist/pstack/docs/guide/README.md) を、Cursor 用語と Antigravity の対応関係は [`dist/pstack/docs/harness/antigravity.md`](./dist/pstack/docs/harness/antigravity.md) を参照してください。

## Antigravity 向けの主な調整点と Cursor 版との差異

- **スキル名のリネーム（`swarm` → `poteto-swarm`）**: Antigravity 標準の `/swarm` コマンドおよび `swarm` ツールとの混同・衝突を避けるため、upstream の `skills/swarm/` を `skills/poteto-swarm/`（`/poteto-swarm`）へリネームしています。
- **フラットな `skills/` 構成と `disable-model-invocation`**: 59 スキルをフラットな `skills/` に配置し、upstream の `disable-model-invocation` 設定をそのまま保持しています。Cursor 固有の frontmatter（`icon`、`color`、`paths`）を除去し、Cursor 用語を含む 22 スキルの H1 見出し直下にアダプタ参照行を 1 行注入しています。
- **サブエージェント（`agents/*.md`）の変換**: `poteto-agent.md` と `comment-sicko.md` は `model: inherit`、ワークスペース優先のスキル探索（`.agents/plugins/pstack/` → `~/.gemini/config/plugins/pstack/`）、およびドキュメント記載の組み込みツール許可リストで検証した明示的な `tools` を出力しています。
- **プラットフォーム制約・Cursor 専用機能との差異**:
  - `invoke_subagent` で指定できるモデルは 4 段階のティア（`inherit`、`pro`、`flash`、`flash_lite`）のみのため、`arena` の Phase C（異種ベンダーモデルによる cross-judge）はスキップし、統合レポートにその旨を記載します。
  - `automations/benny/`、Bugbot の起動・待機、Cursor Cloud Agents、`cursor-team-kit` のツール（`/deslop`、`control-cli`）など Cursor 専用機能は対象外またはスキップされます（`control-ui` 相当のブラウザ検証は Antigravity 標準の `browser` サブエージェントで代替します）。

## リポジトリ構成

```text
pstack-agy/
├── README.md                  # 英語版 README
├── README.ja.md               # 日本語版 README（本ファイル）
├── LICENSE                    # 本リポジトリの MIT ライセンス
├── NOTICE                     # Upstream（cursor/plugins）の帰属表示
├── upstream.json              # 固定された upstream リポジトリとコミット SHA
├── adapter/
│   └── antigravity.md         # ハーネスアダプタ原本（dist/pstack/docs/harness/antigravity.md へ配置）
├── scripts/
│   ├── fetch-upstream.mjs     # upstream.json の固定コミットを upstream/ へ取得
│   ├── build.mjs              # upstream/pstack -> dist/pstack 変換と静的検証
│   └── build.test.mjs         # ユニット・回帰テスト（node:test）
└── dist/
    └── pstack/                # 生成された Antigravity ネイティブプラグイン
```

## ビルド・検証・Upstream 追従

### 前提要件

- **Node.js**（ESM、標準モジュールのみ使用・外部 npm 依存なし）
- **`git`**
- **`agy` CLI**（`--require-agy` 指定時以外は任意。`agy plugin validate --strict` で使用）

### コマンド一覧

```bash
# 1. upstream.json に固定されたコミットを ./upstream/ へ取得
node scripts/fetch-upstream.mjs

# 2. ./upstream/pstack から ./dist/pstack をビルド
node scripts/build.mjs
# オプション: --src <dir>  --out <dir>  --check  --require-agy

# 3. ./dist/pstack が最新ビルドと一致するか・静的検証を通るか確認
node scripts/build.mjs --check

# 4. ユニット・回帰テストを実行
node --test scripts/build.test.mjs

# 5. Antigravity 公式バリデータを直接実行
agy plugin validate --strict ./dist/pstack
```

### Upstream 更新への追従手順

1. `./upstream/` を `cursor/plugins` の対象コミットへ更新します。
2. [`upstream.json`](./upstream.json) の `commit` と `committedAt` を更新します。
3. `node scripts/build.mjs` と `node --test scripts/build.test.mjs` を実行します（新しい Cursor 用語・スキル・エージェントが追加された場合は [`adapter/antigravity.md`](./adapter/antigravity.md) や [`scripts/build.mjs`](./scripts/build.mjs) を更新してください）。
4. `git diff dist/pstack` で差分を確認し、コミットします。

## ライセンス・帰属表示

- 本リポジトリは MIT License の下で公開されています（[`LICENSE`](./LICENSE)）。
- Upstream の `pstack` は Copyright (c) 2026 Lauren Tan であり、MIT License が適用されます（[`NOTICE`](./NOTICE) および [`dist/pstack/LICENSE`](./dist/pstack/LICENSE) を参照）。
