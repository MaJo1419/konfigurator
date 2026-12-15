import { DefaultAzureCredential } from '@azure/identity';
import { BlobServiceClient } from '@azure/storage-blob';

/** Ablage für große Dateiteile (Modell-/Hintergrund-Chunks). Austauschbar wie die Datenbank. */
export interface BlobStore {
  put(key: string, text: string): Promise<void>;
  get(key: string): Promise<string | null>;
  delete(key: string): Promise<void>;
}

/** Nur im Speicher: für Tests und lokale Entwicklung */
export class MemoryBlobStore implements BlobStore {
  readonly items = new Map<string, string>();
  async put(key: string, text: string) { this.items.set(key, text); }
  async get(key: string) { return this.items.get(key) ?? null; }
  async delete(key: string) { this.items.delete(key); }
}

/** Azure Blob Storage, Anmeldung mit der verwalteten Identität der API (kein Schlüssel) */
export class AzureBlobStore implements BlobStore {
  private container;
  constructor(accountUrl: string, containerName: string, clientId?: string) {
    const cred = new DefaultAzureCredential(clientId ? { managedIdentityClientId: clientId } : {});
    this.container = new BlobServiceClient(accountUrl, cred).getContainerClient(containerName);
  }
  async put(key: string, text: string) {
    const b = this.container.getBlockBlobClient(key);
    const buf = Buffer.from(text, 'utf8');
    await b.uploadData(buf, { blobHTTPHeaders: { blobContentType: 'application/json' } });
  }
  async get(key: string) {
    try { return (await this.container.getBlockBlobClient(key).downloadToBuffer()).toString('utf8'); }
    catch (e) { if ((e as { statusCode?: number }).statusCode === 404) return null; throw e; }
  }
  async delete(key: string) { await this.container.getBlockBlobClient(key).deleteIfExists(); }
}

export function blobStoreFromEnv(env: NodeJS.ProcessEnv = process.env): BlobStore | undefined {
  if (!env.BLOB_ACCOUNT_URL) return undefined;
  return new AzureBlobStore(env.BLOB_ACCOUNT_URL, env.BLOB_CONTAINER ?? 'files', env.AZURE_CLIENT_ID);
}
