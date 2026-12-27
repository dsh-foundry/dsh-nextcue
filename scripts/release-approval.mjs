import assert from 'node:assert/strict'
import { checkEnvironment, productionReviewers } from './release-guards.mjs'
import { releaseChannel } from './versioning.mjs'

// The dispatch *is* the human decision. Use the configured production reviewers
// as an allowlist, and check current access again on retries and before writes.
export function checkInitiator(env, api) {
  assert.equal(env.GITHUB_REPOSITORY, 'dsh-foundry/dsh-nextcue')
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch')
  assert.equal(env.GITHUB_REF, 'refs/heads/develop')
  assert.equal(env.GITHUB_REF_PROTECTED, 'true')
  assert.equal(env.OPERATION, 'stable')
  assert.match(env.BETA_TAG, /^v\d+\.\d+\.\d+-beta\.[1-9]\d*$/u)
  assert.equal(releaseChannel(env.BETA_TAG.slice(1)), 'next')
  const production = api('environments/production')
  checkEnvironment('production', production, api('environments/production/deployment-branch-policies'))
  const reviewers = productionReviewers(production)
  // A scoped CI retry may re-run an unassigned platform and its dependants.
  // The original dispatch, approved version, actor ID and source never change.
  const botRetry = env.GITHUB_TRIGGERING_ACTOR === 'github-actions[bot]' && env.GITHUB_RUN_ATTEMPT === '2'
  const actors = botRetry ? [env.GITHUB_ACTOR] : [env.GITHUB_ACTOR, env.GITHUB_TRIGGERING_ACTOR]
  for (const login of new Set(actors)) {
    assert.ok([...reviewers.values()].includes(login), 'only a designated maintainer may promote a beta')
    const access = api('collaborators/' + encodeURIComponent(login) + '/permission')
    assert.ok(access.user?.type === 'User' && reviewers.get(access.user.id) === login &&
      ['maintain', 'admin'].includes(access.role_name), 'maintain or admin access required')
    if (login === env.GITHUB_ACTOR) assert.equal(String(access.user.id), env.GITHUB_ACTOR_ID)
  }
}
