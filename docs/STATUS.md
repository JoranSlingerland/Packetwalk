# Status: v3 Imports (2026-12-07)

Where v3 (Scope C in `docs/PLAN.md`) stands. Delete this file when v3 is released.

## Done

| PR  | What                                                                                                         | State |
| --- | ------------------------------------------------------------------------------------------------------------ | ----- |
| #41 | Query library: 14 queries in `queries/`, the "Resource Graph queries" page; synthetic estate and its exports | Open  |

- **Queries** (`queries/*.kql`): VNets and subnets, peerings, NSGs, route tables, NICs, private endpoints, private DNS zones and links, private DNS A records (`dnsresources`), gateways and connections, Azure Firewalls, firewall rule collections (`networkresources`). Virtual WAN: hubs with their WAN (`vwan-hubs`), hub VPN, ExpressRoute and point-to-site gateways with their connections nested (`vwan-gateways`), VPN sites per link (`vwan-sites`); `firewalls` also covers secured-hub firewalls (`hubId`, IP from `hubIPAddresses`).
- **Not in Resource Graph:** hub VNet connections, hub route tables and routing intent. Connected spokes show in `peerings` as a peering to the hub's managed VNet (`HV_<hub>_<guid>`, in a Microsoft subscription). `route-tables.kql` keeps its columns, so route lookup still reads it.
- **Reader** (`src/core/imports/query-file.ts`): title, feeds and notes from the header; the table; the columns of the last top-level `project`. Every query's column set is distinct, so a result can be told by its columns.
- **Synthetic estate** (`tests/corpus/estate/`): `estate.ts` (ARM-shaped rows), `project.ts` (each query mirrored), `exports/<query>.json` (the results as `az graph query -o json` writes them). Rewrite the exports with `npx vitest run tests/estate.test.ts -u` after changing the estate or a query.

## Next

1. **Importer:** drop or paste one or more results; recognize each by its columns; read JSON (`az` output with `data`, or a bare array) and the portal's CSV (nested values come as JSON text in a cell). One parser per query in `src/core/parsers/`, tested on the estate exports, with corpus cases for the CSV and bare-array forms.
2. **Estate overlap check:** VNets, peerings' remote spaces and local network gateway prefixes; should find vnet-legacy against spoke1 and site dc2 against spoke2; covers vWAN hub prefixes and VPN site address spaces too.
3. **Service tag lookup** (registered, not built).
4. Release v3; run the queries once against a real subscription.

## Not verified against Azure yet

Written from the ARM REST reference and the Resource Graph table list, not run:

- whether `dnsresources` rows carry `properties.aRecords` and `fqdn` as the ARM record set does;
- the exact shape of the portal's CSV download;
- the names of a vWAN spoke's peering (`RemoteVnetToHubPeering_<guid>`) and the hub's managed VNet, which the estate models from memory, not from the docs;
- the point-to-site gateway's `p2SConnectionConfigurations` (the estate has no P2S gateway).
