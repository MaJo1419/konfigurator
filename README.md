# Anlagen-Konfigurator

Progressive Web App zur Projektierung von Industrieanlagen.
Hosting, Datenbank (Firestore) und Dateispeicher (Storage) laufen über Firebase.

> Stand: technisches Grundgerüst, noch ohne Fachfunktionen und ohne Zugangskontrolle.

## Aufbau

```
src/
  core/       Konfiguration und app-weite Basis (keine Fachlogik)
  data/       einziger Zugriffspunkt auf Firebase (firebase.ts, collections.ts)
  features/   je Fachfunktion ein Ordner (folgt)
  ui/         gemeinsame Oberfläche und Styles
  main.ts     Einstieg, registriert den Service Worker (PWA)
public/       statische Dateien (Icon)
firebase.json, firestore.rules, storage.rules, firestore.indexes.json
```

## Lokal starten

Voraussetzungen: Node.js 20+, Firebase CLI (`npm i -g firebase-tools`).

```bash
npm install
cp .env.example .env          # Firebase-Werte eintragen oder VITE_USE_EMULATORS=true lassen
npm run emulators             # Terminal 1: lokale Firestore/Storage-Emulatoren
npm run dev                   # Terminal 2: App unter http://localhost:5173
```

## Auf Firebase veröffentlichen

1. In der Firebase-Konsole ein Projekt anlegen, Firestore und Storage aktivieren, eine Web-App registrieren.
2. Die Werte der Web-App in `.env` eintragen, `VITE_USE_EMULATORS=false`.
3. Projekt-ID in `.firebaserc` eintragen.
4. `firebase login`, dann `npm run deploy`.

## Sicherheit

`firestore.rules` und `storage.rules` sind vorerst offen (Phase 1). Vor echter Nutzung
wird Firebase Auth ergänzt und die Regeln werden eingeschränkt.
