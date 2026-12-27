import assert from 'node:assert/strict'

const pattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-beta\.(0|[1-9]\d*))?$/u

function parse(version) {
  const match = typeof version === 'string' && pattern.exec(version)
  assert.ok(match, 'expected X.Y.Z or X.Y.Z-beta.N')
  return match.slice(1)
}

export function releaseChannel(version) {
  return parse(version)[3] === undefined ? 'latest' : 'next'
}

export function isEarlier(a, b) {
  const left = parse(a)
  const right = parse(b)
  for (const [i, part] of left.entries()) {
    if (part === right[i]) continue
    // At the same core version, every beta precedes the stable release.
    if (part === undefined || right[i] === undefined) return right[i] === undefined
    return BigInt(part) < BigInt(right[i])
  }
  return false
}
