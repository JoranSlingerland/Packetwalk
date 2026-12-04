# Test corpus

Each case is a folder: `input.*` (an export, as the tool would receive it) plus
`expected.json` (what the parser and analyzers must produce). `corpus.test.ts`
runs every case on every build.

    <format>/<case>/input.<ext>
    <format>/<case>/expected.json

Formats: `arg-route-tables` (Resource Graph JSON from `queries/route-tables.kql`),
`azure-effective-routes` (portal CSV download).

## Sanitizing real exports

Keep the structure, column names and quirks (BOM, quoting, blank cells, casing).
Replace IPs, names, subscription IDs and resource groups with fake ones.
Never commit a real tenant's data.

## The synthetic estate

The current cases are synthetic, describing one fictional hub and spoke:

| Network | Range | Notes |
| --- | --- | --- |
| hub (sub ...0001) | 10.100.0.0/16 | GatewaySubnet 10.100.0.0/27 (VPN gw 10.100.0.4), AzureFirewallSubnet 10.100.1.0/26 (fw 10.100.1.4, 2001:db8:100:1::4) |
| spoke1 (sub ...0002) | 10.101.0.0/16 | vm01 10.101.1.4; BGP propagation off |
| spoke2 (sub ...0002) | 10.102.0.0/16, 2001:db8:102::/48 | vm01 10.102.1.4; BGP propagation on, dual stack |
| on-prem | 192.168.10.0/24, .20.0/24, .30.0/24 | learned over the VPN |
| quarantine | 10.66.0.0/16 | black-holed from spoke2 |

The CSV column names and portal display names ("Virtual appliance",
"VNet peering") are a best guess at the portal format. Swap in a sanitized
real download when one is available and fix the parser if it differs.
