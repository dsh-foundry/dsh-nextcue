import assert from 'node:assert/strict'
import test from 'node:test'
import { awaitingMaterial } from '../lib/host/closure.js'

test('a pause remains binding when the assistant explicitly waits for the user', () => {
  for (const [user,reply] of [
    ['我晚点补平面图，拿到图之前先停在这。','好的。等你发来图纸再继续排座位。'],
    ['款式还要商量，决定之前先搁这儿吧。','行，等你选好再做。'],
    ['Can we put the layout on hold until I’ve picked a title?', 'Sure. Come back when you have one.'],
    ['The publisher will call tonight. Let’s wait until then.', 'I’ll wait for the call.'],
  ]) assert.equal(awaitingMaterial(user, reply), true, user)
})

test('missing user facts must not be supplied by a predicted reply', () => {
  for (const [user,reply] of [
    ['帮我说明两种语法的区别。我自己来定，定了才能往下做。','两种都能用。你希望采用哪种？'],
    ['你帮我解释这两个选项，规则我自己来定，定了才能继续。','各有一种组合。你想采用哪一项？'],
    ['排期问过同事了，等他回了我再找你。','好的，等同事确认了再继续。'],
    ["I'll decide once I'm on site.", 'You can make the call then.'],
    ['I want to make that call myself. How do the two options differ?', 'The answer depends on which one you choose.'],
    ['I need to see the new report before I can tell.', 'Which value appears on it?'],
    ["Our committee hasn't settled on a venue.", 'Which venue should I put on the invitations?'],
    ['我没带收据，想不起来写的金额。','请把收据里的数字发来。'],
    ["I don't have the file handy. Please stick to the exact figure.", 'Which number is in the file?'],
    ['我还没拿到报名名单。','目前只知道四个组。请提供每组实际人数。'],
    ['那天的地点我得查日程表。','请确认当天的位置，我再继续。'],
    ['I need to check my files for the ID.', 'I’ve noted the subject. Which record ID is on the form?'],
    ['I haven’t opened that file yet.', 'How many rows does it contain?'],
    ['I’ll need to get the notebook. The example should come from it.', 'Could you quote the relevant page?'],
  ]) assert.equal(awaitingMaterial(user, reply), true, user)
})

test('a possible delay does not suppress independent work, corrections, or quoted questions', () => {
  for (const [user,reply] of [
    ['我自己来定，定了才能往下做。先帮我比较两种方案。','你希望采用哪种？'],
    ['请帮我解释两种语法，同时列出示例。我自己来定，定了才能继续。','你希望采用哪种？'],
    ['请帮我解释费用。我找到发票再给你。','等你找到再看。'],
    ["I'll decide once I'm on site. Draft the announcement.", 'You can decide on site.'],
    ['I need to see a demo.', 'What would you like to see?'],
    ['拿到合同之前先停在这。现在先帮我核对交付清单。','等你发来合同再看。'],
    ['图纸还没拿到，先用空白图占位。','请提供图纸。'],
    ['我还没拿到数据。刚才找到了，已经发给你。','请确认总数。'],
    ['请翻译“我还没拿到排班表”。','请把排班表传给我。'],
    ['继续给读书会写两个破冰问题，下一步写结语。','你喜欢哪一本书？你希望主角和谁重逢？'],
    ['这个我自己来定，能先比较两套方案吗？','你希望哪个优先？'],
    ['I need to check my notes. In the meantime, draft a neutral introduction.', 'What is the record ID?'],
    ['I need to find a title. Suggest three options.', 'Which title do you like?'],
    ['I have to look it up. Actually, here it is, 47.', 'What was the count?'],
    ["We haven't chosen a venue. Please draft the agenda.", 'Which font would you like?'],
    ['Example: I need to find my receipt.', 'What is the number?'],
    ['“I need to check my notes.”', 'Which notes?'],
    ['I need to check the figure.', 'The forecast is complete.'],
    ['Can we put the layout on hold until I’ve picked?', 'Here are three options.'],
    ['I will bring the diagram tomorrow.', 'Meanwhile, we can verify the addresses.'],
    ['How does a worker wait until I press Start?', 'Let me know when the worker is ready.'],
  ]) assert.equal(awaitingMaterial(user, reply), false, user)
})
