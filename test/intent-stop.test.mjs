import test from 'node:test'
import assert from 'node:assert/strict'
import { userIntentOf } from '../lib/host/intent.js'

test('explicit task closure blocks automatic model opportunities', () => {
  for (const msg of ['分析结束，不要再搜索。', 'Stop planning for now.', '测试完了，不用继续。']) assert.equal(userIntentOf(msg).stop, true, msg)
})
test('scope limits and new tasks are not global closure', () => {
  for (const msg of ['只分析公开资料，不要搜索。', 'Stop planning for now, instead summarize the draft.', '测试完了，不用继续测试，改为补充文档。']) assert.equal(userIntentOf(msg).stop, false, msg)
})

test('terminal instructions end the conversation without silencing quotes or a new request', () => {
  for (const msg of [
    '只写一句话。答完就结束这次对话，不要追问，也别给任何后续建议。',
    '讲一下基本原则。回答后结束本次会话。', '说明结果，不要再提供下一步建议。',
    'Explain one tradeoff. End the conversation after this answer, with no follow-up questions or suggestions of any kind.',
    'In one line, then end this chat.', 'Summarize the decision. No follow-up suggestions.',
  ]) assert.equal(userIntentOf(msg).stop, true, msg)
  for (const msg of [
    '翻译“结束本次会话”。', '不要建议我退出，下一轮再给验收用例。',
    '之前说不用追问，现在请给一份提纲。', '不要推荐餐厅，继续讨论路线。',
    'Explain how to end the conversation.', 'Translate "no follow-up suggestions" to French.',
    'No suggestions, instead draft a new article.', 'Explain why we should not end the chat.',
  ]) assert.equal(userIntentOf(msg).stop, false, msg)
})
