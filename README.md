<h1 align="center"><img src="assets/icon.svg" width="52" alt="" valign="middle" /> dsh-nextcue</h1>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

<p align="center">
  <strong>Your next message in DeepSeek Harness, one Tab away.</strong><br />
  Choose from drafts based on your conversation and task progress. Set your own rules, compare scores and sources, and track latency, token usage and adoption.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#six-prediction-directions">Six directions</a> ·
  <a href="#prediction-strategy">Strategy</a> ·
  <a href="#observability">Observability</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="LICENSE">MIT</a>
</p>

https://github.com/user-attachments/assets/c167a320-6a6b-49df-87aa-d824dd0033c5

## dsh-nextcue at a glance

1. **Flexible prediction strategies** — dsh-nextcue uses the conversation and task progress to choose among [six directions](#six-prediction-directions) (Continue, Clarify, Explore, Apply, Verify and Refine). It can suggest the next unfinished step, resume a plan after a side question or adapt when requirements change.
2. **End-to-end observability** — [Trace a prediction](#observability) to its sources, compare candidate scores and see why a draft was blocked. Track latency, token usage and how often you insert, edit or send a suggestion.
3. **Personalized suggestions** — Turn automatic suggestions on or off, set a daily token budget for them and write custom rules to fit your workflow. We plan to add more controls over time.

### How did NextCue choose that suggestion?

![Four views show candidate scores, sources and validation, request timing and tokens, and how often drafts were shown, inserted, edited and sent.](https://github.com/user-attachments/assets/c854ac19-ce43-4553-9bbe-b56bd3432078)

In the first turn, the model ranked checking the suspected cause highest. When the user asked to stay on the current step, the next draft asked for a single measurement. That request used 501 of the session’s 1,121 tokens. Both turns showed suggestions. Neither draft was inserted.

## Quick start

<!-- harness:start -->
**DeepSeek Harness** `>=0.3.0-rc.5`, including RC and alpha builds. The test matrix covers `0.3.0-rc.5`, `0.4.0-rc.2`, `0.4.1-alpha.1`. New releases are checked daily. See [compatibility runs](https://github.com/dsh-foundry/dsh-nextcue/actions/workflows/harness.yml) for results.
<!-- harness:end -->

Windows, macOS and Linux use the same package for DeepSeek Harness Web and Desktop.

**Upgrading from an earlier release?** DSH Market checks the selected release. A listing pinned to an older archive retains its original constraint. Use a release whose manifest lists the range above. If the same profile still has the unscoped `dsh-nextcue` package, back up the profile and remove that package before adding `@dsh-foundry/dsh-nextcue`. Both register the same plugin ID.

1. Open [GitHub Releases](https://github.com/dsh-foundry/dsh-nextcue/releases). Choose **Latest** for a stable release or **Pre-release** for a beta. Download `dsh-nextcue-<version>.tgz` and its `.sha256` file. When a stable release also lists `dsh-nextcue.tgz`, it is the same package. Use `dsh-nextcue.tgz.sha256` to verify that filename. DSH Market can follow the latest stable release through this fixed filename.
2. Verify the SHA-256 digest, then extract the archive to a permanent location. In Harness, open **Plugins → Add plugin**, select the extracted `package` folder containing `package.json` and enable dsh-nextcue.
3. Choose a session model, finish a chat turn and leave the composer empty.
4. Click **dsh-nextcue**. Use <kbd>↑</kbd> and <kbd>↓</kbd> to choose a draft. Press <kbd>Tab</kbd> to insert it or <kbd>Esc</kbd> to close the picker.

**Manual by default.** To see inline drafts, enable **Settings → dsh-nextcue → General → Automatic suggestions**. Both modes use the current session model and may incur charges. [Cost and privacy](#cost-and-privacy)

### Build from source

To try changes on `develop`, use Node.js 26 and pnpm 12.26.0. Select the built project root in **Plugins → Add plugin**.

```sh
git clone --branch develop https://github.com/dsh-foundry/dsh-nextcue.git
cd dsh-nextcue
pnpm install --frozen-lockfile --ignore-scripts
pnpm build
```

## Six prediction directions

Suppose login slows under load and the assistant suspects database connection pool exhaustion. You might want to understand the cause, test the hypothesis, or keep working through a plan. dsh-nextcue distinguishes six directions when the task is still open.

| Direction | When it fits | Example next message |
| --- | --- | --- |
| **Continue** | A plan has an agreed next step. | “Now write the load test we planned.” |
| **Clarify** | A term or boundary is ambiguous. | “Is that limit per instance or shared across the cluster?” |
| **Explore** | You want the mechanism behind an answer. | “Why would pool exhaustion hit login harder than other endpoints?” |
| **Apply** | You want to use the same method elsewhere. | “Use the same checks on the checkout endpoint.” |
| **Verify** | A claim needs evidence before you act. | “How would I confirm pool exhaustion is the cause before changing the pool size?” |
| **Refine** | The current answer needs a more specific result. | “What pool metrics would show exhaustion during the slowdown?” |

The **suggestion picker** offers up to three drafts. Here you can verify the suspected cause, ask why login is especially affected, or narrow the question to specific metrics. Automatic mode shows at most one suggestion inline.

![The picker shows three follow-ups about connection pool exhaustion. The first asks how to confirm the cause before changing the pool size.](https://github.com/user-attachments/assets/0863c0d1-2cf5-4b2a-b808-7316792fe7e0)

Select **View trace** in the upper right of the picker to see how the model ranked the drafts. **Verify** scored 82, ahead of **Explore** (70) and **Refine** (62).

![The first turn compares Verify, Explore and Refine. Verify is the top choice and its draft appears under Output.](https://github.com/user-attachments/assets/172918e9-f35f-4842-8c18-548288c75ea5)

## Prediction strategy

**“Stay on this step. What should I measure?”** changes the prediction. In the next turn of the same login investigation, dsh-nextcue offers one follow-up about measurement.

![The user asks to stay on this step. The inline draft asks for one concrete measurement result.](https://github.com/user-attachments/assets/a937ce26-e211-42e4-9190-9f7cb9a79959)

| What happened | How dsh-nextcue decides what comes next |
| --- | --- |
| **A task spans several turns** | Checks the plan against completed work and suggests the next unfinished step. |
| **You interrupt with a side question** | Checks what was finished before the detour. Once the question is answered, it can return to the remaining plan. |
| **You change one requirement** | Applies the revision to that part of the task and carries forward the constraints that still hold. |
| **You say “stay on this step”** | Keeps the next draft on the current step and checks whether it would advance too early. |
| **Code changes during or after a passing check** | Uses the order of tool events to flag the need for a fresh check. |
| **You say “wait until I send the sample”** | An explicit handoff can stop automatic prediction locally, before a model call. The next message triggers a fresh check. |
| **The work is complete or cancelled** | Can leave the composer empty. An empty composer can also mean a draft failed validation. The trace distinguishes these outcomes. |

## Observability

Open **View trace** in the picker or select **dsh-nextcue** in the right sidebar. Follow a suggestion from the messages it used to the draft that appeared.

![Turn 2 shows the Refine draft alongside its user and assistant sources, validation checks and display outcome.](https://github.com/user-attachments/assets/ed427990-0956-40ad-ab29-a74ac56a6815)

The **Refine** draft scored **90** against a cutoff of **60**. That score is the model’s own assessment. Select **Sources** to check the quoted text, including “Stay on this step.”

| Question | Where to look | What you can inspect |
| --- | --- | --- |
| Why this draft? | **Turns** | **Context → Decision → Output** shows the input layers, competing directions, selection and output. Select a branch to inspect its sources and checks. |
| What happened on this attempt? | **Request details** | Inspect the strategy, timing, token counts, validation and inserted draft. Switch between retries within a turn. |
| Did I use the suggestions? | **Overview** | Compare shown, inserted, edited and sent drafts across the session. Select a timing bar to return to that request. |

### Request details

The strategy reads **Revise this step before advancing**. Context shows 461 input tokens. Request details adds 40 output tokens for a total of 501.

![Request details for turn 2 shows the current-step strategy, host timing and 501 total tokens.](https://github.com/user-attachments/assets/7d1df782-7dc7-4243-9427-a246f2726659)

### Session overview

Both turns showed suggestions. Neither draft was inserted in this replay. The final status comes from the last attempt in each turn. Earlier attempts remain available in Request details.

![Overview shows two requests, token usage, host latency, two shown turns and zero insertions.](https://github.com/user-attachments/assets/8075f9b6-5313-481f-b8c1-508f05f730c8)

Replaying a saved trace makes no new model call. The screenshots use synthetic conversations and recorded DeepSeek Flash responses. We captured the trace and overview panels by replaying the examples in the dsh-nextcue client offline.

## Architecture

DeepSeek Harness supplies the conversation, task progress, tool results and current session model. The dsh-nextcue host uses this context and your rules to request drafts, then checks their sources, constraints and scores. The client shows a suggestion only if the turn is still current and the composer is empty. You decide what to send.

![The client manages suggestions, preferences and traces. The host guides prediction across six directions and validates drafts. DeepSeek Harness provides session events, tool results and model replies.](https://github.com/user-attachments/assets/12144aef-5f93-4a92-ac90-ead40c138f6a)

## Cost and privacy

- **Model calls.** Automatic suggestions start with an estimated budget of 100,000 tokens per day. Manual requests are billed separately from that budget.
- **Model input.** dsh-nextcue can send up to 12 visible messages, relevant task and tool facts, up to eight recent intent labels, and any configured draft tone or custom rules to your session model.
- **Local history.** **Keep trace history** is off by default. While it is off, dsh-nextcue keeps new trace text in the current window for up to 15 minutes. Local usage statistics are separate.
- **Optional archiving.** To keep traces, turn on **Settings → dsh-nextcue → General → Keep trace history**. dsh-nextcue stores prompts, raw replies and drafts, including blocked drafts, on this device until you clear them. They may contain conversations or code. dsh-nextcue adds no encryption.
- **Existing records.** Turning archiving off stops new saves and leaves existing traces intact. To delete all dsh-nextcue records for the current session, open the sidebar gear and choose **Clear session records**. Your conversation stays intact.

## Roadmap

We plan to add prompts when a task needs your decision or a result needs checking.

## Contributing

Run `npm run check` to lint, build and test the plugin. Branch from `develop` and target `develop` in your pull request. See the [contributing guide](https://github.com/dsh-foundry/dsh-nextcue/blob/develop/CONTRIBUTING.md) for development setup and [security policy](https://github.com/dsh-foundry/dsh-nextcue/blob/develop/SECURITY.md) for private reports.

[Versioning](https://github.com/dsh-foundry/dsh-nextcue/blob/develop/VERSIONING.md) · [Changelog](https://github.com/dsh-foundry/dsh-nextcue/blob/develop/CHANGELOG.md)

Licensed under the [MIT License](LICENSE).
