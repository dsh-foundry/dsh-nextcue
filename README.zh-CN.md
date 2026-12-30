<h1 align="center"><img src="assets/icon.svg" width="52" alt="" valign="middle" /> dsh-nextcue</h1>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

<p align="center">
  <strong>在 DeepSeek Harness 里，按一下 Tab，填入你想说的下一句。</strong><br />
  根据对话上下文和任务进度，推荐多条可选的下一句。自定义生成规则，对比候选评分，追溯建议依据，查看耗时、Token 消耗与采纳情况。
</p>

<p align="center">
  <a href="#快速开始">快速开始</a> ·
  <a href="#六种预测方向">六种方向</a> ·
  <a href="#预测策略">预测策略</a> ·
  <a href="#可观测性">可观测性</a> ·
  <a href="#分层架构">分层架构</a> ·
  <a href="LICENSE">MIT</a>
</p>

https://github.com/user-attachments/assets/c167a320-6a6b-49df-87aa-d824dd0033c5

## 核心特性

1. **灵活预测策略** — 支持推进、澄清、深入、应用、验证、优化[六种预测方向](#六种预测方向)，结合任务进度与上下文，在连续任务中衔接下一步，在插问后回归原计划，在需求变更时调整预测策略。
2. **全链路可观测性** — 从策略和技术两个维度[查看预测过程](#可观测性)，既能追溯预测依据、候选评分与拦截原因，也能监测响应延迟、Token 消耗与实际采纳情况。
3. **个性化配置** — 支持自动预测开关、每日 Token 预算限制、自定义规则等，让预测更符合个人工作习惯，未来将开放更多配置选项。

### 一条建议是怎么选出来的？

![四个视图展示候选评分、原文依据与校验、请求耗时与 Token 消耗，以及建议的展示、插入、编辑和发送情况。](https://github.com/user-attachments/assets/c854ac19-ce43-4553-9bbe-b56bd3432078)

第一轮，模型为三条候选打分，验证原因的建议得分最高。第二轮，用户要求先停在当前步骤，建议随之聚焦到一个具体的测量结果。该次请求消耗 501 Token，两轮共消耗 1,121 Token。两轮都展示了建议，用户均未插入。

## 快速开始

<!-- harness:start -->
**DeepSeek Harness** `>=0.3.0-rc.5`，含 RC 和 Alpha 预发布版。固定测试版本为 `0.3.0-rc.5`、`0.4.0-rc.2`、`0.4.1-alpha.1`。新版本每日自动检测，实际结果见[兼容性测试](https://github.com/dsh-foundry/dsh-nextcue/actions/workflows/harness.yml)。
<!-- harness:end -->

DeepSeek Harness 的 Web 和桌面端在 Windows、macOS 和 Linux 上使用同一个安装包。

**从旧版升级时**，DSH Market 按所选安装包判断兼容性。市场条目若仍指向旧包，旧包的限制依然生效。请选择清单中包含上述范围的版本。如果当前配置中已有旧包 `dsh-nextcue`，请备份配置并移除旧包，再添加 `@dsh-foundry/dsh-nextcue`，避免重复注册同一插件 ID。

1. 打开 [GitHub Releases](https://github.com/dsh-foundry/dsh-nextcue/releases)，选择标有 **Latest** 的稳定版或标有 **Pre-release** 的测试版，下载 `dsh-nextcue-<版本号>.tgz` 和对应的 `.sha256` 文件。若正式版同时提供 `dsh-nextcue.tgz`，两份安装包内容相同。下载固定文件名的包时，请用 `dsh-nextcue.tgz.sha256` 校验。DSH Market 可通过固定文件名跟随最新正式版。
2. 核对 SHA-256 摘要，将安装包解压到固定位置。在 Harness 中打开 **插件 → 添加插件**，选择解压后包含 `package.json` 的 `package` 目录，启用 dsh-nextcue。
3. 选择会话模型，完成一轮对话，保持输入框为空。
4. 点击 **dsh-nextcue**，用 <kbd>↑</kbd> 和 <kbd>↓</kbd> 选择建议，按 <kbd>Tab</kbd> 填入或按 <kbd>Esc</kbd> 关闭浮窗。

**默认手动触发。** 如果希望在输入框中直接看到灰字建议，请打开 **设置 → dsh-nextcue → 常规设置 → 自动生成建议**。两种模式都会使用当前会话模型，可能产生费用。[费用与隐私](#费用与隐私)

### 从源码构建

如需试用 `develop` 上的最新改动，使用 Node.js 26 和 pnpm 12.26.0 构建，然后在 **插件 → 添加插件** 中选择项目根目录。

```sh
git clone --branch develop https://github.com/dsh-foundry/dsh-nextcue.git
cd dsh-nextcue
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
```

## 六种预测方向

假设登录在高并发下变慢，助手怀疑数据库连接池耗尽。你可能想弄清原因、验证这个猜测，或继续执行排查计划。对于还有后续空间的任务，dsh-nextcue 会区分六种预测方向。

| 方向 | 适用情境 | 下一句示例 |
| --- | --- | --- |
| **推进 Continue** | 计划中有约定好的下一步 | “接下来写我们刚才计划的压测脚本。” |
| **澄清 Clarify** | 某个术语或条件的范围不明确 | “这个上限是每个实例单独计算，还是整个集群共享？” |
| **深入 Explore** | 想了解回答背后的机制 | “为什么连接池耗尽对登录接口的影响比其他接口更大？” |
| **应用 Apply** | 把已有方法用到另一个场景 | “用同样的方法排查一下结账接口。” |
| **验证 Verify** | 采取行动前需要证据 | “调整连接池大小之前，怎么确认问题确实是连接池耗尽？” |
| **优化 Refine** | 希望把当前回答再细化一步 | “登录变慢时，哪些连接池指标能反映出连接耗尽？” |

**选句浮窗**最多列出三条建议。针对登录变慢的问题，你可以先验证连接池是否耗尽，追问为什么登录接口受影响更大，或进一步询问该看哪些指标。自动模式每轮最多在输入框里显示一条建议。

![选句浮窗列出三条追问，当前选中第一条，询问如何在调整连接池大小前确认问题原因。](https://github.com/user-attachments/assets/0863c0d1-2cf5-4b2a-b808-7316792fe7e0)

点击浮窗右上角的 **查看过程（View trace）**，就能看到模型给三条建议的评分。这一轮，**验证（Verify）** 以 82 分排在首位，**深入（Explore）** 和 **优化（Refine）** 分别为 70 分和 62 分。

![第一轮预测对比了 Verify、Explore 和 Refine 三个方向，Verify 排名第一，对应草稿显示在 Output 中。](https://github.com/user-attachments/assets/172918e9-f35f-4842-8c18-548288c75ea5)

## 预测策略

**“先停在这一步。我该测什么？”** 同一个登录问题，用户在第二轮限定了范围。dsh-nextcue 这次只给出一条建议，继续追问当前步骤的具体测量结果。

![用户输入 Stay on this step，输入框中的灰字建议请助手给出当前步骤的一项具体测量结果。](https://github.com/user-attachments/assets/a937ce26-e211-42e4-9190-9f7cb9a79959)

| 对话中发生了什么 | dsh-nextcue 如何判断下一步 |
| --- | --- |
| **连续多轮执行任务** | 对照计划与已完成的工作，建议下一个尚未完成的步骤。 |
| **中途插问** | 核对插问前的进度。插问得到回答后，可以接着原计划继续。 |
| **修改一项需求** | 更新受影响的部分，保留其他仍然有效的约束。 |
| **明确要求停在当前步骤** | 只围绕当前步骤生成建议，并检查草稿是否过早推进。 |
| **测试期间或通过后又改了代码** | 根据工具事件的先后顺序，标记需要重新验证的改动。 |
| **明确要求“等我发样例再继续”** | 可以在本机直接跳过本轮自动预测，避免调用模型。下一次用户发言时重新判断。 |
| **任务已完成或取消** | 可以保持静默。若输入框为空，也能在执行记录中区分主动静默与候选校验未通过。 |

## 可观测性

在选句浮窗中点击 **查看过程（View trace）**，或从右侧栏打开 **dsh-nextcue**，沿着本轮对话、候选判断和最终草稿回看一次预测。

![第二轮 Refine 草稿旁展示了用户和助手的引用原文、校验结果与实际展示情况。](https://github.com/user-attachments/assets/ed427990-0956-40ad-ab29-a74ac56a6815)

模型给本轮 **Refine** 建议打了 **90 分**，门槛为 **60 分**。在 **Sources** 中点击引用，可以回到用户原话 “Stay on this step.”，核对这条建议依据的范围限制。

| 想了解什么 | 查看入口 | 能看到什么 |
| --- | --- | --- |
| 为什么推荐这一句？ | **轮次 Turns** | 沿着**上下文 → 答案选择 → 输出结果**查看输入分层、各方向评分和最终草稿。点击分支可检查引用和校验结果。 |
| 这次请求发生了什么？ | **请求详情 Request details** | 查看本轮策略、分段耗时、Token 用量、拦截原因和实际填入的草稿。同一轮有多次请求时，可按序号切换。 |
| 建议最终用上了吗？ | **概览 Overview** | 对比整段会话中的展示、填入、编辑与发送情况。点击耗时柱可跳回对应请求。 |

### 请求详情

这次采用的策略是 **Revise this step before advancing**，即先完善当前步骤。上下文显示输入为 461 个 Token，请求详情还计算了 40 个输出 Token，总计 501 个。

![第二轮请求详情显示本轮策略、宿主耗时和 501 个 Token 的总用量。](https://github.com/user-attachments/assets/7d1df782-7dc7-4243-9427-a246f2726659)

### 会话概览

这次回放中，两轮都展示了建议，用户均未填入。概览按每轮最后一次请求统计最终状态，之前的尝试仍可在请求详情中查看。

![会话概览显示两次请求、Token 用量和宿主耗时。两轮展示了建议，填入次数为零。](https://github.com/user-attachments/assets/8075f9b6-5313-481f-b8c1-508f05f730c8)

回看已保存的记录不会再次调用模型。截图使用演示对话和已录制的 DeepSeek Flash 回复。轮次、引用、请求详情和概览均由 dsh-nextcue 客户端离线回放。

## 分层架构

DeepSeek Harness 提供对话、任务进度、工具结果和当前会话模型。dsh-nextcue 宿主端结合这些信息和你的自定义规则请求候选，再核对引用、用户限制和评分。客户端确认轮次仍然有效、输入框仍为空后才展示建议，是否发送由你决定。

![客户端负责手动选句、自动提示、个性化设置与追踪。宿主端为开放任务提供六种预测方向，并校验候选。DeepSeek Harness 提供会话事件、工具结果和模型回复。](https://github.com/user-attachments/assets/12144aef-5f93-4a92-ac90-ead40c138f6a)

## 费用与隐私

- **模型调用** — 自动预测的默认预算为每天 10 万 Token，按本机估算。手动请求不计入自动预算。
- **模型输入** — dsh-nextcue 可向当前会话模型发送最多 12 条可见消息、相关任务信息和工具结果、最多 8 个近期意图标签，以及已配置的语气和自定义规则。
- **本机记录** — **长期保存执行现场**默认关闭。关闭时，新请求的原文仅在当前窗口暂存，最长 15 分钟。本机用量统计单独记录。
- **按需归档** — 如需长期保留，请打开 **设置 → dsh-nextcue → 常规设置 → 长期保存执行现场**。提示词、模型回复原文和全部候选（包括被拦截的候选）会保存在本机，直到手动清除。这些内容可能包含对话或代码，dsh-nextcue 不额外加密。
- **已有记录** — 关闭归档后，dsh-nextcue 停止保存新的执行现场，已有归档仍可查看。要删除当前会话的全部 dsh-nextcue 记录，请点击侧栏齿轮，选择 **清除本会话记录**。聊天内容会保留。

## 后续计划

计划在任务需要你做决定或核对结果时主动提醒你。

## 参与贡献

运行 `npm run check` 检查、构建和测试插件。请从 `develop` 创建分支，并向 `develop` 提交 PR。开发环境配置见[贡献指南](https://github.com/dsh-foundry/dsh-nextcue/blob/develop/CONTRIBUTING.md)。私下报告安全问题请参阅[安全政策](https://github.com/dsh-foundry/dsh-nextcue/blob/develop/SECURITY.md)。

[版本规则](https://github.com/dsh-foundry/dsh-nextcue/blob/develop/VERSIONING.md) · [变更记录](https://github.com/dsh-foundry/dsh-nextcue/blob/develop/CHANGELOG.md)

本项目采用 [MIT 许可证](LICENSE)。
