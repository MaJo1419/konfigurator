# Azure-Bauplan (Bicep)

`main.bicep` legt eine komplette Umgebung an (Webseite, API-Container, Azure SQL, Blob-Ablage, Identität).
Eine Umgebung = eine Ressourcengruppe (`test` oder `prod`).

Manuell prüfen / ausführen:

    az deployment group what-if -g rg-konfigurator-test -f infra/main.bicep -p env=test sqlAdminObjectId=<ObjectId>
    az deployment group create  -g rg-konfigurator-test -f infra/main.bicep -p env=test sqlAdminObjectId=<ObjectId>

Normalerweise läuft das über `.github/workflows/azure-infra.yml` (nur von Hand startbar).

Für den Firmen-Umzug: dieselbe Datei im Firmen-Azure ausführen, dort eigene Ressourcengruppe und
Entra-Anmeldung eintragen (nur Mandant-ID/Client-ID/Datenbank-Verbindung ändern sich).
