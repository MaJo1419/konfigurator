# Anlagen-Konfigurator

Progressive Web App zur Projektierung von Industrieanlagen (2D/3D, Angebot, Zeichnung).
Läuft auf Microsoft Azure: Web-App (Static Web Apps), API (Container Apps), Datenbank (Azure SQL),
Dateiablage (Blob Storage), Anmeldung über Microsoft Entra ID. Es gibt zwei Umgebungen: Test und Produktiv.

## Aufbau

```
src/
  core/       Konfiguration, Router, Fehlertexte (keine Fachlogik)
  data/       einziger Zugriff auf die Datenbank (fs.ts → azure/compat.ts → API), Repos je Bereich
  domain/     Fachlogik ohne Oberfläche
  features/   je Fachfunktion ein Ordner
  render3d/   3D-Raum (three.js), Import-Werkzeuge
  ui/         gemeinsame Oberfläche und Styles
api/          API (Fastify + Kysely, Azure SQL oder Postgres), läuft als Docker-Container
infra/        Azure-Bauplan (Bicep) und Einrichtungsskripte
public/       statische Dateien, Hüllmodell-Werkzeug
.env.azure-test, .env.azure-prod   öffentliche Kennungen je Umgebung (keine Geheimnisse)
```

## Lokal starten

Voraussetzung: Node.js 24.

```bash
npm install
npm run dev:test      # App unter http://localhost:5173, spricht mit der Azure-Test-API
npm test              # Tests
npm run build         # Typen prüfen und bauen
```

`http://localhost:5173/` ist in der Entra-App als Rücksprung-Adresse eingetragen, die Anmeldung läuft wie im Test.

## Veröffentlichen

- Jede Änderung auf `main` geht automatisch nach Azure Test („Release Test“).
- Nach dem Prüfen: GitHub → Actions → „Freigabe Produktiv“ → Run workflow.
- Die Version steht in `package.json` (`appVersion`), je Veröffentlichung +0.001.

Die frühere Firebase-Fassung wurde mit Version 0.463 entfernt; die letzte Firebase-Version war 0.462.
