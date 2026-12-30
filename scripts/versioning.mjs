import assert from 'node:assert/strict'

export const packageName = '@dsh-foundry/dsh-nextcue'

// Used by the dependency-free release gate as well as the SemVer checks.
export function harnessTargets(range) {
  const floor = typeof range === 'string' && /^>=(\S+)/u.exec(range)?.[1]
  assert.ok(floor, 'expected a Harness version range with an inclusive minimum')
  return [...new Set([floor, '0.4.0-rc.2', '0.4.1-alpha.1'])]
}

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
