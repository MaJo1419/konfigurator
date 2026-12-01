/**
 * Reiter „Bearbeitung“ (0.144, Animation A2): was macht diese Maschine mit dem Stamm?
 * Ab 0.145 ist das der Vorschlag, mit dem die Maschine in eine Anlage kommt – je Anlage änderbar (Animation → 📋 Maschinen).
 * Gespeichert wird als JSON in einem versteckten Feld, gelesen beim Speichern (readProcess).
 */
import type { Asset } from '@/domain/catalog';
import { cleanProcess, type ProcessDef, type ProcessStep } from '@/domain/simulation/process';
import { esc } from '@/ui/dom';
import { mountProcessEditor } from '@/ui/process-editor';

/**
 * Reiter zeigen: ab 0.147 bei jeder Maschine (nicht bei Maschinengruppen) – auch Einzüge können bearbeiten
 * (z. B. Spanereinzug = Eindrehen). Bis 0.146 nur bei Kategorie HM, das hat bei Basti nicht gepasst.
 */
export const showProcessTab = (_a: Asset) => true;

export function processTabHtml(a: Asset): string {
  return `<fieldset class="proc-tab" data-proc-tab>
    <legend>Bearbeitung</legend>
    <input type="hidden" name="process-json" value="${esc(JSON.stringify(a.process ?? { steps: [] }))}" />
    <p class="muted small">Was macht diese Maschine mit dem Stamm? Eine Maschine kann mehrere Funktionen haben. Jede sitzt an einer
      <b>Werkzeugebene</b>: Abstand vom Einlauf (<span class="port-key ins">Einfügepunkt YE</span>) in Förderrichtung, in mm.
      Das hier ist der <b>Vorschlag</b> für jede neue Anlage – in der Anlage selbst lässt es sich unter
      🪵 Animation → 📋 Maschinen für genau diese Anlage ändern.</p>
    <label class="proc-logx">Stammlage quer (X) ab Einfügepunkt YE, mm
      <input name="log-x" type="number" inputmode="decimal" step="any" placeholder="leer = Mitte der Maschine" value="${a.logX ?? ''}" /></label>
    <p class="muted small">Leer: Der Stamm läuft in der Animation durch die Mitte des Modells. Hat die Maschine auf einer Seite mehr Aufbau
      (Motoren, Bühne …), liegt diese Mitte daneben und der Stamm springt quer. Dann hier <b>0</b> eintragen: Der Stamm läuft genau
      durch den Einfügepunkt YE (oder einen anderen Wert, + = Richtung X).</p>
    <label class="proc-logx">Stammlage Höhe (Z) – Ausgleich in mm, + = höher
      <input name="log-z" type="number" inputmode="decimal" step="any" placeholder="leer = 0" value="${a.logZ ?? ''}" /></label>
    <p class="muted small">Liegt der Stamm in dieser Maschine zu hoch oder zu tief (Sprung nach oben/unten), hier den Unterschied eintragen,
      z. B. <b>-120</b> = 120 mm tiefer.</p>
    <div data-proc-editor></div>
  </fieldset>`;
}

export function bindProcess(form: HTMLFormElement): void {
  const root = form.querySelector<HTMLElement>('[data-proc-tab]');
  if (!root) return;
  const hidden = root.querySelector<HTMLInputElement>('[name=process-json]')!;
  let steps: ProcessStep[] = [];
  try { steps = cleanProcess(JSON.parse(hidden.value))?.steps ?? []; } catch { steps = []; }
  mountProcessEditor(root.querySelector<HTMLElement>('[data-proc-editor]')!, steps, (next, structural) => {
    hidden.value = JSON.stringify({ steps: next });
    // Hinzufügen/Entfernen ist ein Klick – als Änderung melden (Werte melden sich selbst über „input“)
    if (structural) form.dispatchEvent(new Event('input', { bubbles: true }));
  }, { preview: true });
}

/** Beim Speichern: Bearbeitung aus dem Formular (fehlt der Reiter = unverändert) */
export function readProcess(form: HTMLFormElement, before: ProcessDef | undefined): ProcessDef | undefined {
  const v = form.querySelector<HTMLInputElement>('[name=process-json]')?.value;
  if (v === undefined) return before;
  try { return cleanProcess(JSON.parse(v)); } catch { return before; }
}

/** 0.341 Beim Speichern: Stammlage quer (leer = Mitte der Maschine; fehlt das Feld = unverändert) */
export function readLogX(form: HTMLFormElement, before: number | undefined, name = 'log-x'): number | undefined {
  const el = form.querySelector<HTMLInputElement>(`[name=${name}]`);
  if (!el) return before;
  const t = el.value.trim().replace(',', '.');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 + 0 : before;
}
