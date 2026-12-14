import { BACKEND, azureConfig } from '@/core/config';
import { configureAzure } from './azure/compat';
import { getApiToken } from './azure/auth-azure';

/** Azure-Modus: Datenschicht mit API-Adresse und Anmelde-Token verbinden. Im Firebase-Modus passiert nichts. */
if (BACKEND === 'azure') configureAzure({ apiUrl: azureConfig.apiUrl, getToken: getApiToken });
