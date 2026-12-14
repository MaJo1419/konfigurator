// Gibt der API-Identität (verwaltete Identität, kein Passwort) Zugriff auf die Datenbank.
// Aufruf: node grant-db.mjs <server> <datenbank> <zugriffstoken> <identitätsname> <clientId>
// Läuft mit dem Deploy-Konto, das SQL-Administrator ist. Legt den Benutzer mit fester SID an,
// dafür braucht der SQL-Server keinen Verzeichnis-Lesezugriff.
import tedious from 'tedious';

const [server, database, token, name, clientId] = process.argv.slice(2);
if (!server || !database || !token || !name || !clientId) { console.error('Argumente fehlen'); process.exit(2); }
if (!/^[A-Za-z0-9_-]+$/.test(name)) { console.error('Ungültiger Name'); process.exit(2); }

// GUID → SID (Bytereihenfolge wie bei SQL Server)
const g = clientId.replace(/-/g, '');
if (!/^[0-9a-fA-F]{32}$/.test(g)) { console.error('Ungültige clientId'); process.exit(2); }
const le = (h) => h.match(/../g).reverse().join('');
const sid = '0x' + le(g.slice(0, 8)) + le(g.slice(8, 12)) + le(g.slice(12, 16)) + g.slice(16);

const sql = `
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'${name}')
  CREATE USER [${name}] WITH SID = ${sid}, TYPE = E;
ALTER ROLE db_datareader ADD MEMBER [${name}];
ALTER ROLE db_datawriter ADD MEMBER [${name}];
ALTER ROLE db_ddladmin ADD MEMBER [${name}];
`;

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
