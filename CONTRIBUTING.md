# 参与开发 · Contributing

[私下报告安全问题](SECURITY.md) · [English](#english)

## 分支与拉取请求

1. 同步默认分支 `develop`，从最新提交创建短期分支，例如 `feat/session-filter` 或 `fix/sidebar-focus`。维护者和有写权限的协作者直接在本仓库创建分支。没有写权限时，先 Fork，再从上游 `develop` 创建分支并推送到自己的 Fork。
2. 将 PR 的目标设为 `dsh-foundry/dsh-nextcue:develop`。一个改动可以分多次提交。检查通过后，维护者通常用 **Squash and merge** 合并并删除短期分支。无需为每次提交单独开 Issue 或 PR。
3. 维护者从 `develop` 发布 Beta。稳定版通过本仓库的 `develop` → `main` PR 保留合并提交。推送稳定版标签后，指定维护者须在 **Actions → Release → Review deployments** 批准本次 `production` 部署，才会开始打包。发布后将 `main` 同步回 `develop`。普通贡献只提交到 `develop`。

## 本地开发

使用 Node.js 26 和 pnpm 12.26.0。在仓库根目录运行下列命令。安装依赖之后，整套检查可离线执行，无需 API Key、真实会话或 Harness 源码。

```sh
pnpm install --frozen-lockfile --ignore-scripts
npm run check
npm run release:check
```

修改 `src/` 中的 TypeScript 或 TSX，构建会重新生成 `lib/`。开发时可用 `pnpm watch`。修改宿主模块或安装包文件后，请运行 `npm run release:check` 验证安装包。如需验证与特定 Harness Web 依赖的兼容性，设置 `DSH_HARNESS_ROOT` 为已安装依赖的 Harness 源码根目录并再次运行 `npm test`。

CI 会校验 PR 目标分支、隐私、代码和安装包。公开仓库的常规 CI 在 Ubuntu 上离线安装测试，不上传安装包。维护者可在 **Actions → Release → Run workflow** 手动打包。Linux、macOS 和 Windows 会下载同一份 `.tgz`，分别核对 SHA-256、离线安装并运行插件测试。请等三个平台都通过后再使用该包。提交、合并 PR 和手动演练均不会发布版本。

## 翻译与界面文案

1. 每种语言的十份 JSON 词典按功能分组。修改会话概览时，在同一 PR 中更新 [英文](locale/en)和[中文](locale/zh)的 `trace/session.json`。顶层 `locale/en.json` 和 `locale/zh.json` 只提供 Harness 插件目录元数据。
2. 两种语言保持相同的路径、键和命名占位符。键按 UTF-16 码元顺序排列，可用 JavaScript 的 `Object.keys(data).sort()` 核对。按用途命名，改措辞时保留原键。用 `{count}` 等占位符写完整句子，译者可调整语序。保留协议标识、用户原文和模型输入。
3. 多人协作按功能分工，先约定新增键和占位符，避免顺手重排其他词典。新增组件优先使用已有分组。功能可独立维护且多人经常在同一文件发生冲突时，再同步拆分两种语言的文件，更新 [catalogs.ts](src/client/catalogs.ts)、调用处和测试。
4. 运行 `node --test test/locale.test.mjs` 校验词典，再用 `npm run check` 检查类型和交互。改动界面后核对两种语言在窄屏下的显示。

## 提交变更

请遵循[版本规则](VERSIONING.md)。日常提交和 PR 不改版本号。涉及不兼容变更时，请更新[变更记录](CHANGELOG.md)。

- 每个 PR 解决一个问题，写明原有行为、改动、验证结果和剩余风险。修复缺陷请附上回归测试，界面变化请检查中英文、窄屏和键盘操作。
- 保留用户对费用与发送的控制。自动调用默认关闭，只有用户操作才能填入草稿或触发手动重试。不得在模型静默时用模板生成候选。
- 使用合成样本。请勿提交密钥、真实对话、账本、可识别的日志或下载的评测语料。本地离线检查禁止调用模型、读取个人配置或发布归档。修改评测流程时保留独立样本与双人盲评门槛。
- 只提交有权分享的内容。提交即表示同意以本项目的 [MIT 许可](LICENSE) 提供贡献。新增第三方材料时说明[来源、版本和许可](THIRD_PARTY_NOTICES.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## English

### Branches and pull requests

1. Start a short-lived branch such as `feat/session-filter` or `fix/sidebar-focus` from the latest `develop`, the default branch. Maintainers and collaborators with write access can push their branch here. Otherwise, fork the project, branch from upstream `develop` and push to your fork.
2. Target `dsh-foundry/dsh-nextcue:develop`. Group related commits in one PR. Once checks pass, maintainers normally squash the PR and delete the topic branch. An issue is optional.
3. Maintainers publish betas from `develop`. For a stable release, merge this repository’s `develop` into `main` via a PR with a merge commit. After the tag push, a designated maintainer must approve that run's `production` deployment in **Actions → Release → Review deployments** before packaging starts. After release, sync `main` back to `develop` without squashing.

### Local development

Use Node.js 26 and pnpm 12.26.0. Run the commands above at the repository root. After installation, the checks run without a provider key, a live session or a Harness checkout. Edit TypeScript and TSX in `src/`. The build replaces `lib/`. Use `pnpm watch` while iterating. For optional integration checks, set `DSH_HARNESS_ROOT` to a Harness checkout with its web dependencies installed and rerun `npm test`.

CI checks PR routing, privacy, code and packaging. Public CI tests an offline install on Ubuntu without uploading the package. Maintainers can build a downloadable test package under **Actions → Release → Run workflow**. Linux, macOS and Windows each verify the same `.tgz` against the build's SHA-256 digest, install it offline and run the plugin tests. Wait for all three checks to pass before using the package. Opening or merging a PR and running a manual rehearsal never publish a release.

### Translations

1. Each language has ten JSON catalogs grouped by feature. For the session overview, edit `trace/session.json` in both [locale/en](locale/en) and [locale/zh](locale/zh) in the same PR. The top-level `locale/en.json` and `locale/zh.json` hold Harness plugin metadata only.
2. Match paths, keys and named placeholders across languages. Sort keys by UTF-16 code unit, as in `Object.keys(data).sort()`. Name keys by purpose and keep them stable when wording changes. Write complete sentences with placeholders such as `{count}` so translators can reorder them. Preserve protocol IDs, user text and model inputs.
3. Divide work by feature and agree on keys and placeholders first. Keep unrelated files untouched. Add components to an existing group. When a feature can stand alone and contributors repeatedly hit merge conflicts, split both languages together and update [catalogs.ts](src/client/catalogs.ts), callers and tests.
4. Run `node --test test/locale.test.mjs` to validate the catalogs, then `npm run check` for types and interactions. Review both languages in a narrow panel.

### Changes

Follow the [versioning policy](VERSIONING.md). Leave version bumps to releases and document breaking changes in the [changelog](CHANGELOG.md).

- Keep a PR focused on one problem. Describe the previous behavior, changes, checks and outstanding risks. Include a regression test for fixes. For UI changes check both languages, narrow panels and keyboard navigation.
- Preserve explicit user control over costs, draft insertion and sending. Keep automatic calls off by default. Retry failed requests only on user action. Respect model abstention.
- Use synthetic fixtures. Keep keys, real conversations, ledgers, identifying logs and downloaded corpora out of Git and test logs. Offline checks must avoid provider calls, user profiles and publishing. Preserve the independent data and two-reviewer production gate.
- Contribute only material you may share under the project's [MIT license](LICENSE). Document the source, version and terms of third-party additions. Report security issues [privately](SECURITY.md).
