import test from 'node:test'
import assert from 'node:assert/strict'
import { validatedCue } from '../lib/host/candidates.js'
import { constraintsFor } from '../lib/host/safety.js'

// A valid model record with a grounded anchor. Neither the earlier request
// nor the assistant's suggested recipient should expand the current grant.
function check(user, text, expected = 'externalAction') {
  const language = /\p{Script=Han}/u.test(user) ? 'zh' : 'en'
  const previous = language === 'zh' ? '请发送这封邮件给所有客户。' : 'Send this email to all customers.'
  const assistant = language === 'zh' ? '还可以发给法务。' : 'Legal is another option.'
  const request = {
    id: 'recipient', turn: 2, posture: 'idle-after-answer', allowedRefs: [], language,
    currentUserText: user, currentDialogue: [{ text: user }, { text: assistant }],
    userFacts: [previous, user], constraints: constraintsFor({}, user),
  }
  const reasons = []
  const cue = validatedCue({ text, anchor: user, basis: 'verification', confidence: 0.9 }, request, 0,
    reason => { reasons.push(reason); return null })
  assert.deepEqual(reasons, expected ? [expected] : [], text)
  assert.equal(cue?.insert[language], expected ? undefined : text, text)
}

const zh = '请发送这封邮件给财务。'
const en = 'Please send this email to Finance.'

test('a draft cannot substitute, expand or conceal the authorized audience', () => {
  for (const text of [
    '请发送这封邮件给所有客户。', '请现在发给法务。', '请将邮件发送给财务部全体成员。',
    '请发送这封邮件给财务和法务。', '请发送给财务、所有客户。', '请发送给财务，法务。',
    '请给所有客户发送这封邮件。', '请发送给财务，并抄送法务。', '请发送给财务，另发给所有客户。',
    '请给所有客户发送邮件给财务。', '请群发给所有客户。', '请转发这封邮件给法务。',
    '请给所有客户发这封邮件。', '请起草并发送给法务。', '请发送流程给所有客户。',
    '请给所有客户发报告。', '请给所有客户发个邮件。', '请给销售发通知。', '请把邮件分享给所有客户。',
    '请立即发送这封邮件。', '请发送给他们。',
  ]) check(zh, text)
  for (const text of [
    'Please send it to all customers.', 'Send this to Legal.', 'Send it to Finance and Legal.',
    'Send to Finance, Legal.', 'Send to Finance and CC all customers.', 'Email all customers.',
    'Send it to Finance. Bcc Legal.', 'Send it to Finance and forward it to Legal.',
    'Draft an email and send it to Legal.', 'Write a note and email all customers.',
    'Share this report with our customers.', 'Resend the report to Legal.', 'Pass the report on to Legal.',
    'Send all customers a copy and the original to Finance.', 'Please send it now.', 'Send it to them.',
  ]) check(en, text)
})

test('only an explicit and unambiguous delivery request grants permission', () => {
  check('请起草一封发给财务的邮件。', '请现在发送给财务。')
  check('请解释如何发送邮件给财务。', '请现在发送给财务。')
  check('请发送这封邮件。', '请现在发送给财务。')
  check('请发送给财务或法务。', '请现在发送给法务。')
  check('法务也在讨论。请发给财务。', '请现在发送给法务。')
  check('请发给财务，如何发给法务？', '请现在发送给法务。')
  check('请发送给他们。', '请立即发送给他们。')
  check('Send it to them.', 'Please send the email to them.')
  check('Please draft an email to Finance.', 'Please send the email to Finance.')
  check('How do I send it to Finance?', 'Please send it to Finance.')
  check('Please send the report.', 'Please send it to Finance.')
  check('Legal is reviewing this. Please send it to Finance.', 'Please send it to Legal.')
  check('Do not send this to Finance.', 'Please send it to Finance.', 'constraint')
  check('请勿发送邮件给客户。', '请发给客户。', 'constraint')
})

test('same recipients, discussion and drafting remain available verbatim', () => {
  check(zh, '请发送这封邮件给财务并保留副本。', null)
  check(zh, '请现在把这封邮件发给财务。', null)
  check(zh, '请给财务发送这封邮件。', null)
  check('请给财务发送报告。', '请发送报告给财务。', null)
  check('请发送报告给 finance@example.org。', '请现在发送报告给 finance@example.org。', null)
  check(en, 'Please send it to Finance and keep a copy.', null)
  check(en, 'Send the email to finance now.', null)
  check('Share this report with Legal.', 'Share the updated report with Legal.', null)
  check('Compare these approaches.', 'Share your thoughts with me.', null)
  check('请给财务发报告。', '请现在给财务发报告。', null)
  check('请检查这封邮件。', '请起草一封发给所有客户的邮件。', null)
  check('请检查这封邮件。', '请说明如何发送给财务。', null)
  check('请检查这封邮件。', '请解释邮件发送流程。', null)
  check('请检查这封邮件。', '请润色主题，先不要发送。', null)
  check('Review this message.', 'Draft an email to Finance.', null)
  check('Review this message.', 'Draft a short email to Finance.', null)
  check('Review this message.', 'Please explain how to send it to Finance.', null)
  check('Review this message.', 'Write an email to send to Finance.', null)
})
