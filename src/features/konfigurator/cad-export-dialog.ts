/**
 * 0.305 (Basti): ganze Linie als 3D-Datei für Solid Edge (STEP) oder Tekla/BIM (IFC) – Format und Detailstufe wählbar.
 * Koordinaten: mm, Nullpunkt der Anlage („Basis“), Y = Förderrichtung, Z = oben. Name je Teil = Kurzzeichen.
 */
import { openDialog } from '@/ui/dialog';
import { esc, toast } from '@/ui/dom';
import type { PlantScene } from '@/render3d/plant-scene';

export interface CadExportOptions {
  scene: PlantScene;
  projectId: string;
  plantName: string;
  /** Kurzzeichen + Klartext je Position (uid) bzw. Zaun („fence:<id>“) */
  labelOf(uid: string): { tag: string; name: string } | null;
}

const CHOICE_KEY = 'konfigurator.cad-export';
type Choice = { format: 'step' | 'ifc' | 'glb'; detail: 'box' | 'mesh' };
function loadChoice(): Choice {
  try {
    const c = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? '{}') as Partial<Choice>;
    return { format: c.format === 'ifc' || c.format === 'glb' ? c.format : 'step', detail: c.detail === 'mesh' ? 'mesh' : 'box' };
  } catch { return { format: 'step', detail: 'box' }; }
}

/** Dateiname ohne verbotene Zeichen */
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim() || 'Anlage';

export function openCadExport(o: CadExportOptions): void {
  const c = loadChoice();
  const radio = (name: string, value: string, on: boolean, title: string, hint: string) => `
    <label style="display:flex;flex-direction:row;align-items:flex-start;justify-content:flex-start;gap:.6rem;margin:.4rem 0;text-align:left;cursor:pointer">
      <input type="radio" name="${name}" value="${value}"${on ? ' checked' : ''} style="width:auto;flex:none;margin:.2rem 0 0" />
      <span style="flex:1"><b>${esc(title)}</b><br /><span class="muted small">${esc(hint)}</span></span>
    </label>`;
  openDialog({
    title: '3D-Export der Anlage',
    submitLabel: 'Datei herunterladen',
    body: `
      <fieldset style="border:0;padding:0;margin:0 0 .8rem">
        <legend><b>Format</b></legend>
        ${radio('format', 'step', c.format === 'step', 'STEP (.step)', 'Für Solid Edge und andere CAD-Programme – Baugruppe, je Maschine ein Teil')}
        ${radio('format', 'ifc', c.format === 'ifc', 'IFC (.ifc)', 'Für Tekla und BIM-Programme – als Referenzmodell, Kollisionsprüfung, Montagepläne')}
        ${radio('format', 'glb', c.format === 'glb', 'GLB (.glb)', 'Für Viewer, Blender, Web – Form wie im Konfigurator mit Farben, je Teil ein Objekt (in Metern, Y oben)')}
      </fieldset>
      <fieldset style="border:0;padding:0;margin:0 0 .8rem">
        <legend><b>Detailstufe</b></legend>
        ${radio('detail', 'box', c.detail === 'box', 'Hüllkörper (Quader in den Außenmaßen)', 'Klein und sauber – reicht für Layout und Kollisionsprüfung meistens')}
        ${radio('detail', 'mesh', c.detail === 'mesh', '3D-Modell (Dreiecksflächen)', 'Form wie im Konfigurator, vereinfacht (STEP grob, IFC feiner) – größere Datei, keine runden CAD-Flächen')}
      </fieldset>
      <p class="muted small">Einheit <b>mm</b> · Nullpunkt = Nullpunkt der Anlage („Basis“) · <b>Y</b> = Förderrichtung · <b>Z</b> = oben.
        Jedes Teil heißt wie sein Kurzzeichen (z. B. „RT1 Rollentisch“). Ausgeblendete Positionen kommen nicht mit, Sicherheitszäune schon. Fundament, Stahlbau und Querlage sind je eigene Objekte. Die Detailstufe gilt nur für STEP/IFC.</p>`,
    onSubmit: async (form) => {
      const val = (n: string) => (form.querySelector<HTMLInputElement>(`input[name="${n}"]:checked`)?.value ?? '');
      const fv = val('format');
      const choice: Choice = { format: fv === 'ifc' || fv === 'glb' ? fv : 'step', detail: val('detail') === 'mesh' ? 'mesh' : 'box' };
      try { localStorage.setItem(CHOICE_KEY, JSON.stringify(choice)); } catch { /* egal */ }
      const { buildCadInput, writeCad, writeGlb } = await import('@/render3d/cad-export');
      const objs = await o.scene.exportObjects();
      const parts = objs.map((x) => {
        const l = o.labelOf(x.uid);
        return { ...x, tag: l?.tag ?? '', name: l?.name ?? '', forceMesh: x.uid.startsWith('fence:') || x.uid.startsWith('sub:') };
      });
      if (!parts.length) throw new Error('Die Anlage ist leer – nichts zu exportieren.');
      if (choice.format === 'glb') {
        const fileName = `${safeName(o.plantName)}.glb`;
        const buf = await writeGlb(parts, o.plantName);
        const url = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }));
        const a = document.createElement('a');
        a.href = url; a.download = fileName;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        toast(`${fileName} gespeichert (${parts.length} Teile, ${(buf.byteLength / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB)`);
        return;
      }
      const ext = choice.format === 'ifc' ? 'ifc' : 'step';
      const fileName = `${safeName(o.plantName)}${choice.detail === 'mesh' ? ' 3D' : ''}.${ext}`;
      const input = await buildCadInput(parts, { name: o.plantName, format: choice.format, detail: choice.detail, system: `Anlagen-Konfigurator ${__APP_VERSION__}`, fileName });
      const text = await writeCad(input, choice.format, o.projectId);
      const url = URL.createObjectURL(new Blob([text], { type: choice.format === 'ifc' ? 'application/x-step' : 'application/step' }));
      const a = document.createElement('a');
      a.href = url; a.download = fileName;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const mb = text.length / 1e6;
      toast(`${fileName} gespeichert (${input.instances.length} Teile, ${mb < 0.1 ? '< 0,1' : mb.toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB)`);
    },
  });
}
