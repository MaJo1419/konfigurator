import { azureConfig } from '@/core/config';
import { configureAzure } from './azure/compat';
import { getApiToken } from './azure/auth-azure';

/** Datenschicht mit API-Adresse und Anmelde-Token verbinden (läuft einmal beim ersten Import von fs.ts). */
configureAzure({ apiUrl: azureConfig.apiUrl, getToken: getApiToken });
