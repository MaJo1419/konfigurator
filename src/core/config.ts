/** Laufzeit-Konfiguration aus den Vite-Umgebungsvariablen (.env.azure-test / .env.azure-prod). */
export const azureConfig = {
  apiUrl: (import.meta.env.VITE_API_URL ?? '') as string,
  clientId: (import.meta.env.VITE_ENTRA_CLIENT_ID ?? '') as string,
  tenantId: (import.meta.env.VITE_ENTRA_TENANT_ID ?? '') as string,
};

/** Sind API-Adresse und Microsoft-Anmeldung (Entra) eingetragen? */
export const isConfigured = Boolean(azureConfig.apiUrl && azureConfig.clientId && azureConfig.tenantId);
