# Konfigurator – Microsoft-Anmeldung einrichten (einmalig, in der Azure Cloud Shell / Bash)
# Legt in deinem Entra ID die App "Konfigurator" an, mit den Rollen admin / editor / reader,
# und gibt dir selbst die Rolle admin. Mehrfaches Ausführen ist unschädlich.
SWA=witty-cliff-00224f210.4.azurestaticapps.net
ADMIN_ID=7d1e5a60-3c1b-4a55-9a0e-0b6a1f3c2d01
EDITOR_ID=7d1e5a60-3c1b-4a55-9a0e-0b6a1f3c2d02
READER_ID=7d1e5a60-3c1b-4a55-9a0e-0b6a1f3c2d03
SCOPE_ID=7d1e5a60-3c1b-4a55-9a0e-0b6a1f3c2d04
TENANT=$(az account show --query tenantId -o tsv)

# Falls ein früherer Lauf aus Versehen die App "konfigurator-deploy" verändert hat: zurücksetzen
DEPLOY=b3a03fe1-2252-4020-a80a-f9c92b7b8439
if [ -n "$(az ad app show --id $DEPLOY --query "appRoles[0].id" -o tsv 2>/dev/null)" ]; then
  echo "0/4 Versehentliche Änderung an konfigurator-deploy zurücksetzen ..."
  DOID=$(az ad app show --id $DEPLOY --query id -o tsv); DSP=$(az ad sp show --id $DEPLOY --query id -o tsv)
  for A in $(az rest --method GET --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$DSP/appRoleAssignedTo" --query "value[].id" -o tsv); do
    az rest --method DELETE --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$DSP/appRoleAssignedTo/$A" -o none
  done
  az rest --method PATCH --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$DSP" --headers "Content-Type=application/json" --body '{"appRoleAssignmentRequired":false}' -o none
  az rest --method PATCH --uri "https://graph.microsoft.com/v1.0/applications/$DOID" --headers "Content-Type=application/json" --body '{"appRoles":[{"allowedMemberTypes":["User"],"description":"Alles, auch Katalog und Einstellungen ändern","displayName":"Admin","id":"7d1e5a60-3c1b-4a55-9a0e-0b6a1f3c2d01","isEnabled":false,"value":"admin"},{"allowedMemberTypes":["User"],"description":"Anlagen bearbeiten","displayName":"Bearbeiter","id":"7d1e5a60-3c1b-4a55-9a0e-0b6a1f3c2d02","isEnabled":false,"value":"editor"},{"allowedMemberTypes":["User"],"description":"Nur lesen","displayName":"Leser","id":"7d1e5a60-3c1b-4a55-9a0e-0b6a1f3c2d03","isEnabled":false,"value":"reader"}],"api":{"oauth2PermissionScopes":[{"id":"7d1e5a60-3c1b-4a55-9a0e-0b6a1f3c2d04","adminConsentDescription":"x","adminConsentDisplayName":"x","userConsentDescription":"x","userConsentDisplayName":"x","isEnabled":false,"type":"User","value":"access_as_user"}]}}' -o none
  az rest --method PATCH --uri "https://graph.microsoft.com/v1.0/applications/$DOID" --headers "Content-Type=application/json" --body '{"identifierUris":[],"appRoles":[],"api":{"requestedAccessTokenVersion":null,"oauth2PermissionScopes":[]},"spa":{"redirectUris":[]}}' -o none
fi

echo "1/4 App anlegen ..."
APPID=$(az ad app list --display-name Konfigurator --query "[?displayName=='Konfigurator'].appId | [0]" -o tsv)
[ -z "$APPID" ] && APPID=$(az ad app create --display-name Konfigurator --sign-in-audience AzureADMyOrg --query appId -o tsv)
OID=$(az ad app show --id $APPID --query id -o tsv)

echo "2/4 Rollen, Zugriffsbereich und Rücksprung-Adressen eintragen ..."
cat > /tmp/konf-app.json <<JSON
{
  "appRoles": [
    {"allowedMemberTypes":["User"],"description":"Alles, auch Katalog und Einstellungen ändern","displayName":"Admin","id":"$ADMIN_ID","isEnabled":true,"value":"admin"},
    {"allowedMemberTypes":["User"],"description":"Anlagen bearbeiten","displayName":"Bearbeiter","id":"$EDITOR_ID","isEnabled":true,"value":"editor"},
    {"allowedMemberTypes":["User"],"description":"Nur lesen","displayName":"Leser","id":"$READER_ID","isEnabled":true,"value":"reader"}
  ],
  "api": {
    "requestedAccessTokenVersion": 2,
    "oauth2PermissionScopes": [
      {"id":"$SCOPE_ID","adminConsentDescription":"Konfigurator im Namen des Benutzers verwenden","adminConsentDisplayName":"Konfigurator verwenden","userConsentDescription":"Konfigurator in deinem Namen verwenden","userConsentDisplayName":"Konfigurator verwenden","isEnabled":true,"type":"User","value":"access_as_user"}
    ]
  },
  "spa": {"redirectUris":["https://$SWA/","http://localhost:5173/"]}
}
JSON
az rest --method PATCH --uri "https://graph.microsoft.com/v1.0/applications/$OID" --headers "Content-Type=application/json" --body @/tmp/konf-app.json
az ad app update --id $APPID --identifier-uris "api://$APPID"

echo "3/4 Anmeldung nur für zugewiesene Personen ..."
az ad sp show --id $APPID -o none 2>/dev/null || az ad sp create --id $APPID -o none
SPID=$(az ad sp show --id $APPID --query id -o tsv)
az rest --method PATCH --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$SPID" --headers "Content-Type=application/json" --body '{"appRoleAssignmentRequired":true}'

echo "4/4 Dir die Rolle admin geben ..."
ME=$(az ad signed-in-user show --query id -o tsv)
az rest --method POST --uri "https://graph.microsoft.com/v1.0/servicePrincipals/$SPID/appRoleAssignedTo" --headers "Content-Type=application/json" --body "{\"principalId\":\"$ME\",\"resourceId\":\"$SPID\",\"appRoleId\":\"$ADMIN_ID\"}" -o none 2>&1 | grep -v "already exists" 

echo ""
echo "===== FERTIG - diese Zeile an Claude schicken ====="
echo "ENTRA_CLIENT_ID=$APPID   (Mandant: $TENANT)"
