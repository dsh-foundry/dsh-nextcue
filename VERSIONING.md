# Versioning

[中文版](#版本管理)

dsh-nextcue follows [Semantic Versioning](https://semver.org/) starting at `0.1.0`. Use **MAJOR** for breaking changes to stable public interfaces, **MINOR** for features and significant improvements, and **PATCH** for fixes and small improvements. During `0.x`, document breaking changes in the [changelog](CHANGELOG.md). Declare DeepSeek Harness compatibility separately in `engines.dsh`.

## Release flow

1. **Automatic beta.** A push to protected `develop` starts **Release**. The workflow selects the next beta number, builds once and verifies the same archive on Linux, macOS and Windows. After all three pass, it creates a protected tag such as `v0.1.1-beta.1` and publishes a GitHub **Pre-release** with the `.tgz` and `.sha256` files.
2. **Manual acceptance.** Install the beta in DeepSeek Harness and check the changed behavior. If it fails, fix it through a [PR to develop](CONTRIBUTING.md) and test the new beta. Only the verified beta at the current tip of `develop` can be promoted.
3. **One stable approval.** In **Actions → Release → Run workflow**, select `develop`, choose `stable` for `operation` and enter the accepted tag, including the leading `v`, in `beta_tag`. Starting this run authorizes publication. The default `dry-run` only builds and tests.
4. **Automatic publication.** The GitHub App opens or reuses the `develop` → `main` PR, waits for **Verify plugin** and merges the approved commit. The merged tree must match the beta. The workflow builds the stable version from that exact `main` commit, repeats platform and Harness version checks, then tags and publishes it as **Latest**. Identical trees need no sync PR.

## Version and permissions

- Keep a stable base in `package.json`. If that version has already shipped, the workflow increments the patch number of the latest stable release. Set a higher base in a feature PR to start a new minor or major line. The runner injects the release version and channel (`next` or `latest`) before compilation. The archive version matches its tag without the `v`. Published versions are immutable. Beta and dry runs never publish to npm.
- The GitHub App uses OIDC for short-lived tokens. Restrict trust to `.github/workflows/release.yml` on this repository’s protected `develop` branch for `push` and `workflow_dispatch`. Allow the app to create release tags while keeping updates and deletions blocked. Keep the sole tag rules for `preview` and `production` set to `v*.*.*-beta.*` and `v*.*.*` respectively.

### Harness and marketplace checks

The release workflow installs the same checksum-verified archive in each required Harness runtime on Linux. Promotion rechecks the successful jobs on the accepted beta. After publishing a stable release, check the [community catalog entry](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/dsh-foundry__dsh-nextcue.yml). If it pins an older archive, update its tarball URL only after the new asset is available. Catalog links and npm versions can advance independently.

### npm setup

The npm package is `@dsh-foundry/dsh-nextcue`. Version `0.1.1` on GitHub predates the npm scope. Its npm build uses the scoped manifest, Cordis package reference and Web module registration. The plugin ID remains `dsh-nextcue`.

After the first manual publication, restrict the GitHub environment `npm-stable` to the `develop` branch only. In the npm package settings, allow **npm publish** for GitHub Actions, owner `dsh-foundry`, repository `dsh-nextcue`, workflow `release.yml`, environment `npm-stable`. Set the repository variable `NEXTCUE_NPM_PACKAGE=@dsh-foundry/dsh-nextcue` last. Remove the variable to pause publishing. No npm token is needed.

Stable sends the same tested archive to npm after GitHub publication. If that job fails, check the registry and rerun only the failed job. Identical bytes already on `latest` are accepted. A conflicting digest, different repository or newer version stops publication.
- Stable runs and retries require a named `production` reviewer with current Maintain or Admin access. The workflow checks this list directly. There is no second deployment approval.
## 版本管理

dsh-nextcue 从 `0.1.0` 开始遵循[语义化版本](https://semver.org/)。稳定公开接口的不兼容变更升级主版本，新增功能或重大改进升级次版本，修复和小幅改进升级补丁版本。`0.x` 阶段的不兼容变更须写入[变更记录](CHANGELOG.md)。DeepSeek Harness 兼容范围由 `engines.dsh` 独立声明。

1. **自动发布 Beta。** 合入受保护的 `develop` 后，**Release** 自动递增 Beta 编号。Linux、macOS 和 Windows 验证同一份安装包，Linux 同时执行多版本 Harness 安装和功能测试，全部通过后创建受保护标签，例如 `v0.1.1-beta.1`，并将 `.tgz` 和 `.sha256` 发布到 GitHub **Pre-release**。
2. **人工验收。** 在 DeepSeek Harness 中安装 Beta，验证本次改动。若有问题，向 `develop` 提交修复 PR 并验收新包。只有与 `develop` 当前提交一致且验证通过的 Beta 可以转为正式版。
3. **一次授权。** 指定维护者打开 **Actions → Release → Run workflow**，选择 `develop`，将 `operation` 设为 `stable`，在 `beta_tag` 输入验收通过的完整标签（含 `v`），点击运行即授权正式发布。默认的 `dry-run` 仅打包验证。
4. **自动发布正式版。** 发布机器人创建或复用 `develop` → `main` 的 PR，等待 **Verify plugin** 通过后合并指定提交。合并后的文件树须与验收版本一致。工作流从该 `main` 提交构建正式包，三平台与 Harness 矩阵再次验证通过后打标签并发布为 **Latest**。两分支文件相同时，无需另开 PR 将 `main` 同步回 `develop`。

仓库中的 `package.json` 保留正式版基础号。基础号已发布时，默认在最新正式版上递增补丁号。要开启更高版本，可在功能 PR 中提前调整基础号。工作流仅在构建环境中注入对应版本和渠道，已发布版本不可覆盖。Beta 和演练不发布到 npm。

### 宿主和市场验证

发布任务在 Linux 上用各版 Harness 安装通过摘要校验的同一份包。转正式版时再次核对 Beta 的各项验证结果。稳定版发布后检查[社区市场条目](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/data/plugins/dsh-foundry__dsh-nextcue.yml)。如果固定指向旧包，确认新资产可下载后再更新 tarball 链接。市场链接和 npm 版本分别生效。

### npm 配置

npm 包名为 `@dsh-foundry/dsh-nextcue`。GitHub 上的 `0.1.1` 早于 npm 组织创建。npm 首发包同步调整了包名、Cordis 引用和 Web 模块注册名，插件 ID 保持 `dsh-nextcue`。

首次手动发布后，将 GitHub 环境 `npm-stable` 限定为仅允许 `develop` 分支部署。在 npm 包设置中为 GitHub Actions 授予 **npm publish** 权限，组织填 `dsh-foundry`，仓库填 `dsh-nextcue`，工作流填 `release.yml`，环境填 `npm-stable`。最后设置仓库变量 `NEXTCUE_NPM_PACKAGE=@dsh-foundry/dsh-nextcue`。删除变量即可暂停同步，无需保存 npm 令牌。

正式版在 GitHub 发布后使用同一份安装包同步 npm。若同步失败，核对 npm 状态后仅重试失败任务。若 `latest` 已指向同版本且文件摘要一致，则直接通过。摘要或仓库不符、渠道已有更新版本时停止发布。

发起和重试正式发布的维护者须在 `production` 个人审核者名单中，且拥有 Maintain 或 Admin 权限。工作流直接核对身份，无需再次审批部署。发布机器人通过 OIDC 获取短期令牌，仅信任本仓库 `develop` 上 `.github/workflows/release.yml` 的 `push` 和 `workflow_dispatch` 事件。机器人可创建标签，禁止修改和删除已有标签。`preview` 和 `production` 各保留一条标签规则，分别为 `v*.*.*-beta.*` 和 `v*.*.*`。
