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

## Deploy

`Dockerfile` runs the tests, builds, and serves `dist/` with nginx. A failing
test fails the image build, so Coolify keeps the running version.
