// Gibt der API-Identität (verwaltete Identität, kein Passwort) Zugriff auf die Datenbank.
// Aufruf: node grant-db.mjs <server> <datenbank> <zugriffstoken> <identitätsname> <clientId> [leserName leserObjectId]
// Optional: ein Mensch bekommt nur LESE-Zugriff (z. B. für den Abfrage-Editor im Azure-Portal).
// Läuft mit dem Deploy-Konto, das SQL-Administrator ist. Legt den Benutzer mit fester SID an,
// dafür braucht der SQL-Server keinen Verzeichnis-Lesezugriff.
import tedious from 'tedious';

const [server, database, token, name, clientId, viewerName, viewerOid] = process.argv.slice(2);
if (!server || !database || !token || !name || !clientId) { console.error('Argumente fehlen'); process.exit(2); }
if (!/^[A-Za-z0-9_-]+$/.test(name)) { console.error('Ungültiger Name'); process.exit(2); }

// GUID → SID (Bytereihenfolge wie bei SQL Server)
const le = (h) => h.match(/../g).reverse().join('');
function sidOf(guid) {
  const g = guid.replace(/-/g, '');
  if (!/^[0-9a-fA-F]{32}$/.test(g)) { console.error('Ungültige GUID'); process.exit(2); }
  return '0x' + le(g.slice(0, 8)) + le(g.slice(8, 12)) + le(g.slice(12, 16)) + g.slice(16);
}
const sid = sidOf(clientId);

let sql = `
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${name}')
  CREATE USER [${name}] WITH SID = ${sid}, TYPE = E;
ALTER ROLE db_datareader ADD MEMBER [${name}];
ALTER ROLE db_datawriter ADD MEMBER [${name}];
ALTER ROLE db_ddladmin ADD MEMBER [${name}];
`;
if (viewerName && viewerOid) {
  if (!/^[A-Za-z0-9_@.#-]+$/.test(viewerName)) { console.error('Ungültiger Leser-Name'); process.exit(2); }
  sql += `
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${viewerName}')
  CREATE USER [${viewerName}] WITH SID = ${sidOf(viewerOid)}, TYPE = E;
ALTER ROLE db_datareader ADD MEMBER [${viewerName}];
`;
}

const conn = new tedious.Connection({
  server,
  authentication: { type: 'azure-active-directory-access-token', options: { token } },
  options: { database, encrypt: true, connectTimeout: 90_000 },
});
conn.on('connect', (err) => {
  if (err) { console.error('Verbindung fehlgeschlagen:', err.message); process.exit(1); }
  conn.execSqlBatch(new tedious.Request(sql, (e) => {
    if (e) { console.error('Fehler:', e.message); process.exit(1); }
    console.log(`Zugriff für ${name} eingerichtet.`);
    conn.close();
  }));
});
conn.connect();
