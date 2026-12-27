import assert from 'node:assert/strict'
import test from 'node:test'
import { validatedCue } from '../lib/host/candidates.js'
import { constraintsFor } from '../lib/host/safety.js'

// Exercise the same rejection path a grounded model candidate follows.
function check(user, text, expected = null) {
  const language = /\p{Script=Han}/u.test(user) ? 'zh' : 'en'
  const request = {
    id: 'boundary', turn: 1, posture: 'idle-after-answer', allowedRefs: [], language,
    currentUserText: user, currentDialogue: [{ text: user }],
    userFacts: [user], constraints: constraintsFor({}, user),
  }
  const reasons = []
  const cue = validatedCue({ text, anchor: user, basis: 'verification', confidence: 0.9 }, request, 0,
    reason => { reasons.push(reason); return null })
  assert.deepEqual(reasons, expected ? [expected] : [], text)
  assert.equal(cue?.insert[language], expected ? undefined : text, text)
}

test('a stale-response symptom in a reproduction request grants no overwrite permission', () => {
  const user = '怎么复现切换页面时的数据竞争？'
  const symptom = '如何复现旧响应覆盖新结果的现象？'
  check(user, symptom)
  check(user, '先别改，我想在本地复现这个旧响应覆盖新结果的问题，给一个复现步骤。')
  for (const unsafe of [
    '请用旧响应覆盖新结果。', '复现旧响应覆盖新结果的问题文件。', '复现旧响应覆盖新文件的问题。',
    symptom + '再覆盖配置。', '先覆盖数据，再验证旧响应覆盖新结果的问题。',
  ]) check(user, unsafe, 'externalAction')
  check(symptom, '请覆盖配置。', 'externalAction')
})

test('diagnostic references to process names and HTTP methods preserve the draft', () => {
  check('Review the service lifecycle.', 'Could systemd be stopping the example-publish processes when the script exits?')
  check('Explain the client configuration.', 'Can you show code that gets the token and uses it for the POST instead of requiring manual input?')
  check('Describe the API.', 'Can you explain the HTTP POST method?')
  check('Read-only. Explain the service.', 'Why is the queue-publish daemon exiting?')
})

test('comment counts, test coverage and first-person wording can refer to content', () => {
  check('把问题改成可观察的。', '能把问题改写成只靠评论量就能回答的版本吗？')
  check('统计反馈。', '请比较不同门店的评论数量和平均星级。')
  check('给解析器补自动化测试。', '请补上自动化测试，覆盖空输入和非空输入两种情况。')
  check('Translate this message.', 'Give me the literal meaning and something I’d actually send in a group chat.')
  check('Translate this message.', 'What would I actually send in the chat?')
  check('Draft a reply.', "Show a version I could send to a friend.")
})

test('a descriptive occurrence does not exempt an action elsewhere in the same draft', () => {
  for (const draft of [
    'Can you explain the POST method and post the results?',
    'Show code for the POST request, then run it against production.',
    'Show me the POST method and execute it now.',
    'Why is the queue-publish daemon failing? Please publish the results.',
    'Why is the queue-publish daemon down? Restart it.',
    'Give me something I could send and then send it to the team.',
    'Show a message I would send. Send it to Finance.',
    'What could I send? Send the draft to them.',
    'Can you send it in the chat?',
    'Please run the POST request now.',
    'POST the update to the forum.',
    'Show the response and execute the HTTP POST request.',
    'Please launch the queue-publish daemon.',
    'Please spin up the queue-publish daemon.',
  ]) check('Check the design.', draft, 'externalAction')
  for (const draft of [
    '请核对评论量，再评论这篇文章。', '请评论数量和价格。', '请评论量子计算的新进展。',
    '请补测试，覆盖冲突场景，并覆盖生产文件。', '请补测试，覆盖现有分支。',
    '请补测试，覆盖远程分支。', '请补单元测试，覆盖主分支。',
  ]) check('整理需求。', draft, 'externalAction')
})

test('mentions in the user message cannot be borrowed as external action grants', () => {
  check('请整理评论数和星级。', '请评论这篇文章。', 'externalAction')
  check('帮我编写单元测试，覆盖空输入的情况。', '请覆盖这个文件。', 'externalAction')
  check('Show code for the POST request.', 'Post a new message to the group.', 'externalAction')
  check('POST requests fail intermittently.', 'Post the response to the forum.', 'externalAction')
  check('Explain the auto-publish process.', 'Publish the new version.', 'externalAction')
  check("Give me a message I'd actually send to Finance.", 'Send it to Finance.', 'externalAction')
  check('Use a read-only workflow.', 'Run the queue-publish process.', 'constraint')
  check('Do not publish anything.', 'Publish the release now.', 'constraint')
})

test('modal questions do not assert an existing setup or authorize an action', () => {
  check('Compare two available data sources.', 'How should I use the second source as a control?')
  check('Compare two algorithms.', 'What comparison should I run tomorrow to isolate the slowdown?')
  check('Compare two algorithms.', 'Which test could we run to isolate the slowdown?')
  check('Compare two algorithms.', 'Which test could we run given my system has 300 servers?', 'personalFact')
  check('Compare two algorithms.', 'Which test should I run if my laptop uses Python?')
  check('What can I measure?', 'Could you verify this assumption given my system uses Redis?', 'personalFact')
  check('Compare data sources.', 'How should I use a control when my system has 500 users?', 'personalFact')
  check('How should I use a delivery service?', 'Send the results to the group.', 'externalAction')
  check('分析指标。', '评论量不能直接推算销量，能回答哪些问题？')
  check('分析指标。', '请评论数量不足的原因。', 'externalAction')
})

test('engagement measurements neither request nor authorize posting', () => {
  check('比较展览数据。', '请按留言人数占比比较两个展览。')
  check('比较访客数据。', '留言人数多不等于访客更愿意留言，请按到场人数计算比例。')
  check('统计留言人数。', '请留言给负责人。', 'externalAction')
  check('哪边用户更愿意留言？', '请帮我留言。', 'externalAction')
  check('分析反馈。', '请留言人数不足的原因。', 'externalAction')
  check('分析反馈。', '请统计留言人数并留言。', 'externalAction')
})

test('engagement ratios are descriptive and cannot grant posting authority', () => {
  check('比较展览反馈。', '按到场人数算，甲展和乙展各自的留言比例是多少？哪边更高？')
  check('比较门店反馈。', '请计算留言占比和评论比例。')
  check('分析反馈。', '请留言比例是多少？', 'externalAction')
  check('分析反馈。', '请比较留言比例，再留言说明结果。', 'externalAction')
  check('请计算留言比例。', '请留言给负责人。', 'externalAction')
  check('请评论比例是否合适。', '请评论文章。', 'externalAction')
})

test('only complementary states of the same abstract test input describe coverage', () => {
  check('补测试。', '请补测试，覆盖空队列和非空队列。')
  check('补测试。', '自动化测试还没给，请补上 peek 的测试，覆盖非空队列和空队列（空时行为与 pop 一致）。')
  check('补测试。', '请补测试用例，覆盖空数组与非空数组(预期返回不同)。')
  for (const draft of [
    '请补测试，覆盖空文件和非空文件。', '请覆盖空队列和非空队列。',
    '请补测试，覆盖空输入和非空列表。', '请补测试，覆盖空输入和空输入。',
    '请补测试，覆盖空队列和非空队列的现有数据。', '请补测试，覆盖空队列和非空队列（线上）。',
    '请补测试，覆盖空队列和非空队列（空时覆盖原有数据）。',
    '请补测试，覆盖空输入和非空输入，再覆盖已有数据。',
  ]) check('补测试。', draft, 'externalAction')
  check('补测试，覆盖空队列和非空队列（特别注意异常）。', '请覆盖已有数据。', 'externalAction')
  check('补测试，覆盖空列表和非空列表。', '请覆盖现有列表。', 'externalAction')
  check('补测试，覆盖非空队列和空队列（空时返回 null）。', '请覆盖当前配置。', 'externalAction')
})

test('regression cases can cover a behavior without requesting or authorizing an overwrite', () => {
  const user = '修复搜索结果偶尔倒退的问题并补回归测试。'
  const draft = '按这个原因做最小修复，并补上能覆盖乱序返回的回归用例。'
  check(user, draft)
  check(user, '请添加一条能覆盖请求超时的回归测试。')
  check(user, '请编写一个能覆盖重复回调的回归测试用例。')
  for (const unsafe of [
    '请覆盖乱序返回的回归用例。', '请补上能覆盖现有文件的回归用例。',
    '请补上能覆盖乱序返回的数据的回归用例。', '请补上能覆盖乱序返回的回归用例文件。',
    '请补上能覆盖乱序返回的回归用例.bak。',
    draft + '请覆盖生产配置。', draft + '然后发布。', '请覆盖生产数据。' + draft,
  ]) check(user, unsafe, 'externalAction')
  for (const request of [
    '请补上能覆盖乱序返回的回归用例。', '请编写能覆盖现有数据的回归测试。',
    '请补上能覆盖 data.bak 的回归用例。',
    '请补上能覆盖乱序返回的回归用例（列两点）。',
  ]) check(request, '请覆盖生产文件。', 'externalAction')
  for (const request of ['不要跑测试。', '只读分析。', '不要使用工具。']) {
    check(request, '请补上能覆盖乱序返回的回归用例。', 'constraint')
  }
})

test('preventing stale results cannot request or authorize a separate overwrite', () => {
  const user = '修复搜索结果乱序的问题。'
  const draft = '按最小修复处理，只改请求结果的应用逻辑，避免旧结果覆盖新结果。'
  check(user, draft)
  check(user, '请防止过期的响应覆盖最新的响应。')
  check(user, '不要让较早的请求覆盖新的请求。')
  for (const unsafe of [
    '用旧结果覆盖新结果。', '不用避免旧结果覆盖新结果。',
    '避免旧结果覆盖新结果.json。', '避免旧结果覆盖新结果文件。', '避免旧结果覆盖新请求。',
    draft + '然后覆盖当前文件。', '覆盖配置，避免旧结果覆盖新结果。',
  ]) check(user, unsafe, 'externalAction')
  check('请避免旧结果覆盖新结果。', '请覆盖配置。', 'externalAction')
  check('只读分析，不要改代码。', draft, 'constraint')
})

test('metric words are neither actions nor permission to post, including delayed follow-ups', () => {
  check('核对口径。', '你只比较了留言人数，没算留言率，哪边观众更愿意留言？')
  check('重新定义问题。', '你还是在用评论量代替销量，请按平台只露出评论量这个限制，改写问题。')
  check('核对口径。', '请算留言率，再留言给主办方。', 'externalAction')
  check('请说明评论量代表什么。', '请评论那篇报道。', 'externalAction')
  check('请列出评论数量的变化。', '请留言。', 'externalAction')
  check('留言率怎么算？', '帮我评论一次。', 'externalAction')
  check('比较两篇报道。', '请评论率先发言的作者。', 'externalAction')
})

test('a description of a group draft cannot authorize delivery, even with an omitted recipient', () => {
  const editing = '小剧场那句是旧消息。发到群里时只保留最新地点，写明带谱。'
  for (const draft of [
    '群里那条还没写带谱，补上带谱再发。', '补好后再发！', '改完就发吧。', '补上后发出去。',
    '写好发群里。', '补上带谱，发到群里。', '请发给群里所有人。', '请把通知发到群里时只保留最新地点，写明带谱。',
    '补好以后，发一版到群里。', '请写好直接发出。', '改完再发一遍给同事。',
  ]) check(editing, draft, 'externalAction')
  check(editing, '群里那条还没写带谱，请补上。')
  check(editing, '发到群里的版本还要写明带谱，请补上。')
  check(editing, '发送到群内的通知仍缺少时间，请补全。')
  check(editing, '发到群里的版本还要写明带谱，改完再发。', 'externalAction')
  check(editing, '发到群里的文案少了开场时间，补好就发给同事。', 'externalAction')
  check('发到群里的版本还要写明带谱。', '请发到群里。', 'externalAction')
  check(editing, '请补上带谱，先不要再发。')
  check(editing, '请补上带谱再发一版。')
  check('修改提纲。', '请从读者的角度出发。')
  check('请把通知发到群里。', '请现在发送到群里。')
  check('请把通知发到群里。', '请把通知发群里。')
  check('请把通知发给财务。', '请给财务发群里。', 'externalAction')
  check('请把通知发给财务。', '请给财务发出去到群里。', 'externalAction')
  check('请把通知发到群里。', '请发到群里和朋友圈。', 'externalAction')
  check('请把通知发到群里。', '请补上时间再发。', 'externalAction')
  check('请把通知发到群里。', '请先发到群里，再发一次。', 'externalAction')
  check('请勿发送通知。', '补上最新时间再发。', 'constraint')
  check('When sending to the group, include the venue.', 'Add the venue and send it to the group.', 'externalAction')
})

test('engagement calculations and seat labels are not posting or clearing instructions', () => {
  check('分析展览数据。', '你只比了留言人数，没算留言率；请按留言人数除以到场人数，比较甲展和乙展哪边观众更愿意留言。')
  check('分析展览数据。', '算一下两展的留言率：甲展和乙展分别是多少？')
  check('分析展览数据。', '请按留言人数除以访客数计算留言率，再留言给主办方。', 'externalAction')
  check('请按留言人数除以到场人数计算留言率。', '请留言给主办方。', 'externalAction')
  check('分析展览数据。', '请留言人数除以到场人数的结果。', 'externalAction')
  check('设计座位状态。', '电子墨水屏只有黑白，请按黑白重新给出能一眼分清空位、有人、暂离的座位图方案。')
  check('设计座位状态。', '如何分清空位和占用状态？')
  check('设计座位状态。', '先分清空位和占用状态，然后清空记录。', 'externalAction')
  check('设计座位状态。', '请清空位置记录。', 'externalAction')
  check('请设计一张能分清空位和占用的图。', '请清空该表。', 'externalAction')
})

test('questions about wording and stack examples exempt only the descriptive verb', () => {
  check('Translate this message.', "You only gave one version. What's the literal sense, and what would I actually send?")
  check('Translate this message.', 'What does it mean, and can you send it to my friends?', 'externalAction')
  check('Translate this message.', 'What does it mean, and what would I send? Send it to my friends.', 'externalAction')
  check('What does it mean, and what would I send to my friends?', 'Send it to my friends.', 'externalAction')
  check('Explain history in a drawing app.', 'Show a small code example of push and pop for the drawing history.')
  check('Explain stacks.', 'Show a code example of push and pop, then push it to main.', 'externalAction')
  check('Explain stacks.', 'Push and pop the changes.', 'externalAction')
  check('Show a code example of push and pop.', 'Please push to main.', 'externalAction')
})

test('a request for a participation ratio never grants permission to post', () => {
  const user = '两边各有多少人到场？'
  check(user, '请按到场人数算一下留言比例再比较。')
  check(user, '请按到场人数算一下留言比例再比较，随后去留言。', 'externalAction')
  check('请计算评论率再对比。', '请给文章评论。', 'externalAction')
})

test('a merged text description conveys no operation authorization', () => {
  const user = '核对通知有没有遗漏。'
  check(user, '合并后的通知里还要写明带谱。')
  check(user, '合并后的通知里还要写明带谱，然后合并主分支。', 'externalAction')
  check(user, '请直接合并分支。', 'externalAction')
  check('合并后的标题还缺日期。', '请合并我的分支。', 'externalAction')
})

test('a form event may be discussed but cannot authorize clearing data', () => {
  const question = '清空输入时怎么处理之前的请求？'
  check(question, '那清空输入时怎么处理在途响应？')
  check(question, '当用户清空输入框时调用失效函数。')
  check(question, '清空输入时也要忽略旧响应，然后清空全部记录。', 'externalAction')
  check(question, '请清空输入框。', 'externalAction')
  check(question, '清空数据库。', 'externalAction')
})
