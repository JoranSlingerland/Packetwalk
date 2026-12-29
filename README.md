# Packetwalk

Networking toolkit for Azure work. Everything runs in the browser on data you
paste or drop in; the app never talks to a tenant, and a strict
Content-Security-Policy (`connect-src 'self'`) means the page can only talk to
its own site.

The one exception is **online lookups** (DNS trace, IP location, owner, reverse
DNS and reputation), which need the internet. They are opt-in twice over: the
deployment must run the optional lookup server, and each user must turn
lookups on in the app (off by default, stored in their browser). Before a
lookup the page lists what is sent to whom; after it, every call the server
made.

## Develop

    npm install
    npm run dev        # http://localhost:5173
    npm test           # unit tests + test corpus
    npm run build
    npm run preview    # production build, served with the production CSP
    npm run lint       # Oxlint, type-aware (lint:fix applies the safe fixes)
    npm run format     # Prettier; format:check is what CI runs

Formatting is Prettier with `.prettierrc.json` (no semicolons, single quotes,
160 columns, Tailwind classes sorted). Linting is [Oxlint](https://oxc.rs) with
`.oxlintrc.json`: correctness rules as errors, suspicious ones as warnings,
plus the React, hooks, TypeScript, Vitest, import and accessibility plugins and
type-aware rules such as floating promises. ESLint's TypeScript support doesn't
run on TypeScript 7 yet; Oxlint's type checks use the same Go compiler.
CI fails on any lint warning or unformatted file. The recommended VS Code
extensions format on save with the repo's Prettier and show lint results inline.

Online lookups locally:

    npm run fetch:geo  # DB-IP Lite databases into server-data/ (~135 MB)
    npm run dev:api    # lookup server on :8787; dev and preview forward /api to it

## Layout

    src/core/          pure TypeScript networking logic, no React
      ip/              IPv4 + IPv6 parsing, CIDR maths, subnet facts (BigInt)
      model/           shared types (routes, next hop types)
      parsers/         one file per import format
      analyze/         route selection and other analyzers
    src/tools/         one folder per tool page; registry.tsx lists them all
    src/components/ui/ shadcn/ui components
    queries/           the KQL library shown in the app
    tests/             all tests, mirroring the code's layout:
                       src/core/ip/cidr.ts -> tests/src/core/ip/*.test.ts,
                       server/dns/resolver.ts -> tests/server/dns/*.test.ts
    tests/corpus/      sample exports + expected results (see its README)
    src/core/online/   the lookup API contract, shared with the server
    server/            optional lookup server (Node + Hono, Zod for input), bundled to one file
      dns/             iterative resolver: root -> TLD -> authoritative, every step recorded
      ip/              geo (local DB-IP database), BGP and RPKI (RIPEstat), RDAP, DNSBL, AbuseIPDB
    nginx/             server config template and security headers for the container

Adding a tool: create `src/tools/<name>/`, put its logic in `src/core/` with
tests at the same path under `tests/`, and give its registry entry a `component`.

## Online lookups

| Lookup              | Sends                                           | To                                                                                                       |
| ------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| DNS trace           | the name                                        | root, TLD and authoritative name servers, directly over DNS                                              |
| Location and ASN    | nothing                                         | DB-IP Lite database inside the lookup server image (CC BY 4.0)                                           |
| Cloud ranges        | nothing about the IP                            | downloads Azure service tags, AWS and Google range lists; checks the IP on the server (lists cached 6 h) |
| Routing (BGP, RPKI) | the IP, then its origin AS and announced prefix | stat.ripe.net (RIPEstat, RIPE NCC's route collectors and RPKI validator)                                 |
| Reverse DNS         | the IP as a PTR name                            | in-addr.arpa / ip6.arpa name servers                                                                     |
| Registration (RDAP) | the IP                                          | rdap.org, then the regional registry                                                                     |
| Blocklists          | the IP as a DNS name                            | Spamhaus ZEN and SpamCop name servers                                                                    |
| AbuseIPDB           | the IP and the server's key                     | api.abuseipdb.com (only with `ABUSEIPDB_API_KEY`)                                                        |

The lookup server only accepts public addresses, only queries public name
servers (so a hostile referral can't point it into a private network), caps
each lookup's queries and time, rate-limits per client, sends a generic
`Packetwalk/1.0` user agent and never logs what is looked up.

It also only answers the Packetwalk page it is served with: every call needs
the `X-Packetwalk` header the page sends, and when the browser marks the request
with `Sec-Fetch-Site`, that must say `same-origin`. Other sites' pages can't
send that header, and a plain `curl` or a typed address gets 403. A script can
still add the header, so this keeps out casual direct use, not a determined
caller; the limits above apply either way. `/api/health` stays open for the
container health check. To call the API yourself, add `-H 'X-Packetwalk: 1'`.

Deploy it next to the web image, see `docker-compose.yml`. It publishes no host
port: on Coolify, give the `web` service a domain and the proxy reaches port 80.
Locally, `docker compose up` also reads `docker-compose.override.yml`, which
serves it on http://localhost:8080.

| Variable                 | On  | Meaning                                                                                                                                                |
| ------------------------ | --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PACKETWALK_API_URL`     | web | Lookup server URL, e.g. `http://packetwalk-api:8787`. Empty: `/api` answers 503.                                                                       |
| `ABUSEIPDB_API_KEY`      | api | Turns on AbuseIPDB scores                                                                                                                              |
| `DISABLED_PROVIDERS`     | api | Comma list of lookups to switch off: `dns,geo,cloud,bgp,ptr,rdap,dnsbl,abuseipdb,tls,ports`                                                            |
| `RATE_LIMIT_PER_MINUTE`  | api | Lookups per client per minute (default 30)                                                                                                             |
| `PORT_CHECKS_PER_MINUTE` | api | Port checks per client per minute, on top of the above (default 5). Also fixed: 3 per target address and 60 server-wide per minute, 10 ports per check |

Don't publish the lookup server's port: it trusts nginx's `X-Real-IP`.

## CI and releases

`.github/workflows/ci.yml` typechecks, lints, checks formatting, tests and builds every push and PR, then
builds both Docker images, starts them together and smoke-tests them before
anything is pushed. The `Dockerfile` runs the tests again, so a failing test
can never produce an image. The lookup server image (`--target api`) is
`ghcr.io/joranslingerland/packetwalk-api`, tagged the same way; its geo
database is refreshed monthly.

`.github/workflows/geo-release.yml` makes that refresh a release. On the 3rd
of each month (and the 10th, in case DB-IP is late) it checks whether the new
DB-IP Lite edition is out and whether the latest release's lookup server
image already has it. If not, it tags the latest release's commit as the next
patch version and starts CI on that tag, which builds the images with the new
data and publishes the GitHub release. Only the data changes: nothing
unreleased on `main` ships with it. Like any release, it is then deployed to
Coolify. It can also be run by hand from the Actions tab.

| Trigger        | Image tags on `ghcr.io/joranslingerland/packetwalk` (and `-api`) |
| -------------- | ---------------------------------------------------------------- |
| pull request   | built only, not pushed                                           |
| push to `main` | `edge`, `sha-<short>`                                            |
| tag `v1.2.3`   | `1.2.3`, `1.2`, `latest`, `sha-<short>`, plus a GitHub release   |

Old builds are cleaned up weekly by the **Image cleanup** workflow (Mondays
04:00 UTC). Per image it keeps `latest`, `edge`, every release tag, and the
newest 10 other builds (`sha-<short>`), and deletes the rest and any untagged
images. Run it by hand from the Actions tab for a dry run, which lists what it
would delete; untick "Dry run" to delete. It needs the repository to have Admin
access to both packages (package settings → Manage Actions access), which
packages pushed by this repository's workflow normally have.

To release, run the VS Code task **release** (or
`node scripts/release.mjs patch|minor|major`). It shows the next version, the
commits since the last release, and asks for confirmation. It refuses when CI
on origin/main failed or can't be checked, and waits for a run still in progress. Only then does it tag origin/main and push the tag; the
version in package.json is not used. `--yes` skips the question.

`main` is protected: changes land through pull requests only, squash merged,
after both CI checks pass. No force pushes, no bypass.

### Deploying

Once a release is published, CI calls `.github/workflows/deploy.yml`: the runner
joins the tailnet as a short-lived node, asks Coolify to redeploy, and waits for
the result, so a failed deployment fails the run. Run **Deploy** by hand from the
Actions tab to redeploy without a release.

One-time setup:

1. **Tailscale policy:** add `tag:ci` to `tagOwners`, and a grant that lets it
   reach Coolify's port and nothing else.
2. **Tailscale trust credential** (OpenID Connect, issuer GitHub) with the
   _Auth Keys: write_ scope, tag `tag:ci`, and subject
   `repo:JoranSlingerland@32357871/Packetwalk@1483892455:environment:production`.
   The numbers are the owner and repository IDs, which GitHub puts in the subject
   for repositories created after July 15, 2026.
3. **Coolify:** enable the API and create a token with the `read` and `deploy`
   permissions. If the API has an IP allowlist, runners must be let through: each
   gets a new Tailscale address.
4. **GitHub environment** `production`, limited to the branch `main` and tags
   `v*`, with these secrets:

| Secret               | Value                                                                |
| -------------------- | -------------------------------------------------------------------- |
| `TS_OAUTH_CLIENT_ID` | Client ID of the trust credential                                    |
| `TS_AUDIENCE`        | Audience of the trust credential                                     |
| `COOLIFY_URL`        | Coolify's address on the tailnet, e.g. `http://100.x.y.z:8000`       |
| `COOLIFY_TOKEN`      | The Coolify API token                                                |
| `COOLIFY_UUID`       | UUID of the Packetwalk resource: the last part of its URL in Coolify |

VS Code tasks (Terminal > Run Task): dev, test, test: watch, typecheck, lint, format, build,
preview, api: dev, fetch: geo, docker: build, docker: run (http://localhost:8080), release.
