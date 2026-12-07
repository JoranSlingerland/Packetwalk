/**
 * Each query in queries/*.kql, run by hand against the synthetic estate: a
 * line-for-line mirror of its where, mv-expand, join and project, with the
 * value rules Resource Graph follows. tostring of a missing value is "",
 * tobool and toint give null, and nested values (dynamic) come through as
 * JSON. estate.test.ts checks that each mirror gives exactly the query's
 * columns, so the two can't drift apart unnoticed.
 */
import { DNS_RESOURCES, NETWORK_RESOURCES, RESOURCES, type ArmResource } from './estate'

type Row = Record<string, unknown>

/** Follows a property path; undefined when any step is missing. */
function get(value: unknown, path: string): unknown {
  let v = value
  for (const key of path.split('.')) {
    if (v === null || v === undefined) return undefined
    v = /^\d+$/.test(key) && Array.isArray(v) ? v[Number(key)] : (v as Record<string, unknown>)[key]
  }
  return v
}

const tostring = (v: unknown): string =>
  v === undefined || v === null ? '' : typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v)
const tolower = (v: unknown) => tostring(v).toLowerCase()
const tobool = (v: unknown): boolean | null =>
  typeof v === 'boolean' ? v : typeof v === 'string' && /^(true|false)$/i.test(v) ? v.toLowerCase() === 'true' : null
const toint = (v: unknown): number | null =>
  typeof v === 'number' ? Math.trunc(v) : typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : null
const dynamic = (v: unknown) => (v === undefined ? null : v)

/** mv-expand: a row per element; an empty or missing array still gives one row, with nothing in it. */
const mvExpand = (v: unknown): unknown[] => (Array.isArray(v) && v.length ? v : [undefined])

const ofType = (rows: ArmResource[], ...types: string[]) => rows.filter((r) => types.includes(r.type.toLowerCase()))

export const PROJECTIONS: Record<string, () => Row[]> = {
  vnets: () =>
    ofType(RESOURCES, 'microsoft.network/virtualnetworks').flatMap((r) =>
      mvExpand(r.properties.subnets).map((s) => ({
        vnet: r.name,
        vnetId: tolower(r.id),
        resourceGroup: r.resourceGroup,
        subscriptionId: r.subscriptionId,
        location: r.location,
        addressSpace: dynamic(get(r.properties, 'addressSpace.addressPrefixes')),
        dnsServers: dynamic(get(r.properties, 'dhcpOptions.dnsServers')),
        subnet: tostring(get(s, 'name')),
        subnetPrefix: tostring(get(s, 'properties.addressPrefix')),
        subnetPrefixes: dynamic(get(s, 'properties.addressPrefixes')),
        nsgId: tolower(get(s, 'properties.networkSecurityGroup.id')),
        routeTableId: tolower(get(s, 'properties.routeTable.id')),
        natGatewayId: tolower(get(s, 'properties.natGateway.id')),
        delegations: dynamic(get(s, 'properties.delegations')),
      })),
    ),

  peerings: () =>
    ofType(RESOURCES, 'microsoft.network/virtualnetworks').flatMap((r) =>
      mvExpand(r.properties.virtualNetworkPeerings)
        .filter((p) => p !== undefined)
        .map((p) => ({
          vnet: r.name,
          vnetId: tolower(r.id),
          resourceGroup: r.resourceGroup,
          subscriptionId: r.subscriptionId,
          peering: tostring(get(p, 'name')),
          remoteVnetId: tolower(get(p, 'properties.remoteVirtualNetwork.id')),
          remoteAddressSpace: dynamic(get(p, 'properties.remoteAddressSpace.addressPrefixes')),
          state: tostring(get(p, 'properties.peeringState')),
          syncLevel: tostring(get(p, 'properties.peeringSyncLevel')),
          allowVnetAccess: tobool(get(p, 'properties.allowVirtualNetworkAccess')),
          allowForwardedTraffic: tobool(get(p, 'properties.allowForwardedTraffic')),
          allowGatewayTransit: tobool(get(p, 'properties.allowGatewayTransit')),
          useRemoteGateways: tobool(get(p, 'properties.useRemoteGateways')),
        })),
    ),

  nsgs: () =>
    ofType(RESOURCES, 'microsoft.network/networksecuritygroups').map((r) => ({
      nsg: r.name,
      nsgId: tolower(r.id),
      resourceGroup: r.resourceGroup,
      subscriptionId: r.subscriptionId,
      location: r.location,
      rules: dynamic(r.properties.securityRules),
      defaultRules: dynamic(r.properties.defaultSecurityRules),
      subnets: dynamic(r.properties.subnets),
      nics: dynamic(r.properties.networkInterfaces),
    })),

  'route-tables': () =>
    ofType(RESOURCES, 'microsoft.network/routetables').flatMap((r) =>
      mvExpand(r.properties.routes).map((route) => ({
        routeTable: r.name,
        resourceGroup: r.resourceGroup,
        subscriptionId: r.subscriptionId,
        disableBgp: tobool(r.properties.disableBgpRoutePropagation),
        routeName: tostring(get(route, 'name')),
        prefix: tostring(get(route, 'properties.addressPrefix')),
        nextHopType: tostring(get(route, 'properties.nextHopType')),
        nextHopIp: tostring(get(route, 'properties.nextHopIpAddress')),
      })),
    ),

  nics: () =>
    ofType(RESOURCES, 'microsoft.network/networkinterfaces').flatMap((r) =>
      mvExpand(r.properties.ipConfigurations).map((c) => ({
        nic: r.name,
        nicId: tolower(r.id),
        resourceGroup: r.resourceGroup,
        subscriptionId: r.subscriptionId,
        location: r.location,
        vmId: tolower(get(r.properties, 'virtualMachine.id')),
        privateEndpointId: tolower(get(r.properties, 'privateEndpoint.id')),
        nsgId: tolower(get(r.properties, 'networkSecurityGroup.id')),
        ipForwarding: tobool(r.properties.enableIPForwarding),
        ipConfig: tostring(get(c, 'name')),
        primary: tobool(get(c, 'properties.primary')),
        privateIp: tostring(get(c, 'properties.privateIPAddress')),
        subnetId: tolower(get(c, 'properties.subnet.id')),
        publicIpId: tolower(get(c, 'properties.publicIPAddress.id')),
      })),
    ),

  'private-endpoints': () =>
    ofType(RESOURCES, 'microsoft.network/privateendpoints').map((r) => ({
      endpoint: r.name,
      endpointId: tolower(r.id),
      resourceGroup: r.resourceGroup,
      subscriptionId: r.subscriptionId,
      location: r.location,
      subnetId: tolower(get(r.properties, 'subnet.id')),
      connections: dynamic(r.properties.privateLinkServiceConnections),
      manualConnections: dynamic(r.properties.manualPrivateLinkServiceConnections),
      dnsConfigs: dynamic(r.properties.customDnsConfigs),
      nics: dynamic(r.properties.networkInterfaces),
    })),

  'private-dns-zones': () => {
    const links = ofType(RESOURCES, 'microsoft.network/privatednszones/virtualnetworklinks').map((r) => {
      const lower = r.id.toLowerCase()
      return {
        zoneId: lower.slice(0, lower.indexOf('/virtualnetworklinks/')),
        link: r.name,
        vnetId: tolower(get(r.properties, 'virtualNetwork.id')),
        registrationEnabled: tobool(r.properties.registrationEnabled),
      }
    })
    // join kind=leftouter: a zone without links keeps one row, with the right side's columns null.
    return ofType(RESOURCES, 'microsoft.network/privatednszones').flatMap((r): Row[] => {
      const left = { zone: r.name, zoneId: tolower(r.id), resourceGroup: r.resourceGroup, subscriptionId: r.subscriptionId }
      const matches = links.filter((l) => l.zoneId === left.zoneId)
      return matches.length
        ? matches.map((l) => ({ ...left, link: l.link, vnetId: l.vnetId, registrationEnabled: l.registrationEnabled }))
        : [{ ...left, link: null, vnetId: null, registrationEnabled: null }]
    })
  },

  'private-dns-records': () =>
    ofType(DNS_RESOURCES, 'microsoft.network/privatednszones/a').map((r) => ({
      zone: tostring(r.id.split('/')[8]),
      name: r.name,
      resourceGroup: r.resourceGroup,
      subscriptionId: r.subscriptionId,
      fqdn: tostring(r.properties.fqdn),
      ttl: toint(r.properties.ttl),
      records: dynamic(r.properties.aRecords),
    })),

  hybrid: () =>
    ofType(RESOURCES, 'microsoft.network/virtualnetworkgateways', 'microsoft.network/localnetworkgateways', 'microsoft.network/connections').map((r) => ({
      name: r.name,
      kind: tolower(r.type.split('/')[1]),
      id: tolower(r.id),
      resourceGroup: r.resourceGroup,
      subscriptionId: r.subscriptionId,
      location: r.location,
      gatewayType: tostring(r.properties.gatewayType),
      vpnType: tostring(r.properties.vpnType),
      sku: tostring(get(r.properties, 'sku.name')),
      activeActive: tobool(r.properties.activeActive),
      subnetId: tolower(get(r.properties, 'ipConfigurations.0.properties.subnet.id')),
      bgpAsn: toint(get(r.properties, 'bgpSettings.asn')),
      bgpPeeringAddress: tostring(get(r.properties, 'bgpSettings.bgpPeeringAddress')),
      gatewayIp: tostring(r.properties.gatewayIpAddress),
      addressPrefixes: dynamic(get(r.properties, 'localNetworkAddressSpace.addressPrefixes')),
      connectionType: tostring(r.properties.connectionType),
      gatewayId: tolower(get(r.properties, 'virtualNetworkGateway1.id')),
      localGatewayId: tolower(get(r.properties, 'localNetworkGateway2.id')),
      circuitId: tolower(get(r.properties, 'peer.id')),
      enableBgp: tobool(r.properties.enableBgp),
    })),

  firewalls: () =>
    ofType(RESOURCES, 'microsoft.network/azurefirewalls').flatMap((r) =>
      mvExpand(r.properties.ipConfigurations).map((c) => ({
        firewall: r.name,
        firewallId: tolower(r.id),
        resourceGroup: r.resourceGroup,
        subscriptionId: r.subscriptionId,
        location: r.location,
        tier: tostring(get(r.properties, 'sku.tier')),
        policyId: tolower(get(r.properties, 'firewallPolicy.id')),
        hubId: tolower(get(r.properties, 'virtualHub.id')),
        privateIp: c !== undefined ? tostring(get(c, 'properties.privateIPAddress')) : tostring(get(r.properties, 'hubIPAddresses.privateIPAddress')),
        subnetId: tolower(get(c, 'properties.subnet.id')),
      })),
    ),

  'vwan-hubs': () => {
    const wans = ofType(RESOURCES, 'microsoft.network/virtualwans').map((w) => ({
      wanId: tolower(w.id),
      wan: w.name,
      wanType: tostring(w.properties.type),
      branchToBranch: tobool(w.properties.allowBranchToBranchTraffic),
    }))
    return ofType(RESOURCES, 'microsoft.network/virtualhubs').flatMap((r): Row[] => {
      const left = {
        hub: r.name,
        hubId: tolower(r.id),
        resourceGroup: r.resourceGroup,
        subscriptionId: r.subscriptionId,
        location: r.location,
        wanId: tolower(get(r.properties, 'virtualWan.id')),
        addressPrefix: tostring(r.properties.addressPrefix),
        sku: tostring(r.properties.sku),
        routingState: tostring(r.properties.routingState),
        routingPreference: tostring(r.properties.hubRoutingPreference),
        routerAsn: toint(r.properties.virtualRouterAsn),
        routerIps: dynamic(r.properties.virtualRouterIps),
        vpnGatewayId: tolower(get(r.properties, 'vpnGateway.id')),
        expressRouteGatewayId: tolower(get(r.properties, 'expressRouteGateway.id')),
        p2sGatewayId: tolower(get(r.properties, 'p2SVpnGateway.id')),
        firewallId: tolower(get(r.properties, 'azureFirewall.id')),
        securityProvider: tostring(r.properties.securityProviderName),
        staticRoutes: dynamic(get(r.properties, 'routeTable.routes')),
      }
      const matches = wans.filter((w) => w.wanId === left.wanId)
      const right = matches.length ? matches : [{ wanId: left.wanId, wan: null, wanType: null, branchToBranch: null }]
      // The final project's order.
      return right.map((w) => ({
        hub: left.hub,
        hubId: left.hubId,
        resourceGroup: left.resourceGroup,
        subscriptionId: left.subscriptionId,
        location: left.location,
        wan: w.wan,
        wanId: left.wanId,
        wanType: w.wanType,
        branchToBranch: w.branchToBranch,
        addressPrefix: left.addressPrefix,
        sku: left.sku,
        routingState: left.routingState,
        routingPreference: left.routingPreference,
        routerAsn: left.routerAsn,
        routerIps: left.routerIps,
        vpnGatewayId: left.vpnGatewayId,
        expressRouteGatewayId: left.expressRouteGatewayId,
        p2sGatewayId: left.p2sGatewayId,
        firewallId: left.firewallId,
        securityProvider: left.securityProvider,
        staticRoutes: left.staticRoutes,
      }))
    })
  },

  'vwan-gateways': () =>
    ofType(RESOURCES, 'microsoft.network/vpngateways', 'microsoft.network/expressroutegateways', 'microsoft.network/p2svpngateways').map((r) => ({
      gateway: r.name,
      kind: tolower(r.type.split('/')[1]),
      gatewayId: tolower(r.id),
      resourceGroup: r.resourceGroup,
      subscriptionId: r.subscriptionId,
      location: r.location,
      hubId: tolower(get(r.properties, 'virtualHub.id')),
      bgpAsn: toint(get(r.properties, 'bgpSettings.asn')),
      bgpPeeringAddresses: dynamic(get(r.properties, 'bgpSettings.bgpPeeringAddresses')),
      scaleUnits: toint(r.properties.vpnGatewayScaleUnit),
      vpnConnections: dynamic(r.properties.connections),
      expressRouteConnections: dynamic(r.properties.expressRouteConnections),
      p2sConfigurations: dynamic(r.properties.p2SConnectionConfigurations),
    })),

  'vwan-sites': () =>
    ofType(RESOURCES, 'microsoft.network/vpnsites').flatMap((r) =>
      mvExpand(r.properties.vpnSiteLinks).map((l) => ({
        site: r.name,
        siteId: tolower(r.id),
        resourceGroup: r.resourceGroup,
        subscriptionId: r.subscriptionId,
        location: r.location,
        wanId: tolower(get(r.properties, 'virtualWan.id')),
        addressPrefixes: dynamic(get(r.properties, 'addressSpace.addressPrefixes')),
        deviceVendor: tostring(get(r.properties, 'deviceProperties.deviceVendor')),
        siteLink: tostring(get(l, 'name')),
        linkIp: tostring(get(l, 'properties.ipAddress')),
        linkFqdn: tostring(get(l, 'properties.fqdn')),
        linkAsn: toint(get(l, 'properties.bgpProperties.asn')),
        linkBgpAddress: tostring(get(l, 'properties.bgpProperties.bgpPeeringAddress')),
        linkProvider: tostring(get(l, 'properties.linkProperties.linkProviderName')),
        linkSpeedMbps: toint(get(l, 'properties.linkProperties.linkSpeedInMbps')),
      })),
    ),

  'load-balancers': () =>
    ofType(RESOURCES, 'microsoft.network/loadbalancers').flatMap((r) =>
      mvExpand(r.properties.frontendIPConfigurations).map((fe) => ({
        loadBalancer: r.name,
        loadBalancerId: tolower(r.id),
        resourceGroup: r.resourceGroup,
        subscriptionId: r.subscriptionId,
        location: r.location,
        sku: tostring(get(r.sku, 'name')),
        frontend: tostring(get(fe, 'name')),
        frontendId: tolower(get(fe, 'id')),
        privateIp: tostring(get(fe, 'properties.privateIPAddress')),
        subnetId: tolower(get(fe, 'properties.subnet.id')),
        publicIpId: tolower(get(fe, 'properties.publicIPAddress.id')),
        backendPools: dynamic(r.properties.backendAddressPools),
        rules: dynamic(r.properties.loadBalancingRules),
      })),
    ),

  'firewall-rules': () =>
    ofType(NETWORK_RESOURCES, 'microsoft.network/firewallpolicies/rulecollectiongroups').flatMap((r) =>
      mvExpand(r.properties.ruleCollections).map((c) => {
        const lower = r.id.toLowerCase()
        return {
          policy: tostring(r.id.split('/')[8]),
          policyId: lower.slice(0, lower.indexOf('/rulecollectiongroups/')),
          resourceGroup: r.resourceGroup,
          subscriptionId: r.subscriptionId,
          group: r.name,
          groupPriority: toint(r.properties.priority),
          collection: tostring(get(c, 'name')),
          collectionType: tostring(get(c, 'ruleCollectionType')),
          collectionPriority: toint(get(c, 'priority')),
          action: tostring(get(c, 'action.type')),
          rules: dynamic(get(c, 'rules')),
        }
      }),
    ),
}

/** The result as `az graph query -o json` writes it. */
export function cliOutput(rows: Row[]) {
  return { count: rows.length, data: rows, skip_token: null, total_records: rows.length }
}
