import * as THREE from 'three';

/**
 * Ausrichtungswürfel oben rechts in der 3D-Ansicht.
 * Dreht sich mit der Kamera; ein Klick auf eine Seite dreht die Ansicht gerade auf diese Seite.
 * 0.170: Auch Kanten (12) und Ecken (8) sind klickbar: jede Seite ist in 3×3 Felder geteilt
 * (Mitte = Seite, Rand = Kante → 45° zwischen zwei Seiten, Ecke → Ansicht schräg von dieser Ecke).
 * Achsen der App: Z oben, Y = Förderrichtung. „Vorne“ = Blick in Förderrichtung (Kamera bei −Y).
 */
type V3 = [number, number, number];
const FACES: { id: string; label: string; n: V3; r: V3; u: V3 }[] = [
  { id: 'oben', label: 'Oben', n: [0, 0, 1], r: [0, 1, 0], u: [-1, 0, 0] },
  { id: 'unten', label: 'Unten', n: [0, 0, -1], r: [0, 1, 0], u: [1, 0, 0] },
  { id: 'vorne', label: 'Vorne', n: [0, -1, 0], r: [1, 0, 0], u: [0, 0, 1] },
  { id: 'hinten', label: 'Hinten', n: [0, 1, 0], r: [-1, 0, 0], u: [0, 0, 1] },
  { id: 'rechts', label: 'Rechts', n: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] },
  { id: 'links', label: 'Links', n: [-1, 0, 0], r: [0, -1, 0], u: [0, 0, 1] },
];

const SIZE = 64; // px

/** Name einer Blickrichtung (Seite, Kante oder Ecke) aus den Seitennamen zusammensetzen */
function dirLabel(d: V3): string {
  const part = (i: number, pos: string, neg: string) => (d[i] > 0 ? pos : d[i] < 0 ? neg : '');
  const p = [part(1, 'hinten', 'vorne'), part(0, 'rechts', 'links'), part(2, 'oben', 'unten')].filter(Boolean);
  const kind = p.length === 3 ? 'Ecke' : p.length === 2 ? 'Kante' : 'Ansicht';
  return `${kind} ${p.map((w) => w[0].toUpperCase() + w.slice(1)).join('-')}`;
}

export function createViewCube(parent: HTMLElement, onPick: (dir: THREE.Vector3) => void, onHome: () => void,
  onTurn: (dx: number, dy: number) => void, onSpin?: (delta: 1 | -1) => void, onLock?: (locked: boolean) => void) {
  const wrap = document.createElement('div');
  wrap.className = 'viewcube';
  wrap.innerHTML = `<div class="viewcube-stage"><div class="viewcube-cube"></div>
      <button type="button" class="viewcube-lock" aria-pressed="false"></button>
      <button type="button" class="viewcube-arrow up" data-turn="0,1" title="Nach oben drehen">▲</button>
      <button type="button" class="viewcube-arrow down" data-turn="0,-1" title="Nach unten drehen">▼</button>
      <button type="button" class="viewcube-arrow left" data-turn="-1,0" title="Nach links drehen">◀</button>
      <button type="button" class="viewcube-arrow right" data-turn="1,0" title="Nach rechts drehen">▶</button></div>
    <div class="viewcube-row">
      <button type="button" class="viewcube-spin" data-spin="-1" title="Ansicht 90° gegen den Uhrzeigersinn drehen (um die Hochachse)">⟲</button>
      <button type="button" class="viewcube-home" title="Schräge Ansicht (alles zeigen)">Schräg</button>
      <button type="button" class="viewcube-spin" data-spin="1" title="Ansicht 90° im Uhrzeigersinn drehen (um die Hochachse)">⟳</button>
    </div>`;
  const cube = wrap.querySelector<HTMLElement>('.viewcube-cube')!;
  const h = SIZE / 2;
  for (const f of FACES) {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `viewcube-face f-${f.id}`;
    const [x, y, z] = [f.r, f.u.map((v) => -v), f.n];
    el.style.transform = `matrix3d(${x[0]},${x[1]},${x[2]},0,${y[0]},${y[1]},${y[2]},0,${z[0]},${z[1]},${z[2]},0,${f.n[0] * h},${f.n[1] * h},${f.n[2] * h},1)`;
    // 0.170: 3×3 Felder – Spalte entlang r (links→rechts), Zeile entlang −u (oben→unten)
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
      const d = [0, 1, 2].map((i) => f.n[i] + (col - 1) * f.r[i] + (1 - row) * f.u[i]) as V3;
      const zone = document.createElement('span');
      const kind = row === 1 && col === 1 ? 'face' : row === 1 || col === 1 ? 'edge' : 'corner';
      zone.className = `viewcube-zone z-${kind}`;
      zone.dataset.dir = d.join(',');
      zone.title = dirLabel(d);
      if (kind === 'face') zone.textContent = f.label;
      el.append(zone);
    }
    el.title = `Ansicht ${f.label}`;
    el.setAttribute('aria-label', `Ansicht ${f.label}`);
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const zone = (e.target as HTMLElement).closest<HTMLElement>('.viewcube-zone');
      const d = zone ? zone.dataset.dir!.split(',').map(Number) as V3 : f.n;
      onPick(new THREE.Vector3(...d));
    });
    cube.append(el);
  }
  // Kante/Ecke gehört zu 2 bzw. 3 Seiten: beim Zeigen alle zugehörigen Felder gemeinsam hervorheben
  const zones = [...cube.querySelectorAll<HTMLElement>('.viewcube-zone')];
  const hot = (key: string | null) => zones.forEach((z) => z.classList.toggle('hot', z.dataset.dir === key));
  cube.addEventListener('pointerover', (e) => hot((e.target as HTMLElement).closest<HTMLElement>('.viewcube-zone')?.dataset.dir ?? null));
  cube.addEventListener('pointerleave', () => hot(null));
  wrap.querySelectorAll<HTMLElement>('[data-turn]').forEach((el) => el.addEventListener('click', (e) => {
    e.stopPropagation();
    const [dx, dy] = el.dataset.turn!.split(',').map(Number);
    onTurn(dx, dy);
  }));
  wrap.querySelectorAll<HTMLElement>('[data-spin]').forEach((el) => {
    if (!onSpin) { el.remove(); return; }
    el.addEventListener('click', (e) => { e.stopPropagation(); onSpin(Number(el.dataset.spin) as 1 | -1); });
  });
  wrap.querySelector('.viewcube-home')!.addEventListener('click', (e) => { e.stopPropagation(); onHome(); });
  // 0.110: Schloss – Ansicht sperren (nur noch Zoomen und Schieben, kein Drehen)
  let locked = false;
  const lockBtn = wrap.querySelector<HTMLButtonElement>('.viewcube-lock')!;
  const showLock = () => {
    wrap.classList.toggle('locked', locked);
    lockBtn.textContent = locked ? '🔒' : '🔓';
    lockBtn.title = locked ? 'Ansicht gesperrt: nur Zoomen und Schieben. Klicken zum Entsperren' : 'Ansicht sperren (nur noch Zoomen und Schieben, kein Drehen)';
    lockBtn.setAttribute('aria-pressed', String(locked));
  };
  const setLocked = (v: boolean) => { if (v === locked) return; locked = v; showLock(); onLock?.(v); };
  if (onLock) {
    showLock();
    lockBtn.addEventListener('click', (e) => { e.stopPropagation(); setLocked(!locked); });
  } else lockBtn.remove();
  parent.append(wrap);

  const rot = new THREE.Matrix4();
  const flip = new THREE.Matrix4().makeScale(1, -1, 1);
  let last = '';
  return {
    /** Würfel passend zur Kamera drehen (jedes Bild aufrufen) */
    update(camera: THREE.Camera) {
      rot.extractRotation(camera.matrixWorldInverse).premultiply(flip);
      const t = `matrix3d(${rot.elements.map((v) => v.toFixed(5)).join(',')})`;
      if (t !== last) { cube.style.transform = t; last = t; }
    },
    /** Ansicht gesperrt? (0.110) */
    get locked() { return locked; },
    setLocked,
    dispose() { wrap.remove(); },
  };
}
