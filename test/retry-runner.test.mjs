import assert from 'node:assert/strict'
import test from 'node:test'
import { retryRunner } from '../scripts/retry-runner.mjs'

const repository = { full_name: 'dsh-foundry/dsh-nextcue' }
const run = {
  id: 123, event: 'workflow_dispatch', status: 'completed', conclusion: 'failure', run_attempt: 1,
  head_repository: repository, head_branch: 'develop', path: '.github/workflows/release.yml',
}
const failure = {
  id: 456, name: 'platforms / Install on macos-26', conclusion: 'cancelled', runner_id: 0, runner_name: '',
  steps: [], created_at: '2026-12-27T14:55:22Z', completed_at: '2026-12-27T15:10:23Z',
}

function requests({ event, source, job, extra = [], current, count } = {}) {
  const workflow_run = { ...run, ...source }
  const jobs = [
    { ...failure, ...job }, { name: 'platforms / Install on ubuntu-24.04', conclusion: 'success' },
    { name: 'platforms / Install on windows-2025', conclusion: 'success' },
    { name: 'github-release', conclusion: 'skipped' }, ...extra,
  ].map(j => ({ status: 'completed', run_id: run.id, ...j }))
  const posts = []
  retryRunner({ action: 'completed', repository, workflow_run, ...event }, (path, method) => {
    if (method === 'POST') return posts.push(path)
    if (path === 'actions/runs/123/attempts/1/jobs?per_page=100') return { jobs, total_count: count ?? jobs.length }
    assert.equal(path, 'actions/runs/123')
    return { ...workflow_run, ...current }
  })
  return posts
}

test('retry only the unassigned matrix job after ten minutes on a failed release', () => {
  assert.deepEqual(requests(), ['actions/jobs/456/rerun'])
  for (const conclusion of ['failure', 'timed_out']) {
    assert.deepEqual(requests({ source: { event: 'push' }, job: { conclusion, completed_at: '2026-12-27T15:05:22Z' } }),
      ['actions/jobs/456/rerun'])
  }
})

test('ignore foreign workflows, manual cancellations and later attempts', () => {
  const foreign = { full_name: 'fork/dsh-nextcue' }
  for (const source of [
    { head_repository: foreign }, { event: 'pull_request' }, { head_branch: 'main' }, { head_branch: 'v0.1.0' },
    { path: '.github/workflows/ci.yml' }, { id: '../456' }, { run_attempt: 2 }, { conclusion: 'cancelled' },
    { conclusion: 'success' }, { status: 'in_progress' },
  ]) assert.deepEqual(requests({ source }), [])
  assert.deepEqual(requests({ event: { repository: foreign } }), [])
  assert.deepEqual(requests({ event: { action: 'requested' } }), [])
  assert.deepEqual(requests({ current: { run_attempt: 2 } }), [])
})

test('never retry started jobs, incomplete evidence, short waits, or multiple failures', () => {
  for (const job of [
    { runner_id: 1 }, { runner_id: null }, { runner_name: 'runner' }, { steps: [{}] }, { steps: null },
    { created_at: null }, { completed_at: '2026-12-27T15:05:21Z' }, { status: 'queued' },
    { name: 'build' }, { name: 'platforms / Install on unknown' }, { id: -1 }, { run_id: 987 },
  ]) assert.deepEqual(requests({ job }), [])
  assert.deepEqual(requests({ count: 5 }), [])
  assert.deepEqual(requests({ extra: [{ name: 'other', conclusion: 'failure' }] }), [])
})
