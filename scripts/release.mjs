// Tag a release from origin/main and push the tag; CI then publishes the image
// and the GitHub release. Only a tag is pushed: main is protected and takes
// changes through pull requests only.
//
//   node scripts/release.mjs patch|minor|major
import { execFileSync } from 'node:child_process'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const fail = (msg) => {
  console.error(`release: ${msg}`)
  process.exit(1)
}

const bump = process.argv[2] ?? 'patch'
if (!['patch', 'minor', 'major'].includes(bump)) fail(`unknown bump "${bump}"; use patch, minor or major`)

git('fetch', '--tags', 'origin', 'main')
const target = git('rev-parse', 'origin/main')

const latest =
  git('tag', '--list', 'v*', '--sort=-v:refname')
    .split('\n')
    .find((t) => /^v\d+\.\d+\.\d+$/.test(t)) ?? 'v0.0.0'
if (latest !== 'v0.0.0' && git('rev-parse', `${latest}^{commit}`) === target) fail(`origin/main is already released as ${latest}`)

let [major, minor, patch] = latest.slice(1).split('.').map(Number)
if (bump === 'major') [major, minor, patch] = [major + 1, 0, 0]
else if (bump === 'minor') [minor, patch] = [minor + 1, 0]
else patch += 1
const next = `v${major}.${minor}.${patch}`

git('tag', '-a', next, target, '-m', `Release ${next}`)
git('push', 'origin', next)
console.log(`Tagged ${next} on origin/main (${target.slice(0, 7)}); CI publishes the image and the release.`)
