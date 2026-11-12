import * as THREE from 'three';

/**
 * Ausrichtungswürfel oben rechts in der 3D-Ansicht.
 * Dreht sich mit der Kamera; ein Klick auf eine Seite dreht die Ansicht gerade auf diese Seite.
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
    el.textContent = f.label;
    el.title = `Ansicht ${f.label}`;
    const [x, y, z] = [f.r, f.u.map((v) => -v), f.n];
    el.style.transform = `matrix3d(${x[0]},${x[1]},${x[2]},0,${y[0]},${y[1]},${y[2]},0,${z[0]},${z[1]},${z[2]},0,${f.n[0] * h},${f.n[1] * h},${f.n[2] * h},1)`;
    el.addEventListener('click', (e) => { e.stopPropagation(); onPick(new THREE.Vector3(...f.n)); });
    cube.append(el);
  }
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
