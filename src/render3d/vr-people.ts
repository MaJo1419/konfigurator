/**
 * 0.498 (Basti): Mehrere Personen gleichzeitig in der VR. Wer dieselbe Anlage in der Brille offen hat, erscheint als
 * Figur (Kopf mit Blickrichtung, Hände, Name). Der Stand wird ca. 4× pro Sekunde über die API ausgetauscht
 * (nur Arbeitsspeicher, nichts wird gespeichert) und dazwischen weich nachgezogen.
 */
import * as THREE from 'three';
import { VrPanel, text } from './vr-panel';

export interface PeoplePose { id: string; name: string; head: [number, number, number, number]; hands: ([number, number, number] | null)[] }
export type PeopleSync = (me: PeoplePose, leave?: boolean) => Promise<PeoplePose[]>;

const COLORS = [0x2563eb, 0xdb2777, 0x16a34a, 0xd97706, 0x7c3aed, 0x0891b2];

interface Avatar { id: string; root: THREE.Group; head: THREE.Group; hands: THREE.Mesh[]; tag: VrPanel; target: PeoplePose; name: string }

export class VrPeople {
  readonly group = new THREE.Group();
  private avatars = new Map<string, Avatar>();
  private busy = false;
  private last = 0;
  private failed = 0;
  readonly id = `vr-${Math.random().toString(36).slice(2, 10)}`;

  constructor(private sync: PeopleSync, private name: string) {}

  get count(): number { return this.avatars.size; }
  /** alle anderen (für „zu Person springen“) */
  list(): { name: string; at: THREE.Vector3; yaw: number }[] {
    return [...this.avatars.values()].map((a) => ({ name: a.name, at: new THREE.Vector3(a.target.head[0], a.target.head[1], a.target.head[2]), yaw: a.target.head[3] }));
  }

  /** je Bild: eigener Stand (mm), `t` in s */
  tick(t: number, dt: number, me: Omit<PeoplePose, 'id' | 'name'>, head: THREE.Vector3): void {
    // höchstens 4× pro Sekunde; nach Fehlern (z. B. API noch alt) seltener
    const every = this.failed > 3 ? 5 : 0.25;
    if (!this.busy && t - this.last > every) {
      this.last = t;
      this.busy = true;
      this.sync({ id: this.id, name: this.name, ...me })
        .then((others) => { this.failed = 0; this.update(others); })
        .catch(() => { this.failed++; })
        .finally(() => { this.busy = false; });
    }
    const k = Math.min(1, dt * 8);
    for (const a of this.avatars.values()) {
      const h = a.target.head;
      a.head.position.lerp(new THREE.Vector3(h[0], h[1], h[2]), k);
      a.head.rotation.z += angleDiff(h[3], a.head.rotation.z) * k;
      a.target.hands.forEach((p, i) => {
        const m = a.hands[i];
        if (!m) return;
        m.visible = !!p;
        if (p) m.position.lerp(new THREE.Vector3(p[0], p[1], p[2]), k);
      });
      // Namensschild über dem Kopf, zum Betrachter gedreht
      const tp = a.tag.mesh.position.copy(a.head.position).setZ(a.head.position.z + 260);
      a.tag.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(head.x - tp.x, -(head.y - tp.y)))
        .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
    }
  }

  private update(others: PeoplePose[]) {
    const seen = new Set<string>();
    for (const o of others) {
      seen.add(o.id);
      let a = this.avatars.get(o.id);
      if (!a) {
        a = this.make(o);
        this.avatars.set(o.id, a);
        a.head.position.set(o.head[0], o.head[1], o.head[2]);
      }
      a.target = o;
      if (a.name !== o.name) { a.name = o.name; a.tag.redraw(); }
    }
    for (const [id, a] of this.avatars) if (!seen.has(id)) { this.drop(a); this.avatars.delete(id); }
  }

  private make(o: PeoplePose): Avatar {
    const color = COLORS[this.avatars.size % COLORS.length]!;
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
    const root = new THREE.Group();
    const head = new THREE.Group();
    // Kopf (Kugel) + „Brille“ zeigt die Blickrichtung (+X lokal)
    const ball = new THREE.Mesh(new THREE.SphereGeometry(110, 20, 14), mat);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(60, 170, 70), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.3 }));
    visor.position.x = 95;
    head.add(ball, visor);
    const hands = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(45, 12, 8), mat); m.visible = false; return m; });
    const av: Avatar = { id: o.id, root, head, hands, tag: null as unknown as VrPanel, target: o, name: o.name };
    av.tag = new VrPanel(420, 90, 0.8, (g, p) => {
      g.fillStyle = 'rgba(17,24,39,0.85)';
      g.beginPath(); g.roundRect(0, 0, p.W, p.H, 20); g.fill();
      g.fillStyle = `#${color.toString(16).padStart(6, '0')}`; g.fillRect(0, 0, 12, p.H);
      text(g, av?.name ?? o.name, 26, 60, 40, '#fff', true, p.W - 40);
    });
    root.add(head, ...hands, av.tag.mesh);
    this.group.add(root);
    return av;
  }

  private drop(a: Avatar) {
    a.tag.dispose();
    a.root.traverse((x) => { const m = x as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); });
    a.root.removeFromParent();
  }

  /** abmelden und aufräumen */
  dispose(me: Omit<PeoplePose, 'id' | 'name'>): void {
    void this.sync({ id: this.id, name: this.name, ...me }, true).catch(() => undefined);
    for (const a of this.avatars.values()) this.drop(a);
    this.avatars.clear();
    this.group.removeFromParent();
  }
}

/** kürzester Winkelunterschied a − b (rad) */
export function angleDiff(a: number, b: number): number {
  let d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return d;
}
