#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { releasePlan } from './release.mjs'

const patterns = { preview: 'v*.*.*-beta.*', production: 'v*.*.*', npm: 'v*.*.*' }

export function githubApi(path) {
  const endpoint = 'repos/dsh-foundry/dsh-nextcue' + (path ? '/' + path : '')
  return JSON.parse(execFileSync('gh', ['api', endpoint], { encoding: 'utf8', timeout: 30000 }))
}

// Environment approval requires only one reviewer. Accept direct users so we
// can match the approving account by ID without organization permissions.
export function productionReviewers(environment) {
  assert.ok(environment?.name === 'production' && Number.isSafeInteger(environment.id) && environment.id > 0,
    'missing production environment')
  const rules = environment.protection_rules?.filter(rule => rule.type === 'required_reviewers')
  assert.equal(rules?.length, 1, 'production requires a reviewer rule')
  const users = rules[0].reviewers
  assert.ok(Array.isArray(users) && users.length && users.every(entry =>
    entry?.type === 'User' && Number.isSafeInteger(entry.reviewer?.id) && entry.reviewer.id > 0 &&
    typeof entry.reviewer.login === 'string' && entry.reviewer.login.length > 0),
  'production requires individual GitHub reviewers')
  return new Map(users.map(({ reviewer }) => [reviewer.id, reviewer.login]))
}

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
  if (name === 'production') productionReviewers(environment)
}

export function checkReleaseRef(env) {
  assert.equal(env.GITHUB_EVENT_NAME, 'push', 'missing tag push')
  assert.equal(env.GITHUB_REF_TYPE, 'tag', 'release requires a tag')
  assert.equal(env.GITHUB_REF_PROTECTED, 'true', 'release requires a protected tag')
}

// Resolve the fully qualified branch and tag separately. A branch named like a
// version must not be accepted as the tag. Peel one annotated tag if present.
export function checkReleaseSource(meta, tag, sha, api) {
  const plan = releasePlan(meta, tag)
  const branch = plan.channel === 'next' ? 'develop' : 'main'
  assert.match(sha, /^[0-9a-f]{40}$/u, 'invalid release commit')
  const head = api('git/ref/heads/' + branch).object
  assert.ok(head.type === 'commit' && head.sha === sha, 'release must match the tip of ' + branch)
  let target = api('git/ref/tags/' + plan.tag).object
  if (target.type === 'tag') {
    assert.match(target.sha, /^[0-9a-f]{40}$/u)
    target = api('git/tags/' + target.sha).object
  }
  assert.ok(target.type === 'commit' && target.sha === sha, 'release tag moved')
  return branch
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const target = process.argv[2]
  const audit = target === 'audit'
  const env = process.env
  assert.equal(env.GITHUB_REPOSITORY, 'dsh-foundry/dsh-nextcue')
  if (audit) {
    assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  } else {
    assert.equal(env.GITHUB_EVENT_NAME, 'push')
    assert.equal(env.GITHUB_REF_TYPE, 'tag')
    const meta = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
    const branch = checkReleaseSource(meta, env.GITHUB_REF_NAME, env.GITHUB_SHA, githubApi)
    console.log(env.GITHUB_REF_NAME + ' matches ' + branch)
    if (target !== 'source') {
      checkReleaseRef(env)
      assert.equal(githubApi('').visibility, 'public', 'release requires a public repository')
      assert.ok(target === 'npm' || target === (branch === 'develop' ? 'preview' : 'production'),
        'wrong release environment')
    }
  }
  const environments = audit ? Object.keys(patterns) : target === 'source' ? [] : [target]
  for (const name of environments) {
    const path = 'environments/' + name
    checkEnvironment(name, githubApi(path), githubApi(path + '/deployment-branch-policies'))
    console.log(name + ' allows only tags matching ' + patterns[name])
  }
}
