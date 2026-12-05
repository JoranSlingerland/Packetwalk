import { describe, expect, it } from 'vitest'
import { fillRegion, placeholdersIn, planZones, PRIVATE_LINK_SERVICES, searchServices, zonesToCli } from '@/core/azure/private-dns-zones'

const byId = (id: string) => PRIVATE_LINK_SERVICES.find((s) => s.id === id)!

describe('private link services', () => {
  it('have unique ids and well-formed zones', () => {
    const ids = PRIVATE_LINK_SERVICES.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const s of PRIVATE_LINK_SERVICES) {
      for (const z of s.zones) expect(`${s.id}: ${z}`).toMatch(/^[a-z0-9-]+: (\{subzone\}\.)?privatelink[.-][a-z0-9.{}-]+$/i)
      expect(s.subresources.length).toBeGreaterThan(0)
    }
  })

  it('finds a service by name, sub-resource or zone', () => {
    expect(searchServices('key vault').map((s) => s.id)).toContain('azure-key-vault-vault')
    expect(searchServices('blob').map((s) => s.id)).toEqual(expect.arrayContaining(['storage-account-blob-blob', 'managed-disks-disk-access-disks']))
    expect(searchServices('privatelink.openai').map((s) => s.service)).toEqual(['Foundry Tools (Azure OpenAI, AI services)'])
    expect(searchServices('').length).toBe(PRIVATE_LINK_SERVICES.length)
  })
})

describe('planning zones', () => {
  it('lists each zone once and fills in the region', () => {
    const plan = planZones([byId('storage-account-blob-blob'), byId('managed-disks-disk-access-disks'), byId('aks-kubernetes-api-management')], 'WestEurope')
    expect(plan.zones).toEqual(['privatelink.blob.core.windows.net', 'privatelink.westeurope.azmk8s.io', '{subzone}.privatelink.westeurope.azmk8s.io'])
    expect(plan.forwarders).toEqual(['blob.core.windows.net', 'westeurope.azmk8s.io'])
    expect(plan.placeholders).toEqual(['subzone'])
  })

  it('leaves placeholders it can’t fill', () => {
    expect(placeholdersIn('privatelink.{regionCode}.backup.windowsazure.com')).toEqual(['regionCode'])
    expect(fillRegion('privatelink.{regionCode}.x', 'westeurope')).toBe('privatelink.{regionCode}.x')
    expect(fillRegion('{region}.redis.azure.net', '')).toBe('{region}.redis.azure.net')
  })

  it('writes CLI that creates and links every zone', () => {
    const cli = zonesToCli(planZones([byId('azure-key-vault-vault'), byId('azure-sql-database-sqlserver')]), 'vnet-hub; rm -rf')
    expect(cli.match(/private-dns zone create/g)).toHaveLength(2)
    expect(cli).toContain('--zone-name privatelink.vaultcore.azure.net --name link-vnet-hubrm-rf --virtual-network "$VNET_ID" --registration-enabled false')
  })
})
