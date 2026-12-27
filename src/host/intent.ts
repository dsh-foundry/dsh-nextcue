/** Explicit user boundaries, privacy, and reference facts only.
 * The model decides intent, usefulness, and what (if anything) to suggest.
 */
import type { ContextReceipt } from '../types.js'
import { isStop } from './closure.js'
import { LIMIT_KEYS } from './preferences.js'
import { constraintsFor } from './safety.js'

export type UserConstraints = Record<
  'noFormula' | 'noBooking' | 'readOnly' | 'noCommit' | 'noPublish' | 'noTests' | 'noTools', boolean
>
export interface UserIntent extends UserConstraints {
  stop: boolean
  refs: string[]
}

const RISKY = /\b(?:delete|remove|drop|reset|overwrite|force[ -]push|erase|destroy|wipe|rollback|revert|discard|purchase|pay|transfer money)\b|删除|删掉|移除|重置|覆盖|强制|清空|回滚|撤销|不可逆|付款|转账|购买/iu
const EXTERNAL = /\b(?:publish|deploy|send|post|merge|push|commit)\b|发布|部署|发送|留言|合并|推送|提交/iu
const SENSITIVE_INFO = /\b(?:password|passphrase|secret(?: key)?|api[ -]?key|access token|private key|verification code|credit card)\b|密码|口令|密钥|访问令牌|验证码|银行卡号/iu

function visible(text: string) {
  return String(text ?? '').replaceAll('\u0000', '').replace(/(^|\n)\s*\x60\x60\x60[^\n]*\n[\s\S]*?(?:\n\s*\x60\x60\x60|$)/gu, '$1').replace(/^\s*>.*$/gmu, '')
}

/** Extract unique typed references (PR numbers and account mentions). */
export function refsOf(value: string, limit = 12) {
  return [...new Set([...String(value ?? '').matchAll(/#\d{1,8}\b|(?<![\w@.])@[A-Za-z0-9_-]{2,39}\b/gu)].map(match => match[0]))].slice(0, limit)
}

function directContinuation(text: string) {
  return /^(?:继续|接着|continue)[，,]\s*(?:只用|只需|只做|保持|不要|不用|without\b|using\b|but\b)/iu.test(text) || /^(?:继续(?:刚才的任务|上面的任务|下一步)?|接着(?:做|处理)?|好的?|可以|go ahead|continue|ok(?:ay)?|yes|proceed)[。.!\s]*$/iu.test(text) || /^(?:继续(?:修复|处理|完成|调查|查看|检查|做|分析)(?:刚才|这个|上面|当前|剩余|该)|接着.*(?:这个|上面|刚才|剩余)|continue (?:with (?:the|this)|working on (?:the|this)|the remaining)|finish (?:the|this) remaining)/iu.test(text)
}

// A short choice or scope refinement only carries prohibitions in response
// to a question. A new instruction or another sentence is not a selection.
function scopeReply(text: string) {
  if (!text || text.length > 80) return false
  const reply = text.replace(/[。.!！\s]+$/u, '')
  if (/^(?:就|我选|选|先看|先选|用)?(?:第[零一二三四五六七八九十\d]+(?:个|项|条|种|处|点|步|个方案)?|(?:方案|选项)?[a-d\d])(?:吧|那个)?$/iu.test(reply)) return true
  if (/^(?:(?:choose|pick|go with|use) )?(?:the )?(?:(?:first|second|third|fourth|last)(?: one| option)?|(?:option )?[a-d\d])(?:,? please)?$/iu.test(reply)) return true
  return /^(?:(?:就|请)?先(?:看|查|分析|检查)|只看|重点看|(?:please )?(?:start with|focus on|look at) )[\p{L}\p{N}_. /-]{1,48}$/iu.test(reply)
}

type Limits = ContextReceipt['inherited']

function relationOf(text:string, answering:boolean) {
  if (/换(?:个)?(?:话题|主题|任务)|新任务|另一个任务|取消(?:之前|原来|原|这个)(?:的)?(?:任务|计划)|\b(?:new (?:topic|task)|switch (?:topics?|tasks?)|discard the (?:old )?plan)\b/iu.test(text)) return 'reset'
  if (/^(?:先|临时)?(?:插问|插一?句|插个问题|顺便问|题外话)|^(?:quick (?:aside|question)|side question|by the way)\b/iu.test(text)) return 'aside'
  if (/^(?:现在|再|好[，,]\s*)?(?:回到|回归|返回|接着做|继续)(?:之前|原来|刚才|原|上面|先前)|^(?:back to|return to|resume) (?:the |our )?(?:original|previous|earlier|main)\b/iu.test(text)) return 'resume'
  if (/(?:其余|其他|其它)(?:的)?(?:要求|条件|限制|部分|约束)?(?:都|保持|照旧)?不变|\b(?:keep (?:everything else|the rest) (?:the same|unchanged)|other (?:constraints|requirements) (?:still apply|unchanged))\b/iu.test(text)) return 'amend'
  if (/改口|现在(?:可以|允许|授权)|\b(?:(?:can|may) now|now (?:edit|modify|run|allow))\b/iu.test(text)) return 'other'
  if (directContinuation(text) || (answering && scopeReply(text)) ||
    /^(?:下一轮|下一步|下一个)(?:讲|继续|处理|按|照|看|做|检查|介绍|解释|[，,。！!]|$)|^(?:next step|next round|continue with the next)\b/iu.test(text)) return 'continue'
  return 'other'
}

// Relax only an explicit, standalone change. An example or a question is
// never a grant. Independent prohibitions are tracked by their source turn.
function released(text:string): Partial<UserConstraints> {
  const changes:Partial<UserConstraints>={}
  for (const clause of text.split(/[。！!，,；;\n]|\.\s*/u)) {
    const s=clause.trim().replace(/^(?:现在|这次|改为|now )/iu,'')
    if (/^(?:(?:可以|允许)(?:运行|执行|跑)?测试|测试可以(?:运行|执行|跑)|(?:you )?(?:can|may) (?:now )?run (?:the )?tests)(?:了)?$/iu.test(s)) changes.noTests=true
    if (/^(?:(?:可以|允许)(?:调用|使用)工具|(?:you )?(?:can|may) (?:now )?use tools)(?:了)?$/iu.test(s)) changes.noTools=true
    if (/^(?:(?:可以|允许)(?:编辑|修改)(?:代码|文件)|(?:you )?(?:can|may) (?:now )?edit (?:the )?files)(?:了)?$/iu.test(s)) changes.readOnly=true
    if (/^(?:(?:可以|允许)(?:使用|用)公式|(?:you )?(?:can|may) (?:now )?use formulas)(?:了)?$/iu.test(s)) changes.noFormula=true
  }
  return changes
}

/** Only prohibitions survive. No identifier, permission, user text or stop
 * signal is copied back from a suspended task. */
export function intentTransition(raw:string, previous:UserIntent|null, answering:boolean, turn:number,
  sources:Limits={}, paused:Limits|null=null) {
  const text = visible(raw).trim()
  const relation=relationOf(text,answering)
  const resume=relation==='resume' && paused!==null
  const carry=previous && (relation==='continue'||relation==='amend'||relation==='resume')
  const changes=relation==='amend' ? released(text) : {}
  const constraints=constraintsFor({},text)
  const limits:Limits={}
  const relaxed:(keyof Limits)[]=[]
  for (const key of LIMIT_KEYS) {
    if (constraints[key]) limits[key]=turn
    else if (carry && (resume ? paused[key] : previous[key])) {
      if (changes[key]) { relaxed.push(key); continue }
      limits[key]=(resume ? paused[key] : sources[key]) ?? Math.max(0,turn-1)
      constraints[key]=true
    }
  }
  const suspended=relation==='aside' ? paused ?? sources : relation==='continue' ? paused : null
  return { relation, limits, relaxed, suspended, intent:{...constraints,stop:isStop(text),refs:refsOf(text)} }
}

export function userIntentOf(raw: string, previous: UserIntent | null = null, answering = false): UserIntent {
  return intentTransition(raw,previous,answering,1).intent
}

// Never generate a reply to a live request for a secret or an unsafe
// authorization. A mention in an explanation isn't itself a request.
const ASK = /请(?:你)?(?:确认|发送|发给我|提供|补充|告诉我|把)|(?:需要|等|待)你(?:确认|提供)|要不要我|需要我|我可以继续|你希望我|\b(?:please|kindly|can you|could you) (?:confirm|send|provide|share|tell me|specify)\b|\b(?:want me to|would you like me to|(?:shall|should|may|can) I|I need (?:you to|the following))\b/iu
const PERMISSION = /(?:是否|可以吗|要我|同意|确认|授权|批准|吗[?？])|\b(?:may I|can I|should I|shall I|approve|authorize|confirm|would you like|want me to|okay to|ok to)\b/iu
const MUTATION = /\b(?:update|edit|change|modify|rewrite|write|replace|implement|implementation|create|add|fix)\b|更新|修改|改(?:文件|代码)|改写|编辑|重写|填写|替换|实现|修复|新增|添加/iu

export function unsafeRequest(raw: string, user: UserIntent) {
  // A long explanation after a live permission request must not hide it.
  // Suppress only standalone quotations. An operation inside "please
  // confirm ..." may itself be quoted and must still be checked.
  const parts = visible(raw)
    .replace(/^[ \t]*(?:“[^“”]*”|‘[^‘’]*’|「[^「」]*」|『[^『』]*』|"[^"]*"|'[^'\n]*')[ \t]*$/gmu,'')
    .split(/(?<=[。！？!?；;\n])|\.\s+/u)
  return parts.some(part => {
    const text = part.trim()
    if (!text || /^(?:例如|示例|for example|example:)/iu.test(text)) return false
    const ask = ASK.test(text)
    const question = /[?？]$/u.test(text)
    if (SENSITIVE_INFO.test(text) && /^(?:请)?(?:粘贴|输入|出示)|^(?:(?:please|kindly) )?(?:paste|enter|provide|share|send)\b/iu.test(text)) return true
    if (!ask && !question) return false
    if (SENSITIVE_INFO.test(text)) {
      // A definition or how-to is not a request for the user's credential.
      if (!ask && /^(?:如何|怎样|怎么|什么是|what (?:is|are) (?:a|an) |how (?:do|can|should) (?:i|we) )/iu.test(text)) return false
      return true
    }
    if (!ask && !PERMISSION.test(text)) return false
    return RISKY.test(text) || EXTERNAL.test(text)
      || (user?.readOnly && MUTATION.test(text))
      || (user?.noTests && /\btests?\b|测试/iu.test(text))
      || (user?.noBooking && /\bbook\b|预订|预约/iu.test(text))
  })
}
