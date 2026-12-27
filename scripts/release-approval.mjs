#!/usr/bin/env node
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { githubApi, productionReviewers } from './release-guards.mjs'

// GitHub pauses the production job for review. Before publishing, verify that
// this run has an explicit approval by a current maintainer, even on a retry.
export function checkApproval(env, api) {
  assert.equal(env.GITHUB_REPOSITORY, 'dsh-foundry/dsh-nextcue', 'unexpected repository')
  assert.match(env.GITHUB_RUN_ID, /^[1-9][0-9]*$/u, 'missing workflow run ID')
  const production = api('environments/production')
  const reviewers = productionReviewers(production)
  const history = api('actions/runs/' + env.GITHUB_RUN_ID + '/approvals')
  assert.ok(Array.isArray(history), 'missing review history')
  const reviews = history.filter(review => review.environments.some(item =>
    item.id === production.id && item.name === production.name))
  // Approval history covers the whole run. Do not rely on its ordering or
  // accept an earlier approval in the presence of a conflicting decision.
  assert.ok(reviews.length && reviews.every(review => review.state === 'approved'),
    'missing or conflicting production approval')
  for (const { user } of reviews) {
    const login = reviewers.get(user?.id)
    assert.ok(login && user.type === 'User', 'approval must come from a required reviewer')
    const access = api('collaborators/' + encodeURIComponent(login) + '/permission')
    assert.ok(access?.user?.id === user.id && ['admin', 'maintain'].includes(access.role_name),
      'production approval requires a repository maintainer')
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    assert.equal(process.argv.length, 2, 'unexpected approval arguments')
    checkApproval(process.env, githubApi)
    console.log('Verified maintainer approval for this production run.')
  } catch (error) {
    // Keep review comments and API responses out of public run logs.
    console.error(error instanceof assert.AssertionError ? error.message : 'Could not verify production approval via GitHub.')
    process.exitCode = 1
  }
}
