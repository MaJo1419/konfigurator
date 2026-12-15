import { errorText } from '@/core/errors';
import { currentUserName, isReader } from '@/data/auth';
import {
  acceptRequest, acquireLock, clearRequest, declineRequest, dropLock, heartbeatLock, isLockActive, releaseLock,
  requestLock, watchLock, LOCK_HEARTBEAT_MS, LOCK_REQUEST_MS, type Lock,
} from '@/data/locks-repo';
import { openDialog } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';
import { navigate } from '@/core/router';

/**
 * 0.128 Soft Lock: Wer eine Anlage öffnet, bekommt die Sperre (Firestore `locks/<Anlagen-ID>`), sofern niemand sonst
 * sie gerade bearbeitet. Alle anderen sehen die Anlage im Lesemodus (live) und können das Übernehmen anfragen.
 * Alle Fenster eines Browsers zählen als dieselbe Person (z. B. „In neuem Fenster öffnen“ für den zweiten Bildschirm).
 */
export type LockMode = 'edit' | 'read';

const CLIENT_KEY = 'konfigurator.browser-id';
const NAME_KEY = 'konfigurator.name';

let memId = '';
/** Kennung dieses Browsers (bleibt gespeichert) */
export function clientId(): string {
  try {
    let id = localStorage.getItem(CLIENT_KEY);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(CLIENT_KEY, id); }
    return id;
  } catch {
    return (memId ||= crypto.randomUUID());
  }
}
export function storedName(): string {
  try { return localStorage.getItem(NAME_KEY)?.trim() ?? ''; } catch { return ''; }
}
export function setMyName(name: string): void {
  try { localStorage.setItem(NAME_KEY, name.trim()); } catch { /* egal */ }
}
/** Name, den die anderen sehen: Anzeigename aus der Anmeldung, sonst der hier eingegebene, sonst „Jemand“ */
export function myName(): string {
  return currentUserName() || storedName() || 'Jemand';
}
/** 0.200 (Basti): Name ist Pflicht. Später kommt er aus dem Anmeldenamen (eigene Konten), dann entfällt die Frage. */
export const hasName = () => !!(currentUserName() || storedName());

/** Einmal je Browser nach dem Namen fragen; false = ohne Namen geschlossen */
function askName(): Promise<boolean> {
  if (hasName()) return Promise.resolve(true);
  return new Promise((resolve) => {
    const dlg = openDialog({
      title: 'Wie heißt du?',
      body: `<p>Damit die anderen sehen, wer eine Anlage gerade bearbeitet (z. B. „Max bearbeitet diese Anlage gerade“).</p>
        <label>Dein Name <input name="name" maxlength="40" autocomplete="given-name" /></label>
        <p class="muted small">Pflichtfeld. Wird in diesem Browser gemerkt, ändern kannst du ihn später im 👁-Menü.</p>`,
      submitLabel: 'Weiter',
      onSubmit: (form) => {
        const n = String(new FormData(form).get('name') ?? '').trim();
        if (!n) throw new Error('Bitte deinen Namen eingeben – ohne Namen lässt sich keine Anlage öffnen.');
        setMyName(n);
      },
      onClose: () => resolve(hasName()),
    });
    setTimeout(() => dlg.querySelector<HTMLInputElement>('input[name=name]')?.focus(), 0);
  });
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** kleines Fenster mit eigenen Knöpfen (wie openDialog, aber ohne Formular) */
function choiceDialog(o: { title: string; body: string; buttons: { label: string; primary?: boolean; onClick: () => void }[]; onCancel: () => void }) {
  const dlg = document.createElement('dialog');
  dlg.className = 'dlg lock-dlg';
  dlg.innerHTML = `
    <header class="dlg-head"><h2>${esc(o.title)}</h2><button type="button" class="icon-btn" data-x aria-label="Schließen">✕</button></header>
    <div class="dlg-body" data-body>${o.body}</div>
    <footer class="dlg-foot"><span class="spacer"></span>${o.buttons.map((b, i) => `<button type="button" class="btn${b.primary ? ' primary-inline' : ''}" data-b="${i}">${esc(b.label)}</button>`).join('')}</footer>`;
  document.body.append(dlg);
  let closed = false;
  const close = () => { if (closed) return; closed = true; dlg.close(); dlg.remove(); };
  dlg.querySelector('[data-x]')!.addEventListener('click', () => { close(); o.onCancel(); });
  dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(); o.onCancel(); });
  dlg.querySelectorAll<HTMLButtonElement>('[data-b]').forEach((b) => b.addEventListener('click', () => { close(); o.buttons[Number(b.dataset.b)].onClick(); }));
  dlg.showModal();
  return { el: dlg, close, get closed() { return closed; } };
}
type Choice = ReturnType<typeof choiceDialog>;

export interface SoftLock {
  mode(): LockMode;
  /** Name geändert: gleich an die Sperre weitergeben */
  nameChanged(): void;
  stop(): void;
}

export function startSoftLock(o: {
  projectId: string;
  /** hier kommt das Banner hinein */
  host: HTMLElement;
  onMode(mode: LockMode): void;
  /** noch nicht gespeicherte Änderungen jetzt speichern (vor dem Übergeben) */
  flush(): Promise<void>;
  /**
   * 0.200 (aus der Übersicht): 'read' = gleich im Lesemodus öffnen, ohne die Sperre zu holen (stört niemanden);
   * 'ask' = ist die Anlage belegt, gleich das Übernehmen anfragen (ohne Rückfrage-Fenster)
   */
  start?: 'read' | 'ask';
}): SoftLock {
  const me = clientId();
  const pid = o.projectId;
  let mode: LockMode = 'edit';
  let stopped = false;
  let lock: Lock | null = null;
  /** Name der Person, die zuletzt bearbeitet hat (für „Max hat die Anlage geschlossen“) */
  let lastUser = '';
  /** eigene laufende Anfrage (Zeit, zu der sie gestellt wurde, nach eigener Uhr) */
  let myReq: number | null = null;
  /** Hinweis im Banner (z. B. „Anfrage wurde abgelehnt.“) */
  let note = '';
  /** eingehende Anfrage: Fenster und wann wir sie zuerst gesehen haben */
  let incoming: { fromId: string; at: number; seen: number; dlg: Choice } | null = null;
  let busyDlg: Choice | null = null;
  /** wir haben die Anlage gerade selbst abgegeben (kein „wurde übernommen“-Hinweis) */
  let handedOver = false;
  let reacquiring = false;
  const baseTitle = document.title;

  const banner = document.createElement('div');
  banner.className = 'lock-banner';
  banner.setAttribute('role', 'status');
  banner.hidden = true;
  o.host.append(banner);
  banner.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-lock-act]')?.dataset.lockAct;
    if (a === 'ask') void ask();
    else if (a === 'take') void take();
  });

  // 0.457: Rolle „Leser“ – immer Lesemodus, keine Sperre holen, kein Übernehmen
  if (isReader()) {
    banner.hidden = false;
    banner.innerHTML = '<span class="lock-tag">👁 Nur lesen</span><span class="lock-text">Du hast die Rolle „Leser“: Du kannst die Anlage ansehen (3D und Zeichnung), aber nichts ändern.</span>';
    mode = 'read';
    setTimeout(() => { if (!stopped) o.onMode('read'); }, 0);
    return { mode: () => 'read', nameChanged() { /* kein Name nötig */ }, stop() { stopped = true; banner.remove(); } };
  }

  const setMode = (m: LockMode) => {
    if (mode === m) { render(); return; }
    mode = m;
    o.onMode(m);
    render();
  };

  function render() {
    if (stopped) return;
    if (mode === 'edit') { banner.hidden = true; return; }
    banner.hidden = false;
    const active = isLockActive(lock) && lock.holder !== me;
    let html: string;
    if (active) {
      const who = `<b>${esc(lock!.user || 'Jemand')}</b> bearbeitet diese Anlage gerade (seit ${hhmm(lock!.since)}).`;
      const left = myReq !== null ? Math.max(0, Math.ceil((myReq + LOCK_REQUEST_MS - Date.now()) / 1000)) : 0;
      const act = myReq !== null
        ? `<span class="lock-wait">Anfrage gesendet – warte auf Antwort … ${left} s</span>`
        : `<button type="button" class="btn" data-lock-act="ask">Übernehmen anfragen</button>`;
      html = `<span class="lock-tag">🔓 Lesemodus</span><span class="lock-text">${who}${note ? `<br /><em>${esc(note)}</em>` : ''}</span>${act}`;
    } else {
      const who = lastUser || lock?.user || '';
      const why = lock && lock.holder !== me
        ? `${esc(who || 'Jemand')} hat die Anlage seit über 10 Minuten nicht mehr bearbeitet — du kannst jetzt bearbeiten.`
        : lock?.holder === me ? 'Du bearbeitest die Anlage schon in einem anderen Fenster.'
        : who ? `${esc(who)} hat die Anlage geschlossen — du kannst jetzt bearbeiten.` : 'Die Anlage ist frei — du kannst sie bearbeiten.';
      html = `<span class="lock-tag free">🔒 Lesemodus</span><span class="lock-text">${why}</span>`
        + `<button type="button" class="btn primary-inline" data-lock-act="take">Bearbeiten übernehmen</button>`;
    }
    if (banner.innerHTML !== html) banner.innerHTML = html;
  }

  /** Sperre holen; null = geklappt, sonst die fremde Sperre */
  async function tryAcquire(): Promise<Lock | null | 'error'> {
    try { return await acquireLock(pid, me, myName()); } catch (e) { console.warn('Soft Lock: Sperre nicht möglich', e); return 'error'; }
  }

  async function take() {
    note = '';
    const r = await tryAcquire();
    if (stopped) return;
    if (r === null || r === 'error') { toast('Du kannst die Anlage jetzt bearbeiten.'); setMode('edit'); return; }
    lock = r;
    toast(`${r.user || 'Jemand'} war schneller und bearbeitet die Anlage jetzt.`, 'err');
    render();
  }

  async function ask() {
    note = '';
    let ok = false;
    try { ok = await requestLock(pid, me, myName()); } catch (e) { toast(`Anfrage nicht möglich: ${errorText(e)}`, 'err'); return; }
    if (stopped) return;
    if (!ok) {
      if (!isLockActive(lock)) { void take(); return; }
      note = 'Es läuft gerade schon eine andere Anfrage. Bitte gleich noch einmal versuchen.';
      render();
      return;
    }
    myReq = Date.now();
    render();
  }

  function showBusy(l: Lock) {
    busyDlg?.close();
    busyDlg = choiceDialog({
      title: 'Anlage wird gerade bearbeitet',
      body: `<p><b>${esc(l.user || 'Jemand')}</b> bearbeitet diese Anlage gerade (seit ${hhmm(l.since)}).</p>
        <p class="muted small">„Nur lesen“: du siehst alles live mit, kannst aber nichts ändern. „Übernehmen anfragen“: ${esc(l.user || 'Jemand')} bekommt eine Frage und kann dir die Anlage überlassen.</p>`,
      buttons: [
        { label: 'Nur lesen', onClick: () => { busyDlg = null; } },
        { label: 'Übernehmen anfragen', primary: true, onClick: () => { busyDlg = null; void ask(); } },
      ],
      onCancel: () => { busyDlg = null; },
    });
  }

  function closeIncoming() {
    incoming?.dlg.close();
    incoming = null;
    document.title = baseTitle;
  }

  function showIncoming(l: Lock) {
    const r = l.request!;
    if (incoming && incoming.fromId === r.fromId && incoming.at === r.at) return;
    closeIncoming();
    const from = r.from || 'Jemand';
    const dlg = choiceDialog({
      title: 'Anfrage zur Übernahme',
      body: `<p><b>${esc(from)}</b> möchte die Anlage übernehmen.</p>
        <p class="lock-count"><span data-count>60</span> s – danach läuft die Anfrage ab und du bearbeitest weiter.</p>
        <p class="muted small">Annehmen: deine Änderungen werden gespeichert, du wechselst in den Lesemodus und ${esc(from)} kann bearbeiten.</p>`,
      buttons: [
        { label: 'Ablehnen', onClick: () => { closeIncoming(); void declineRequest(pid, me, r.fromId).catch(() => {}); } },
        { label: 'Annehmen', primary: true, onClick: () => { closeIncoming(); void accept(r.fromId, from); } },
      ],
      onCancel: () => { closeIncoming(); void declineRequest(pid, me, r.fromId).catch(() => {}); },
    });
    incoming = { fromId: r.fromId, at: r.at, seen: Date.now(), dlg };
    document.title = `🔔 ${from} fragt · ${baseTitle}`;
    tick();
  }

  async function accept(fromId: string, from: string) {
    // zuerst nichts mehr ändern lassen, dann speichern, dann übergeben
    handedOver = true;
    lastUser = from;
    setMode('read');
    try {
      await o.flush();
      const ok = await acceptRequest(pid, me, fromId);
      if (!ok) { handedOver = false; toast('Die Anfrage war schon abgelaufen – du bearbeitest weiter.'); setMode('edit'); return; }
      toast(`${from} bearbeitet die Anlage jetzt. Du bist im Lesemodus.`);
    } catch (e) {
      handedOver = false;
      toast(`Übergeben hat nicht geklappt: ${errorText(e)}`, 'err');
      setMode('edit');
    }
  }

  async function reacquire() {
    if (reacquiring) return;
    reacquiring = true;
    const r = await tryAcquire();
    reacquiring = false;
    if (stopped || mode !== 'edit') return;
    if (r && r !== 'error') {
      lock = r;
      lastUser = r.user;
      toast(`${r.user || 'Jemand'} hat die Anlage übernommen (deine Sitzung war abgelaufen). Du bist im Lesemodus.`, 'err');
      setMode('read');
    }
  }

  function onLock(l: Lock | null) {
    if (stopped) return;
    lock = l;
    if (isLockActive(l) && l.holder !== me) lastUser = l.user;
    if (mode === 'edit') {
      if (!l || (l.holder !== me && !isLockActive(l))) { void reacquire(); return; }
      if (l.holder !== me) {
        closeIncoming();
        if (!handedOver) toast(`${l.user || 'Jemand'} hat die Anlage übernommen. Du bist im Lesemodus.`, 'err');
        setMode('read');
        return;
      }
      const r = l.request;
      if (r && r.fromId !== me && !r.answer && Math.abs(Date.now() - r.at) < 300_000) showIncoming(l);
      else if (incoming) closeIncoming();
      return;
    }
    // Lesemodus
    if (l && l.holder === me && myReq !== null) {
      myReq = null; note = ''; handedOver = false;
      busyDlg?.close(); busyDlg = null;
      toast('Anfrage angenommen – du kannst die Anlage jetzt bearbeiten.');
      setMode('edit');
      return;
    }
    if (myReq !== null) {
      if (l?.request?.fromId === me && l.request.answer === 'declined') {
        myReq = null;
        note = 'Anfrage wurde abgelehnt.';
        toast('Anfrage wurde abgelehnt.', 'err');
        void clearRequest(pid, me).catch(() => {});
      } else if (!isLockActive(l)) myReq = null; // sonst läuft die Anfrage bis Antwort oder Ablauf (60 s)
    }
    if (!isLockActive(l)) { busyDlg?.close(); busyDlg = null; }
    render();
  }

  /** jede Sekunde: Countdowns, Ablauf der eigenen Anfrage, abgelaufene Sperre */
  function tick() {
    if (stopped) return;
    if (incoming) {
      const left = Math.max(0, Math.ceil((incoming.seen + LOCK_REQUEST_MS - Date.now()) / 1000));
      const c = incoming.dlg.el.querySelector('[data-count]');
      if (c) c.textContent = String(left);
      if (!left) closeIncoming();
    }
    if (myReq !== null && Date.now() - myReq >= LOCK_REQUEST_MS) {
      myReq = null;
      note = 'Keine Antwort – die Anfrage ist abgelaufen.';
      toast('Keine Antwort – die Anfrage ist abgelaufen. Du bleibst im Lesemodus.');
      void clearRequest(pid, me).catch(() => {});
    }
    render();
  }
  const tickTimer = window.setInterval(tick, 1000);

  const beat = () => { if (mode === 'edit' && !stopped) void heartbeatLock(pid, me, myName()).catch(() => {}); };
  const beatTimer = window.setInterval(beat, LOCK_HEARTBEAT_MS);
  // nach dem Aufwachen (Laptop zu, anderer Tab) gleich melden
  const onVisible = () => { if (document.visibilityState === 'visible') beat(); };
  document.addEventListener('visibilitychange', onVisible);
  // Fenster zu oder neu laden: Sperre sofort freigeben (eine einfache Löschung kommt am ehesten noch durch)
  const onHide = () => { if (mode === 'edit' && lock?.holder === me) void dropLock(pid).catch(() => {}); };
  window.addEventListener('pagehide', onHide);

  let unwatch: (() => void) | null = null;
  void (async () => {
    if (!(await askName())) {
      if (!stopped) { toast('Ohne Namen lässt sich keine Anlage öffnen.', 'err'); navigate('/konfigurator'); }
      return;
    }
    if (stopped) return;
    if (o.start === 'read') {
      // nur lesen: die Sperre bleibt, wie sie ist
      setMode('read');
    } else {
      const r = await tryAcquire();
      if (stopped) return;
      if (r && r !== 'error') {
        lock = r;
        lastUser = r.user;
        setMode('read');
        if (o.start === 'ask') void ask(); else showBusy(r);
      }
    }
    unwatch = watchLock(pid, onLock, (e) => console.warn('Soft Lock: Beobachten nicht möglich', e));
  })();

  return {
    mode: () => mode,
    nameChanged: () => beat(),
    stop() {
      if (stopped) return;
      stopped = true;
      clearInterval(tickTimer);
      clearInterval(beatTimer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('pagehide', onHide);
      unwatch?.();
      closeIncoming();
      busyDlg?.close();
      banner.remove();
      if (mode === 'edit') void releaseLock(pid, me).catch(() => {});
      else if (myReq !== null) void clearRequest(pid, me).catch(() => {});
    },
  };
}
