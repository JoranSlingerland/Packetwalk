// Private endpoint DNS zones for Azure's public cloud, from Microsoft's table:
// https://learn.microsoft.com/en-us/azure/private-link/private-endpoint-dns
// Checked with the rest of the Azure rules (AZURE_RULES_LAST_CHECKED).

export interface PrivateLinkService {
  id: string
  category: string
  service: string
  resourceType: string
  /** Sub-resources (group IDs) that share these zones. */
  subresources: string[]
  /** Private DNS zones to create and link to the VNet. */
  zones: string[]
  /** Public zones to forward to Azure DNS (e.g. conditional forwarders on-premises). */
  forwarders: string[]
  note?: string
}

type Row = [category: string, service: string, resourceType: string, subresources: string, zones: string, forwarders: string, note?: string]

const NOTE_ACR = 'Put the {regionName}.data records in the privatelink.azurecr.io zone; don’t create it as a separate zone'
const NOTE_PARTITIONED =
  'Partitioned DNS: create the zones your namespace’s private link resources list, and keep the legacy zone while clients use legacy endpoints'
const NOTE_IOT = 'The servicebus zone is only for the built-in Event Hubs-compatible endpoint'
const NOTE_WEB = 'Kudu needs a second record for the scm name in the same zone; don’t create scm.privatelink as its own zone'
const NOTE_FOUNDRY = 'Configure the zone for each endpoint suffix your workload uses'

const ROWS: Row[] = [
  [
    'AI + Machine Learning',
    'Azure Machine Learning workspace',
    'Microsoft.MachineLearningServices/workspaces',
    'amlworkspace',
    'privatelink.api.azureml.ms privatelink.notebooks.azure.net',
    'api.azureml.ms notebooks.azure.net instances.ml.azure.ms aznbcontent.net inference.ml.azure.com',
  ],
  [
    'AI + Machine Learning',
    'Azure Machine Learning registry',
    'Microsoft.MachineLearningServices/registries',
    'amlregistry',
    'privatelink.api.azureml.ms',
    'api.azureml.ms',
  ],
  [
    'AI + Machine Learning',
    'Foundry Tools (Azure OpenAI, AI services)',
    'Microsoft.CognitiveServices/accounts',
    'account',
    'privatelink.cognitiveservices.azure.com privatelink.openai.azure.com privatelink.services.ai.azure.com',
    'cognitiveservices.azure.com openai.azure.com services.ai.azure.com',
    NOTE_FOUNDRY,
  ],
  [
    'AI + Machine Learning',
    'Azure Bot Service',
    'Microsoft.BotService/botServices',
    'Bot',
    'privatelink.directline.botframework.com',
    'directline.botframework.com',
  ],
  ['AI + Machine Learning', 'Azure Bot Service', 'Microsoft.BotService/botServices', 'Token', 'privatelink.token.botframework.com', 'token.botframework.com'],
  ['Analytics', 'Azure Synapse Analytics', 'Microsoft.Synapse/workspaces', 'Sql SqlOnDemand', 'privatelink.sql.azuresynapse.net', 'sql.azuresynapse.net'],
  ['Analytics', 'Azure Synapse Analytics', 'Microsoft.Synapse/workspaces', 'Dev', 'privatelink.dev.azuresynapse.net', 'dev.azuresynapse.net'],
  ['Analytics', 'Azure Synapse Studio', 'Microsoft.Synapse/privateLinkHubs', 'Web', 'privatelink.azuresynapse.net', 'azuresynapse.net'],
  [
    'Analytics',
    'Azure Event Hubs',
    'Microsoft.EventHub/namespaces',
    'namespace',
    'privatelink.servicebus.windows.net privatelink.eventhubs.azure.net',
    'servicebus.windows.net eventhubs.azure.net',
    NOTE_PARTITIONED,
  ],
  ['Analytics', 'Azure Data Factory', 'Microsoft.DataFactory/factories', 'dataFactory', 'privatelink.datafactory.azure.net', 'datafactory.azure.net'],
  ['Analytics', 'Azure Data Factory', 'Microsoft.DataFactory/factories', 'portal', 'privatelink.adf.azure.com', 'adf.azure.com'],
  ['Analytics', 'Azure HDInsight', 'Microsoft.HDInsight/clusters', 'gateway headnode', 'privatelink.azurehdinsight.net', 'azurehdinsight.net'],
  [
    'Analytics',
    'Azure Data Explorer',
    'Microsoft.Kusto/Clusters',
    'cluster',
    'privatelink.{regionName}.kusto.windows.net privatelink.blob.core.windows.net privatelink.queue.core.windows.net privatelink.table.core.windows.net',
    '{regionName}.kusto.windows.net blob.core.windows.net queue.core.windows.net table.core.windows.net',
  ],
  [
    'Analytics',
    'Microsoft Power BI',
    'Microsoft.PowerBI/privateLinkServicesForPowerBI',
    'tenant',
    'privatelink.analysis.windows.net privatelink.pbidedicated.windows.net privatelink.prod.powerquery.microsoft.com',
    'analysis.windows.net pbidedicated.windows.net prod.powerquery.microsoft.com',
  ],
  [
    'Analytics',
    'Azure Databricks',
    'Microsoft.Databricks/workspaces',
    'databricks_ui_api browser_authentication',
    'privatelink.azuredatabricks.net',
    'azuredatabricks.net',
  ],
  ['Analytics', 'Microsoft Fabric', 'Microsoft.Fabric/privateLinkServicesForFabric', 'workspace', 'privatelink.fabric.microsoft.com', 'fabric.microsoft.com'],
  ['Compute', 'Azure Batch', 'Microsoft.Batch/batchAccounts', 'batchAccount', 'privatelink.batch.azure.com', '{regionName}.batch.azure.com'],
  ['Compute', 'Azure Batch', 'Microsoft.Batch/batchAccounts', 'nodeManagement', 'privatelink.batch.azure.com', '{regionName}.service.batch.azure.com'],
  ['Compute', 'Azure Virtual Desktop', 'Microsoft.DesktopVirtualization/workspaces', 'global', 'privatelink-global.wvd.microsoft.com', 'wvd.microsoft.com'],
  ['Compute', 'Azure Virtual Desktop', 'Microsoft.DesktopVirtualization/workspaces', 'feed', 'privatelink.wvd.microsoft.com', 'wvd.microsoft.com'],
  ['Compute', 'Azure Virtual Desktop', 'Microsoft.DesktopVirtualization/hostpools', 'connection', 'privatelink.wvd.microsoft.com', 'wvd.microsoft.com'],
  [
    'Containers',
    'AKS Kubernetes API',
    'Microsoft.ContainerService/managedClusters',
    'management',
    'privatelink.{regionName}.azmk8s.io {subzone}.privatelink.{regionName}.azmk8s.io',
    '{regionName}.azmk8s.io',
  ],
  [
    'Containers',
    'Azure Container Apps',
    'Microsoft.App/ManagedEnvironments',
    'managedEnvironments',
    'privatelink.{regionName}.azurecontainerapps.io',
    'azurecontainerapps.io',
  ],
  [
    'Containers',
    'Azure Container Registry',
    'Microsoft.ContainerRegistry/registries',
    'registry',
    'privatelink.azurecr.io',
    'azurecr.io {regionName}.data.azurecr.io',
    NOTE_ACR,
  ],
  ['Databases', 'Azure SQL Database', 'Microsoft.Sql/servers', 'sqlServer', 'privatelink.database.windows.net', 'database.windows.net'],
  [
    'Databases',
    'Azure SQL Managed Instance',
    'Microsoft.Sql/managedInstances',
    'managedInstance',
    'privatelink.{dnsPrefix}.database.windows.net',
    '{dnsPrefix}.database.windows.net',
  ],
  ['Databases', 'Azure Cosmos DB', 'Microsoft.DocumentDB/databaseAccounts', 'Sql', 'privatelink.documents.azure.com', 'documents.azure.com'],
  ['Databases', 'Azure Cosmos DB', 'Microsoft.DocumentDB/databaseAccounts', 'SqlDedicated', 'privatelink.sqlx.cosmos.azure.com', 'sqlx.cosmos.azure.com'],
  ['Databases', 'Azure Cosmos DB', 'Microsoft.DocumentDB/databaseAccounts', 'MongoDB', 'privatelink.mongo.cosmos.azure.com', 'mongo.cosmos.azure.com'],
  [
    'Databases',
    'Azure Cosmos DB',
    'Microsoft.DocumentDB/databaseAccounts',
    'Cassandra',
    'privatelink.cassandra.cosmos.azure.com',
    'cassandra.cosmos.azure.com',
  ],
  ['Databases', 'Azure Cosmos DB', 'Microsoft.DocumentDB/databaseAccounts', 'Gremlin', 'privatelink.gremlin.cosmos.azure.com', 'gremlin.cosmos.azure.com'],
  ['Databases', 'Azure Cosmos DB', 'Microsoft.DocumentDB/databaseAccounts', 'Table', 'privatelink.table.cosmos.azure.com', 'table.cosmos.azure.com'],
  [
    'Databases',
    'Azure Cosmos DB',
    'Microsoft.DocumentDB/databaseAccounts',
    'Analytical',
    'privatelink.analytics.cosmos.azure.com',
    'analytics.cosmos.azure.com',
  ],
  [
    'Databases',
    'Azure Cosmos DB for PostgreSQL',
    'Microsoft.DBforPostgreSQL/serverGroupsv2',
    'coordinator',
    'privatelink.postgres.cosmos.azure.com',
    'postgres.cosmos.azure.com',
  ],
  [
    'Databases',
    'Azure DocumentDB',
    'Microsoft.DocumentDB/mongoClusters',
    'MongoCluster',
    'privatelink.mongocluster.cosmos.azure.com',
    'mongocluster.cosmos.azure.com',
  ],
  [
    'Databases',
    'Azure Database for PostgreSQL flexible server',
    'Microsoft.DBforPostgreSQL/flexibleServers',
    'postgresqlServer',
    'privatelink.postgres.database.azure.com',
    'postgres.database.azure.com',
  ],
  [
    'Databases',
    'Azure Database for PostgreSQL single server',
    'Microsoft.DBforPostgreSQL/servers',
    'postgresqlServer',
    'privatelink.postgres.database.azure.com',
    'postgres.database.azure.com',
  ],
  [
    'Databases',
    'Azure Database for MySQL flexible server',
    'Microsoft.DBforMySQL/flexibleServers',
    'mysqlServer',
    'privatelink.mysql.database.azure.com',
    'mysql.database.azure.com',
  ],
  [
    'Databases',
    'Azure Database for MySQL single server',
    'Microsoft.DBforMySQL/servers',
    'mysqlServer',
    'privatelink.mysql.database.azure.com',
    'mysql.database.azure.com',
  ],
  [
    'Databases',
    'Azure Database for MariaDB',
    'Microsoft.DBforMariaDB/servers',
    'mariadbServer',
    'privatelink.mariadb.database.azure.com',
    'mariadb.database.azure.com',
  ],
  ['Databases', 'Azure Cache for Redis', 'Microsoft.Cache/Redis', 'redisCache', 'privatelink.redis.cache.windows.net', 'redis.cache.windows.net'],
  [
    'Databases',
    'Azure Cache for Redis Enterprise',
    'Microsoft.Cache/RedisEnterprise',
    'redisEnterprise',
    'privatelink.redisenterprise.cache.azure.net',
    '{cachename}.{region}.redisenterprise.cache.azure.net',
  ],
  ['Databases', 'Azure Managed Redis', 'Microsoft.Cache/RedisEnterprise', 'redisEnterprise', 'privatelink.redis.azure.net', '{region}.redis.azure.net'],
  [
    'Hybrid + multicloud',
    'Azure Arc',
    'Microsoft.HybridCompute/privateLinkScopes',
    'hybridcompute',
    'privatelink.his.arc.azure.com privatelink.guestconfiguration.azure.com privatelink.dp.kubernetesconfiguration.azure.com',
    'his.arc.azure.com guestconfiguration.azure.com dp.kubernetesconfiguration.azure.com',
  ],
  [
    'Integration',
    'Azure Service Bus',
    'Microsoft.ServiceBus/namespaces',
    'namespace',
    'privatelink.servicebus.windows.net privatelink.servicebus.azure.net',
    'servicebus.windows.net servicebus.azure.net',
    NOTE_PARTITIONED,
  ],
  ['Integration', 'Azure Event Grid topic', 'Microsoft.EventGrid/topics', 'topic', 'privatelink.eventgrid.azure.net', 'eventgrid.azure.net'],
  ['Integration', 'Azure Event Grid domain', 'Microsoft.EventGrid/domains', 'domain', 'privatelink.eventgrid.azure.net', 'eventgrid.azure.net'],
  ['Integration', 'Azure Event Grid namespace', 'Microsoft.EventGrid/namespaces', 'topic', 'privatelink.eventgrid.azure.net', 'eventgrid.azure.net'],
  ['Integration', 'Azure Event Grid namespace', 'Microsoft.EventGrid/namespaces', 'topicSpace', 'privatelink.ts.eventgrid.azure.net', 'eventgrid.azure.net'],
  [
    'Integration',
    'Azure Event Grid partner namespace',
    'Microsoft.EventGrid/partnerNamespaces',
    'partnernamespace',
    'privatelink.eventgrid.azure.net',
    'eventgrid.azure.net',
  ],
  ['Integration', 'Azure API Management', 'Microsoft.ApiManagement/service', 'Gateway', 'privatelink.azure-api.net', 'azure-api.net'],
  [
    'Integration',
    'Azure Health Data Services',
    'Microsoft.HealthcareApis/workspaces',
    'healthcareworkspace',
    'privatelink.azurehealthcareapis.com privatelink.dicom.azurehealthcareapis.com',
    'workspace.azurehealthcareapis.com fhir.azurehealthcareapis.com dicom.azurehealthcareapis.com',
  ],
  [
    'IoT',
    'Azure IoT Hub',
    'Microsoft.Devices/IotHubs',
    'iotHub',
    'privatelink.azure-devices.net privatelink.servicebus.windows.net',
    'azure-devices.net servicebus.windows.net',
    NOTE_IOT,
  ],
  [
    'IoT',
    'IoT Hub Device Provisioning Service',
    'Microsoft.Devices/ProvisioningServices',
    'iotDps',
    'privatelink.azure-devices-provisioning.net',
    'azure-devices-provisioning.net',
  ],
  ['IoT', 'Device Update for IoT Hubs', 'Microsoft.DeviceUpdate/accounts', 'DeviceUpdate', 'privatelink.api.adu.microsoft.com', 'api.adu.microsoft.com'],
  [
    'IoT',
    'Azure IoT Central',
    'Microsoft.IoTCentral/IoTApps',
    'iotApp',
    'privatelink.azureiotcentral.com privatelink.azure-devices.net privatelink.servicebus.windows.net privatelink.azure-devices-provisioning.net',
    'azureiotcentral.com azure-devices.net servicebus.windows.net azure-devices-provisioning.net',
  ],
  ['IoT', 'Azure Digital Twins', 'Microsoft.DigitalTwins/digitalTwinsInstances', 'API', 'privatelink.digitaltwins.azure.net', 'digitaltwins.azure.net'],
  [
    'Media',
    'Azure Media Services',
    'Microsoft.Media/mediaservices',
    'keydelivery liveevent streamingendpoint',
    'privatelink.media.azure.net',
    'media.azure.net',
  ],
  ['Media', 'Azure AI Video Indexer', 'Microsoft.VideoIndexer/accounts', 'account', 'privatelink.api.videoindexer.ai', 'api.videoindexer.ai'],
  [
    'Management and governance',
    'Azure Automation',
    'Microsoft.Automation/automationAccounts',
    'Webhook DSCAndHybridWorker',
    'privatelink.azure-automation.net',
    '{regionCode}.azure-automation.net',
  ],
  [
    'Management and governance',
    'Azure Backup',
    'Microsoft.RecoveryServices/vaults',
    'AzureBackup AzureBackup_secondary',
    'privatelink.{regionCode}.backup.windowsazure.com privatelink.blob.core.windows.net privatelink.queue.core.windows.net',
    '{regionCode}.backup.windowsazure.com blob.core.windows.net queue.core.windows.net',
  ],
  [
    'Management and governance',
    'Azure Site Recovery',
    'Microsoft.RecoveryServices/vaults',
    'AzureSiteRecovery',
    'privatelink.siterecovery.windowsazure.com',
    '{regionCode}.siterecovery.windowsazure.com',
  ],
  [
    'Management and governance',
    'Azure Monitor (private link scope)',
    'Microsoft.Insights/privateLinkScopes',
    'azuremonitor',
    'privatelink.monitor.azure.com privatelink.oms.opinsights.azure.com privatelink.ods.opinsights.azure.com privatelink.agentsvc.azure-automation.net privatelink.blob.core.windows.net',
    'monitor.azure.com oms.opinsights.azure.com ods.opinsights.azure.com agentsvc.azure-automation.net blob.core.windows.net services.visualstudio.com applicationinsights.azure.com',
  ],
  ['Management and governance', 'Microsoft Purview', 'Microsoft.Purview/accounts', 'account', 'privatelink.purview.azure.com', 'purview.azure.com'],
  ['Management and governance', 'Microsoft Purview', 'Microsoft.Purview/accounts', 'portal', 'privatelink.purviewstudio.azure.com', 'purviewstudio.azure.com'],
  [
    'Management and governance',
    'Microsoft Purview',
    'Microsoft.Purview/accounts',
    'platform',
    'privatelink.purview-service.microsoft.com',
    'purview-service.microsoft.com',
  ],
  [
    'Management and governance',
    'Azure Migrate',
    'Microsoft.Migrate/migrateProjects',
    'Default',
    'privatelink.prod.migration.windowsazure.com',
    'prod.migration.windowsazure.com',
  ],
  [
    'Management and governance',
    'Azure Migrate assessment',
    'Microsoft.Migrate/assessmentProjects',
    'Default',
    'privatelink.prod.migration.windowsazure.com',
    'prod.migration.windowsazure.com',
  ],
  [
    'Management and governance',
    'Azure Resource Manager',
    'Microsoft.Authorization/resourceManagementPrivateLinks',
    'ResourceManagement',
    'privatelink.azure.com',
    'azure.com',
  ],
  ['Management and governance', 'Azure Managed Grafana', 'Microsoft.Dashboard/grafana', 'grafana', 'privatelink.grafana.azure.com', 'grafana.azure.com'],
  [
    'Management and governance',
    'Azure Managed Prometheus',
    'Microsoft.Monitor/accounts',
    'prometheusMetrics',
    'privatelink.{region}.prometheus.monitor.azure.com',
    '{region}.prometheus.monitor.azure.com',
  ],
  ['Security', 'Azure Key Vault', 'Microsoft.KeyVault/vaults', 'vault', 'privatelink.vaultcore.azure.net', 'vault.azure.net vaultcore.azure.net'],
  ['Security', 'Key Vault Managed HSM', 'Microsoft.KeyVault/managedHSMs', 'managedhsm', 'privatelink.managedhsm.azure.net', 'managedhsm.azure.net'],
  ['Security', 'Azure App Configuration', 'Microsoft.AppConfiguration/configurationStores', 'configurationStores', 'privatelink.azconfig.io', 'azconfig.io'],
  ['Security', 'Azure Attestation', 'Microsoft.Attestation/attestationProviders', 'standard', 'privatelink.attest.azure.net', 'attest.azure.net'],
  [
    'Storage',
    'Storage account (blob)',
    'Microsoft.Storage/storageAccounts',
    'blob blob_secondary',
    'privatelink.blob.core.windows.net',
    'blob.core.windows.net',
  ],
  [
    'Storage',
    'Storage account (table)',
    'Microsoft.Storage/storageAccounts',
    'table table_secondary',
    'privatelink.table.core.windows.net',
    'table.core.windows.net',
  ],
  [
    'Storage',
    'Storage account (queue)',
    'Microsoft.Storage/storageAccounts',
    'queue queue_secondary',
    'privatelink.queue.core.windows.net',
    'queue.core.windows.net',
  ],
  ['Storage', 'Storage account (file)', 'Microsoft.Storage/storageAccounts', 'file', 'privatelink.file.core.windows.net', 'file.core.windows.net'],
  [
    'Storage',
    'Storage account (static website)',
    'Microsoft.Storage/storageAccounts',
    'web web_secondary',
    'privatelink.web.core.windows.net',
    'web.core.windows.net',
  ],
  ['Storage', 'Data Lake Storage Gen2', 'Microsoft.Storage/storageAccounts', 'dfs dfs_secondary', 'privatelink.dfs.core.windows.net', 'dfs.core.windows.net'],
  ['Storage', 'Azure File Sync', 'Microsoft.StorageSync/storageSyncServices', 'afs', 'privatelink.afs.azure.net', 'afs.azure.net'],
  ['Storage', 'Managed disks (disk access)', 'Microsoft.Compute/diskAccesses', 'disks', 'privatelink.blob.core.windows.net', 'blob.core.windows.net'],
  ['Storage', 'Azure Elastic SAN', 'Microsoft.ElasticSan/elasticSans', 'volumegroup', 'privatelink.blob.core.windows.net', 'blob.storage.azure.net'],
  ['Storage', 'Azure Files (file shares)', 'Microsoft.FileShares/fileShares', 'FileShare', 'privatelink.file.core.windows.net', 'file.storage.azure.net'],
  ['Web', 'Azure AI Search', 'Microsoft.Search/searchServices', 'searchService', 'privatelink.search.windows.net', 'search.windows.net'],
  ['Web', 'Azure Relay', 'Microsoft.Relay/namespaces', 'namespace', 'privatelink.servicebus.windows.net', 'servicebus.windows.net'],
  ['Web', 'App Service / Functions', 'Microsoft.Web/sites', 'sites', 'privatelink.azurewebsites.net', 'azurewebsites.net scm.azurewebsites.net', NOTE_WEB],
  ['Web', 'Azure SignalR Service', 'Microsoft.SignalRService/SignalR', 'signalr', 'privatelink.service.signalr.net', 'service.signalr.net'],
  [
    'Web',
    'Azure Static Web Apps',
    'Microsoft.Web/staticSites',
    'staticSites',
    'privatelink.azurestaticapps.net privatelink.{partitionId}.azurestaticapps.net',
    'azurestaticapps.net {partitionId}.azurestaticapps.net',
  ],
  ['Web', 'Azure Maps', 'Microsoft.Maps/accounts', 'account', 'privatelink.account.maps.azure.com', 'account.maps.azure.com'],
  ['Web', 'Azure Web PubSub', 'Microsoft.SignalRService/WebPubSub', 'webpubsub', 'privatelink.webpubsub.azure.com', 'webpubsub.azure.com'],
]

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')

export const PRIVATE_LINK_SERVICES: PrivateLinkService[] = ROWS.map(([category, service, resourceType, subresources, zones, forwarders, note]) => {
  const subs = subresources.split(' ')
  return {
    id: `${slug(service)}-${slug(subs[0]!)}`,
    category,
    service,
    resourceType,
    subresources: subs,
    zones: zones.split(' '),
    forwarders: forwarders.split(' '),
    note,
  }
})

/** Services whose name, type, sub-resource or zone contains every word of the query. */
export function searchServices(query: string): PrivateLinkService[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return PRIVATE_LINK_SERVICES
  return PRIVATE_LINK_SERVICES.filter((s) => {
    const hay = [s.category, s.service, s.resourceType, ...s.subresources, ...s.zones].join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
}

/** Placeholders a zone name still holds, like {regionCode}. */
export const placeholdersIn = (zone: string): string[] => [...zone.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)

/** Fills {regionName} and {region}; other placeholders stay for the user. */
export function fillRegion(zone: string, region: string): string {
  // Region names are letters and digits only (westeurope); anything else is dropped so it can't leak into the CLI.
  const r = region.toLowerCase().replace(/[^a-z0-9]/g, '')
  return r ? zone.replace(/\{(regionName|region)\}/g, r) : zone
}

export interface ZonePlan {
  /** Private DNS zones to create, once each. */
  zones: string[]
  /** Public zones to conditionally forward to Azure DNS, once each. */
  forwarders: string[]
  /** Placeholders left to fill by hand. */
  placeholders: string[]
}

export function planZones(services: PrivateLinkService[], region = ''): ZonePlan {
  const uniq = (xs: string[]) => [...new Set(xs)].sort()
  const zones = uniq(services.flatMap((s) => s.zones).map((z) => fillRegion(z, region)))
  const forwarders = uniq(services.flatMap((s) => s.forwarders).map((z) => fillRegion(z, region)))
  return { zones, forwarders, placeholders: uniq([...zones, ...forwarders].flatMap(placeholdersIn)) }
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '')

/** Azure CLI that creates the zones and links each to one VNet, without auto-registration. */
export function zonesToCli(plan: ZonePlan, vnet: string): string {
  const v = safe(vnet) || 'vnet-hub'
  const lines = ['RG=my-dns-resource-group', `VNET_ID=$(az network vnet show --resource-group my-network-rg --name ${v} --query id --output tsv)`, '']
  for (const z of plan.zones) {
    lines.push(`az network private-dns zone create --resource-group "$RG" --name ${z}`)
    lines.push(
      `az network private-dns link vnet create --resource-group "$RG" --zone-name ${z} --name link-${v} --virtual-network "$VNET_ID" --registration-enabled false`,
    )
  }
  return `${lines.join('\n')}\n`
}
