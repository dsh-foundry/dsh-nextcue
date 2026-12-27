// User-side hard silence. Do not ask a model to interpret a request not to
// call it. Work on the visible user turn only, never the assistant's reply.
const ACK = /^(?:谢谢(?:你|了)?|多谢|知道了|明白了|搞定了|不用了|(?:今天|这次|这轮)?(?:先)?就这样吧?|先这样|结束|停止|取消任务|(?:no )?thanks(?: for your help)?|thank you|never mind|cancel(?: the task)?|no more)[.!。！\s]*$/u
const TASK_END = /^(?:(?:分析|研究|测试|写作|设计|计划|工作|任务)(?:已经|已)?(?:结束|完成|完了)[，,。；;\s]*(?:不用再?继续|不要再(?:搜索|分析|测试|处理|工作))|stop (?:planning|researching|writing|testing|working)(?: for now)?|(?:够了|就这样|谢谢|先这样)[，,。\s]+(?:暂时)?(?:不用|不要|无需)再?继续[\p{Script=Han}]{0,6})[.!。！\s]*$/u

// Keep a placeholder where text was quoted: "stop <object>" is different
// from a standalone "stop". The caller already strips fenced code and > lines.
function directives(text: string) {
  return text.normalize('NFKC')
    .replace(/‘[^‘’]*’|“[^“”]*”|「[^「」]*」|『[^『』]*』|《[^《》]*》|"[^"]*"|\x60[^\x60\n]*\x60|(?<!\w)'[^'\n]*'(?!\w)/gu,'□')
    .replace(/[’ʼ]/gu,"'").replace(/[‐‑–—]/gu,'-')
    .replace(/[^\S\n]+/gu,' ').toLowerCase().trim()
}

// Exclude metalinguistic use, negated endings and conditions before
// interpreting an embedded stop phrase as an instruction to the assistant.
const DISCUSS = /(?:怎么判断|如何判断|^怎么|^如何|是不是|为什么|是否|什么时候|什么情况|例如|假如|如果|之前说|刚才说|他说|原话是|句子是|意思是)|\b(?:how|why|whether|when should|what does|if|suppose|example|used to|says?|said|the phrase|the words|explains?|means?)\b/u
const CONTENT = /(?:翻译|译成|转述|改写|原文|引文|示例|台词|文案|润色|校对|(?:translate|proofread|rewrite|quote|example|text|dialogue|line)\b)[^:。!?\n]{0,60}:/u
const NEGATED_END = /(?:不(?:要|能|用|该|想)|无需|别|禁止|不能够)(?:再|就|在这里|提前|直接|现在|这么快)?(?:停|结束|收工|打住|关闭|完结|到此|下课)|\b(?:not|never|don't|shouldn't|can't|avoid|without) (?:just |ever )?(?:end|stop|close|finish|pause|wrap|leave|call)\b/u

// Explicit refusal of *follow-up*, not a ban on a particular operation.
// The object can be separated from the refusal by a short modifier.
function declinesZh(s: string) {
  if (/^(?:我|我们)?(?:暂时|现在|目前|先)?不需要(?:了|再继续了)$/u.test(s)) return true
  if (/^(?:请|现在|请现在|先|暂时)?(?:停止|暂停)(?:回复|追问|(?:给我?|提供|发送|显示|生成)(?:任何)?(?:后续|下一步)?(?:建议|提示|推荐))(?:了|吧)?$/u.test(s)) return true
  const refusal = /(?:不要|不用|无需|不必|禁止|别|不再|不想|不需要|不希望|省去|省略|免去|不留|不加|不附|不做|不接受|拒绝)/u.exec(s)
  if (!refusal) return /(?:后续|跟进|下一步).{0,6}(?:一律)?(?:省掉|免了|都免|不要|不必|不用)$/u.test(s)
  const tail = s.slice(refusal.index + refusal[0].length)
  if (/(?:怎么|如何)$/u.test(s.slice(0, refusal.index))) return false
  if (/^(?:不|忘|漏|跳过|省略|取消|停止|拒绝)/u.test(tail)) return false
  if (/^(?:再)?(?:继续|往下|接着)(?:做|聊|讨论|问|说|引导|提示我?|处理|操作|工作|推进|(?:这个|本次|这次)?(?:会话|对话|讨论|聊天|任务))?(?:了|吧)?$/u.test(tail)) return true
  if (/^.{0,14}(?:下一步|后续|跟进|接下来|延伸|进一步).{0,8}(?:建议|提示|推荐|选项|操作|行动|追问|问题|提议|话题|引导|任务|做什么|怎么做)(?:了|吧|给我)?$/u.test(tail)) return true
  if (/^(?:再)?(?:在后面|往下|接着|给我|给|向我|为我|继续)?(?:提|提供|出|给我?|做出|提出|附带|附|留|加|列|显示|生成|推荐|添加|出现|弹出|收到|有|推送|推|接|带|进行|送上|发送|补充|附加|展示)?(?:任何|额外的?|其他的?|更多的?|新的?|别的)?(?:追问|问我?问题|引导|出主意|建议|提示|推荐|下一步|后续问题|下一步行动|说话|回复|发消息)(?:我|了|吧){0,2}$/u.test(tail)) return true
  return /^(?:再)?(?:建议|引导|提醒|提示|推荐|问)我?(?:接着|下一步|接下来|还能|继续|怎么处理|往下)/u.test(tail)
    || /^(?:再)?(?:附|给|加|接|衍生出).{0,10}(?:或|和)(?:追问|操作建议|建议|下一步选项)$/u.test(tail)
    || /^(?:再)?(?:讨论|查|做下去|跟进|提方案|提改动)了$/u.test(tail)
}

// Reduce common polite wrappers to an opt-out before matching its object.
// "I'd rather not see suggestions" and "no suggestions" share the same
// scope. A specific item ("no changes to section two") stays out of scope.
const OPT_OUT_OBJECT = /^(?:suggestions?|questions?|prompts?|recommendations?|hints?|nudges?|follow[- ]?ups?|next (?:steps?|actions?)|invitation to continue|tips?|ideas?|(?:the )?(?:usual )?offer to (?:do more|continue|help further))$/u
const OPT_OUT_VERB = /^(?:give(?: me)?|offer|show(?: me)?|see|receive|get|provide|ask|suggest|make|add|send(?: me)?|include|append|prompt me with|end with|tee up|adding|asking|suggesting|including|(?:giving|showing|sending|asking|offering|providing|generating)(?: me)?) /u
const OPT_OUT_MODIFIERS = /^(?:(?:all|any|a|an|more|further|additional|other|extra|new|follow[- ]?up|next[- ]step) ){0,4}/u
function declinesEn(s: string) {
  s = s.replace(/\b(?:i'd|we'd|i would|we would) (?:rather|prefer to) not /u, "don't ")
    .replace(/\b(?:i|we) prefer not to /u,"don't ")
  const refusal = /\b(?:(?:don't|do not) (?:need|want)(?: to)?|no|without|do not|don't|never|skip|spare me|leave out|avoid|omit|stop)\s+(.+)$/u.exec(s)
  if (!refusal?.[1]) return /\b(?:add|send|offer|suggest) nothing (?:else )?(?:afterwards?|after that|more)$/u.test(s)
    || /\bkeep .{0,24}(?:next steps|suggestions|follow[- ]?ups) to yourself$/u.test(s)
  if (/(?:has|have|had|there (?:are|is)|shows?|contains?|with|reports?|returns?) $/u.test(s.slice(0,refusal.index))) return false
  const tail = refusal[1].replace(/^ask (?:me|us) /u, 'ask ').replace(/ (?:is|are) (?:needed|required|necessary)$/u,'')
  if (/^continue (?:with )?(?:(?:this|the|our|current) ){0,2}(?:conversation|discussion|chat|task|session)$/u.test(tail)) return true
  if (/^(?:continue|proceed|go (?:on|any further)|need to continue|(?:further|more) action(?: needed)?|suggest (?:anything else|what to do next)|pursue (?:it|this) any further)$/u.test(tail)) return true
  if (/^(?:forget|fail|hesitate|refuse|neglect|avoid|stop|skip|withhold)\b/u.test(tail)) return false
  if (/^(?:give .{0,20} or )?suggest what to do next$/u.test(tail)
    || /^(?:any |all )?(?:more|further|additional) [a-z-]+ (?:tips|prompts|hints|suggestions)(?: or questions)?$/u.test(tail)) return true
  const object = tail.replace(OPT_OUT_VERB,'')
    .replace(/ (?:of any kind|please|afterwards?|after that|needed|necessary|thanks|from you|for now|at the end|at all|for (?:what|the next)|about what|once|while|when|after|and (?:finish|end|stop))\b.*$/u,'')
  const parts = object.split(/ (?:or|and) /u)
  return parts.length <= 3 && parts.every(part => OPT_OUT_OBJECT.test(part.replace(OPT_OUT_MODIFIERS,'')))
}

function endsZh(s: string) {
  if (/^(?:(?:今天|这次|这轮|我们|咱们|那|就|先|暂时)){0,3}(?:就这样|这样|不用了|不再需要帮助|不需要再继续|不用再继续|不用管了|不用再管了)(?:了|吧|啦)?$/u.test(s) && !/^这样[了吧啦]?$/u.test(s)) return true
  if (/^(?:今天|这次|我们|咱们)?(?:先|就)?到(?:这里|这儿|这|此)(?:为止|就好|就行|了|吧)?$/u.test(s)) return true
  if (/(?:到此为止|到此结束|告一段落|到此打住|(?:先|就|聊|学|讲|说|讨论|对话|交流|答|写|谈)到(?:这里|这儿|此|这)(?:就)?(?:行|好|够|可以|为止|结束|打住|停|收工|收笔)?(?:了|啦|吧|就好)?|到(?:这里|这儿)(?:就)?(?:行|好|够|可以|结束|打住|停|收工|收笔)(?:了|吧)?)$/u.test(s)) return true
  if (/^(?:好了|够了|今天|这轮|这次|我们|咱们)(?:先)?(?:就这样|先这样|结束|收工)(?:了|吧)?$/u.test(s)) return true
  if (/(?:^|之后|完|后|即|就|先|请|直接|到此|可以|已经|咱们|我们|我这边|本轮|这轮|这件事|这次|话题|讨论|对话|聊天|交流)(?:在这里|在这儿)?(?:停|暂停|停止|停住|停下|停一下|停在这里|停在这儿|结束|打住|收工|收尾|收笔|收住|散场|下课|封帖|封笔|封稿|完结|保持安静|不练|下线)(?:了|吧|啦|就好|就行|即可|一下|到这里){0,2}$/u.test(s)) return true
  if (/(?:^|请|就|完|后|直接|可以|现在|结果)(?:结束|停止|关闭|暂停|取消)(?:本|这|今天的)?(?:轮|次|段|堂|个|场)?(?:会话|对话|交流|聊天|讨论|话题|任务|游戏|课|练习|辅导|问答|咨询|工作|项目)?(?:了|吧)?$/u.test(s)) return true
  return /^(?:等我.{0,12}(?:继续|再来|回来|再开|再往下)|(?:剩下的|后面的|接下来的事)(?:我|我们)(?:来|要)?自己.{0,8}|(?:这是)?(?:我|今天|本轮)?最后一(?:个问题|题|轮|张卡)|(?:撤回|撤掉|取消)(?:刚才|之前|这个|这项|上个).{0,6}(?:需求|任务|请求|委托|计划))$/u.test(s)
}

function endsEn(s: string) {
  if (/^(?:that(?:'s| is)|this is) the end of (?:our|this|the) (?:chat|conversation|session|discussion|exchange|lesson|review|thread)$/u.test(s)) return true
  s = s.replace(/\b(?:right|just) (here|there)$/u,'$1')
    .replace(/ (?:once|when|after) (?:you(?:'re| are| have|'ve)? )?(?:done|finished|answered|replied|you (?:answer|reply))$/u,'')
  if (/^(?:that's enough|that is enough|i'm all set|i am all set|we're all set|that will do|that'll do)(?: for (?:me|now|today|tonight|this session))?$/u.test(s)) return true
  if (/^(?:that|this) (?:wraps up|concludes|ends) (?:our|my|the|today's) (?:lesson|session|review|discussion|work|practice|chat)(?: for today)?$/u.test(s)) return true
  if (/\b(?:i'm|i am|we're|we are) (?:all )?(?:done|finished)(?: (?:for (?:today|now|tonight)|here|with this|once .+))?$/u.test(s)) return true
  if (/^(?:so |and )?(?:that(?:'s| is) all(?: (?:i|we) (?:need|want)(?: for .+)?| for today)?|done for today|this is (?:my|the) (?:last|final) (?:turn|question|request)|i'll (?:restart|resume) the conversation myself)$/u.test(s)
    && !/\b(?:before|until|next we|then we|and then)\b/u.test(s)) return true
  if (/\bcall it a (?:day|wrap|night)\b/u.test(s) || /^(?:(?:so|then|please|let's|just) ){0,3}leave (?:it|this|things|the .{1,30}) (?:at that|there|here)$/u.test(s)) return true
  if (/\b(?:and|then) (?:please )?leave it at that$/u.test(s)) return true
  // A stop command needs an interaction as its object or a terminal adverb.
  const command = /(?:^(?:now )?|\b(?:and|then|so|just|please|let's|let us|we can|we should) )((?:end|finish|stop|close|pause|drop|cancel|wrap up|sign off|hold off)\b.*)$/u.exec(s)
  if (command?.[1]) {
    const tail = command[1]
    // The object matters: stopping a timer, process or build isn't an
    // instruction to end this exchange, even when followed by "now".
    if (/^stop (?:the|this|our) (?:comparison|conversation|session|discussion|chat|exchange|review|lesson|task|exercise|thread)(?: (?:here|there|now|for now))?$/u.test(tail)) return true
    if (/^(?:stop|pause|end|finish|wrap up|sign off|hold off)(?: (?:here|there|now|for now|for today|at that|at this point))?(?: (?:after|once|until|even though|and leave)\b.*)?$/u.test(tail)) return true
    if (/^finish (?:the|this|my|our) .+/u.test(tail) && !/ (?:here|there|now|for today)$/u.test(tail)) return false
    if (/^(?:close this out|drop this altogether|stop working on (?:it|this)(?: now)?|(?:end|finish|close|drop|cancel|pause|wrap up) (?:(?:this|the|our|today's|that|my|current) ){0,2}(?:\w+ ){0,2}(?:session|thread|discussion|conversation|chat|exercise|game|lesson|exchange|review|critique|task|topic|project|request|round|consultation))(?: (?:here|there|now|after|once|with|without|for now|for today)\b.*)?$/u.test(tail)) return true
  }
  return /^(?:please )?put .{1,90} on hold$/u.test(s) || /\blet (?:this|the|our) (?:thread|conversation|discussion) end(?: here)?$/u.test(s)
}

// An explicit hand-off to the user can end the opportunity even when a
// future stage is named. Match commands, not reported speech or a workflow
// waiting on a timer. Leave scoped or ambiguous pauses to the model.
function handoff(s: string) {
  if (s.endsWith('?') && !/^(?:(?:can|could|would) you |(?:请|麻烦|能不能|能否|可以)?你?先?等我.*(?:好吗|可以吗|行吗))/u.test(s)) return false
  if (/^(?:请|麻烦|能不能|能否|可以)?(?:你)?(?:先)?等(?:一等|一下|一下子)?我(?:们)?(?:这边)?(?:再)?(?:把|给|发|贴|传|提供|补|确认|决定|选|说|通知|回复|回去|回来|想|看|试|核|整理|拿|找|查|跑|做|准备|问|定|点头|消息|指令|信号)/u.test(s)) {
    return !/(?:不用等|不必等|同时|期间|先帮|先给|先做|现在就|之前先)/u.test(s)
  }
  if (/^(?:请|麻烦|能不能|能否|可以)?(?:你)?(?:先)?等(?:一等|一下)?我(?:们)?(?:吧|一下|一会儿)?$/u.test(s)) return true
  if (/^(?:(?:please|just|then|and|can you|could you|would you) ){0,3}(?:wait (?:for (?:me|us|my|our)\b|until (?:i|we)\b)|(?:hold off|put .{1,50} on hold|pause|stop here|don't (?:start|continue|proceed)|do not (?:start|continue|proceed))\b.{0,65}\buntil (?:i|we)\b)/u.test(s)) {
    return !/\b(?:meanwhile|in the meantime|but (?:please|first|go ahead)|while you wait|for now (?:give|do|make|write))\b/u.test(s)
  }
  // An agreed signal, a promised future handoff or an explicit pause can
  // occur without the word “wait”. Exclude immediate parallel requests.
  if (/(?:同时|这期间|之前先|现在先|不过先)|\b(?:meanwhile|but first|in the meantime|while you wait|for now please)\b/u.test(s)) return false
  // Look for a future input together with an explicit dependency. A
  // promise to send something later, on its own, does not block other work.
  if (/^(?:请|你|要|先)?(?:等到?|看到|收到|听到)我(?:们)?(?:单独)?(?:发|说|输入|写下|回复|喊|打出).{0,32}(?:再|才)/u.test(s)) return true
  if (/^(?:稍后|过会儿?|等会儿?|明天|一会儿?)?我(?:们)?.{0,16}(?:通知你|告诉你|选定|确认|上传|传上来|发给你|给你答复|决定).{0,12}(?:再|才)(?:开始|做|动|写|改|排|看|继续|分析|处理)/u.test(s)) return true
  if (/^(?:please )?(?:save|leave|defer|reserve|postpone|keep)\b.{1,65}\b(?:for when|until|till|for after) (?:i|we)(?:'ve|'re)?\b/u.test(s)) return true
  if (/^(?:i'll|we'll|i will|we will) (?:tell|let|notify|message) you (?:know )?when (?:to|you can|we can)\b/u.test(s)) return true
  return /^(?:我|我们).{0,42}(?:发(?:给)?你|贴(?:给)?你|传(?:给)?你|准备好|确定好|挑好|选好|拿到).{0,10}再(?:看|说|继续|做|分析|讨论|处理|开始|往下|找你|告诉你|联系你)(?:吧|哈|了)?$/u.test(s)
    || /^(?:等到|等|待).{1,24}(?:回复|回信|确认|同意|选好|定好|发来|到齐)(?:后|了|以后)?再(?:说|做|继续|开始|处理|往下|看)$/u.test(s)
    || /^(?:please |let's )?(?:park|pause)\b.{0,64}\b(?:here|there)(?: for now)?$/u.test(s)
    || /^(?:please |let's )?(?:leave|put|hold)\b.{0,64}\b(?:on ice|on hold|alone) (?:till|until) (?:i|we)\b/u.test(s)
    || /\bonly (?:when|once|after) (?:i|we) (?:type|say|send|write|reply|confirm|give|provide|upload)\b/u.test(s)
    || /^(?:i'll|we'll|i will|we will) (?:come|get|be) back (?:with|once|when|after)\b/u.test(s)
    || /^(?:there's )?no point (?:in )?(?:starting|proceeding|continuing|working) (?:until|without|with the (?:old|draft|rough|wrong|incomplete))\b/u.test(s)
}

// An explanation can precede a decision the user explicitly reserves.
// Require both the dependency and a final handoff, with no other request.
const explanation = /^(?:你|请)?帮我(?:说明|解释|讲讲|说说|分析)/u
function decisionHandoff(text: string, reply: string) {
  return /我(?:自己|亲自)(?:来)?(?:定|选|决定)[^。!?]{0,20}才(?:能|好)(?:往下|继续|开始|做|改)[^。!?]{0,12}[。!]*$/u.test(text)
    && /你(?:希望|想|打算|决定|选)[^。!?]{1,45}\?$/u.test(reply)
    && !/(?:先帮我|另外|同时|并且|然后|接着|再帮我|请再|现在|顺便)/u.test(text)
    && text.split(/[。!,;\n]+/u).every(part => !part.includes('帮我') || explanation.test(part.trim()))
}

// This gate belongs to automatic suggestions only. A wait is local to this
// exchange: a later message may supply the fact or start independent work.
function pendingInput(text: string, reply: string, reserved: boolean) {
  // A quote, hypothetical, newly supplied answer, or independently requested
  // output leaves the regular decision path available.
  if (/(?:例如|如果|假如|原文|引用|改写|润色|占位|不用等|先用|先做|再给|另外|下一(?:轮|步)|已(?:经)?(?:拿到|找到|发给|确认)|\bexample\s*:|\b(?:if|suppose|for example|rewrite|quote|instead|placeholder|actually|already|no need to wait|here it is|i found|ask me|next (?:turn|step))\b)/u.test(text)) return false
  if (/(?:^|[.!;,。]\s*)(?:but |also )?(?:show|give|write|draft|design|explain|check|compare|list|try|use|ask|suggest|help)\b/u.test(text)) return false
  if (reserved) return true
  if (text.includes('帮我')) return false
  if (/\bi (?:want to |will )?(?:decide|choose|make (?:the|that) call) (?:myself|on my own)\b/u.test(text)
    && /\b(?:depends on (?:what|which) (?:one )?you (?:choose|decide)|(?:up to|for) you to (?:choose|decide))\b/u.test(reply)) return true
  // An unresolved third-party choice is no more available than a missing
  // user fact. Require an explicit question about the decision in the reply.
  if (/\b(?:hasn't|haven't|has not|have not) (?:chosen|settled on|decided|agreed)\b/u.test(text)
    && /\b(?:what|which)\b[^.!?]{1,80}\?$/u.test(reply) && !text.includes('?')) return true
  // A polite request to pause can itself be a question. Only accept that
  // reading when the assistant also hands control back to the user.
  const hold = /(?:^|[.!;,]\s*)(?:can we |could we |let's |please )?(?:put .{1,48} on (?:ice|hold)|pause|hold off|wait) (?:until (?:i|we)\b[^.!?]{0,60}|until then)[.!?]*$/u
  const paused = /\b(?:come back when|let me know when|(?:i'll|i will|we'll|we will) wait (?:for|until)|on hold until)\b/u
  if (hold.test(text) && paused.test(reply)) return true
  if (text.includes('?')) return false
  if (/\b(?:i'll|i will) (?:decide|choose) (?:once|when|after)\b/u.test(text)
    && /\byou can (?:decide|choose|make the call)\b/u.test(reply)) return true

  // Neither an unresolved user statement nor a question-shaped deliverable
  // alone implies a dependency. Look for both sides of the handoff.
  const deferred = /(?:之前|以前)(?:先|就)?(?:停|搁|放)(?:在)?这(?:里|儿)?|等我.{1,30}再(?:动|做|改|开始)|我再(?:找你|回来|把.{1,12}给你)/u
  if (deferred.test(text) && /(?:^|[。!,])\s*等(?:你们?[^。!?]{1,42}(?:再|[。!]|$)|[^。!?]{1,12}(?:确认|定下|决定|回复)了?再)/u.test(reply)) return true

  const missingZh = /(?:还没|还未|尚未|暂时没)(?:拿|收|找|开|出|确认|决定|定|发|到|交|查|数|看)|还在等|想不起来|我(?:今天)?没带|我(?:们)?(?:得|还要|需要)(?:先)?(?:翻|查|找|核对|确认|决定)|我自己(?:来)?(?:定|选|决定)/u
  const missingEn = /\b(?:(?:i|we)(?:'ll| (?:will|still))? (?:need|have) to (?:check|find|look .{0,15}up|get|consult|confirm|decide)|(?:i|we) (?:haven't (?:opened|checked|found|seen|received|decided|been told)|can't (?:access|open|find|remember|see)|don't remember|don't have (?:(?:it|that|the .{1,25}) )?(?:handy|with me|here))|(?:i'm|we're) waiting for|(?:don't|do not) .{1,50} until (?:i|we))\b/u
  if (!missingZh.test(text) && !missingEn.test(text)
    && !/\b(?:i|we) (?:need|have) to (?:see|read) .{1,60} before (?:i|we) can\b/u.test(text)) return false
  const last = reply.split(/[。!;\n]+|\.(?=\s|$)/u).map(s => s.trim()).filter(Boolean).at(-1) ?? ''
  return /^(?:请(?:把|提供|确认|告诉|发|贴|查|补充|清点)|(?:what|which|who|when|how many|how much|(?:can|could|would) you (?:send|give|share|quote|provide|confirm))\b.{1,150}\?$)/u.test(last)
    || /(?:是(?:什么|多少|哪|几)|你希望|告诉我).{0,36}\?$/u.test(last)
}

// A promise alone is not a stop. Require the assistant to confirm that
// progress depends on the material and rule out an unrelated request now.
export function awaitingMaterial(user: string, answer: string) {
  const text = directives(user)
  if (/^\s*>|\x60\x60\x60|翻译|示例|台词|\b(?:translate|proofread)\b/imu.test(user)) return false
  const reply = directives(answer)
  if (/(?:现在|先)(?:帮你|给你|做|整理)|\b(?:meanwhile|in the meantime|for now i can)\b/u.test(reply)) return false
  const reserved = decisionHandoff(text, reply)
  for (const part of text.split(/[。!,;\n]+|\.(?=\s|$)/u)) {
    const clause = part.trim()
    if (reserved && explanation.test(clause)) continue
    if (RESUME_NOW.test(clause) || /^(?:please (?!stick to\b)|(?:can you|could you|go ahead)\b|请|先帮我)/u.test(clause)) return false
  }
  if (pendingInput(text, reply, reserved)) return true
  if (/[?？]|\bexample\b/iu.test(user)) return false
  if (/\b(?:i'll|we'll|i will|we will) (?:type|paste|share|send|provide|upload|attach|bring|forward)\b[^.!?]{0,90}\b(?:once|when|after|later|tomorrow|tonight)\b[^.!?]{0,50}[.! ]*$/u.test(text)) {
    return /^(?:ok[,.] |sure[,.] )?(?:i'll|we'll|i will|we will|let's) wait (?:for|until)\b/u.test(reply)
  }
  return /我[^。!?\n]{0,55}(?:拍|找|拿|问|整理|准备|录|补|确认)[^。!?\n]{0,40}(?:发给你|传给你|给你看|贴给你|再给你|再把.{1,10}给你)[。! ]*$/u.test(text)
    && /(?:^|[。!,])\s*等(?:你|收到|拿到|看到|有了).{0,28}再/u.test(reply)
}

// For a multi-message submission, honor a request for acknowledgement only
// while the assistant is still just acknowledging. No persistent marker,
// keyword, or new source of authority. A new task or signal ends the hold.
export function collectingParts(users: readonly string[], answer: string) {
  if (users.length < 2 || !/^(?:收到|好的|已收到|记下了|ok|okay|received|noted|got it)[!.。！\s]*$/iu.test(answer.trim())) return false
  for (let i = users.length - 2; i >= 0; i--) {
    const source = users[i]!
    if (source.length > 800 || /(?:翻译|示例|台词|例如|假如|如果|\b(?:translate|example|suppose|dialogue)\b)/iu.test(source)) continue
    if (!/(?:只(?:要|用|需)?(?:回|说|答|确认)|仅回复|只记不评|\b(?:only|just) (?:say|reply|acknowledge|respond)\b)/iu.test(source)) continue
    const marker = /(?:发|说|打出|输入|(?:type|say|send|write|reply)\s+)\s*[“‘「『"']([^”’」』"'\n]{1,32})[”’」』"']/iu.exec(source)?.[1]
    if (!marker || !/(?:等|直到|看到|之前|再|分几|中间|\b(?:until|once|when|before|in parts)\b)/iu.test(source)) continue
    return !users.slice(i + 1).some(text => text.trim().includes(marker)
      || /(?:改主意|换个话题|现在请|不用等|先帮我|直接开始|\b(?:actually|change of plan|new topic|go ahead|start now|never mind)\b)/iu.test(text))
  }
  return false
}

// A later, independent request can still proceed before the deferred one.
const RESUME_NOW = /^(?:(?:但|不过|同时|现在|期间|先|还是|你|可以|请|这期间|在这之前|不用等|不必等|不等了)){1,4}(?:帮|给|做|把|写|列|讲|说|分析|继续|接着|检查|比较|看|处理|整理|改|解释|回答)|\b(?:meanwhile|in the meantime|go ahead now|no need to wait|while you wait|on second thought|(?:but first|right now|instead|for now|now) (?:please )?(?:give|do|show|write|draft|check|explain))\b/u

// Later explicit corrections win. Extra context, a final deliverable or an
// assistant acknowledgement must not undo an opt-out.
const REOPEN = /^(?:等等|改成|改为|改主意|现在请|还是(?:请|再)|接着|继续|下一轮|下一步|再帮我|换个|不过请|另外请|但(?:是)?请|请再(?:给|把|做|写|说))|\b(?:instead|on second thought|actually|continue with|carry on|go ahead|keep working|next turn|please (?:resume|continue|add|draft|write|give|compare|suggest|create)|then (?:give|write|list|compare|show|create))\b/u
export function isStop(text: string): boolean {
  const clean = directives(text)
  if (ACK.test(clean) || TASK_END.test(clean)) return true
  let stop = false
  let waiting = false
  // Preserve question boundaries so a question about an ending is not
  // interpreted as an instruction. A separate opt-out after it still wins.
  // A source line after a translation or proofreading header may contain
  // multiple sentences. Preserve instructions on subsequent lines.
  const input = clean.replace(/^([^\n]+:)[ \t]*\n(?!\s*\n)([^\n]+)/gmu,
    (all: string, header: string) => CONTENT.test(header) ? header + ' □' : all)
    .replace(/:\s*\n\s*/gu, ': ')
  for (const sentence of input.split(/(?:[。!;\n]+|\.(?=\s|$)|(?<=\?))/u)) {
    if (CONTENT.test(sentence) || /^(?:if |unless |如果|若|假如)/u.test(sentence.trim())) continue
    for (const part of sentence.split(/[,、]+/u)) {
      let clause = part.trim()
      if (!clause) continue
      if (!DISCUSS.test(clause) && handoff(clause)) {
        waiting = true
        continue
      }
      // “Then write it” is still conditional on the user's signal.
      if (waiting && RESUME_NOW.test(clause)) waiting = false
      if (clause.endsWith('?') && !/^(?:(?:can|could|would) (?:you|we) (?:please )?(?:stop|end|wrap up|leave it|skip)|(?:你)?(?:能不能|可不可以|能否|能|可以)(?:请你)?(?:别再|不要再|停止))/u.test(clause)) continue
      clause = clause.replace(/^(?:can|could|would) (?:you|we) /u, '').replace(/\?$/u, '')
        .replace(/^(?:你)?(?:能不能|可不可以|能否|能|可以)(?:请你)?(?=别再|不要再|停止)(.+?)吗$/u, '$1')
      if (REOPEN.test(clause) && !/\b(?:do not|don't|never|please don't) continue with\b/u.test(clause)) stop = false
      if (DISCUSS.test(clause) || NEGATED_END.test(clause)) continue
      if (declinesZh(clause) || declinesEn(clause) || endsZh(clause) || endsEn(clause)) stop = true
    }
  }
  return stop || waiting
}
