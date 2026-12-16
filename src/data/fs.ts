/**
 * Datenschicht-Fassade. Die Repos (projects-repo, catalog-repo …) holen collection, doc, getDoc, setDoc, onSnapshot,
 * writeBatch, runTransaction usw. von hier. Die Funktionen heißen und verhalten sich wie bei Firestore, laufen aber
 * gegen unsere API (src/data/azure/compat.ts) – so mussten die Repos beim Umzug von Firebase auf Azure nicht
 * umgeschrieben werden.
 */
import './backend';
export {
  azDb as db, collection, doc, query, orderBy, deleteField, serverTimestamp, Bytes,
  onSnapshot, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, runTransaction,
  connectionOk, onConnection,
} from './azure/compat';
