[English](./README.md) | 日本語

# pstack-agy

`pstack-agy` は、[`cursor/plugins` の `pstack`](https://github.com/cursor/plugins/tree/main/pstack) を Google Antigravity 向けネイティブプラグインとしてパッケージ化・変換するリポジトリです。固定している upstream のコミットは [`upstream.json`](./upstream.json) に記録しています。

[`dist/pstack/`](./dist/pstack/) に生成されるプラグインには、**60 個のスキル**、**2 個のサブエージェント**（`poteto-agent`、`comment-sicko`）、およびオンデマンド参照用のハーネスアダプタ（[`dist/pstack/docs/harness/antigravity.md`](./dist/pstack/docs/harness/antigravity.md)）が含まれます。

## インストール

本リポジトリをクローンした上で、`agy` CLI から [`dist/pstack/`](./dist/pstack/) を Antigravity に導入します。

```bash
agy plugin install ./dist/pstack
```

導入後は `agy plugin list` または Antigravity 内の `customization://pstack` から有効化・確認できます。

### 更新（再インストール）

`agy plugin install` はプラグインを `~/.gemini/config/plugins/pstack` にコピー配置します。リポジトリの更新を取り込んだ後は、一度アンインストールしてから再インストールして反映してください。

```bash
git pull
agy plugin uninstall pstack
agy plugin install ./dist/pstack
```

> **注意:** `~/.gemini/config/plugins/pstack` を `./dist/pstack` へのシンボリックリンクにしないでください。スキル候補の検出までは通りますが、`read_file` の保護境界ルールにより `~/.gemini/config/plugins/` 外へのシンボリックリンク経由の読み込みが拒否され、`SKILL.md` を読めなくなります。

## 使い方（クイックスタート）

1. `/setup-pstack` を実行し、推論予算やモデルティアの既定値を選択します。
2. 厳密なエンジニアリングワークフローで作業したいときは `/poteto-mode` を起動します。
3. どのスキルやプレイブックを使うべきか迷ったときは `/poteto-help` を実行します。

全体的な進め方は同梱の [pstack ガイド](./dist/pstack/docs/guide/README.md) を、Cursor 用語と Antigravity の対応関係は [`dist/pstack/docs/harness/antigravity.md`](./dist/pstack/docs/harness/antigravity.md) を参照してください。

## Antigravity 向けの主な調整点と Cursor 版との差異

- **スキル名のリネーム（`swarm` → `poteto-swarm`）**: Antigravity 標準の `/swarm` コマンドおよび `swarm` ツールとの混同・衝突を避けるため、upstream の `skills/swarm/` を `skills/poteto-swarm/`（`/poteto-swarm`）へリネームしています。
- **フラットな `skills/` 構成と `disable-model-invocation`**: 60 スキルをフラットな `skills/` に配置し、upstream の `disable-model-invocation` 設定をそのまま保持しています。Cursor 固有の frontmatter（`icon`、`color`、`paths`）を除去し、Cursor 用語を含む 23 スキルの H1 見出し直下にアダプタ参照行を 1 行注入しています。
- **サブエージェント（`agents/*.md`）の変換**: `poteto-agent.md` と `comment-sicko.md` は `model: inherit`、ワークスペース優先のスキル探索（`.agents/plugins/pstack/` → `~/.gemini/config/plugins/pstack/`）、およびドキュメント記載の組み込みツール許可リストで検証した明示的な `tools` を出力しています。
- **プラットフォーム制約・Cursor 専用機能との差異**:
  - `invoke_subagent` で指定できるモデルは 4 段階のティア（`inherit`、`pro`、`flash`、`flash_lite`）のみのため、`arena` の Phase C（異種ベンダーモデルによる cross-judge）はスキップし、統合レポートにその旨を記載します。
  - `automations/benny/`、Bugbot の起動・待機、Cursor Cloud Agents、`cursor-team-kit` のツール（`/deslop`、`control-cli`）など Cursor 専用機能は対象外またはスキップされます（`control-ui` 相当のブラウザ検証は Antigravity 標準の `browser` サブエージェントで代替します）。

## リポジトリ構成

```text
pstack-agy/
├── .github/workflows/
│   ├── ci.yml                 # PR と main でビルド確認・テストを実行
│   └── upstream-sync.yml      # 毎日 upstream のドリフトを確認し Draft PR を作成
├── README.md                  # 英語版 README
├── README.ja.md               # 日本語版 README（本ファイル）
├── LICENSE                    # 本リポジトリの MIT ライセンス
├── NOTICE                     # Upstream（cursor/plugins）の帰属表示
├── upstream.json              # 固定された upstream リポジトリとコミット SHA
├── adapter/
│   └── antigravity.md         # ハーネスアダプタ原本（dist/pstack/docs/harness/antigravity.md へ配置）
├── scripts/
│   ├── fetch-upstream.mjs     # upstream.json の固定コミットを upstream/ へ取得
│   ├── sync-upstream.mjs      # pstack/ に変更があれば固定コミットを upstream HEAD へ更新
│   ├── build.mjs              # upstream/pstack -> dist/pstack 変換と静的検証
│   ├── build.test.mjs         # ユニット・回帰テスト（node:test）
│   └── sync-upstream.test.mjs # sync-upstream.mjs のテスト（node:test）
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
node --test scripts/build.test.mjs scripts/sync-upstream.test.mjs

# 5. Antigravity 公式バリデータを直接実行
agy plugin validate --strict ./dist/pstack
```

### Upstream 更新への追従手順

[`.github/workflows/upstream-sync.yml`](./.github/workflows/upstream-sync.yml) が毎日 06:17（JST）と手動実行時に動きます。`cursor/plugins` の `pstack/` または `scripts/generate-pstack-harness-trees.mjs` に変更があると、`upstream-sync` ブランチから **Draft** PR を作成または更新します。PR には新しい固定コミット、再ビルドした `dist/pstack`、upstream のコミット一覧、チェック結果が含まれます。`cursor/plugins` のそれ以外のコミットでは PR は作られません。ビルドやテストが失敗した場合も、`needs-adapter` ラベルと失敗時の出力を付けて PR を作成します。

Ready for review への変更とマージは手動で行います。

1. PR 本文と `dist/pstack` の差分を確認します。チェックが失敗している場合は、`upstream-sync` ブランチ上で [`adapter/antigravity.md`](./adapter/antigravity.md) や [`scripts/build.mjs`](./scripts/build.mjs) を更新して再ビルドします。
2. ローカルで `agy plugin validate --strict ./dist/pstack` を実行します。PR 本文でスキル数・サブエージェント数の変化が示されている場合は、両方の README の数を更新します。
3. PR を Ready for review にし、`ci` が通ったらマージします。

PR が Ready for review になったり、人のコミットが追加されたりした後は、定期実行はその PR を更新しません。手動で追従する場合は、そのブランチ上（または任意のブランチ上）で次を実行します。

```bash
node scripts/sync-upstream.mjs   # pstack/ に変更があれば upstream.json の固定コミットを upstream HEAD へ更新
node scripts/build.mjs
node --test scripts/build.test.mjs scripts/sync-upstream.test.mjs
```

このワークフローには **Settings → Actions → General → Allow GitHub Actions to create and approve pull requests** の有効化が必要です。public リポジトリでは、60 日間リポジトリにアクティビティがないと定期実行が自動で無効化されます。その場合は Actions タブから `upstream-sync` を再度有効にしてください。

## ライセンス・帰属表示

- 本リポジトリは MIT License の下で公開されています（[`LICENSE`](./LICENSE)）。
- Upstream の `pstack` は Copyright (c) 2026 Lauren Tan であり、MIT License が適用されます（[`NOTICE`](./NOTICE) および [`dist/pstack/LICENSE`](./dist/pstack/LICENSE) を参照）。
