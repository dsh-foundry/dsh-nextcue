import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { checkInitiator } from '../scripts/release-approval.mjs'
import { candidate, intent, manifest, nextBeta, promote, reserveTag, verifyTag, verifyTarget } from '../scripts/release-flow.mjs'
import { notes } from '../scripts/publish-github.mjs'
import { harnessTargets } from '../scripts/versioning.mjs'
import { releasePlan } from '../scripts/release.mjs'

const meta = JSON.parse(readFileSync(new URL('../package.json', import.meta.url)))
const base = meta.version.split('-')[0]
const repo = 'dsh-foundry/dsh-nextcue'
const sha = 'a'.repeat(40), old = 'b'.repeat(40), main = 'c'.repeat(40)
const beta = 'v' + base + '-beta.1'
const actor = { type: 'User', login: 'maintainer', id: 31 }
const push = { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/develop', GITHUB_REF_PROTECTED: 'true',
  GITHUB_REPOSITORY: repo, GITHUB_SHA: sha, OPERATION: 'beta' }
const manual = { ...push, GITHUB_EVENT_NAME: 'workflow_dispatch', OPERATION: 'stable', BETA_TAG: beta,
  GITHUB_ACTOR: actor.login, GITHUB_ACTOR_ID: '31', GITHUB_TRIGGERING_ACTOR: actor.login }
const ref = sha => ({ object: { sha, type: 'commit' } })
const betaCommit = 'd'.repeat(40), stableCommit = 'e'.repeat(40)
const betaRef = { ref: 'refs/tags/' + beta, ...ref(betaCommit) }
const tree = (tag, other = old) => {
  const data = JSON.stringify(manifest(meta,tag), null, 2) + '\n'
  const id = createHash('sha1').update('blob ' + Buffer.byteLength(data) + '\0' + data).digest('hex')
  return { truncated:false, tree:[
    { path:'package.json', type:'blob', mode:'100644',sha:id },
    { path:'src',type:'tree',mode:'040000',sha:other },
  ] }
}
const deployment_branch_policy = { custom_branch_policies: true, protected_branches: false }
const rules = name => ({ total_count: 1, branch_policies: [{ type: 'tag', name }] })
const source = 'git/ref/heads/develop', head = 'git/ref/heads/main', refs = 'git/matching-refs/tags/v'
const asset = 'dsh-nextcue-' + beta.slice(1) + '.tgz'
const release = { tag_name: beta, prerelease: true, draft: false, immutable: true,
  body: 'SHA-256: ' + '1'.repeat(64) + '\n<!-- dsh-nextcue:run=42 -->',
  assets: [asset, asset + '.sha256'].map(name => ({ name, state:'uploaded', digest:'sha256:' + '1'.repeat(64) })) }
const run = { head_sha: sha, path: '.github/workflows/release.yml', head_branch: 'develop', event: 'push', conclusion: 'success' }
const jobs = ['build','github-release','platforms / Install on macos-26','platforms / Install on ubuntu-24.04',
  'platforms / Install on windows-2025', ...harnessTargets(meta.engines.dsh).map(v => 'harness / Harness ' + v)].map(name => ({ name, conclusion:'success' }))
const pull = { number: 11, state: 'open', head: { ref: 'develop', repo: { full_name: repo }, sha },
  base: { ref: 'main', sha: old }, mergeable_state: 'clean', mergeable: true }
function api(extra = {}) {
  const fixtures = {
    [source]: ref(sha), [head]: ref(old), [refs]: [betaRef],
    ['git/ref/tags/' + beta]: ref(betaCommit),
    ['git/commits/' + betaCommit]: { parents:[{sha}], tree:{sha:betaCommit} },
    ['git/commits/' + stableCommit]: { parents:[{sha:main}], tree:{sha:stableCommit} },
    ['git/trees/' + sha]: tree('v'+base), ['git/trees/' + betaCommit]: tree(beta),
    ['git/trees/' + stableCommit]: tree('v'+base), ['releases/tags/' + beta]: release,
    ['git/commits/' + sha]: { tree: { sha } },
    ['git/commits/' + main]: { parents:[{sha:old},{sha}], tree: { sha } },
    ['git/commits/' + old]: { parents:[] },
    'environments/production': { name:'production', id:5, deployment_branch_policy,
      protection_rules:[{ type:'required_reviewers', reviewers:[{ type:'User', reviewer:actor }] }] },
    'environments/production/deployment-branch-policies': rules('v*.*.*'),
    'environments/preview': { name:'preview', deployment_branch_policy },
    'environments/preview/deployment-branch-policies': rules('v*.*.*-beta.*'),
    'collaborators/maintainer/permission': { role_name: 'admin', user: actor },
    'actions/runs/42': run, 'actions/runs/42/jobs': { jobs },
    'pulls?state=open&base=main&head=dsh-foundry:develop': [], 'pulls/11': pull,
    ['commits/' + sha + '/check-runs?check_name=Verify%20plugin&filter=latest']: {
      check_runs: [{ app: {slug: 'github-actions'}, conclusion:'success' }],
    }, ...extra,
  }
  return path => {
    assert.ok(Object.hasOwn(fixtures, path), 'unmocked GitHub call: ' + path)
    return fixtures[path]
  }
}

test('beta increments numerically, handles a released base and retries the same revision', () => {
  const tags = ['v0.1.0','v0.1.1-beta.10','v0.1.1-beta.9','v0.1.1-beta.01'].map(tag => ({tag,sha:old}))
  assert.equal(nextBeta('0.1.0',tags,sha),'v0.1.1-beta.11')
  assert.equal(nextBeta('0.1.1',tags,old),'v0.1.1-beta.10')
  assert.equal(nextBeta('0.2.0',tags,sha),'v0.2.0-beta.1')
  const snapshots = [{tag:beta,sha:betaCommit}]
  assert.equal(nextBeta(base,snapshots,sha,api()),beta)
  assert.equal(nextBeta(base,snapshots,old,api()),'v'+base+'-beta.2')
  assert.equal(intent(push,api()).tag,beta)
  assert.throws(() => nextBeta('0.2.0-beta.1',tags,sha))
  assert.deepEqual(intent(push,api({[refs]:[]})), {tag:beta,mode:'beta'})
  assert.throws(() => intent({...push,GITHUB_REF:'refs/heads/main'},api()))
  assert.throws(() => intent({...push,GITHUB_REF_PROTECTED:'false'},api()))
  assert.throws(() => intent({...push,OPERATION:'stable'},api()))
})

test('runner injection changes only version and publish tag and uses one package name', () => {
  const source = { ...meta, version:base, publishConfig:{access:'public',tag:'latest'} }
  const staged = manifest(source,beta)
  assert.deepEqual(staged, {...source,version:beta.slice(1),publishConfig:{access:'public',tag:'next'}})
  assert.deepEqual(manifest(staged,'v'+base),source)
  assert.throws(() => manifest(source,'v0.1.2-rc.1'))
  assert.equal(releasePlan(staged).filename, asset)
})

test('the human dispatch must name the exact verified beta and be made by a current designated maintainer', () => {
  checkInitiator(manual,api())
  for (const fields of [
    { GITHUB_EVENT_NAME:'push' }, { GITHUB_REF:'refs/heads/main' }, { GITHUB_ACTOR:'another' },
    { GITHUB_TRIGGERING_ACTOR:'another' }, { GITHUB_ACTOR_ID:'32' }, { BETA_TAG:'' }, { OPERATION:'dry-run' },
    { GITHUB_REF_PROTECTED:'false' }, { BETA_TAG:'v0.1.1' }, { GITHUB_REPOSITORY:'fork/dsh-nextcue' },
  ]) assert.throws(() => checkInitiator({...manual,...fields},api()))
  for (const access of [{role_name:'write',user:actor},{role_name:'admin',user:{...actor,id:32}}]) {
    assert.throws(() => checkInitiator(manual,api({'collaborators/maintainer/permission':access})))
  }
  assert.throws(() => checkInitiator(manual,api({'environments/production':null})))
  assert.throws(() => checkInitiator({...manual,GITHUB_TRIGGERING_ACTOR:'github-actions[bot]'},api()))
})

test('a release cannot promote a draft, a moved tag, stale develop, unverified assets or a failed platform', () => {
  assert.equal(candidate(sha,beta,api()),'v'+base)
  for (const change of [
    {[source]:ref(old)}, {['git/ref/tags/'+beta]:ref(old)}, {'actions/runs/42':{...run,event:'workflow_dispatch'}},
    {'actions/runs/42':{...run,head_sha:old}}, {'actions/runs/42/jobs':{jobs:jobs.slice(0,-1)}},
    {'actions/runs/42/jobs':{jobs:jobs.map(job => job.name.startsWith('harness /') ? { ...job, conclusion:'skipped' } : job)}},
    {'actions/runs/42/jobs':{jobs:jobs.filter(job => job.name !== 'platforms / Install on macos-26')}},
    ...[{draft:true},{immutable:false},{assets:[]},{body:''},{prerelease:false}].map(m => ({['releases/tags/'+beta]:{...release,...m}})),
  ]) assert.throws(() => candidate(sha,beta,api(change)))
})

test('dry runs cannot create tags or open PRs, even if a beta tag is supplied', async () => {
  const dry = {...manual,OPERATION:'dry-run',RELEASE_TAG:beta,SOURCE_SHA:sha}
  assert.equal(intent(dry,api()).mode,'dry-run')
  const calls = []
  assert.throws(() => reserveTag(dry,api(),(...args)=>calls.push(args)))
  await assert.rejects(promote(dry,api(),(...args)=>calls.push(args)))
  assert.deepEqual(calls,[])
})

test('a stable request opens one PR, merges the exact head, then checks the resulting main tree', async () => {
  const calls = []
  const send = (path,data,method) => { calls.push([path,data,method]); return path==='pulls' ? pull : {merged:true,sha:main} }
  assert.equal(await promote(manual,api(),send),main)
  assert.deepEqual(calls.map(c=>c[0]),['pulls','pulls/11/merge'])
  assert.deepEqual(calls[1].slice(1),[{sha,merge_method:'merge'},'PUT'])
  const stable = {...manual,RELEASE_TAG:'v'+base,SOURCE_SHA:main}
  assert.equal(verifyTarget(stable,api({[head]:ref(main)})),'v'+base)
  assert.throws(() => verifyTarget(stable,api()))
  assert.throws(() => verifyTarget(stable,api({[head]:ref(main),['git/commits/'+main]:{parents:[{}, {sha}],tree:{sha:old}}})))
  await assert.rejects(promote(manual,api({'pulls/11':{...pull,mergeable:false}}),send),/conflicted/)
  assert.equal(calls.length,3)
})

test('release snapshots change only the staged manifest and never move a branch or existing tag', () => {
  const env = {...push,RELEASE_TAG:beta,SOURCE_SHA:sha}
  const writes = []
  const send = (path,data) => {
    writes.push([path,data])
    return {sha:betaCommit}
  }
  assert.equal(reserveTag(env,api({[refs]:[]}),send),betaCommit)
  assert.deepEqual(writes,[
    ['git/trees',{base_tree:sha,tree:[{path:'package.json',mode:'100644',type:'blob',
      content:JSON.stringify(manifest(meta,beta),null,2)+'\n'}]}],
    ['git/commits',{message:'Release '+beta,tree:betaCommit,parents:[sha]}],
    ['git/refs',{ref:'refs/tags/'+beta,sha:betaCommit}],
  ])
  assert.equal(reserveTag(env,api(),()=>assert.fail('must not replace a tag')),betaCommit)
  assert.throws(()=>reserveTag(env,api({['git/ref/tags/'+beta]:ref(old)})))
})

test('stable can resume on its own versioned tag, including a release with an unchanged manifest', () => {
  const tag = 'v'+base
  const env = {...manual,RELEASE_TAG:tag,SOURCE_SHA:main}
  const fixtures = {
    [head]:ref(main),['git/ref/tags/'+tag]:ref(stableCommit),
    [refs]:[betaRef,{ref:'refs/tags/'+tag,...ref(stableCommit)}],
  }
  assert.equal(reserveTag(env,api(fixtures),()=>assert.fail('existing stable release')),stableCommit)
  const calls = []
  assert.equal(reserveTag(env,api({...fixtures,[refs]:[betaRef]}),(path,data)=>{
    calls.push([path,data])
    return {sha:stableCommit}
  }),stableCommit)
  assert.deepEqual(calls[1][1].parents,[main])
  assert.equal(JSON.parse(calls[0][1].tree[0].content).publishConfig.tag,'latest')
  assert.throws(()=>candidate(sha,beta,api({...fixtures,[head]:ref(old)})))
  assert.throws(()=>candidate(sha,beta,api({...fixtures,['git/trees/'+stableCommit]:tree(beta)})))
})

test('tags with an unverified parent, altered manifest, changed code or incomplete tree cannot be promoted', () => {
  const commit = 'git/commits/'+betaCommit
  const root = 'git/trees/'+betaCommit
  const tag = 'git/ref/tags/'+beta
  const altered = tree(beta)
  altered.tree[0].mode='100755'
  const extra = tree(beta)
  extra.tree.push({path:'file',type:'blob',mode:'100644',sha})
  for (const change of [
    {[tag]:{object:{type:'tag',sha:betaCommit}}},
    {[commit]:{parents:[{sha:old}]}}, {[commit]:{parents:[{sha},{sha:old}]}},
    {[root]:tree('v'+base)}, {[root]:tree(beta,main)}, {[root]:altered}, {[root]:extra},
    {[root]:{...tree(beta),truncated:true}}, {[root]:{truncated:false,tree:[]}},
  ]) {
    assert.throws(()=>verifyTag(sha,beta,api(change)))
    assert.throws(()=>candidate(sha,beta,api(change)))
  }
  const writes=[]
  assert.throws(()=>reserveTag({...push,RELEASE_TAG:beta,SOURCE_SHA:sha},
    api({[refs]:[],[root]:extra}),path=>{writes.push(path);return {sha:betaCommit}}),/unexpected release tree/)
  assert.deepEqual(writes,['git/trees','git/commits'])
})

test('release notes identify the tested artifact and source run', () => {
  const hash=data=>createHash('sha256').update(data).digest('hex')
  const body=notes({RELEASE_TAG:beta,FILE:asset,BUILD_SHA256:hash(asset),GITHUB_RUN_ID:'42',SOURCE_SHA:sha},
    meta,'## '+base+'\n- Changes\n## 0.0.1\n- Previous',[])
  assert.ok(body.includes(asset) && body.includes('Changes') && !body.includes('Previous'))
  assert.ok(body.includes('<!-- dsh-nextcue:run=42 -->'))
})
