#!/usr/bin/env node
// Production evidence stays under local custody. Only an independently
// reviewed receipt is entered into GitHub's protected production environment.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { prepareRelease, releasePlan } from './release.mjs'

const pin = value => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value)
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

export function checkApproval(approval, { version, commit, sha256 }) {
  assert.ok(typeof commit === 'string' && /^[a-f0-9]{40}$/u.test(commit) &&
    approval && approval.version === version && approval.commit === commit &&
    approval.sha256 === sha256 && pin(sha256) && pin(approval.manifestSha256) && pin(approval.scorePin),
  'missing or stale production approval')
}

export function checkEvaluatedBuild(build, version) {
  const prefix = 'cue-' + version + '+build-'
  assert.ok(typeof build === 'string' && build.startsWith(prefix) && pin(build.slice(prefix.length)),
    'approval must match the release build')
}

async function issueReceipt(dir, manifestSha256, scorePin) {
  assert.ok(dir && pin(manifestSha256) && pin(scorePin), 'expected private batch directory and two SHA-256 pins')
  assert.equal(git('status', '--porcelain'), '', 'review the exact signed-off source in a clean checkout')
  const commit = git('rev-parse', 'HEAD')
  const tools = process.env.NEXTCUE_REVIEW_TOOLS
  assert.ok(tools, 'set NEXTCUE_REVIEW_TOOLS to a trusted local review tools directory')
  const evaluator = pathToFileURL(realpathSync(tools) + '/')
  const { candidateRoot } = await import(new URL('candidate.mjs', evaluator))
  const root = realpathSync(new URL('../', import.meta.url))
  assert.equal(realpathSync(candidateRoot), root, 'approval must evaluate this plugin checkout')
  assert.equal(realpathSync(git('rev-parse', '--show-toplevel')), root, 'run approval from the plugin checkout')
  const { checkPlan } = await import(new URL('production-plan.mjs', evaluator))
  const { rows } = await import(new URL('production-evidence.mjs', evaluator))
  const { evaluateModelProduction } = await import(new URL('eval-model-production.mjs', evaluator))
  const batch = checkPlan(dir, manifestSha256)
  assert.equal(batch.summary.blockers.length, 0, 'production coverage gate failed')
  const read = filename => rows(readFileSync(join(dir, filename)), filename)
  const report = evaluateModelProduction(read('manifest.jsonl'), read('observations.jsonl'),
    read('scored/reviews.jsonl'), { dir, manifestSha256, scorePin })
  assert.ok(report.pass && report.evidence.verified && report.version === batch.version,
    'real inference, independent ballots and display evidence are required')
  const { version, sha256 } = await prepareRelease()
  checkEvaluatedBuild(report.version, version)
  assert.equal(checkPlan(dir, manifestSha256).version, report.version, 'runtime changed during packaging')
  assert.equal(git('rev-parse', 'HEAD'), commit)
  assert.equal(git('status', '--porcelain'), '')
  return { version, commit, sha256, manifestSha256, scorePin }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const plan = releasePlan(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))))
    assert.equal(plan.channel, 'latest', 'only stable versions use production approvals')
    const [dir, manifest, score] = process.argv.slice(2)
    if (dir === '--verify') {
      checkApproval(JSON.parse(process.env.NEXTCUE_PRODUCTION_APPROVAL || 'null'), {
        version: plan.version, commit: process.env.GITHUB_SHA, sha256: process.env.BUILD_SHA256,
      })
    } else {
      console.log(JSON.stringify(await issueReceipt(dir, manifest, score)))
    }
  } catch {
    console.error('Production approval failed. Check the version, commit and archive. Local receipt generation also requires NEXTCUE_REVIEW_TOOLS and verified evidence.')
    process.exitCode = 1
  }
}
