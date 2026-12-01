# Project Chronofork

- ゲーム仕様の正本は GitHub 内の承認済み仕様（`docs/spec/`、`docs/contracts/`、`docs/decisions/`）。会話の断片や推測で仕様を復元しない。
- ゲーム仕様の変更にはユーザー承認が必要。技術的な実装判断（構成・ライブラリ・テスト設計）は Claude Code に委任。
- 作業対象の下位 `CLAUDE.md` と必要な仕様・契約のみ読む。[領域別の参照入口](docs/decisions/README.md#作業別の参照入口)を必要時に利用し、DEC台帳は全件読まず該当決定だけ確認する。第1検証シナリオの規則は `docs/spec/mvp-spec.md`、実装は関連する `docs/contracts/`（`mvp-implementation-contract.md` 等）。`docs/spec/pending-approvals.md` の未承認範囲は実装の根拠にせず PENDING とする（根拠のない成功扱い禁止）。全体の開発優先順位は [ロードマップ](docs/planning/development-roadmap.md) に従う。
- 意思決定の検討・記録・統合は [`docs/decisions/README.md`](docs/decisions/README.md) に従う。採用済みの方針は再承認しない。DEC の採番・台帳編集は共通受付ブランチに集約し、各作業ブランチで独立に行わない。
- LICENSE は未設定。ユーザー承認なしに追加しない。

## ディレクトリの責務
- `src/simulation/` 純粋なシミュレーション（UI・DOM非依存）
- `src/scenario/` シナリオ定義・データ
- `src/ui/` React UI
- `tests/` unit（Vitest）/ e2e（Playwright）
- `docs/` 仕様・契約・決定記録・計画

## テスト
- `npm run check`（型検査・ESLint・Vitest・ビルド）、`npm run test:e2e`（Playwright smoke）
- PR必須チェックは CI の `quick-check`。CIの並列化・性能計測・previewの不変条件は [`docs/contracts/ci-development-and-performance.md`](docs/contracts/ci-development-and-performance.md) を参照。main へは PR + Squash merge のみ。
- 未実行のテストや失敗を PASS と報告しない。
