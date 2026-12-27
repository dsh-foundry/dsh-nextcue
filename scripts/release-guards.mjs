#!/usr/bin/env node
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const patterns = { preview: 'v*.*.*-beta.*', production: 'v*.*.*', npm: 'v*.*.*' }

export function githubApi(path) {
  const endpoint = 'repos/dsh-foundry/dsh-nextcue' + (path ? '/' + path : '')
  return JSON.parse(execFileSync('gh', ['api', endpoint], { encoding: 'utf8', timeout: 30000 }))
}

// Match designated maintainers by immutable user ID without organization permissions.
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

// Check the existing release policy without creating or editing environments.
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
