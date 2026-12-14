// Konfigurator – Azure-Umgebung (Bauplan). Wird je Umgebung (test / prod) mit eigenen Namen ausgeführt.
// Die Firmen-IT kann dieselbe Datei in ihrem Azure-Bereich ausführen – nur die Parameter ändern sich.
targetScope = 'resourceGroup'

@description('Kurzname der Umgebung, z. B. test oder prod')
@allowed(['test', 'prod'])
param env string

param location string = resourceGroup().location

@description('Ort der Datenbank (Deutschland und Nordeuropa nehmen für neue Konten derzeit keine neuen SQL-Server an)')
param sqlLocation string = 'francecentral'

@description('Ort der Webseiten-Verwaltungsdaten (Inhalt wird weltweit ausgeliefert; westeurope nimmt für neue Konten derzeit nicht an)')
param swaLocation string = 'centralus'

@description('Objekt-ID des Kontos, das Datenbank-Administrator ist (hier: das Deploy-Konto, damit die Pipeline Tabellen anlegen kann)')
param sqlAdminObjectId string
param sqlAdminName string = 'konfigurator-deploy'

@description('Client-ID der Entra-App „Konfigurator“. Leer = die API lässt niemanden herein (Sperre).')
param entraClientId string = ''

@description('Container-Bild der API. Anfangs ein Platzhalter, später das echte Bild.')
param apiImage string = 'mcr.microsoft.com/k8se/quickstart:latest'

var token = toLower(uniqueString(resourceGroup().id))
var prefix = 'konf-${env}'
var tags = { app: 'konfigurator', env: env }

// ---------- Identität der API (kein Passwort nötig) ----------
resource apiIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-api-id'
  location: location
  tags: tags
}

// ---------- Ablage für 3D-Modelle, Bilder, PDFs ----------
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: 'konf${env}${take(token, 10)}'
  location: location
  tags: tags
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    allowBlobPublicAccess: false
    allowSharedKeyAccess: false
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    deleteRetentionPolicy: { enabled: true, days: 14 }
    containerDeleteRetentionPolicy: { enabled: true, days: 14 }
  }
}

resource filesContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'files'
}

// Rolle "Storage Blob Data Contributor" für die API-Identität
resource blobRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, apiIdentity.id, 'blob-contributor')
  scope: storage
  properties: {
    principalId: apiIdentity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'ba92f5b4-2d11-453d-a403-e96b0029c9fe')
  }
}

// ---------- Datenbank (Azure SQL, dauerhaft gratis im Gratis-Kontingent) ----------
resource sql 'Microsoft.Sql/servers@2023-08-01-preview' = {
  name: '${prefix}-sql-${take(token, 6)}-${sqlLocation}'
  location: sqlLocation
  tags: tags
  properties: {
    minimalTlsVersion: '1.2'
    publicNetworkAccess: 'Enabled'
    administrators: {
      administratorType: 'ActiveDirectory'
      principalType: 'Application'
      login: sqlAdminName
      sid: sqlAdminObjectId
      tenantId: subscription().tenantId
      azureADOnlyAuthentication: true
    }
  }
}

// Zugriff aus Azure-Diensten (API) erlauben
resource sqlAzureAccess 'Microsoft.Sql/servers/firewallRules@2023-08-01-preview' = {
  parent: sql
  name: 'AllowAzureServices'
  properties: { startIpAddress: '0.0.0.0', endIpAddress: '0.0.0.0' }
}

resource db 'Microsoft.Sql/servers/databases@2023-08-01-preview' = {
  parent: sql
  name: 'konfigurator'
  location: sqlLocation
  tags: tags
  sku: { name: 'GP_S_Gen5_2', tier: 'GeneralPurpose', family: 'Gen5', capacity: 2 }
  properties: {
    useFreeLimit: true
    freeLimitExhaustionBehavior: 'AutoPause' // lieber pausieren als Geld kosten
    autoPauseDelay: 60
    minCapacity: json('0.5')
    maxSizeBytes: 34359738368 // 32 GB
    requestedBackupStorageRedundancy: 'Local'
    zoneRedundant: false
  }
}

// Automatische Sicherung: Wiederherstellung zu einem früheren Zeitpunkt (bis 14 Tage zurück)
resource dbBackup 'Microsoft.Sql/servers/databases/backupShortTermRetentionPolicies@2023-08-01-preview' = {
  parent: db
  name: 'default'
  properties: { retentionDays: 14, diffBackupIntervalInHours: 12 }
}

// ---------- API (Docker-Container, schläft bei Nichtnutzung) ----------
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${prefix}-logs'
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
    workspaceCapping: { dailyQuotaGb: json('0.1') }
  }
}

resource acaEnv 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${prefix}-env'
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
  }
}

resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${prefix}-api'
  location: location
  tags: tags
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${apiIdentity.id}': {} }
  }
  properties: {
    managedEnvironmentId: acaEnv.id
    configuration: {
      ingress: {
        external: true
        targetPort: 8080
        allowInsecure: false
        corsPolicy: {
          allowedOrigins: ['https://${swa.properties.defaultHostname}', 'http://localhost:5173']
          allowedMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
          allowedHeaders: ['*']
        }
      }
    }
    template: {
      containers: [
        {
          name: 'api'
          image: apiImage
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
          env: [
            { name: 'APP_ENV', value: env }
            { name: 'PORT', value: '8080' }
            { name: 'AUTH_MODE', value: empty(entraClientId) ? 'lockdown' : 'entra' } // ohne Entra-App kommt niemand rein
            { name: 'ENTRA_TENANT_ID', value: subscription().tenantId }
            { name: 'ENTRA_CLIENT_ID', value: entraClientId }
            { name: 'ALLOWED_ORIGINS', value: 'https://${swa.properties.defaultHostname}' }
            { name: 'DB_KIND', value: 'mssql' } // austauschbar: mssql oder postgres
            { name: 'DB_SERVER', value: sql.properties.fullyQualifiedDomainName }
            { name: 'DB_NAME', value: db.name }
            { name: 'AZURE_CLIENT_ID', value: apiIdentity.properties.clientId }
            { name: 'BLOB_ACCOUNT_URL', value: storage.properties.primaryEndpoints.blob }
            { name: 'BLOB_CONTAINER', value: filesContainer.name }
          ]
        }
      ]
      // genau eine Instanz: die API merkt sich die letzte Änderungsnummer im Speicher (siehe api/src/store.ts)
      scale: { minReplicas: 0, maxReplicas: 1 }
    }
  }
}

// ---------- Webseite (PWA) ----------
resource swa 'Microsoft.Web/staticSites@2023-12-01' = {
  name: '${prefix}-web-${take(token, 6)}'
  location: swaLocation
  tags: tags
  sku: { name: 'Free', tier: 'Free' }
  properties: {}
}

output webHost string = swa.properties.defaultHostname
output webName string = swa.name
output apiHost string = api.properties.configuration.ingress.fqdn
output sqlServer string = sql.properties.fullyQualifiedDomainName
output sqlServerName string = sql.name
output dbName string = db.name
output storageAccount string = storage.name
output apiIdentityName string = apiIdentity.name
