# Packetwalk build plan

2026-12-03 · Joran · status updated 2026-12-13

> Copied from the [Claude Docs version](https://claude.ai/artifact/9vhKwcJwWJcYGUrC7T8SUK) on 2026-12-04.

## Summary

Packetwalk is a personal, local-only networking toolkit for day-to-day Azure work: solid subnetting basics, Azure network planning, and offline analysis of data I export myself. It grows out of the route lookup page running at routes.joranslingerland.com and ships as one small Docker container on Coolify.

It never connects to a tenant. Every analysis runs in the browser, on data I paste or drop in.

## Principles

- **Local first.** No credentials, and nothing of mine leaves the browser. The app is static files served by nginx.
- **Online lookups are opt-in and visible.** _(Changed 2026-12-04.)_ DNS tracing and IP location, owner and reputation need the internet, so a small optional lookup server sits next to nginx. The app works without it; lookups are off until I turn them on; each lookup says beforehand what is sent to whom and lists every call afterwards. The browser still only talks to its own site.
- **No tenant access, ever.** Data comes in through exports I run myself: Azure Resource Graph (KQL) results, portal CSV downloads, `az` JSON, pasted command output.
- **Public data is fine.** The app may pull publicly available reference data, such as Microsoft's service-tag JSON or Azure IP range lists. Only anonymous GETs to an allowlist of public sources; my own data is never sent. Fetched at build time or through a small nginx pass-through, since most Microsoft downloads block direct browser fetches (CORS).
- **Enforced, not promised.** A Content-Security-Policy with `connect-src 'self'` stops the browser from contacting anything except this site; outside calls only ever come from the lookup server.
- **Data stays in my browser.** Imported data lives in IndexedDB, with one "Forget everything" button.
- **Explain every verdict.** Each result says which rule or route decided it and why the others lost.
- **Microsoft first.** Azure and the basics come before Palo Alto or anything else.
- **Stay small.** A quick tool to make work easier, not a product.

## Scope A: the basics

Everyday tools that need no import. They all share one IP engine (IPv4 and IPv6).

| Tool                       | What it does                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Subnet calculator          | Network, broadcast, usable range, mask, wildcard, host count; Azure-usable count (minus 5 reserved) beside it. One input reads a prefix, an address, a mask, prefix length or wildcard, or a range: mask and address forms (binary, hex, IPv6 expanded and compressed, reverse DNS) and a range as prefixes, which Converters and Range to CIDRs used to do                                            |
| Network planner            | Built: plan networks and subnets as text or with controls (host counts, equal split, supernet, hub and spokes, Azure rules); replaces Subnetting and VLSM, the VNet planner and the hub-and-spoke designer (see below)                                                                                                                                                                                 |
| IP lists                   | Built: one page for lists of addresses, prefixes and ranges in any form: clean (validate, dedupe, sort, choose separators), summarize into the fewest prefixes, contains and overlaps (with labels), subtract to find free space, compare two lists (by address and by entry; either side filled from a service tag). Replaced IP list cleaner, Summarize and set operations, and Contains and overlap |
| IP lookup                  | RFC 1918, CGNAT, link-local, documentation ranges, Azure special IPs (168.63.129.16, 169.254.169.254)                                                                                                                                                                                                                                                                                                  |
| Route lookup               | Existing tool: longest-prefix match across route tables, including Azure effective routes                                                                                                                                                                                                                                                                                                              |
| Quick reference            | Common ports and protocols; MTU and MSS calculator for tunnel overhead; IPv4 subnet sizes (with Azure's usable count) and IPv6 prefix lengths; special-purpose ranges; ICMP and ICMPv6 types                                                                                                                                                                                                           |
| DNS trace (online, opt-in) | Resolve from the root down like dig +trace: every referral and CNAME step                                                                                                                                                                                                                                                                                                                              |

IP lookup also gets opt-in online lookups for public addresses: location and ASN (local DB-IP database), cloud provider ranges (which Azure service tag, AWS service and region, or Google Cloud region holds the address), the announced BGP prefix with its origin AS, RPKI validity, visibility and routing history (RIPEstat), reverse DNS, RDAP registration, DNSBL listings and AbuseIPDB. For cloud ranges the lookup server downloads the providers' public lists, caches them for a few hours and checks the address itself; the address never goes to the providers.

## Extra tools track

Everyday network tools beside the Azure releases, each its own PR. All three are built. Packetwalk is not public for now, but the server-side ones are still built as if it were: opt-in, public targets only, every outside call shown, strict rate limits.

| Tool              | Where it runs                                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What is my IP     | Lookup server (`GET /api/whoami`)              | A "My IP" button on IP lookup (and "my ip" in the command palette) fills in the address the server sees, then runs the lookups on it. One address only: the browser connects over IPv4 or IPv6, not both                                                                                                                                                                                                                                                                                                                                                         |
| Certificate tools | Browser, plus the lookup server for live sites | Decode a PEM or DER certificate, chain or CSR; fingerprints; check a private key matches (the key never leaves the page). Read the certificate chain a public site serves on any port, with expiry, name match, TLS version and cipher; test which TLS versions (1.0 to 1.3) and ALPN protocols (h2, http/1.1) it accepts, one handshake each, and whether QUIC answers on the same UDP port for HTTP/3 (a version-negotiation packet, no QUIC stack needed). Convert between PEM, DER, PKCS#7, PFX (with or without a password) and key formats, in the browser |
| Port check        | Lookup server                                  | TCP connect from the server to a public address: open, closed or filtered. Few ports per check and a strict rate limit, so it can't work as a scanner. TCP only: UDP gives no reliable answer                                                                                                                                                                                                                                                                                                                                                                    |

### Round 2 (2026-12-07)

Picked from what a general networking toolbox offers, kept where it adds something for Azure work. Each its own PR.

| Tool                  | Where it runs | What it does                                                                                                                                                                                                                        |
| --------------------- | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| List compare          | Browser       | Built. Compare two prefix lists: addresses only in A, only in B, in both; entries gone, narrowed, new or only written differently. Either side filled from a service tag. On Service tags: compare with another edition, tag by tag |
| BGP origin and RPKI   | Lookup server | In IP lookup: the announced prefix holding the address, its origin AS(es) and their RPKI validity, from live routing data rather than the DB-IP database                                                                            |
| TLS versions and ALPN | Lookup server | On Certificates: one handshake per TLS version (1.0 to 1.3) and per ALPN protocol (h2, http/1.1), showing which the site accepts and the cipher it picks                                                                            |
| More reference        | Browser       | Quick reference grows: subnet size table with Azure's usable count, special-use ranges, IPv6 address types, ICMP types, Azure's fixed addresses and subnet requirements                                                             |

### Round 3 (2026-12-11)

| Tool               | Where it runs | What it does                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------ | ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| How protocols work | Browser       | Built. The OSI model (seven layers against TCP/IP's four, what each decides on, which Azure services work there) and a request wrapped on its way down the stack. Click-through explainers for IPv4, IPv6 and every protocol in the Quick reference's IP protocol table: a sequence diagram of who sends what, the header with the step's fields marked, and what differs in an Azure virtual network |

Every "RFC n" the app shows (protocol explainers and header fields, ICMP types, special-purpose ranges, IPv6 prefix lengths) links to the RFC Editor's page for it. _(Added 2026-12-13.)_

Dropped for now, because they can't do what a user would expect:

- **DNS propagation check:** one server can't see the answers resolvers give in other countries; anycast resolvers answer from the node nearest the server.
- **Trace route:** it would show the path from the Packetwalk server, not from the user.
- **Both IPv4 and IPv6 in What is my IP:** needs two extra host names with only an A or only an AAAA record. Maybe later.

## Scope B: Azure planning

Done: released and running on Coolify (v1.3.0). Design help that needs no import. Azure's subnet rules (reserved IPs, minimum and maximum sizes, special-subnet sizes) are checked against current Microsoft docs when building and kept in one rules file with a "last checked" date.

| Tool                 | What it does                                                                                                                                                                                                                                                                                        |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workload sizing      | Built, now a panel in the Network planner ("Size for a workload", `?sizing=`): AKS (Overlay, Azure CNI, dynamic pod IPs, kubenet), App Service, Container Apps, SQL MI and PostgreSQL subnet sizes from Microsoft’s rules; "Add to plan" puts the subnets into a network in the plan, or a new VNet |
| Private endpoint DNS | Built: 92 services from Microsoft’s private endpoint DNS table; pick services to get the zones, on-prem forwarders and CLI                                                                                                                                                                          |
| Service tags         | Built (v3, under Azure estate): the Azure list through the lookup server (`GET /api/service-tags`, the copy the cloud lookups keep) or `ServiceTags_Public_*.json` loaded by hand, kept in the browser; which tags hold an address or overlap a prefix, which prefixes a tag holds                  |

### Network planner (built; polish to come)

Subnetting and VLSM, the VNet planner and the hub-and-spoke designer do the same job at different depths: supernet, then networks, then subnets. They merge into one **Network planner** under Basics, with feature parity, and the three old tools go (their old links are not redirected).

- **Plan text plus GUI.** A code editor on the left holds the plan as text; the address maps and editable rows sit on the right. Both edit the same text, so typing and clicking mix freely. The text is the share link (`?plan=`), readable and editable by hand.
- **Plan text.** `supernet 10.20.0.0/16`, `avoid 10.0.0.0/16 …`, network lines (`hub|spoke|vnet name 10.0.0.0/16` or `/22` from the supernet, or a bare prefix), then subnet lines: `name 120` (hosts), `name /26` (size) or `name 10.0.1.0/26` (pinned), with an optional purpose (`dns-inbound`). `split into 4` or `split into /26` covers the equal split. `#` comments.
- **Pin as you go.** Written addresses stay put; lines with only a size or host count are placed in line order, so adding a line never moves the ones above it. Subnets added from the GUI are written with their address. Pin all writes every address; Repack packs largest first.
- **Generic | Azure.** Generic: classic network and broadcast, IPv4 and IPv6, list export. Azure: five reserved, special-subnet rules (the VNet planner's checks, unchanged), Bicep and CLI with hub-spoke peerings.
- **Show features when the plan needs them**, not behind toggles: the supernet map and peerings appear with a supernet or more than one network; purposes and rule notes with Azure on.
- **The supernet locator.** Above each network's own full-width bar, a slim strip of the whole supernet shows where it sits (other networks in grey) and the share it takes; the cursor's line in the editor lights up its block and row, and the other way round.

PRs, with 1 to 3 done: (1) core in `src/core/plan`: parser, layout, edits, exports, parity tests against the three old tools; (2) the page for one network, with the code editor; (3) hub and spokes on the same page, old tools removed, Workload sizing and quick-open pointed at the planner; (4) polish.

## Scope C: Azure analysis from imports

The app ships a library of Azure Resource Graph queries with Copy buttons. I run them in Resource Graph Explorer (or `az graph query -o json`), download the result and drop it in. The importer recognizes each dataset by its columns.

| Query                                             | Feeds                                       |
| ------------------------------------------------- | ------------------------------------------- |
| VNets, subnets, address spaces                    | Overlap check, Network planner, topology    |
| Peerings with their flags                         | Topology, peering checks                    |
| NSGs with rules and attachments                   | NSG flow check                              |
| Route tables with routes and BGP propagation      | UDR linter, route lookup                    |
| NICs with private IPs, subnet and NSG             | "Which resource is this IP?", estate checks |
| Private endpoints and private DNS zones           | Private endpoint DNS                        |
| VPN gateways, local network gateways, connections | On-prem ranges for overlaps, peering checks |
| Azure Firewall policies and rule collections      | Firewall rule matching                      |

Effective routes are not in Resource Graph. They keep coming from the portal CSV download, which route lookup already reads.

**Built so far:** the query library. Fifteen queries in `queries/` (the table above, with the VPN and ExpressRoute side, private DNS records and firewall rule collections split out, plus Virtual WAN hubs, hub gateways with their connections, VPN sites, and load balancer frontends for NVAs behind an internal load balancer), each with a comment header giving its title, what it feeds and what one row is, on the "Resource Graph queries" page with Copy and CLI buttons. Two live outside the `resources` table: firewall rule collection groups in `networkresources` and private DNS records in `dnsresources`. The importer recognizes a result by the columns of the query's last `project`. Hub VNet connections, hub route tables and routing intent are child resources Resource Graph doesn't index, so their routing settings can't be imported; a spoke connected to a hub still shows as a peering to the hub's managed VNet.

**Importer** _(built)_: the Imported data page takes dropped, chosen or pasted results, as `az graph query` JSON, a bare JSON array or the portal's CSV (nested values as JSON text in a cell). Each column's kind (text, bool, number, nested JSON) is read from the query's own KQL, so CSV values are turned back without a second list of columns. Files are kept in IndexedDB, grouped by query, with remove per file and a two-step Forget everything; a "Load the sample estate" button imports the synthetic estate's exports.

Example, route tables:

```kusto
resources
| where type =~ 'microsoft.network/routetables'
| mv-expand route = properties.routes
| project routeTable = name, resourceGroup, subscriptionId,
    disableBgp = tobool(properties.disableBgpRoutePropagation),
    routeName = tostring(route.name),
    prefix = tostring(route.properties.addressPrefix),
    nextHopType = tostring(route.properties.nextHopType),
    nextHopIp = tostring(route.properties.nextHopIpAddress)
```

Analyzers built on these imports. _(Changed 2026-12-07.)_ No packet walk: in a hub and spoke the traffic decision is made in the firewall, almost always an NVA, whose config is not in Azure, so a hop-by-hop verdict from Azure config alone would stop at the NVA. Packetwalk stays with what the Azure config can tell, as a linter.

- **Estate checks.** One page of findings, each naming the resources and the reason, grouped by area. Each check says which imports it needs and is skipped, not passed, without them.
  - _Addressing:_ overlaps between VNets, local network gateways, vWAN hubs and VPN sites; subnets nearly full (NICs against usable addresses); VNet DNS servers that nothing holds.
  - _Peering:_ not connected or one-sided; not in sync after an address space change; using remote gateways the other side doesn't offer, or that don't exist; forwarded traffic refused from a VNet that forwards (an NVA or firewall).
  - _Routing:_ a virtual appliance next hop that is no NIC with IP forwarding, firewall or load balancer frontend; routes through the firewall one way only (asymmetry); spoke subnets without the route table their siblings have; no default route; BGP propagation off on a gateway subnet; route tables attached to nothing.
  - _NSGs:_ subnets without an NSG (special subnets excepted); rules that can never match; allow from Internet on any port; NSGs attached to nothing.
  - _Private endpoints and DNS:_ A records pointing at no NIC; endpoints without a record; connections still Pending; zones linked to no VNet.
- **NSG flow check** (built, v4). Source, destination, port and protocol in; matching rule out, with service tags resolved. The NSGs on the way out of the source (NIC, then subnet) and in at the destination (subnet, then NIC), each rule by priority with the reason it didn't match; VirtualNetwork as Azure builds it (own space, peerings, on-prem through a gateway, user-defined route prefixes); other service tags from the Service tags's list; application security groups reported as undetermined.
- **Topology view** (built, v4) of VNets and peerings, with mismatched peering flags highlighted, made for estates from one hub to thousands of spokes over many hubs. Each hub (a vWAN hub, or a VNet with three or more links, or two and a gateway or firewall) gets a block: its on-prem sites above, its spokes in a wrapped grid below on right-angled buses; blocks wrap into bands. Hubs link through a channel above them (hub peerings; the hubs of one Standard Virtual WAN); vWAN connections and VPN sites (through the hub gateway's connections) are their own kinds of line. Healthy spokes merge, per hub and subscription, into one box (hubs with 12 or more spokes; at least 3 per box), so thousands of spokes draw as a few dozen boxes; spokes with a problem or a link of their own stay separate, and a hub can be expanded to show every spoke. A spoke box takes the colour of its worst problem; pan, zoom, search, "problems only", and labels drop out when zoomed far out. A generated estate of thousands of VNets is part of the tests, with time budgets for the topology and the estate checks.

## Stack

React and TypeScript on Vite, with shadcn/ui for components. Not overkill: with 15+ tools sharing one IP engine, a single HTML file would not stay maintainable.

| Layer    | Choice                                        | Why                                                      |
| -------- | --------------------------------------------- | -------------------------------------------------------- |
| Build    | Vite + React + TypeScript                     | Fast, simple, static output                              |
| UI       | shadcn/ui (Tailwind + Radix)                  | Component source lives in the repo; clean and accessible |
| Routing  | React Router                                  | One URL per tool, bookmarkable                           |
| State    | Zustand, plus URL params for shareable inputs | Tiny, no boilerplate                                     |
| Storage  | IndexedDB, a small wrapper (from v3)          | Imported data stays in the browser                       |
| CSV      | Papa Parse                                    | Reliable with portal exports                             |
| Diagrams | React Flow (later)                            | Topology                                                 |
| Tests    | Vitest                                        | Shares Vite's config; runs the test corpus               |

Not used: monorepo, Next.js, server-side rendering, database server. The only backend is the optional lookup server: Node with Hono for routing and Zod for checking input and settings, bundled to one file.

## Repo layout

All networking logic lives in `src/core`: pure TypeScript, no React, heavily tested. The UI only calls it.

```text
packetwalk/
  src/
    core/              pure TS, no React
      ip/              parse, CIDR maths, set operations (BigInt, v4 + v6)
      azure/           subnet rules, reserved IPs, service tags, private DNS zones
      parsers/         one plugin per format: linux, cisco, azure-csv, arg-json ...
      analyze/         route selection, NSG evaluation, UDR lint, overlaps
    tools/             one folder per tool page (subnet, planner, sizing, ...)
    components/ui/     shadcn/ui components
    lib/               storage, import detection, URL state
  queries/             the KQL library (.kql files, shown in the app)
  tests/               all tests, mirroring the code's layout (tests/src/core/..., tests/server/...)
  tests/corpus/        sanitized real outputs + expected results
  Dockerfile
  nginx.conf
```

Adding a tool = a folder in `tools/`, plus any logic in `core/`, with its tests at the same path under `tests/`.

## Navigation

The sidebar, Home and the command palette group the tools by job, each group with one Ethernet pair colour:

- **Addresses** (blue): Subnet calculator, IP lists, IP lookup.
- **Troubleshoot** (orange): DNS trace, Port check, Certificates, Route lookup.
- **Azure design** (green): Network planner (with workload sizing and every Azure subnet rule), Private endpoint DNS.
- **Azure estate** (brown), in the order they are used: Resource Graph queries, Imported data, Estate checks, Topology, NSG flow check, Service tags.
- **Reference** (slate): Quick reference, How protocols work.

Tools that can use online lookups carry a globe; going online is a property of a tool, not a group. Renamed tools keep their URLs, and their old names still find them in the command palette. Merged pages' old addresses (`/clean`, `/summarize`, `/overlap`, `/convert`, `/sizing`) are gone, not redirected. The Azure subnet rules moved from Quick reference to the planner, under "All Azure subnets" next to the rules for the plan's own subnets.

## Container and deployment

A multi-stage Dockerfile: Node runs the tests and builds, then plain nginx serves the static files (about 25 MB). A failing test fails the build, so the running version stays live.

```dockerfile
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm test && npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
```

`nginx.conf` does three things:

- SPA fallback: unknown paths serve `index.html`, so tool URLs work on reload.
- Security headers, including `Content-Security-Policy: default-src 'self'; connect-src 'self'` (plus what Tailwind needs). This is what enforces local only.
- Long cache for hashed assets, no cache for `index.html`.

Coolify: a Docker Compose resource runs `docker-compose.yml` from `main`: the web image and the optional `packetwalk-api` lookup server, both public images on GHCR (`ghcr.io/joranslingerland/packetwalk` and `-api`) that GitHub Actions builds and pushes. It pulls `:latest`, the newest release; after a release, CI joins the tailnet and has Coolify redeploy (`deploy.yml`). Each month, once DB-IP publishes its new Lite edition, a scheduled workflow re-releases the latest version as a patch release with the new geo data. The compose file publishes no host port (8080 is taken on the server); Coolify's proxy routes the domain to the web container. Access stays behind the VPS IP whitelist and Tailscale; no app-level auth.

Versions: CI passes the release version (`edge` for main) and the commit into the image build. The sidebar shows the version next to the wordmark, linked to its release notes, and the build writes `/version.json`. The offline service worker installs a new release in the background and waits; the page then offers it in a card (update now, later for 4 hours, or dismiss for that version), naming the version from `/version.json`. It checks for a new release on each visit, every half hour, and when the tab comes back into view. Updating reloads every open Packetwalk tab onto the new build together. A dismissed release loads the next time Packetwalk is opened fresh. With online lookups on, the page also asks the lookup server for the latest release on GitHub (the server asks `api.github.com`, at most every 6 hours; `DISABLED_PROVIDERS=releases` turns it off). When that release is newer than the one deployed, the same card says to redeploy, with later and dismiss.

## Milestones

Four releases: basics first, estate checks last.

| Release           | Contents                                                                                                                               | Done when             |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| v1 Basics         | Subnet calc, VLSM; summarize, overlaps; converters, IP info; route lookup ported                                                       | Auto-deploy works ✓   |
| v2 Azure planning | VNet planner; hub-spoke designer; workload sizing; private endpoint DNS                                                                | A real VNet planned ✓ |
| v3 Imports        | KQL query library; drop-in importer; estate checks (addressing, peering, routing, NSGs, private endpoints and DNS); service tag lookup | Exports load cleanly  |
| v4 Analysis       | NSG evaluator; topology view                                                                                                           | Explains a real case  |

Each release deploys to Coolify on its own and is useful by itself. The milestone names are not version numbers: the tags count up as features land.

- **v1 Basics** shipped as v1.0.0 on 2026-12-04, with online lookups (DNS trace, IP location, owner and reputation) added along the way.
- **v2 Azure planning** is done, together with the extra tools track (v1.3.0, 2026-12-05).
- **v3 Imports** and **v4 Analysis** are built: query library, importer, estate checks, NSG flow check and topology view. The current release is v1.7.0, running on Coolify. Both were built on the synthetic estate, so their "done when" (exports load cleanly, explains a real case) waits on one run against a real subscription, the last open item on the checklist below.

With that run done, the plan is complete. _(2026-12-13.)_

There are no dates, it runs at evening-project pace.

## Testing

The test corpus is what makes the tool trustworthy. Each case is a real (sanitized) input file plus the expected result, run by Vitest on every build.

- **IP engine:** table tests for every calculation, including edges (/0, /31, /32, /127, /128, IPv4-mapped IPv6).
- **Parsers:** one folder per format with real exports; the test asserts the parsed routes or rules.
- **Analyzers:** scenario files, for example "this NIC, this destination, expect route X via VirtualAppliance 10.10.1.4".
- **Azure rules:** a test that fails when the rules file's "last checked" date is older than 6 months, as a nudge to recheck Microsoft docs.

Sanitizing: keep the structure and columns, replace IPs and names with fake ones.

**Synthetic estate** _(2026-12-07)_. Instead of waiting for real exports, `tests/corpus/estate/` holds a made-up estate written as Resource Graph rows in the documented ARM shapes: hub and two spokes, a VPN gateway to two sites, Azure Firewall with a policy, private endpoints and private DNS, and a Virtual WAN hub with VPN and ExpressRoute gateways, a secured-hub firewall, a branch site and a connected spoke, with deliberate findings built in (an overlapping VNet, a site announcing a spoke's range, an out-of-sync peering, an unlinked zone, a pending endpoint, a stale record). Each query is mirrored in `project.ts`; `tests/estate.test.ts` checks the mirrors give exactly each query's columns, that the estate hangs together, and keeps each query's result in `exports/<query>.json`. Synthetic data can't prove the download wrappers or real-world quirks, so one run of the queries against a real subscription stays on the checklist.

## Out of scope, maybe later

- **Never:** live tenant access of any kind, credentials, scheduled snapshots, a backend beyond the optional lookup server.
- **Out of scope:** firewall and NVA logic (Palo Alto policy or NAT matching) and the packet walk that needed it. _(Decided 2026-12-07.)_
- **Later:** Log Analytics query library for flow data I already collect (VNet flow logs, Azure Firewall logs), replayed against rules.
- **Maybe:** a small CLI on the same core; shareable links with state in the URL.
- **Not needed (2026-12-13):** a public, browser-only mirror on GitHub Pages, next to the full version on Coolify. Everything that runs in the browser works there (and offline, with the PWA); the lookup server can't run on Pages, so online lookups are left out. What it needs:
  - A build mode with no lookup server: lookups can't be turned on, the Online lookups tools and command-palette actions are hidden, and the My IP buttons go. Today a Pages build would get 404/405 pages back from `/api`, not the 503 the app understands.
  - The CSP as a `<meta>` tag, since Pages can't set headers. `connect-src 'self'` still holds; `frame-ancestors`, `nosniff`, the referrer policy and the other headers are lost.
  - Base path `/Packetwalk/` (Vite `base`, the router's basename, the PWA scope), or a custom domain to keep `/`.
  - `404.html` as a copy of `index.html`, so tool URLs load on reload (with a 404 status).
  - A deploy job in CI that publishes `dist/` on each release, and Pages switched on in the repo settings.
  - Service tags would be fetched at build time, since there is no nginx pass-through.
  - It makes Packetwalk public, where today it sits behind the IP whitelist and Tailscale. Safe for a browser-only build (no server to abuse), but a deliberate change.
- **Parked:** sign-in for the online lookups, so the lookup server can be reached from outside the IP whitelist and Tailscale. _(Options noted 2026-12-07. oauth2-proxy with GitHub built in PR #66, left open and unmerged on 2026-12-13: not sure it's wanted. An HSTS header, a Dependabot entry for the compose file and rate limits per signed-in account wait with it.)_ Today the lookup server only answers the page it is served with (the `X-Packetwalk` header, and `Sec-Fetch-Site: same-origin` when the browser sends it); that stops other sites and casual use, not a determined caller. Sign-in would sit on top of that check, not replace it. The options:
  - **oauth2-proxy (preferred):** a third container in `docker-compose.yml`. nginx asks it about every `/api/` request (`auth_request`) and passes `/oauth2/` through to it; pages and offline tools stay public. Providers: GitHub, Google, Microsoft/Entra and others. Needs a client ID and secret, a cookie secret, and an OAuth app registered at the provider with the callback `https://<domain>/oauth2/callback`; the provider app and the secrets in Coolify are Joran's to set up. App change: on a 401 the online lookups section shows "Sign in with …" (a link to `/oauth2/start`) instead of an error. About one PR, mostly nginx config and a local Docker test.
  - **Who may sign in** decides the provider. Social login alone lets anyone with an account in (still useful for per-user limits and seeing who calls), so add an allowlist: email addresses, an email domain, or a GitHub org or team. GitHub for a person or org, Entra ID for a work tenant.
  - **Login in the Hono server** (`@hono/oauth-providers`): works, but then Packetwalk owns session cookies, CSRF and signing keys. More security-sensitive code for the same result; skip.
  - **Cloudflare Access** on `/api/*`: no code, but only if the domain's DNS is on Cloudflare.
  - **Coolify basic auth:** one shared password, for the whole site including the offline tools.
  - **Scripts:** with sign-in on, curl needs the session cookie. oauth2-proxy can also accept the provider's bearer tokens (`skip_jwt_bearer_tokens`); extra setup, only worth it to script the API.

## Next session checklist

- [x] Create the Git repo (GitHub or wherever Coolify pulls from)
- [x] Open it in VS Code with Claude, network access for package installs on
- [ ] Once the importer reads the synthetic exports: run the queries once against a real subscription (portal download and CLI) and check they import cleanly
- [x] Scaffold v1 (Vite, React, TypeScript, shadcn/ui, Vitest, Dockerfile, nginx.conf)
- [x] Deploy the GHCR images on Coolify and confirm a new release deploys (v1.0.0, 2026-12-04)
