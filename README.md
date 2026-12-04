# Packetwalk

Local-only networking toolkit for Azure work. Everything runs in the browser on
data you paste or drop in; the app never talks to a tenant and a strict
Content-Security-Policy (`connect-src 'self'`) keeps it that way.

## Develop

    npm install
    npm run dev        # http://localhost:5173
    npm test           # unit tests + test corpus
    npm run build
    npm run preview    # production build, served with the production CSP

## Layout

    src/core/          pure TypeScript networking logic, no React; tests sit next to it
      ip/              IPv4 + IPv6 parsing, CIDR maths, subnet facts (BigInt)
      model/           shared types (routes, next hop types)
      parsers/         one file per import format
      analyze/         route selection and other analyzers
    src/tools/         one folder per tool page; registry.tsx lists them all
    src/components/ui/ shadcn/ui components
    queries/           the KQL library shown in the app
    tests/corpus/      sample exports + expected results (see its README)
    nginx/             server config and security headers for the container

Adding a tool: create `src/tools/<name>/`, put its logic in `src/core/` with
tests, and give its registry entry a `component`.

## CI and releases

`.github/workflows/ci.yml` typechecks, tests and builds every push and PR, then
builds the Docker image. The `Dockerfile` runs the tests again, so a failing
test can never produce an image.

| Trigger | Image tags on `ghcr.io/joranslingerland/packetwalk` |
| --- | --- |
| pull request | built only, not pushed |
| push to `main` | `edge`, `sha-<short>` |
| tag `v1.2.3` | `1.2.3`, `1.2`, `latest`, `sha-<short>`, plus a GitHub release |

To release, run the VS Code task **release** (or
`node scripts/release.mjs patch|minor|major`). It tags origin/main with the
next version and pushes only the tag; the version in package.json is not used.

`main` is protected: changes land through pull requests only, squash merged,
after both CI checks pass. No force pushes, no bypass.

VS Code tasks (Terminal > Run Task): dev, test, test: watch, typecheck, build,
preview, docker: build, docker: run (http://localhost:8080), release.
