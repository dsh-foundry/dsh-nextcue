import type { PromptRoute } from '../host/decision-trace.js'
import type { Piece } from './trace-prompt.js'

// A reading aid for the archived request. These excerpts are never added
// to the recorded prompt signals, to prediction input, or to the ledger.
type Span = { part:Piece; value:string }
type Thread = {
  kind:'replace'|'aside'|'resume'|'plan'|'pause'
  earlier?:Span | undefined
  current:Span
  recorded?:boolean | undefined
  mention?:string | undefined
}

function snippet(part:Piece, value:string) {
  const text=value.trim()
  return text && text.length<=100 && part.value.includes(text) ? {part,value:text} : undefined
}

// Require explicit ordering, not simply a list of nouns. Keep the entire
// source clause for inspection. Member names only label literal overlaps.
function listIn(part:Piece) {
  const enclosed=/(?:按|依次)[「“]([^」”\n]{4,96})[」”](?:[一二三四五六七八九\d]+步|依次|顺序)/u.exec(part.value)
  const series=/依次(?:讲解|理解|介绍|完成|处理|学习|讲|做)?([^。，；？\n]{3,90}、[^。，；？\n]{1,50})/u.exec(part.value)
  const stages=/(?:^|[，。；\n])(?:按顺序|依次)?((?:先|首先)[^，。；\n]{1,32}，再[^，。；\n]{1,32}，最后[^，。；\n]{1,32})/u.exec(part.value)
  const clause=enclosed?.[1] ?? series?.[1] ?? stages?.[1]
  if (!clause) return
  const group=snippet(part,clause)
  const items=clause.split(stages && clause===stages[1] ? /，/u : /、|和|以及/u).map(s=>s.trim())
  if (group && items.length>=2 && items.every(s=>s.length>0 && s.length<=32)) return {group,items}
  return undefined
}

export function turnContext(prompt:PromptRoute|undefined, user:Piece|undefined, earlier:Piece[], primary:string|undefined):Thread|undefined {
  if (!user || !prompt || !earlier.length || prompt.variant==='task') return
  const refs=prompt.sources
  const text=user.value
  const prior=earlier.at(-1)!
  const plan=earlier.map(listIn).findLast(item=>item!==undefined)
  const mapped=earlier.findLast(p=>refs?.sequence?.includes(p.key)) ?? earlier.findLast(p=>refs?.plan?.includes(p.key))
  const clause=(part:Piece)=>snippet(part,part.value.split(/[。！？；\n]/u)[0]!)
  const active=refs?.revision?.includes(user.key) ?? prompt.signals.includes('revision')
  const aside=refs?.aside?.includes(user.key) ?? prompt.signals.includes('aside')
  const updated=text.match(/(?:^|[。！；，\n])((?:第[一二三四五六七八九\d]+步(?:也)?(?:换掉，)?|现在|这次|请|把[^。，；\n]{1,16})?(?:改为|改成|换成|改用|改做|换为)[^。，；\n]{1,44})/u)?.[1]
  const pivot=/(?:^|[。！，；\n])(?:改主意了|换个方向|改一下|更正一下|[^。！，；\n]{1,18}先放下)(?:[。，！；\n]|$)/u.test(text)
  const instead=pivot && text.match(/(?:^|[。，！；\n])((?:现在|这次)?只(?:在|要|做|给|看|显示|保留|需)[^。，！；\n]{1,44})/u)?.[1]
  const english=/^(?:actually,\s*(?=(?:use|switch|change|replace|skip|make|only)\b)|change of plan[,.!]\s*|instead,\s*)([^.!?\n]{1,84})(?:[.!?\n]|$)/iu.exec(text.trim())?.[1]
  const target=updated || instead || english
  if (target) {
    const current=snippet(user,target)
    const ordinal=/^第([一二三四五六七八九1-9])步/u.exec(target)?.[1]
    const index=ordinal ? Number(ordinal) || ' 一二三四五六七八九'.indexOf(ordinal) : 0
    const step=plan?.items[index-1]
    const original=plan && step ? snippet(plan.group.part,step) : undefined
    const replaced=prior.value.match(/(?:^|[。！；，\n])((?:现在|这次)?只(?:在|要|做|给|看|显示|保留|需)[^。，；\n]{1,44})/u)?.[1]
    const from=original ?? (replaced ? snippet(prior,replaced) : undefined) ?? clause(prior)
    if (current) return {kind:'replace',current,earlier:from,recorded:active}
  }
  const pause=/(?:^|[。！；，\n])((?:先不|暂不|暂时不)(?:讲|做|考虑|处理|讨论|看|要提)([^。，；！？\n]{2,32}))/u.exec(text)
  if (pause?.[1] && pause[2]) {
    const current=snippet(user,pause[1])
    const mention=primary?.includes(pause[2]) ? pause[2] : undefined
    if (current) return {kind:'pause',current,earlier:plan?.group ?? (mapped && clause(mapped)),mention}
  }
  if (active || !plan || !(mapped || refs?.plan?.includes(user.key) || prompt.route==='sequence' || prompt.route==='resume')) return
  const current=clause(user)
  if (!current) return
  const resume=/^(?:回到|接回|继续原|back to |let['’]s resume )/iu.test(text.trim())
  const hits=plan.items.filter(item=>item.length>=2 && item.length<=18 && primary?.includes(item))
  const unique=hits.filter(item=>!hits.some(other=>other!==item && other.includes(item)))
  return {kind:aside?'aside':resume?'resume':'plan',current,earlier:plan.group,mention:unique.length===1 ? unique[0] : undefined}
}
