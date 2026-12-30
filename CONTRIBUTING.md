# 参与开发 · Contributing

[私下报告安全问题](SECURITY.md) · [English](#english)

## 分支与拉取请求

1. 同步默认分支 `develop`，从最新提交创建短期分支，例如 `feat/session-filter` 或 `fix/sidebar-focus`。维护者和有写权限的协作者直接在本仓库创建分支。没有写权限时，先 Fork，再从上游 `develop` 创建分支并推送到自己的 Fork。
2. 将 PR 的目标设为 `dsh-foundry/dsh-nextcue:develop`。一个改动可以分多次提交。检查通过后，维护者通常用 **Squash and merge** 合并并删除短期分支。无需为每次提交单独开 Issue 或 PR。
3. 合入 `develop` 后自动打包，三平台和 Harness 版本矩阵都通过后自动发布 Beta。维护者在 DeepSeek Harness 中验收后，从 **Actions → Release → Run workflow** 选择 `develop` 和 `stable`，在 `beta_tag` 中填写完整标签并发起一次正式发布。机器人负责向 `main` 提交 PR、合并和发布。详见[版本管理](VERSIONING.md#版本管理)。

## 本地开发

使用 Node.js 26 和 pnpm 12.26.0。在仓库根目录运行下列命令。安装依赖之后，整套检查可离线执行，无需 API Key、真实会话或 Harness 源码。

```sh
pnpm install --frozen-lockfile --ignore-scripts
npm run check
npm run release:check
```

修改 `src/` 中的 TypeScript 或 TSX，构建会重新生成 `lib/`。开发时可用 `pnpm watch`。修改宿主模块或安装包文件后，请运行 `npm run release:check` 验证安装包。如需验证与特定 Harness Web 依赖的兼容性，设置 `DSH_HARNESS_ROOT` 为已安装依赖的 Harness 源码根目录并再次运行 `npm test`。

面向 `develop` 的 PR 由 **Verify plugin** 检查隐私、代码和安装包。公开仓库在 Ubuntu 离线安装测试，不上传 PR 安装包。每次发布均由 Linux、macOS 和 Windows 核对同一份安装包的 SHA-256，离线安装并运行插件测试。手动选择默认的 `dry-run` 可演练三平台验证，不创建标签或发布版本。

## Harness 兼容性

用 `package.json` 的 `engines.dsh` 设置最低版本。Harness 和 DSH Market 都将预发布版纳入 SemVer 判断。固定回归版本在 `scripts/versioning.mjs` 中维护，构建时会自动更新中英文 README。单独生成文档可运行 `npm run docs:harness`。

在 macOS 或 Linux 上，先用 `npm run release:check` 生成本地安装包。将 `ARCHIVE` 设为输出的安装包路径，`DSH_A` 和 `DSH_B` 设为各版本的 CLI 绝对路径。使用 npm 分发的 CLI 时，请确保 PATH 中有 pnpm。

```sh
npm run check:harness -- "$ARCHIVE" --harness "$DSH_A" --harness "$DSH_B" --features
```

- 每个版本使用独立临时配置。默认测试本地文件和回环 npm 仓库、Web 启动与模块加载、禁用、启用、升级、回滚和卸载。无法监听本机端口时加 `--offline`，此时只验证配置重载和本地文件安装流程，报告中 `web` 为 false。
- `--features` 从安装目录加载插件，使用所选宿主的 Cordis、RPC、投影和 LLM 服务，在 React/jsdom 中验证交互。模型响应由本地适配器生成，无需账号。发布前仍需人工验证目标客户端和在线模型。
- 可用 `--prior` 指定已校验、包名相同、同样支持当前宿主的较早安装包。默认使用当前包修改版本号生成的测试数据。不要用旧的无作用域包模拟同名升级。
- PR 和发布都测试最低版本及固定回归版本。每日及手动运行的 [Harness 工作流](.github/workflows/harness.yml) 还检查 npm 标签和近七天发布的版本，不会自动扩大声明或发布插件。

## 翻译与界面文案

1. 每种语言的十份 JSON 词典按功能分组。修改会话概览时，在同一 PR 中更新 [英文](locale/en)和[中文](locale/zh)的 `trace/session.json`。顶层 `locale/en.json` 和 `locale/zh.json` 只提供 Harness 插件目录元数据。
2. 两种语言保持相同的路径、键和命名占位符。键按 UTF-16 码元顺序排列，可用 JavaScript 的 `Object.keys(data).sort()` 核对。按用途命名，改措辞时保留原键。用 `{count}` 等占位符写完整句子，译者可调整语序。保留协议标识、用户原文和模型输入。
3. 多人协作按功能分工，先约定新增键和占位符，避免顺手重排其他词典。新增组件优先使用已有分组。功能可独立维护且多人经常在同一文件发生冲突时，再同步拆分两种语言的文件，更新 [catalogs.ts](src/client/catalogs.ts)、调用处和测试。
4. 运行 `node --test test/locale.test.mjs` 校验词典，再用 `npm run check` 检查类型和交互。改动界面后核对两种语言在窄屏下的显示。

## 提交变更

日常提交无需修改版本号或推送标签。计划开启更高的主版本或次版本时，可在对应功能 PR 中调整 `package.json` 基础号。涉及不兼容变更时，请更新[变更记录](CHANGELOG.md)。

- 每个 PR 解决一个问题，写明原有行为、改动、验证结果和剩余风险。修复缺陷请附上回归测试，界面变化请检查中英文、窄屏和键盘操作。
- 保留用户对费用与发送的控制。自动调用默认关闭，只有用户操作才能填入草稿或触发手动重试。不得在模型静默时用模板生成候选。
- 使用合成样本。请勿提交密钥、真实对话、账本、可识别的日志或下载的评测语料。本地离线检查禁止调用模型、读取个人配置或发布归档。
- 只提交有权分享的内容。提交即表示同意以本项目的 [MIT 许可](LICENSE) 提供贡献。新增第三方材料时说明[来源、版本和许可](THIRD_PARTY_NOTICES.md)。安全问题请按 [SECURITY.md](SECURITY.md) 私下报告。

## English

### Branches and pull requests

1. Start a short-lived branch such as `feat/session-filter` or `fix/sidebar-focus` from the latest `develop`, the default branch. Maintainers and collaborators with write access can push their branch here. Otherwise, fork the project, branch from upstream `develop` and push to your fork.
2. Target `dsh-foundry/dsh-nextcue:develop`. Group related commits in one PR. Once checks pass, maintainers normally squash the PR and delete the topic branch. An issue is optional.
3. Merging into `develop` starts an automatic beta release. Publication requires all platform and Harness checks to pass. After testing it in DeepSeek Harness, a designated maintainer selects `develop` and `stable` in **Actions → Release → Run workflow**, enters the exact `beta_tag` and starts the release. The app handles the PR to `main`, merge and publication. See [Versioning](VERSIONING.md).

### Local development

Use Node.js 26 and pnpm 12.26.0. Run the commands above at the repository root. After installation, the checks run without a provider key, a live session or a Harness checkout. Edit TypeScript and TSX in `src/`. The build replaces `lib/`. Use `pnpm watch` while iterating. For optional integration checks, set `DSH_HARNESS_ROOT` to a Harness checkout with its web dependencies installed and rerun `npm test`.

**Verify plugin** checks privacy, code and packaging on PRs to `develop`. Public CI tests an offline install on Ubuntu without uploading the PR package. On every release, Linux, macOS and Windows verify the same archive by SHA-256, install it offline and run the plugin tests. Select the default `dry-run` for a three-platform rehearsal without tagging or publishing.

### Harness compatibility

The minimum comes from `engines.dsh`. Both Harness and DSH Market include prereleases in range evaluation. Maintain regression hosts in `scripts/versioning.mjs`. The build updates both READMEs, or use `npm run docs:harness` separately.

On macOS or Linux, set `ARCHIVE` to the verified tarball from `npm run release:check`. Set `DSH_A` and `DSH_B` to absolute CLI paths. Keep pnpm on PATH for npm-distributed CLIs.

```sh
npm run check:harness -- "$ARCHIVE" --harness "$DSH_A" --harness "$DSH_B" --features
```

Each host gets a disposable profile. The default run checks Web startup and client delivery, toggling, local and loopback registry installs, upgrade, rollback and removal. With `--offline`, the test skips Web and registry checks, reloads the configuration and exercises upgrades from local files. Use `--prior` for a verified earlier archive of the same package supporting the selected host. Otherwise the test uses a version-only fixture.

`--features` runs the installed plugin through real Cordis, RPC, projection and LLM services with a local adapter and React/jsdom. Check the target client and live provider separately before promotion. PRs and releases test the floor and regression versions. [Daily and manual runs](.github/workflows/harness.yml) also check current npm tags and releases published in the last seven days.

### Translations

1. Each language has ten JSON catalogs grouped by feature. For the session overview, edit `trace/session.json` in both [locale/en](locale/en) and [locale/zh](locale/zh) in the same PR. The top-level `locale/en.json` and `locale/zh.json` hold Harness plugin metadata only.
2. Match paths, keys and named placeholders across languages. Sort keys by UTF-16 code unit, as in `Object.keys(data).sort()`. Name keys by purpose and keep them stable when wording changes. Write complete sentences with placeholders such as `{count}` so translators can reorder them. Preserve protocol IDs, user text and model inputs.
3. Divide work by feature and agree on keys and placeholders first. Keep unrelated files untouched. Add components to an existing group. When a feature can stand alone and contributors repeatedly hit merge conflicts, split both languages together and update [catalogs.ts](src/client/catalogs.ts), callers and tests.
4. Run `node --test test/locale.test.mjs` to validate the catalogs, then `npm run check` for types and interactions. Review both languages in a narrow panel.

### Changes

Leave version numbers and tags alone on routine changes. To start a higher minor or major line, update the base version in `package.json` in the relevant feature PR. Document breaking changes in the [changelog](CHANGELOG.md).

- Keep a PR focused on one problem. Describe the previous behavior, changes, checks and outstanding risks. Include a regression test for fixes. For UI changes check both languages, narrow panels and keyboard navigation.
- Preserve explicit user control over costs, draft insertion and sending. Keep automatic calls off by default. Retry failed requests only on user action. Respect model abstention.
- Use synthetic fixtures. Keep keys, real conversations, ledgers, identifying logs and downloaded corpora out of Git and test logs. Offline checks must avoid provider calls, user profiles and publishing.
- Contribute only material you may share under the project's [MIT license](LICENSE). Document the source, version and terms of third-party additions. Report security issues [privately](SECURITY.md).
