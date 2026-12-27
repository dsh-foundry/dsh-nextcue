import * as React from 'react'

/** UTF-16 offsets in the exact, unescaped message that supplied the excerpt. */
export type MarkdownRange = {
  start: number
  end: number
  active: boolean
  onSelect?: () => void
  label?: string
}

type Line = { value: string; start: number }
type Props = { text: string; ranges?: readonly MarkdownRange[] }

function cells({ value, start }: Line): Line[] {
  if (!value.includes('|')) return []
  const fields = value.split('|', 16)
  if (fields.length === 16) return []
  if (!fields.at(-1)!.trim()) fields.pop()
  if (fields.length && !fields[0]!.trim()) start += fields.shift()!.length + 1
  return fields.map(field => {
    const trimmed = field.trim()
    const cell = { value:trimmed, start:start + field.indexOf(trimmed) }
    start += field.length + 1
    return cell
  })
}

// Source offsets survive formatting because every leaf is sliced from the
// original string. Keep links, images and HTML inert, including in archives.
export function TraceMarkdown({ text, ranges = [] }: Props) {
  const spans: MarkdownRange[] = []
  for (const r of [...ranges].sort((a,b) => Number(b.active) - Number(a.active))) {
    if (!Number.isInteger(r.start) || !Number.isInteger(r.end) ||
        r.start < 0 || r.end > text.length || r.start >= r.end ||
        spans.some(s => r.start < s.end && s.start < r.end)) continue
    spans.push(r)
    if (spans.length === 64) break
  }
  spans.sort((a,b) => a.start - b.start)
  const displayed = new Set<MarkdownRange>()
  function literal(start:number, end:number) {
    const nodes:React.ReactNode[] = []
    for (const range of spans) {
      if (range.start < start || range.end > end) continue
      displayed.add(range)
      if (start < range.start) nodes.push(text.slice(start,range.start))
      const value = text.slice(range.start,range.end)
      const word = range.onSelect
        ? <button className="nt-md-link" type="button" aria-label={range.label} onClick={range.onSelect}>{value}</button>
        : value
      nodes.push(range.active ? <mark key={range.start} data-source-hit="">{word}</mark>
        : <React.Fragment key={range.start}>{word}</React.Fragment>)
      start = range.end
    }
    if (start < end) nodes.push(text.slice(start,end))
    return nodes
  }
  const plain = () => <div className="nt-md" dir="auto"><pre>{literal(0,text.length)}</pre></div>
  // Keep pathological archived input from creating a DOM node for each
  // delimiter or newline. Reading the original remains possible at any size.
  if (text.length > 80_000 || text.split(/[\n|`*_~]/u,4097).length > 4096) return plain()

  function inline({ value,start }:Line, skip = 0) {
    const nodes:React.ReactNode[] = []
    const tokens = /`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*]+\*|(?<!\w)(?:__[^_]+__|_[^_]+_)(?!\w)/gu
    tokens.lastIndex = skip
    let pos = start + skip
    for (const m of value.matchAll(tokens)) {
      const token = m[0]
      const offset = start + m.index
      const width = token[0] === token[1] ? 2 : 1
      const Tag = token[0] === '`' ? 'code' : token[0] === '~' ? 'del' : width === 2 ? 'strong' : 'em'
      if (pos < offset) nodes.push(literal(pos,offset))
      pos = offset + token.length
      nodes.push(<Tag key={offset}>{literal(offset+width,pos-width)}</Tag>)
    }
    if (pos < start+value.length) nodes.push(literal(pos,start+value.length))
    return nodes
  }

  let offset = 0
  const lines = text.split('\n').map(value => {
    const line = { value:value.replace(/\r$/u,''), start:offset }
    offset += value.length + 1
    return line
  })
  const blocks:React.ReactNode[] = []
  const item = /^ {0,3}([-+*]|\d{1,9}[.)])[ \t]+/u
  const fence = /^ {0,3}(`{3,}|~{3,})/u
  const heading = /^ {0,3}(#{1,6})[ \t]+/u
  const quote = /^ {0,3}>[ \t]?/u
  const tableHeader = (i:number) => {
    if (!lines[i]?.value.includes('|') || !lines[i+1]?.value.includes('|')) return 0
    const cols = cells(lines[i+1]!)
    return cols.length && cols.every(c => /^:?-{2,}:?$/u.test(c.value)) &&
      cells(lines[i]!).length === cols.length ? cols.length : 0
  }
  let i = 0
  while (i < lines.length) {
    const line = lines[i]!
    const key = line.start
    if (!line.value.trim()) { i++; continue }
    const open = fence.exec(line.value)
    if (open) {
      const lang = line.value.slice(open[0].length).trim()
      const from = lines[++i]?.start ?? text.length
      for (; i < lines.length; i++) {
        const tail = lines[i]!.value.trim()
        if (tail.startsWith(open[1]!) && /^(`+|~+)$/u.test(tail)) break
      }
      blocks.push(<pre key={key} data-language={/^[\w+#.-]{1,24}$/u.test(lang) ? lang : undefined}>
        <code>{literal(from,lines[i]?.start ?? text.length)}</code>
      </pre>)
      i++
      continue
    }
    const h = heading.exec(line.value)
    if (h) {
      const Tag = ('h'+h[1]!.length) as 'h1'|'h2'|'h3'|'h4'|'h5'|'h6'
      blocks.push(<Tag key={key}>{inline(line,h[0].length)}</Tag>)
      i++
      continue
    }
    const cols = tableHeader(i)
    if (cols) {
      const row = (line:Line, Cell:'td'|'th') => <tr key={line.start}>
        {cells(line).map((cell,j) => <Cell key={j}>{inline(cell)}</Cell>)}
      </tr>
      const rows:React.ReactNode[] = []
      i += 2
      while (i < lines.length && cells(lines[i]!).length === cols) rows.push(row(lines[i++]!,'td'))
      blocks.push(<div key={key} className="nt-md-table"><table>
        <thead>{row(line,'th')}</thead><tbody>{rows}</tbody>
      </table></div>)
      continue
    }
    const bullet = item.exec(line.value)
    if (bullet) {
      const ordered = /^\d/u.test(bullet[1]!)
      const entries:React.ReactNode[] = []
      while (i < lines.length) {
        const next = item.exec(lines[i]!.value)
        if (!next || /^\d/u.test(next[1]!) !== ordered) break
        entries.push(<li key={i}>{inline(lines[i]!,next[0].length)}</li>)
        i++
      }
      blocks.push(ordered ? <ol key={key} start={parseInt(bullet[1]!,10)}>{entries}</ol> : <ul key={key}>{entries}</ul>)
      continue
    }
    const quoted = quote.test(line.value)
    const Block = quoted ? 'blockquote' : 'p'
    const body:React.ReactNode[] = []
    do {
      const row = lines[i++]!
      if (body.length) body.push(<br key={row.start}/>)
      body.push(inline(row,quote.exec(row.value)?.[0].length))
    } while (i < lines.length && lines[i]!.value.trim() && quote.test(lines[i]!.value) === quoted &&
      !heading.test(lines[i]!.value) && !item.test(lines[i]!.value) && !fence.test(lines[i]!.value) && !tableHeader(i))
    blocks.push(<Block key={key}>{body}</Block>)
  }
  // An exact excerpt may cross a fence, emphasis delimiters or two blocks.
  // Never lose a source location or jump to a different occurrence.
  if (displayed.size !== spans.length) return plain()
  return <div className="nt-md" dir="auto">{blocks}</div>
}
