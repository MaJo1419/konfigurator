/**
 * 0.317 (Basti): Halle, Sicherheitszaun, Übergänge/Laufwege und Hintergründe wandern in die Seitenleiste –
 * genauso wie Positionen und Kapa: Icon an der Leiste (Maus darüber = kurz zeigen, Klicken = offen lassen),
 * schwebende Karte über dem 3D, mehrere gleichzeitig offen, ⧉ abdocken auf ein eigenes Fenster (zweiter Bildschirm).
 *
 * Die Fenster selbst bleiben, wie sie sind (sie zeigen/verstecken sich über ihren Knopf oben und `pop.hidden`).
 * Hier wird nur ihr Element in eine Seitenleisten-Karte gesteckt und beides im Gleichlauf gehalten:
 *  - Karte auf/zu (Leiste, Knopf oben, Radialmenü, Esc, Klick ins 3D) → Fenster auf/zu
 *  - Fenster macht sich selbst auf/zu (z. B. ⚙ in der Positionsliste, Zaun zeichnen) → Karte auf/zu
 */
import { esc } from '@/ui/dom';
import { dockHeadButtons, type SideDock } from './side-dock';

export function dockPopPanel(dock: SideDock, o: {
  id: string;
  label: string;
  icon: string;
  /** das Fenster des Bausteins (.bd-pop) */
  pop: HTMLElement;
  /** sein Knopf oben in der Leiste – klappt das Fenster um */
  button: HTMLButtonElement;
  /** Breite der Karte (ohne die +60 px, die jede Karte bekommt) */
  width: number;
  popWidth?: number;
  busy?(): boolean;
}): () => void {
  const wrap = document.createElement('section');
  wrap.className = `plant-pos pop-side pop-side-${o.id}`;
  wrap.setAttribute('aria-label', o.label);
  wrap.style.setProperty('--pw', `${o.width}px`);
  wrap.innerHTML = `<div class="pos-panel pop-sidepanel">
      <div class="pos-head"><span class="pop-side-ic" aria-hidden="true">${o.icon}</span><strong class="pos-title">${esc(o.label)}</strong><span class="spacer"></span>${dockHeadButtons()}</div>
      <div class="pop-side-body"></div>
    </div>`;
  (o.pop.parentElement ?? document.body).append(wrap);
  wrap.querySelector('.pop-side-body')!.append(o.pop);

  /** Fenster sichtbar */
  const popOn = () => !o.pop.hidden;
  /** Karte offen (angedockt) oder auf eigenem Fenster */
  const want = () => wrap.classList.contains('open') || dock.isOut(o.id);
  let internal = false;
  /** Fenster über seinen eigenen Knopf umklappen (so läuft alles wie bisher: zeichnen beenden, neu aufbauen …) */
  const setPop = (on: boolean) => {
    if (popOn() === on) return;
    internal = true;
    try { o.button.click(); } finally { internal = false; }
  };
  // Knopf oben (auch Hilfe/Radialmenü drücken ihn): klappt jetzt die Karte um
  const onBtn = (e: MouseEvent) => {
    if (internal) return;
    e.stopImmediatePropagation();
    dock.toggle(o.id);
  };
  o.button.addEventListener('click', onBtn, true);

  dock.add({ id: o.id, label: o.label, icon: o.icon, el: wrap, popWidth: o.popWidth ?? 480, busy: o.busy });

  const wrapObs = new MutationObserver(() => setPop(want()));
  wrapObs.observe(wrap, { attributes: true, attributeFilter: ['class'] });
  const popObs = new MutationObserver(() => {
    const on = popOn(), w = want();
    if (on && !w) dock.open(o.id, 'stay');
    // abgedockt bleibt das eigene Fenster stehen (z. B. Zaun zeichnen blendet das Fenster nur kurz aus)
    else if (!on && w && !dock.isOut(o.id)) dock.close(o.id);
  });
  popObs.observe(o.pop, { attributes: true, attributeFilter: ['hidden'] });
  // beim Laden wieder offen (Seitenleiste merkt sich offene Karten)
  if (want()) setPop(true);

  return () => {
    wrapObs.disconnect();
    popObs.disconnect();
    o.button.removeEventListener('click', onBtn, true);
    dock.remove(o.id);
  };
}
