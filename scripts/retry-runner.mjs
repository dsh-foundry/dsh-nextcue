#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const repo = 'dsh-foundry/dsh-nextcue'
const platforms = ['ubuntu-24.04', 'macos-26', 'windows-2025'].map(os => 'platforms / Install on ' + os)
const validId = id => Number.isSafeInteger(id) && id > 0

function failedRelease(run) {
  return validId(run?.id) && run.head_repository?.full_name === repo && run.head_branch === 'develop' &&
    run.path === '.github/workflows/release.yml' && ['push', 'workflow_dispatch'].includes(run.event) &&
    run.status === 'completed' && run.conclusion === 'failure' && run.run_attempt === 1
}

export function retryRunner(event, api) {
  const run = event.workflow_run
  if (event.action !== 'completed' || event.repository?.full_name !== repo || !failedRelease(run)) return

  const path = 'actions/runs/' + run.id
  const { jobs, total_count } = api(path + '/attempts/1/jobs?per_page=100')
  if (!Array.isArray(jobs) || jobs.length !== total_count ||
    !jobs.every(job => job.run_id === run.id && job.status === 'completed')) return
  const failed = jobs.filter(job => !['success', 'skipped'].includes(job.conclusion))
  if (failed.length !== 1) return
  const [job] = failed
  if (!validId(job.id) || !platforms.includes(job.name) || !['failure', 'cancelled', 'timed_out'].includes(job.conclusion) ||
    job.runner_id !== 0 || job.runner_name || !Array.isArray(job.steps) || job.steps.length !== 0) return
  if (!(Date.parse(job.completed_at) - Date.parse(job.created_at) >= 10 * 60_000)) return
  if (!platforms.every(name => name === job.name || jobs.some(j => j.name === name && j.conclusion === 'success'))) return

  // A manual retry may already have started since GitHub sent the event.
  const current = api(path)
  if (current.id !== run.id || !failedRelease(current)) return
  api('actions/jobs/' + job.id + '/rerun', 'POST')
  return job.id
}

function github(path, method = 'GET') {
  const data = execFileSync('gh', ['api', '--method', method, 'repos/' + repo + '/' + path],
    { encoding: 'utf8', timeout: 30_000 })
  if (method === 'GET') return JSON.parse(data)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href &&
    process.env.GITHUB_REPOSITORY === repo && process.env.GITHUB_EVENT_NAME === 'workflow_run') {
  const id = retryRunner(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')), github)
  if (id) console.log('Requested one retry for unassigned install job ' + id)
}
