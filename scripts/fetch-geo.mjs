// Downloads the free DB-IP Lite city and ASN databases (CC BY 4.0,
// https://db-ip.com) for the lookup server. Usage: node scripts/fetch-geo.mjs <dir> [YYYY-MM]
// DB-IP publishes a new edition each month; early in a month the new one may
// not be out yet, so this falls back to the month before.
import { mkdirSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const dir = process.argv[2]
if (!dir) throw new Error('Usage: node scripts/fetch-geo.mjs <dir> [YYYY-MM]')
mkdirSync(dir, { recursive: true })

const month = (d) => d.toISOString().slice(0, 7)
const now = new Date()
const editions = process.argv[3] ? [process.argv[3]] : [month(now), month(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)))]

async function download(kind, edition) {
  const url = `https://download.db-ip.com/free/dbip-${kind}-lite-${edition}.mmdb.gz`
  const res = await fetch(url)
  if (!res.ok) return false
  const target = join(dir, `dbip-${kind}-lite.mmdb`)
  writeFileSync(`${target}.tmp`, gunzipSync(Buffer.from(await res.arrayBuffer())))
  renameSync(`${target}.tmp`, target)
  console.log(`${url} -> ${target}`)
  return true
}

for (const edition of editions) {
  if ((await download('city', edition)) && (await download('asn', edition))) {
    writeFileSync(join(dir, 'EDITION'), `${edition}\n`)
    process.exit(0)
  }
}
throw new Error(`No DB-IP Lite edition found for ${editions.join(' or ')}`)
