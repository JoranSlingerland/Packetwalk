// Tag a release from origin/main and push the tag; CI then publishes the image
// and the GitHub release. Only a tag is pushed: main is protected and takes
// changes through pull requests only.
//
// Shows the new version and the commits it releases, then asks before tagging.
//
//   node scripts/release.mjs patch|minor|major [--yes]
import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const fail = (msg) => {
  console.error(`release: ${msg}`)
  process.exit(1)
}

const args = process.argv.slice(2)
const yes = args.includes('--yes') || args.includes('-y')
const bump = args.find((a) => !a.startsWith('-')) ?? 'patch'
if (!['patch', 'minor', 'major'].includes(bump)) fail(`unknown bump "${bump}"; use patch, minor or major`)

git('fetch', '--tags', 'origin', 'main')
const target = git('rev-parse', 'origin/main')

const latest = git('tag', '--list', 'v*', '--sort=-v:refname')
  .split('\n')
  .find((t) => /^v\d+\.\d+\.\d+$/.test(t))
if (latest && git('rev-parse', `${latest}^{commit}`) === target) fail(`origin/main is already released as ${latest}`)

let [major, minor, patch] = (latest ?? 'v0.0.0').slice(1).split('.').map(Number)
if (bump === 'major') [major, minor, patch] = [major + 1, 0, 0]
else if (bump === 'minor') [minor, patch] = [minor + 1, 0]
else patch += 1
const next = `v${major}.${minor}.${patch}`

// Squash merges keep main linear, so each commit here is one merged pull request.
const range = latest ? `${latest}..${target}` : target
const commits = git('log', '--first-parent', '--format=%h  %s', range).split('\n').filter(Boolean)

// CI on the commit being tagged, when the GitHub CLI is there to ask.
function ciState() {
  try {
    const out = execFileSync('gh', ['run', 'list', '--commit', target, '--workflow', 'ci.yml', '--limit', '1', '--json', 'status,conclusion'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const run = JSON.parse(out)[0]
    if (!run) return 'no CI run found for this commit'
    return run.status === 'completed' ? run.conclusion : `still ${run.status.replace('_', ' ')}`
  } catch {
    return 'unknown (GitHub CLI not available)'
  }
}
const ci = ciState()

const bold = (s) => (process.stdout.isTTY ? `\x1b[1m${s}\x1b[0m` : s)
console.log('')
console.log(`  ${latest ?? '(no release yet)'}  →  ${bold(next)}   (${bump})`)
console.log(`  Tags origin/main at ${target.slice(0, 7)}; CI on that commit: ${ci}`)
console.log('')
console.log(`  ${commits.length} commit${commits.length === 1 ? '' : 's'} since ${latest ?? 'the start'}:`)
for (const c of commits) console.log(`    ${c}`)
console.log('')
if (ci !== 'success') console.log(`  Warning: CI on this commit is not a success (${ci}).\n`)

if (!yes) {
  if (!process.stdin.isTTY) fail('no terminal to ask for confirmation; run it in a terminal, or pass --yes')
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = (await rl.question(`  Release ${next}? Type "yes" to tag and push: `)).trim().toLowerCase()
  rl.close()
  if (answer !== 'yes' && answer !== 'y') {
    console.log('  Nothing released.')
    process.exit(0)
  }
}

git('tag', '-a', next, target, '-m', `Release ${next}`)
git('push', 'origin', next)
console.log(`\n  Tagged ${next} on origin/main (${target.slice(0, 7)}); CI publishes the images and the GitHub release.`)
