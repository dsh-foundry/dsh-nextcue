#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const patterns = { preview: 'v*.*.*-beta.*', production: 'v*.*.*', npm: 'v*.*.*' }

// Missing GitHub environments may be created without any protection on first
// use. Require exactly the configured tag policy, including its ref type.
export function checkEnvironment(name, environment, policies) {
  assert.ok(Object.hasOwn(patterns, name) && environment?.name === name, 'unexpected deployment environment')
  const policy = environment.deployment_branch_policy
  assert.ok(policy?.custom_branch_policies === true && policy.protected_branches === false,
    name + ' requires custom deployment rules')
  const refs = policies?.branch_policies
  assert.ok(policies?.total_count === 1 && Array.isArray(refs) && refs.length === 1 &&
    refs[0]?.type === 'tag' && refs[0]?.name === patterns[name], name + ' requires its exact tag-only rule')
}

export function checkReleaseRef(env) {
  assert.equal(env.GITHUB_EVENT_NAME, 'push', 'missing tag push')
  assert.equal(env.GITHUB_REF_TYPE, 'tag', 'release requires a tag')
  assert.equal(env.GITHUB_REF_PROTECTED, 'true', 'release requires a protected tag')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = process.argv[2]
  const audit = target === 'audit'
  assert.equal(process.env.GITHUB_REPOSITORY, 'dsh-foundry/dsh-nextcue')
  if (audit) assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  else checkReleaseRef(process.env)
  for (const name of audit ? Object.keys(patterns) : [target]) {
    assert.ok(Object.hasOwn(patterns, name), 'invalid environment')
    const api = path => JSON.parse(execFileSync('gh', ['api', path], { encoding: 'utf8', timeout: 30000 }))
    const path = 'repos/' + process.env.GITHUB_REPOSITORY + '/environments/' + name
    checkEnvironment(name, api(path), api(path + '/deployment-branch-policies'))
    console.log(name + ' allows only tags matching ' + patterns[name])
  }
}
