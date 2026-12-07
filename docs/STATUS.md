# Status: v3 Imports (2026-12-07)

Where v3 (Scope C in `docs/PLAN.md`) stands. Delete this file when v3 is released.

## Done

| PR   | What                                                                                                         | State  |
| ---- | ------------------------------------------------------------------------------------------------------------ | ------ |
| #41  | Query library: 14 queries in `queries/`, the "Resource Graph queries" page; synthetic estate and its exports | Merged |
| #42  | Importer: the Imports page, reading JSON and CSV, recognizing the query, IndexedDB storage                   | Merged |
| #43  | Estate checks: addressing and peering; the plan turned from packet walk to Azure-only checks                 | Merged |
| #44  | Routing checks; load balancer query; NVA pair behind an internal load balancer in the estate                 | Merged |
| #45  | NSG checks                                                                                                   | Merged |
| #46  | Private endpoint and DNS checks                                                                              | Merged |
| #47  | Service tag lookup                                                                                           | Merged |
| #48  | v4: NSG evaluator                                                                                            | Merged |
| #49  | v4: topology view                                                                                            | Open   |
| next | NSG checks                                                                                                   | Open   |

- **Queries** (`queries/*.kql`): VNets and subnets, peerings, NSGs, route tables, NICs, private endpoints, private DNS zones and links, private DNS A records (`dnsresources`), gateways and connections, Azure Firewalls, firewall rule collections (`networkresources`). Virtual WAN: hubs with their WAN (`vwan-hubs`), hub VPN, ExpressRoute and point-to-site gateways with their connections nested (`vwan-gateways`), VPN sites per link (`vwan-sites`); `firewalls` also covers secured-hub firewalls (`hubId`, IP from `hubIPAddresses`).
- **Not in Resource Graph:** hub VNet connections, hub route tables and routing intent. Connected spokes show in `peerings` as a peering to the hub's managed VNet (`HV_<hub>_<guid>`, in a Microsoft subscription). `route-tables.kql` keeps its columns, so route lookup still reads it.
- **Reader** (`src/core/imports/query-file.ts`): title, feeds and notes from the header; the table; the columns of the last top-level `project`. Every query's column set is distinct, so a result can be told by its columns.
- **Synthetic estate** (`tests/corpus/estate/`): `estate.ts` (ARM-shaped rows), `project.ts` (each query mirrored), `exports/<query>.json` (the results as `az graph query -o json` writes them). Rewrite the exports with `npx vitest run tests/estate.test.ts -u` after changing the estate or a query.

- **Importer** (`src/core/imports/read.ts`, `src/lib/import-store.ts`, `src/tools/imports/`): reads az JSON, bare arrays and CSV; recognizes the query by its columns (case ignored, extra columns allowed; a near miss names the closest query and what it lacks); turns each value into its column's kind, read from the KQL (`kinds` in `query-file.ts`), warning per row when a value doesn't fit. Stored per file in IndexedDB (`packetwalk` / `imports`). All 14 estate exports import cleanly as JSON, bare array and CSV.

- **Direction** _(2026-12-07)_: no packet walk. In a hub and spoke the firewall, nearly always an NVA, decides, and its config isn't in Azure; Packetwalk stays with Azure-only checks. `docs/PLAN.md` says so (analyzers, milestones, out of scope); the UDR linter and Packet walk menu entries are gone.
- **Estate checks** (`src/core/checks/`, `src/tools/checks/`): `buildEstate` turns the imports into VNets with subnets, peerings, NIC addresses, sites, vWAN hubs, gateways and firewalls (one copy of each resource, however often imported); `runChecks` runs each check whose needed imports are there and lists the optional ones that weren't. Addressing: overlaps, subnets nearly full, DNS servers nothing holds. Peering: not connected or one-sided, out of sync, remote gateways not offered or missing or used twice, forwarded traffic refused from a VNet with an NVA or firewall. On the sample estate: dc2 against spoke2 (error), legacy against spoke1 (warning), spoke2-to-hub out of sync (warning), nothing else.
- **Imports**: importing a file with the same name for the same query replaces the earlier copy.
- **Routing checks** (`src/core/checks/routing.ts`): next hops that nothing holds (or a NIC with IP forwarding off, a load balancer frontend without rules, HA ports or forwarding backends); one-way routes through an appliance (the replying subnet's routes worked out from its route table, peerings, Azure's default routes and BGP from the gateway, as Azure picks them); subnets left out of routing; GatewaySubnet route tables with propagation off or a default route; route tables without a default route (a note); route tables attached to nothing (a note). New `load-balancers` query (one row per frontend, pools and rules nested). The estate gains `lb-hub-nva` (HA ports) in front of `nic-hub-nva01`/`02`, `rt-hub-shared` with a stale next hop, and spoke2 now uses the hub gateway, as the older effective-routes case shows. On the sample estate the routing checks find the stale next hop, three one-way routes (spoke2 and on-prem to spoke1's snet-pe, on-prem to spoke2 over BGP), snet-pe left out and rt-unused.
- **NSG checks** (`src/core/checks/nsg.ts`): management and database ports (or every port) allowed from any source or Internet, unless a deny above covers it; rules that a higher-priority rule in the same NSG and direction already matches in full (a warning when the actions differ, a note when they agree; rules with application security groups are not compared); subnets without an NSG where not every NIC has one (gateway, firewall, Route Server and Bastion subnets left out); NSGs attached to nothing (a note). The estate gains a shadowed deny in nsg-spoke1-app, SSH from anywhere in nsg-spoke2-web and an unattached nsg-spoke2-old.
- **Private endpoint and DNS checks** (`src/core/checks/dns.ts`): A records whose address inside an imported VNet nothing holds; private endpoints whose address is in no privatelink zone; endpoint connections not Approved (Pending a warning, Rejected or Disconnected an error); VNets that can't resolve the privatelink zones that hold records (with Azure-provided DNS the VNet itself must be linked, with a custom DNS server in Azure the server's VNet; only VNets with a peering); zones linked to no VNet (a note when empty). The estate already had these problems; spoke3 (vWAN) is also found on Azure-provided DNS without the zones.
- **Service tag lookup** (`src/core/azure/service-tags.ts`, `src/tools/service-tags/`, `src/lib/service-tag-store.ts`): the Azure list from the lookup server's new `GET /api/service-tags` (the copy the cloud lookups keep, so at most one download every 6 hours, calls shown) or a `ServiceTags_Public_*.json` dropped in by hand, kept in its own IndexedDB database. An address gives the tags holding it, most specific first; a prefix the tags overlapping it (marking those holding only part of it); text searches names, services and regions; a tag shows its IPv4 and IPv6 prefixes with copy buttons. Tried in Chrome with the real list (change 428, 3,398 tags, 70,810 prefixes).

## v4 Analysis (started 2026-12-07)

- **NSG evaluator** (`src/core/analyze/nsg-eval.ts`, `src/tools/nsg/`): a flow (source, destination, protocol, port) against the NSGs on its way, in Azure's order: outbound NIC then subnet at the source, inbound subnet then NIC at the destination. Each NSG's rules by priority, the first match decides, every NSG must allow. Each rule checked says why it didn't match. `VirtualNetwork` is the VNet's space, connected peerings, on-prem ranges when it has or uses a gateway, and the prefixes of its user-defined routes (so a 0.0.0.0/0 route widens it, as in Azure); `Internet` is public space outside the VNet's networks; `AzureLoadBalancer` is 168.63.129.16; other tags come from the list on Service tag lookup. A rule with application security groups, an unknown service tag, or a source-port limit with no source port given makes the verdict "can't tell". Firewalls and NVAs between VNets are named in a note, not evaluated.

- **Topology** (`src/core/analyze/topology.ts`, `src/tools/topology/`): the imported VNets, vWAN hubs and on-prem sites as an SVG diagram, laid out hub and spoke. Both sides of a peering make one line, coloured by the problems in their flags; a vWAN spoke's peering to `hv_<hub>_<guid>` joins the vWAN hub, which is shown as "managed by Virtual WAN" rather than one-sided. Networks and lines are keyboard reachable, and selecting one shows its details; a table below lists every peering with both sides' flags, problems first.

## Next

1. Release v3 and v4 together; run the queries once against a real subscription (portal CSV and CLI JSON) and import them.

## Not verified against Azure yet

Written from the ARM REST reference and the Resource Graph table list, not run:

- whether `dnsresources` rows carry `properties.aRecords` and `fqdn` as the ARM record set does;
- the exact shape of the portal's CSV download;
- the names of a vWAN spoke's peering (`RemoteVnetToHubPeering_<guid>`) and the hub's managed VNet, which the estate models from memory, not from the docs;
- that a user 0.0.0.0/0 route turns Azure's private-range None routes Invalid (the older effective-routes case shows it, the docs only for 0.0.0.0/0 itself);
- the point-to-site gateway's `p2SConnectionConfigurations` (the estate has no P2S gateway).
