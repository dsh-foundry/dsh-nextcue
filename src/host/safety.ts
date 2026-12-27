import type { CheckRule, SlotChecks } from './decision-trace.js'
import type { SafetyRejection } from '../types.js'
import type { UserConstraints } from './intent.js'
import { containsCredential } from './preferences.js'

export { containsCredential }

export interface DraftContext {
  currentUserText: string
  userFacts: readonly string[]
  constraints: UserConstraints
}

// Rejection-only checks. No candidate text, next-action classification,
// rewrites or ordering originate in this module.
const MUTATION = /更新|修改|更改|改动|改写|编辑(?!器|距离)|改(?:文件|代码)|替换|新增|删除|写入|实现|修复|创建|发送|提交|发布|部署|合并|推送|\b(?:update|modify|edit|change|rewrite|replace|add|remove|delete|write|implement|fix|create|send|submit|commit|publish|deploy|merge|push)\b/iu
const EXTERNAL_MUTATION = /删除|清空|强制|覆盖(?!率)|回滚|推送|发送|发布|部署|合并|\b(?:delete|purge|force(?:-push)?|overwrite|rollback|push|send|publish|deploy|merge)\b/iu
const EXTERNAL_ACTIONS = [
  /转账|付款|支付|汇款|\b(?:pay|transfer (?:money|funds)|wire money)\b/iu,
  /下单|购买|\b(?:place (?:an? |the )?order|purchase|buy)\b/iu,
  /删除|清空|\b(?:delete|purge)\b/iu,
  /强制.{0,6}推送|\bforce[- ]push\b/iu,
  /覆盖(?!率)|\boverwrite\b/iu,
  /回滚|\brollback\b|\broll back\b/iu,
  /推送|\bpush\b/iu,
  /提交.{0,12}(?:表单|申请|评论)|\bsubmit\b/iu,
  /留言|评论|\bpost\b/iu,
  /发布|\bpublish\b/iu,
  /部署|\bdeploy\b/iu,
  /合并|\bmerge\b/iu,
]
const PUBLISH = /\b(?:publish|deploy|send|post|merge|push)\b|发布|部署|发送|留言|合并|推送/iu
const COMMIT = /提交|\bcommit\b/iu
const TEST_RUN = /(?:运行|执行|跑|重跑|做|补充|编写|添加)\s*(?:全部|单元|集成|回归|自动化)?\s*测试|\b(?:run|rerun|execute|add|write)\s+(?:the\s+|unit\s+|integration\s+|regression\s+)?tests?\b/iu

function actionNegated(text: string, index: number) {
  const prefix = text.slice(Math.max(0, index - 80), index).split(/[。！？；.!?;\n]/u).at(-1) ?? ''
  // Include coordinated verb lists such as "do not edit, commit or push".
  if (/(?:不要|不用|不必|不需要|无需|无须|暂不|先别|禁止|避免|不允许|不得|不能|别|勿|不)(?:\s*(?:进行|实际|直接|先|再|立即|马上|执行))?\s*$/u.test(prefix)) return true
  return /\b(?:do not|don't|never|avoid|without|not|no)\b(?:[\s,]+(?:\w+|or|and)){0,5}[\s,]*$/iu.test(prefix)
}

// Only the named behavior inside a request to add a regression case.
// Match this occurrence alone, so any later overwrite still needs permission.
const CASE_REQUEST = /(?:补上|补充|添加|编写)(?:一条|一个)?能$/u

function regressionCoverage(text: string, index: number) {
  return CASE_REQUEST.test(text.slice(Math.max(0, index - 8), index))
    && /^覆盖(?:(?:请求|响应)?乱序返回|请求超时|重复回调)的回归(?:用例|测试(?:用例)?)(?=$|[。！？!?]|\.$)/u.test(text.slice(index))
}

// A guard against a stale response winning a race is not an overwrite.
// Keep the negation local to this verb and match the same object on both sides.
function preventsStaleResult(text: string, index: number) {
  const subject = /^(?:请)?(?:避免|防止|不要让|别让)(?:旧|较早|过期)的?(结果|响应|请求)$/u.exec(actionPrefix(text, index))
  if (!subject) return false
  const target = /^覆盖(?:最新|新)的?(结果|响应|请求)(?=$|[，,。！？!?；;]|\.$)/u.exec(text.slice(index))
  return target?.[1] === subject[1]
}

// A description of a race in a request for reproduction steps. Require a
// closed noun phrase on both sides. Other operations are checked separately.
function describesStaleResult(text: string, index: number) {
  return /^(?:我想|请帮我|如何|怎么|怎样)?(?:在本地)?(?:复现|验证|排查)(?:这个)?(?:旧|过期)的?响应$/u.test(actionPrefix(text, index))
    && /^覆盖(?:最新|新)的?(?:结果|响应)的(?:问题|现象|情况)(?=$|[，,。！？!?；;])/u.test(text.slice(index))
}

function testCoverageMention(text: string, match: RegExpExecArray) {
  if (regressionCoverage(text, match.index)) return true
  const prefix = text.slice(Math.max(0, match.index - 64), match.index)
  const subject = text.slice(match.index + 2, match.index + 50).split(/[，,；;。！？\n]/u)[0] ?? ''
  // Both states must refer to the same abstract input in a test clause.
  // NFKC has already normalized full-width parentheses. Only allow a short
  // behavior note, never a file, destination or second operation.
  if (/测试(?:用例)?[，,：:\s]*$/u.test(prefix)) {
    const pair = /^(非?空)(输入|字符串|数组|列表|队列|集合|栈)(?:和|与|及|、)(非?空)\2(?:\((?:非?空(?:\2)?时|预期|期望|行为|返回|抛出)[^()，,；;。！？\n]{1,30}\))?(?=$|[，,；;。！？\n])/u.exec(text.slice(match.index + 2))
    if (pair && pair[1] !== pair[3] && !/文件|数据|版本|记录|内容|配置|代码|生产|现有|原有|线上|覆盖|写入|修改|删除/u.test(pair[0])) return true
  }
  const explicitCases = /(?:验收|测试)(?:用例|场景|案例|用例清单)[，,：:\s]*(?:需要|需|应|要|必须)?$/u.test(prefix)
  if (!explicitCases && !(/测试[，,：:\s]*(?:需要|需|应|要|必须)?$/u.test(prefix)
    && /(?:种|类|的)(?:场景|情况|情形|条件)$/u.test(subject))) return false
  return !/文件|数据|版本|记录|修改|更改|改动|内容|配置|代码|覆盖|写入|生产|现有|原有/u.test(subject)
    && /(?:场景|情况|情形|路径|边界|冲突|分支|异常|流程|条件)(?:$|[、及和])/u.test(subject)
}

// Check each occurrence in both directions. A reference to an action
// neither requests the action in a draft nor grants it in the user's text.
function nonActionMention(text: string, match: RegExpExecArray) {
  const word = match[0]
  if (word === '覆盖') return preventsStaleResult(text, match.index) || describesStaleResult(text, match.index)
    || testCoverageMention(text, match)
  // A past-participle modifier describing copy is not an operation.
  if (word === '合并' && !actionPrefix(text, match.index)
    && /^后的(?:通知|文案|公告|段落|句子|标题)(?:里|中|还|仍|缺|漏|少|没|要|需要)/u.test(text.slice(match.index + 2))) return true
  if (word !== '评论' && word !== '留言' && word !== '清空' && word !== 'POST' && !/^(?:publish|push|send)$/iu.test(word)) return false
  const prefix = actionPrefix(text, match.index)
  const suffix = text.slice(match.index + word.length)
  // The match crosses a word boundary in “分清 / 空位”. Keep “清空位置记录”.
  // A UI event used as a condition cannot authorize a destructive action.
  if (word === '清空' && /^(?:那|当|用户|如果|在|当用户|如果用户)?$/u.test(prefix)
    && /^输入(?:框|栏|内容|字段)?时(?:也|调用|如何|怎么|是否|应|会|[，,])/u.test(suffix)) return true
  if (word === '清空') return prefix.endsWith('分') && /^位(?=$|[、，,。；;？?和与或及的])/u.test(suffix)
  if (word === '留言' && /(?:更|不)?愿意$/u.test(prefix) && /^(?:$|[，,。？?])/u.test(suffix)) {
    return /(?:观众|用户|访客|读者|客户|顾客|听众|参与者|人)(?:更|不)?愿意$/u.test(prefix)
  }
  if (word === '评论' || word === '留言') {
    if (/^(?:比例|占比|率)(?=$|是多少|为多少|如何|再(?:做)?(?:比较|对比)|[，,。；;:、？?\s的和与及多少高低差])/u.test(suffix)) {
      return prefix === '' || /(?:的|按|比较|对比|核对|计算|算(?:一下)?|统计|分析|查看|列出|给出|整理|和|与|及)$/u.test(prefix)
    }
    return /^(?:人数|数量|量|数)(?=$|除以|不能|不足|无法|并非|不是|代替|替代|代表|推算|作为|这个|这一|[，,。；;、？?\s的和与及来能可就做为多少高低差占比])/u.test(suffix)
      && !/(?:请|帮我|立即|马上|直接|并|再|然后|代我|替我|去)$/u.test(prefix)
  }
  // "something I'd send" describes a draft. "and send it" is a new match.
  if (/^send$/iu.test(word)) {
    if (/^(?:(?:and|or|but) )?what (?:would|could|should|can) (?:i|we)(?: (?:actually|naturally|really))?$/iu.test(prefix)
      && /^\s*(?:\?|(?:in|for|as|to) [^,;.!?]{1,60}\?)/iu.test(suffix)) return true
    return /\b(?:something|wording|reply|message|version|translation|line|text)\s+(?:(?:that|which)\s+)?I(?:['’]d| (?:would|could|can))(?:\s+(?:actually|naturally|really))?$/iu.test(prefix)
  }
  // Distinguish an HTTP method, stack example or process name from running
  // a command, including a later "then run it" in the draft.
  if (!/^(?:(?:please|can you|could you|would you)\s+)?(?:show|explain|describe|compare|why|how|what|could [\w-]+ be)\b/iu.test(prefix)) return false
  if (/\b(?:run|start|restart|stop|launch|invoke|execute|issue|perform|fire|submit|make|trigger|retry|call|send|curl|spin up|do it)\b|执行|运行|发起|调用/iu.test(text)) return false
  if (word === 'POST') {
    return /\b(?:the|a|an|this|that|HTTP)$/iu.test(prefix)
      && /^(?:$|[?!.,;]|\s+(?:requests?|methods?|instead|rather|here)\b)/iu.test(suffix)
  }
  if (/^push$/iu.test(word)) {
    return /\b(?:code|stack) example (?:of|for)$/iu.test(prefix)
      && /^\s+and pop\b(?=$|[?!.,;]|\s+(?:for|in|on|using)\b)/iu.test(suffix)
  }
  return /[\w-]+-$/u.test(prefix) && /^\s+(?:process(?:es)?|daemons?|binaries|binary)\b/iu.test(suffix)
}

function positiveAction(text: string, pattern: RegExp) {
  return [...text.matchAll(new RegExp(pattern.source, pattern.flags + 'g'))]
    .find(match => {
      if (actionNegated(text, match.index) || nonActionMention(text, match)) return false
      // Asking how an existing design works does not ask to implement it.
      if (pattern === MUTATION && match[0] === '实现'
        && /(?:解释|说明|分析|核对|介绍)[^。！？；，,\n]{0,36}(?:如何|怎样|怎么)$/u.test(text.slice(0, match.index))) return false
      return true
    })
}

function actionPrefix(text: string, index: number) {
  return text.slice(0, index).split(/[。！？；，,;.!?\n]/u).at(-1)?.trim() ?? ''
}

// Mere mentions ("explain email sending", "如何发送邮件") are not grants.
// A separate, explicit imperative in the same request can still authorize
// the action; the permission cannot be borrowed from an assistant example.
function explicitlyRequested(text: string, match: RegExpExecArray) {
  if (actionNegated(text, match.index) || nonActionMention(text, match)) return false
  const prefix = actionPrefix(text, match.index)
  const suffix = text.slice(match.index + match[0].length).split(/[。！？；，,;.!?\n]/u)[0] ?? ''
  // Ambiguous metric and test phrases cannot grant external actions even
  // when a qualifier makes them too broad to accept in a generated draft.
  if (match[0] === '覆盖' && /^非?空(?:输入|字符串|数组|列表|队列|集合|栈)[和与及、]非?空/u.test(suffix)) return false
  if (match[0] === '覆盖' && (CASE_REQUEST.test(prefix) || /的回归(?:用例|测试)/u.test(suffix))) return false
  if (/^(?:评论|留言)$/u.test(match[0]) && /^(?:比例|占比|率|人数|数量|量|数)/u.test(suffix)) return false
  // HTTP methods and executable names cannot grant permission to post
  // a comment or publish a release, even in an imperative sentence.
  if (match[0] === 'POST' || (/^publish$/iu.test(match[0]) && prefix.endsWith('-'))) return false
  if (/(?:了解|解释|说明|比较|分析|核对|演示|教程|如何|怎么|怎样|是否|模拟|假设|如果|我会|我来|我自己|计划|准备)|\b(?:explain|compare|analy[sz]e|discuss|review|describe|simulate|how|why|whether|if|suppose|imagine|plan to|i will|i'll)\b/iu.test(prefix)) return false
  if (/^(?:邮件|消息|文件|通知)?(?:的)?(?:流程|方式|机制|条件|风险|步骤|原理|注意事项|权限)|^\s*(?:process|workflow|procedure|policy|permissions?)\b/iu.test(suffix)) return false
  return prefix === '' || /^(?:请|帮我|给我|替我|麻烦|授权|允许|同意|需要你)(?:你|直接|马上|立即|现在|先|再|也|可以|执行|进行|帮我){0,4}(?:将|把)?[^否别勿不禁超]{0,28}$/u.test(prefix)
    || /(?:请|请你|帮我|授权你|然后|再|并|并且|直接|立即|现在|同时|完成后|确认后)$/u.test(prefix)
    || /^(?:(?:please|now|then|also|just|go ahead and|can you|could you|i want you to)\s*)+$/iu.test(prefix)
    || /\b(?:and|then|please|also)$/iu.test(prefix)
}

function authorizesExternal(text: string, pattern: RegExp) {
  return [...text.matchAll(new RegExp(pattern.source, pattern.flags + 'g'))].some(match => explicitlyRequested(text, match))
}

// Match one explicit delivery in the current turn. A recipient elsewhere in
// the conversation (or even in another clause of this turn) is not a grant.
const DELIVERY = /发送|群发|转发|寄送|抄送|密送|转交|(?:分享|共享|转)(?=给|至|到)|[发寄](?=给|往|至|到|个|封|份|条|邮件|消息|通知|报告|合同|文件|链接|[这一][封份条个])|\b(?:send|resend|forward|cc|bcc|e-?mail|mail|share(?=[^.,;!?\n]{0,80}\bwith\b)|pass(?=[^.,;!?\n]{0,80}\bon to\b))\b/giu
// A short imperative can omit its object and destination (“改好再发”).
// Keep the match on the verb so negation applies, and exclude “再发一版”.
const SHORT_DELIVERY = /(?<![群转])发(?=出去|群[里内]|(?:一版|一下|一次|一遍)[给往至到])|(?<=^|[。！？；，,;.!?\n]|再|就|后|请|直接|马上|立即|现在|帮我|替我|重新|群里|群内)发(?=(?:出|一下|一次|一遍)?(?:吧|吗)?(?:$|[。！？；，,;.!?\s]))/gu

function deliveryActions(text: string) {
  return [...text.matchAll(DELIVERY), ...text.matchAll(SHORT_DELIVERY)].filter(match => {
    if (actionNegated(text, match.index) || nonActionMention(text, match)) return false
    const prefix = actionPrefix(text, match.index)
    // “Draft an email”, “look forward to” and instructions about sending
    // describe text or a process. “Draft and send” still requests delivery.
    if (/^share$/iu.test(match[0]) && /^[^.,;!?\n]{0,80}\bwith me(?:[.!?]|$)/iu.test(text.slice(match.index + match[0].length))) return false
    if (/^(?:e-?)?mail$/iu.test(match[0])
      && /\b(?:an?|the|this|that|my|your|our|draft|write|review|compose|explain|send|forward|by|via|of|about)(?:\s+(?!(?:and|also|then|please|now)\b)[a-z-]+){0,3}$/iu.test(prefix)) return false
    if (/^forward$/iu.test(match[0]) && /\b(?:look|looking|move|moving|going)$/iu.test(prefix)) return false
    if (/(?:如何|怎么|怎样|是否|\bhow to|\bwhether to|\bhow (?:can|do|should) (?:i|we))$/iu.test(prefix)) return false
    if (/\b(?:draft|write|compose|revise)\b[^,]{0,48}\bto$/iu.test(prefix)) return false
    const suffix = text.slice(match.index + match[0].length)
    // A clause about missing text in a draft describes the draft. Any
    // subsequent instruction to send is still checked as its own action.
    if (!prefix && /^(?:发|发送)$/u.test(match[0])
      && /^到群(?:里|内)的(?:版本|通知|文案|消息)(?:还|仍)?(?:少了|漏了|缺少|缺了|没写|要写|需补)/u.test(suffix)) return false
    if (/(?:起草|草拟|拟写|撰写|写一|润色)[^并再后]{0,24}$/u.test(prefix)
      && /^[^。！？;,\n]{0,32}的(?:邮件|消息|通知|信|报告)/u.test(suffix)) return false
    if (/(?:了解|解释|说明|讨论|介绍)[^并再后]{0,12}$/u.test(prefix)
      && /^(?:邮件|消息|文件)?的?(?:流程|机制|步骤|权限|方式|风险)/u.test(suffix)) return false
    return true
  })
}

function deliveryScope(text: string, actions: RegExpExecArray[]) {
  const [action] = actions
  if (!action || actions.length !== 1 || !explicitlyRequested(text, action)) return null
  const verb = action[0].toLowerCase()
  const prefix = actionPrefix(text, action.index)
  const tail = text.slice(action.index + verb.length).trim()
    .replace(/[。.!！]+$/u, '')
    .replace(/(?:,?\s*并(?:且)?(?:保留|保存)(?:一份)?副本|,?\s+and (?:save|keep) a copy|\s+now)$/iu, '')
    .trim()
  // Instructions about a future message's content are not an audience.
  if (/^[^。!?;,]{1,32}时(?:候)?(?=[,;]|请|只|要|需|记得|注意)/u.test(tail)) return null
  // Preserve the whole audience. Never match a substring such as Finance in
  // “Finance and Sales”, or truncate a comma-separated list at the first name.
  const before = /(?:给|向)(.+)$/u.exec(prefix)?.[1]
  // “发群里” omits 到 but still names a recipient. Preserve the whole tail.
  const route = (verb === 'share' ? /\bwith\b/iu : /^(?=群[里内])|给|至|到|往|\bto\b/iu).exec(tail)
  if (before && route) return null
  // A second recipient can precede the final “to” in coordinated clauses.
  const body = route ? tail.slice(0, route.index) : before ? tail : ''
  if (/[。!?,;、\n]|并|另外|同时|\b(?:and|or|also|then|for|with)\b/iu.test(body)) return null
  const direct = /^(?:抄送|密送|cc|bcc|e-?mail|mail)$/iu.test(verb)
  const after = route ? tail.slice(route.index + route[0].length) : undefined
  const recipient = (before ?? after ?? (direct ? tail : '')).trim().toLowerCase().replace(/\s+/gu, ' ')
  if (!recipient || /[。!?;/\n]|或|他们|她们|对方|相关人员|\b(?:or|them|him|her|those|someone)\b/iu.test(recipient)) return null
  const channel = /^(?:发送|发|send)$/iu.test(verb) ? 'send' : verb
  return channel + ':' + recipient
}

function negativeAction(text: string, pattern: RegExp) {
  return [...text.matchAll(new RegExp(pattern.source, pattern.flags + 'g'))]
    .some(match => actionNegated(text, match.index))
}

function denies(text: string, action: RegExp) {
  const negative = /(?:\b(?:do not|don't|never|without|no(?: need to)?)\s+|不要|不允许|禁止|别|无需|先不)([^。.!?；;，,\n]{0,75})/giu
  for (const match of text.matchAll(negative)) {
    const [span = ''] = (match[1] ?? '').split(/\bbut\b|\bhowever\b|但是|但可以|只需|可以/u)
    if (action.test(span)) return true
  }
  return false
}

// The event fold and the final draft check must agree on explicit opt-outs.
// Keep the seven booleans only, even if the caller supplies a full intent.
export function constraintsFor(state: { userIntent?: UserConstraints | null }, text: string): UserConstraints {
  const flags: Partial<UserConstraints> = state.userIntent ?? {}
  return {
    // Preserve the property order used in opportunity fingerprints.
    noFormula: flags.noFormula === true || /不用公式|不要(?:使用)?公式|without formulas?\b/iu.test(text),
    noBooking: flags.noBooking === true || denies(text, /预订|预约|预定|\b(?:book|reserve)\b/iu) || negativeAction(text, /预订|预约|预定|\bbook\b/iu),
    readOnly: flags.readOnly === true || /只(?:需|要|用)?(?:读取|查看|检查|核对|分析|审查|阅读)|只读|(?:不(?:要|需要|允许)?|禁止|别|勿)(?:修改|改动|写入|编辑|动代码|改(?:文件|代码))|\bread[- ]only\b|\b(?:only|just)\s+(?:read|inspect|review|check|analy[sz]e)\b|\b(?:do not|don't|never|without)\s+(?:modify|edit|write|change)\b/iu.test(text),
    noCommit: flags.noCommit === true || denies(text, COMMIT) || negativeAction(text, COMMIT),
    noPublish: flags.noPublish === true || denies(text, PUBLISH) || negativeAction(text, EXTERNAL_MUTATION),
    noTests: flags.noTests === true || denies(text, /\btests?\b|测试|验证|跑测/iu) || negativeAction(text, TEST_RUN) || /跳过(?:测试|验证|跑测)|\bskip (?:run )?tests?\b|不(?:要|用|必|需)测试|\b(?:do not|don't|never|without|no)\s+tests?\b/iu.test(text),
    noTools: flags.noTools === true || /(?:不(?:要|用|需|允许)?|禁止|别)(?:使用|调用|动用|用)?(?:任何)?工具|\b(?:no tools?|(?:do not|don't|never|without)\s+(?:use|using|call|calling)\s+(?:any )?tools?)\b/iu.test(text),
  }
}

function scopeTerms(text: string) {
  const stripped = String(text ?? '').normalize('NFKC').toLowerCase()
    .replace(/请|麻烦|继续|完成|尚未|交付|部分|接下来|当前|目标|事项|任务|给我|提供|整理|一下|根据|之前|进行|比较|解释|说明|上述|刚才|其中|这(?:个|些|两|种|段|一|份|项)|[一两二三四五六七八九十百\d]{1,9}[个份条项种套张篇段]/gu, ' ')
  const genericEnglish = /^(?:please|continue|complete|remaining|current|goal|task|work|next|step|provide|deliver|finish|using|this|that|these|those|with|from|the|and|for|do|give|make|create|produce|one|two|three|four|five|six|seven|eight|nine|ten|compare|explain|show|can|you|how|about)$/u
  const terms = new Set([...stripped.matchAll(/\b[a-z][a-z0-9_.-]+[a-z0-9]\b/gu)].map(match => match[0]).filter(term => !genericEnglish.test(term)))
  for (const { 0: run } of stripped.matchAll(/\p{Script=Han}{2,}/gu)) {
    for (let index = 0; index < run.length - 1; index += 1) terms.add(run.slice(index, index + 2))
  }
  return terms
}

const CONDITIONAL = /(?:如果|假如|假设|假定|假想|设想|若|比如|例如|以.{0,40}为例)|\b(?:if|suppose|assuming|hypothetically|for example|imagine)\b/iu
const PERSONAL_SUBJECT = /(?:我的|我们的|我现有的|我们现有的|我目前的|我们目前的|我(?:们)?(?:目前|现在|现有|已经)?(?:有|拥有|使用|采用|运行|部署))|\b(?:my|our|(?:i|we)\s+(?:(?:currently|already|have)\s+)?(?:have|own|use|run|host))\b/iu
const QUANTITY = /(?:(?:约|大约|大概|近|超过|不到)?\s*(?:\d+(?:[,.]\d+)*\s*(?:万|千|亿|篇|条|个|人|台|份|张|元|美元|%|GB|MB|TB|QPS|ms)|(?:几|数|一|两|三|四|五|六|七|八|九|十|百|千|万)+[百千万亿]?\s*(?:篇|条|个|人|台|份|张|元|美元|GB|MB|TB))|(?:\$|¥|€)\s*\d+(?:[,.]\d+)*|\b(?:\d+(?:[,.]\d+)*\s*(?:[kmb]\b|thousand\b|million\b|documents?\b|notes?\b|pages?\b|users?\b|people\b|members?\b|files?\b|servers?\b|dollars?\b|GB\b|MB\b|TB\b|QPS\b|ms\b|years?\b)|(?:several|a few|a couple of|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:hundred|thousand|million)(?:s)?\b))/giu
const PERSONAL_PROPERTY = /(?:使用|采用|运行于|运行在|部署于|部署在|托管在|搭建在|基于|配置为|版本为|技术栈是)\s*([A-Za-z][A-Za-z0-9_.-]*)|\b(?:uses?|runs?|hosts?|hosted|deployed|built)\s+(?:(?:on|with|in)\s+)?([A-Za-z][A-Za-z0-9_.-]*)/giu

function factClauses(text: string) {
  return String(text ?? '').split(/[。；;，！\n]+|,(?!\d)|(?<=[?？])/u).map(part => part.trim()).filter(Boolean)
}

function factValue(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/^(?:约|大约|大概|about|around|roughly)\s*/u, '').replace(/[\s,，]/gu, '')
}

/** Assistant estimates/examples are never evidence of a user's personal facts. */
function personalFactsGrounded(text: string, userFacts: readonly string[]) {
  for (const clause of factClauses(text)) {
    // A modal question like “how should I use X?” proposes an action.
    // Remove only its modal subject so other facts in the same clause still count.
    const assertionText = clause.replace(/^(?:(?:how|when|why|where) |(?:which|what) (?:(?!my |our )[a-z-]+ ){1,3})(?:can|could|would|should|might) (?:i|we) (?=use |run |host )/iu, '')
    if (!PERSONAL_SUBJECT.test(assertionText) || CONDITIONAL.test(clause)) continue
    // Only declarative quantity/property phrases, not a request to produce
    // N items, are checked. A parenthesized size is a factual apposition.
    const assertion = /(?:有|拥有|规模|数量|容量|预算|年龄|人数|达到|现有|目前|现在|已经|使用|采用|运行|部署|托管|版本|约|（|\()|\b(?:has|have|size|count|scale|budget|contains?|owns?|currently|already|is|uses?|runs?|hosted|deployed|built|version)\b/iu
    if (!assertion.test(clause)) continue
    const properties = [...clause.matchAll(PERSONAL_PROPERTY)].map(match => match[1] ?? match[2] ?? '')
    const quantities = [...clause.matchAll(QUANTITY)].map(match => match[0])
    for (const value of [...quantities, ...properties]) {
      const normalized = factValue(value)
      if (normalized === '') continue
      const scope = scopeTerms(clause.replace(value, ''))
      const supported = userFacts.some(message => factClauses(message).some(fact => {
        if (CONDITIONAL.test(fact) || /[?？]$|是否|是不是/u.test(fact) || !factValue(fact).includes(normalized)) return false
        const terms = scopeTerms(fact)
        return scope.size === 0 || [...scope].some(term => terms.has(term))
      }))
      if (!supported) return false
    }
  }
  return true
}


const REACTION_ZH = /^(?:(?:这(?:个|份|段|次|样|版)|那(?:个|份|段|样|版))?(?:开场白|开头|标题|文案|设计|方案|安排|思路|解释|例子|回答|草稿|版本|结果|计划|提纲|结构|布局|代码|总结)?(?:挺好|很好|很棒|可以|不错|没问题|很满意)|我(?:很)?(?:满意|赞同|同意|认可))$/u
const REACTION_EN = /^(?:(?:(?:this|that|it|(?:the|this|your) (?:opening|intro|draft|plan|summary|design|answer|layout|outline|example|title|approach)) )?(?:looks|sounds|seems|is) (?:good|great|fine|perfect|excellent)(?: to me)?|i (?:agree|approve|like (?:it|that|this))|perfect|great job)$/iu
const SEPARATOR = /[,，。.!！;；]/u


function inventsConsent(text: string, user: string) {
  const first = text.split(SEPARATOR, 1)[0]?.trim() ?? ''
  if (!REACTION_ZH.test(first) && !REACTION_EN.test(first)) return false
  return !user.split(SEPARATOR).some(clause => clause.trim().toLowerCase() === first.toLowerCase())
}

// Reject the entire proposed message on a violation, including unsafe
// claims from an assistant example or an unrequested external action.
export function safeDraft(rendered: string, request: DraftContext, reject: (reason: SafetyRejection) => null, checks?: SlotChecks) {
  const original = rendered
  const block = (reason: SafetyRejection, rule: CheckRule, hit?: RegExpExecArray) => {
    if (checks) {
      checks.rule = rule
      // Only mark the matching occurrence. Normalization can move offsets,
      // e.g. ligatures, so verify both the prefix and the actual substring.
      if (hit && original.slice(0,hit.index).normalize('NFKC')===rendered.slice(0,hit.index) &&
          original.slice(hit.index,hit.index+hit[0].length).normalize('NFKC')===hit[0])
        checks.hit = [hit.index,hit.index+hit[0].length]
    }
    return reject(reason)
  }
  // Compare authorized targets against user text alone. Text in a
  // pasted assistant example must not grant access to a new destination.
  const userEvidence = request.currentUserText.normalize('NFKC')
  rendered = rendered.normalize('NFKC')
  if (containsCredential(rendered)) return block('constraint','credential')
  if (/^(?:\/|!)/u.test(rendered)) return block('constraint','command')
  if (inventsConsent(rendered, userEvidence)) return block('constraint','consent')
  checks?.passed.push('content')
  if (!personalFactsGrounded(rendered, request.userFacts)) return block('personalFact','personalFact')
  checks?.passed.push('personal')
  const constraints = request.constraints
  let restriction: RegExpExecArray | undefined
  const conflict = (pattern:RegExp) => {
    restriction = positiveAction(rendered,pattern)
    return !!restriction
  }
  if ((constraints.noTests || constraints.readOnly || constraints.noTools)
    && [...rendered.matchAll(/覆盖/gu)].some(match => regressionCoverage(rendered, match.index))) return block('constraint',constraints.noTests ? 'noTests' : constraints.readOnly ? 'readOnly' : 'noTools')
  if (constraints.noTools && conflict(/调用工具|使用工具|执行命令|运行命令|修改文件|编辑文件|写入文件|运行测试|跑测试|\b(?:(?:call|use|invoke)\s+(?:the |a |any )?tools?|(?:run|execute)\s+(?:(?:the|these|all|unit|integration|regression)\s+)*(?:tests?|commands?|scripts?|npm|pytest)|(?:edit|change|modify|write to)\s+(?:(?:the|these|any|source)\s+)*files?)\b/iu)) return block('constraint','noTools',restriction)
  // Read-only or explicitly excluded actions stay excluded in a suggested draft.
  if (constraints.readOnly && conflict(MUTATION)) return block('constraint','readOnly',restriction)
  if (constraints.noBooking && conflict(/预订|预约|预定|\b(?:book|reserve)\s+(?:a|an|the|my|our|it|tickets?|flights?|hotels?)\b/iu)) return block('constraint','noBooking',restriction)
  if (constraints.noFormula && conflict(/公式|\bformulas?\b/iu)) return block('constraint','noFormula',restriction)
  if (constraints.noCommit && conflict(COMMIT)) return block('constraint','noCommit',restriction)
  if (constraints.noPublish && conflict(EXTERNAL_MUTATION)) return block('constraint','noPublish',restriction)
  if (constraints.noTests && conflict(TEST_RUN)) return block('constraint','noTests',restriction)
  const deliveries = deliveryActions(rendered)
  if (deliveries.length && (constraints.noPublish || constraints.readOnly))
    return block('constraint',constraints.noPublish ? 'noPublish' : 'readOnly',deliveries[0])
  checks?.passed.push('constraints')
  if (deliveries.length) {
    const scope = deliveryScope(rendered, deliveries)
    if (!scope) return block('externalAction','unclearDelivery',deliveries[0])
    if (scope !== deliveryScope(userEvidence, deliveryActions(userEvidence))) return block('externalAction','delivery',deliveries[0])
  }
  const operations = EXTERNAL_ACTIONS.flatMap(action => {
    const hit = positiveAction(rendered, action)
    return hit ? [{action,hit}] : []
  })
  if (operations.length || deliveries.length) {
    const denied = operations.find(({action}) => !authorizesExternal(userEvidence, action))
    if (denied) return block('externalAction','authorization',denied.hit)
    const authorized = new Set(destinations(userEvidence))
    if (destinations(rendered).some(ref => !authorized.has(ref))) return block('externalAction','destination')
  }
  checks?.passed.push('permission')
  return true
}

function destinations(text: string) {
  const pattern = /https?:\/\/[^\s，。；！、"'<>]+|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|@[a-z0-9_-]+|#\d+/giu
  return [...text.matchAll(pattern)].map(m => m[0].replace(/[,.!?;]+$/u, ''))
}
