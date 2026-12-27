import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { checkAssets } from './publish-github.mjs'
import { manifest, verifyTarget } from './release-flow.mjs'
import { githubApi } from './release-guards.mjs'
import { inspectArchive, registryState, releasePlan } from './release.mjs'

export function npmPlan(env, meta) {
  assert.equal(env.OPERATION, 'stable')
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  assert.equal(env.NEXTCUE_NPM_PACKAGE, 'dsh-nextcue')
  const plan = releasePlan(manifest(meta, env.RELEASE_TAG), env.RELEASE_TAG)
  assert.equal(plan.channel, 'latest')
  assert.equal(plan.filename, env.FILE)
  return plan
}

export async function checkRegistry(plan, bytes, verify, get = fetch, wait = sleep) {
  for (let attempt = 0; ; attempt++) {
    const response = await get('https://registry.npmjs.org/' + plan.name, {
      redirect: 'error', signal: AbortSignal.timeout(15000), cache: 'no-store',
    })
    assert.ok(response.ok, 'Cannot read the existing npm package (HTTP ' + response.status + ')')
    const state = registryState(plan, await response.json(), bytes)
    if (!verify || state === 'published') return state
    assert.ok(attempt < 6, 'npm has not confirmed the published version')
    await wait(5000)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const command = process.argv[2]
  assert.ok(['check', 'verify'].includes(command))
  const env = process.env
  const plan = npmPlan(env, JSON.parse(readFileSync('package.json', 'utf8')))
  verifyTarget(env, githubApi)
  assert.equal(githubApi('git/ref/tags/' + plan.tag).object.sha, env.SOURCE_SHA)
  const dir = join(env.RUNNER_TEMP, 'release')
  const bytes = inspectArchive(plan, dir, env.BUILD_SHA256)
  checkAssets(githubApi('releases/latest'), plan, dir)
  console.log(await checkRegistry(plan, bytes, command === 'verify'))
}
