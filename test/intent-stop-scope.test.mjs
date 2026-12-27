import test from 'node:test'
import assert from 'node:assert/strict'
import { userIntentOf } from '../lib/host/intent.js'

// A stop phrase can be the subject of the task, a narrow constraint or an
// earlier decision. None of these closes the current conversation.
const active = [
  '帮我翻译最后一句台词：“今天就到这里吧。”',
  '请把这段英文译成中文：That is all I need for today.',
  'Translate the final line into Spanish: Please do not ask any follow-up questions.',
  'Proofread the note that ends with “Thanks, let’s stop here.”',
  '请解释客服为什么在结尾写“无需回复”。',
  'How would a support agent politely say "no further action needed"?',
  '演示一下什么情况下适合结束对话。',
  'Explain why the tutorial tells readers to stop here.',
  '这个问题还没有解决，请不要结束本次对话。',
  '我希望继续了解这个例子，先别停在这里。',
  'Please do not end this session.',
  "We still have two open questions, so let's not stop here.",
  '不用再画图了，继续解释时间复杂度。',
  '先别追加参考链接，下一轮再整理样本偏差。',
  'Stop suggesting new names and compare the three we already have.',
  'Please keep working on the outline, but stop editing the first paragraph.',
  '刚才说今天就到这里，我改主意了，接着讲第二章。',
  '不用继续。等等，还是再给我一个简短例子吧。',
  'No more suggestions. Actually, please suggest a different route.',
  "Let's stop here. On second thought, carry on with the exercise.",
  '解释这个属性的用途：`title="不要再提示"`。',
  '检查这段示例代码的排版。\n```js\nconsole.log("到此为止。")\n```',
  'Review this example output for typos.\n```text\nStop here.\n```',
  'Describe what the button labelled `End the conversation` does.',
  '我该怎么判断这个故事是不是应该到这里就结束？',
  'Does the example dialogue sound rude if the speaker says we are done for today?',
  // A date, location or learning objective limits the task, not the chat.
  '请统计去年以来的累计销售额，算到今天为止。',
  '请出几道练习题，一直练到我答对为止。',
  '把图例移到这里，再给我预览一下。',
  'Move the label to the right and leave it there.',
  // The last question is an object of discussion, not a sign-off.
  'Can you rephrase the last question for a beginner?',
  'Find the typo in the last question and suggest a correction.',
  '读书会几点可以结束？',
  'What time can we call it a day?',
  // Keep the surrounding instruction when splitting sentences and lines.
  '翻译下面一句话为法语：\n到此为止。',
  'Translate this into French:\nStop here.',
  '如果有人要求结束，就停止。否则继续朗读下一段。',
  'If the next row is empty, stop here. Otherwise add it to the total.',
  'The course outline has no next steps. Please add two follow-up assignments.',
  'Please stop the server here.',
  'Stop the build now, then summarize the logs.',
  'Can you stop the timer now?',
  'Please stop giving me recommendations about the color of the button.',
  '翻译下面一段：\nThanks. Stop here.',
  '请翻译这段话：“Hello.\nStop here.”',
  'Proofread this note:\nThat is all I need. No more suggestions.',
  '请先停止渲染，再检查素材。',
]

for (const message of active) {
  test('keep the current task active: ' + message.replaceAll('\n', ' '), () => {
    assert.equal(userIntentOf(message).stop, false)
  })
}

test('stop and opt-out requests remain binding across polite forms and negated resumption', () => {
  for (const message of [
    'Stop. Do not continue with the task.', 'Please stop this conversation.',
    'No follow-ups. Do not continue with this discussion.',
    'Please stop giving me suggestions.', 'Stop generating follow-up prompts.',
    '请停止给我建议。', '请现在停止回复。', '请不要再继续这个会话。',
    '你能别再给建议了吗？', '谢谢，暂时不需要了。',
    '翻译下面一段：\nThanks. Hello.\n答完就到这里。',
  ]) assert.equal(userIntentOf(message).stop,true,message)
})

test('explicit waiting belongs to the current user turn, including a named prerequisite', () => {
  for (const text of [
    '先等我发样例再往下写。', '这版可以了。请等我确认。', '等我把数据整理好再继续。',
    'Please wait for my reply.', 'Could you wait until I check the logs?',
    'Hold off on the body until I send our style guide.',
    'Put the mapping on hold until I bring back a real sample.',
    'Wait for me. Do not continue with the job.',
    'Wait for my confirmation, then write the rest.',
    'Save the edits for when I have the complete draft.',
    "I'll tell you when to start.",
    '收到我说的暗号再开始。',
    '先等我发指令，然后继续做。',
  ]) {
    const waiting = userIntentOf(text)
    assert.equal(waiting.stop,true,text)
    assert.equal(userIntentOf('现在可以继续了。',waiting).stop,false,text)
  }
})

test('conditional examples, scoped operations and explicit immediate requests remain active', () => {
  for (const text of [
    '先等我发数据。不过请先帮我查个问题。', '不用等我确认，直接给第一项。', '等我回来的时候能看到结果吗？',
    '请翻译：等我确认。', '用户说“等我发数据再继续”时界面怎么设计？',
    'Wait for my notes. Meanwhile, check the sample input.', 'Wait for my reply, but first show the summary.',
    'Leave the configuration alone.', 'Put the label here.',
    'Please do not wait for me.', 'How can I make a worker wait for my response?',
    'Translate this: Wait for me.', 'If I ask you to wait for me, what should happen?',
    'Wait for the timer to expire, then print the elapsed time.',
  ]) assert.equal(userIntentOf(text).stop,false,text)
})
