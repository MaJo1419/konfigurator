/**
 * Der Rollentransporteur als Vorlage für den Baukasten.
 * Gleiche Werte (Namen), gleiche Preise je Asset und gleiches 3D-Modell wie die fest
 * programmierte Version – so können bestehende Assets ohne Änderung weiterlaufen.
 */
import { TEMPLATES } from './parametric';
import { newDock, newPart, newRule, type DockDef, type FormulaDef, type PartDef, type RuleDef, type Vorlage } from './templates';

/** Beispielregeln des Rollentransporteurs: unnötige Werte ausblenden, Grenzen erklären */
export const rtRules = (): RuleDef[] => {
  const hide = (when: string, target: string): RuleDef => ({ ...newRule(), when, action: 'ausblenden', target });
  return [
    hide('NICHT(einfl)', 'einfLLaenge'),
    hide('NICHT(einfr)', 'einfRLaenge'),
    hide('NICHT(hue)', 'huePos'),
    hide('NICHT(bleche)', 'blecheAnz'),
    hide('NICHT(tisch)', 'tischLaenge'),
    hide('NICHT(rv)', 'rvPos'),
    hide('UND(NICHT(leitplanken); NICHT(leitkeile))', 'trichterLaenge'),
    hide('UND(NICHT(leitplanken); NICHT(leitkeile))', 'trichterOeffnung'),
    { ...newRule(), when: 'trichteroeffnung > breite', action: 'setzen', target: 'trichterOeffnung', value: 'breite' },
    { ...newRule(), when: 'hoehe < durchmesser + 150', action: 'meldung', level: 'warnung', text: 'Die Höhe wird auf Rollendurchmesser + 150 mm angehoben (Platz für das Gestell).' },
    { ...newRule(), when: 'UND(bleche; blecheanz > rollen - 1)', action: 'meldung', level: 'warnung', text: 'Es passt höchstens ein Anlaufblech zwischen zwei Rollen. Die Anzahl wird begrenzt.' },
  ];
};

/** Andockpunkte des Rollentransporteurs: Einlauf vorne (mit Anlauftisch davor), Auslauf am Ende, auf Höhe Oberkante Rolle */
export const rtDocks = (): DockDef[] => [
  { ...newDock('Einlauf'), dir: 'y-', x: '0', y: 'vorne', z: 'hoehe_ok' },
  { ...newDock('Auslauf'), dir: 'y+', x: '0', y: 'y_ende', z: 'hoehe_ok' },
];

/** ID der Vorlage = ID der fest programmierten Version (ersetzt sie, Assets bleiben gleich) */
export const RT_ID = 'rollentransporteur';

const C = {
  rolle: '#a9bfd6', achse: '#7a808a', wange: '#cfd3d8', fuss: '#8d949e',
  schutz: '#e2b33c', motor: '#4b5563', blech: '#b8bec6', sensor: '#2f9e5b', keil: '#e07b39',
};

/** Zwischenergebnis (nicht beim Asset angezeigt) */
const h = (key: string, expr: string, unit?: string): FormulaDef => ({ key, expr, ...(unit ? { unit } : {}), hidden: true });
/** links = nr 1, rechts = nr 2 */
const SEITE = 'WENN(REST(nr; 2) = 1; -1; 1)';
/** Paar-Index bei 2 Stück je Reihe: 0, 0, 1, 1, 2, 2 … */
const PAAR = 'GANZZAHL((nr - 1) / 2)';

const box = (name: string, color: string, o: Partial<PartDef>): PartDef => ({ ...newPart(name), color, ...o });
const cyl = (name: string, color: string, axis: PartDef['axis'], o: Partial<PartDef>): PartDef =>
  ({ ...newPart(name), shape: 'zylinder', axis, color, ...o });

export function rtVorlage(): Omit<Vorlage, 'createdAt' | 'updatedAt'> {
  const rt = TEMPLATES.rollentransporteur;
  const formulas: FormulaDef[] = [
    // sichtbare Ergebnisse
    { key: 'laenge', expr: 'y_ende - y_anfang', unit: 'mm' },
    { key: 'antriebe', expr: 'WENN(antrieb = "zahn"; AUFRUNDEN(rollen / 3); 1)' },
    { key: 'antrieb_sitzt', expr: 'WENN(ww = "rechts"; "links"; "rechts")' },
    {
      key: 'ausstattung',
      expr: 'TEXTVERKETTEN(", "; WAHR; WENN(hue; "Höhenüberwachung"; ""); WENN(bleche_n > 0; bleche_n & " Anlaufbleche"; ""); '
        + 'WENN(anleinheit; "Anlaufeinheit"; ""); WENN(kettenanlauf; "Kettenanlauf"; ""); WENN(tisch; "Anlauftisch " & tischlaenge & " mm"; ""); '
        + 'WENN(rv; "Ausrichtrollen"; ""); WENN(leitplanken; "Leitplanken"; ""); WENN(leitkeile; "Leitkeile"; ""))',
    },
    // Grundmaße
    h('hoehe_ok', 'MAX(hoehe; durchmesser + 150)', 'mm'),
    h('radius', 'durchmesser / 2', 'mm'),
    h('achse_z', 'hoehe_ok - radius', 'mm'),
    h('y_anfang', '-(rollen - 1) * teilung - anfang', 'mm'),
    h('y_ende', 'ende', 'mm'),
    h('seite_antrieb', 'WENN(ww = "rechts"; -1; 1)'),
    // Wangen (Blech 12 mm, 15 mm neben dem Rollenende)
    h('x_wange', 'breite / 2 + 21', 'mm'),
    h('wange_oben', 'achse_z + radius * 0,3', 'mm'),
    h('wange_hoehe', 'MAX(200; durchmesser * 0,8)', 'mm'),
    h('achse_r', 'MIN(30; radius * 0,3)', 'mm'),
    // Füße: Abstand höchstens 2.400 mm
    h('fuss_rand', 'MIN(150; laenge / 4)', 'mm'),
    h('fuss_y0', 'y_anfang + fuss_rand', 'mm'),
    h('fuss_y1', 'y_ende - fuss_rand', 'mm'),
    h('felder', 'MAX(1; AUFRUNDEN((fuss_y1 - fuss_y0) / 2400))'),
    h('stuetze_h', 'MAX(wange_oben - wange_hoehe; 1)', 'mm'),
    // Antrieb
    h('x_antrieb', 'seite_antrieb * (x_wange + 6)', 'mm'),
    h('schutz_h', 'MAX(120; durchmesser * 0,75)', 'mm'),
    h('schutz_ueber', 'MAX(60; radius * 0,6)', 'mm'),
    h('getriebe_h', 'MAX(180; MIN(320; durchmesser))', 'mm'),
    h('x_getriebe', 'x_antrieb + seite_antrieb * 145', 'mm'),
    h('motor_l', 'MAX(80; MIN(320; achse_z - getriebe_h / 2 - 60))', 'mm'),
    h('motor_z', 'achse_z - getriebe_h / 2 - motor_l / 2', 'mm'),
    // Einfassung (0 = ganze Länge)
    h('einf_l_l', 'MIN(WENN(einfllaenge > 0; einfllaenge; laenge); laenge)', 'mm'),
    h('einf_r_l', 'MIN(WENN(einfrlaenge > 0; einfrlaenge; laenge); laenge)', 'mm'),
    // Ausstattung Anfang
    h('hue_y', 'y_anfang + MIN(huepos; laenge)', 'mm'),
    h('x_pfosten', 'x_wange + 66', 'mm'),
    h('bleche_n', 'WENN(bleche; MAX(0; MIN(blecheanz; rollen - 1)); 0)'),
    h('tisch_l', 'WENN(tisch; tischlaenge; 0)', 'mm'),
    h('vorne', 'y_anfang - tisch_l', 'mm'),
    // Ausstattung Ende
    h('rv_y', 'WENN(MIN(rvpos; laenge) > 0; y_anfang + MIN(rvpos; laenge); WENN(rollen > 1; -teilung / 2; y_anfang + laenge / 2))', 'mm'),
    h('rv_halb', 'breite / 2 - 10', 'mm'),
    h('rv_ro', 'MIN(radius * 0,7; MAX(40; teilung / 2 - radius - 20))', 'mm'),
    h('rv_rm', 'rv_ro * 0,75', 'mm'),
    h('rv_z', 'hoehe_ok + 30 - rv_ro', 'mm'),
    h('trichter_l', 'WENN(MIN(trichterlaenge; laenge) > 0; MIN(trichterlaenge; laenge); MIN(2 * teilung; laenge))', 'mm'),
    h('oeffnung', 'MIN(trichteroeffnung; breite)', 'mm'),
    h('planke_q', 'breite / 2 - 5 - oeffnung / 2 - 5', 'mm'),
    h('keil_l', 'MIN(400; trichter_l)', 'mm'),
    h('keil_b', 'breite / 2 + 15 - oeffnung / 2 - 10', 'mm'),
    h('keil_x', '(breite / 2 + 15 + oeffnung / 2 + 10) / 2', 'mm'),
  ];

  const fussY = `fuss_y0 + (fuss_y1 - fuss_y0) * ${PAAR} / felder`;
  const antriebY = '-3 * (nr - 1) * teilung';
  const parts: PartDef[] = [
    box('Wange', C.wange, { sx: '12', sy: 'laenge', sz: 'wange_hoehe', x: `${SEITE} * x_wange`, y: '(y_anfang + y_ende) / 2', z: 'wange_oben - wange_hoehe / 2', count: '2' }),
    cyl('Rolle', C.rolle, 'x', { d: 'durchmesser', l: 'breite', x: '0', y: '-(rollen - nr) * teilung', z: 'achse_z', count: 'rollen' }),
    cyl('Achse', C.achse, 'x', { d: '2 * achse_r', l: '2 * (x_wange + 26)', x: '0', y: '-(rollen - nr) * teilung', z: 'achse_z', count: 'rollen' }),
    box('Stütze', C.fuss, { sx: '80', sy: '80', sz: 'stuetze_h', x: `${SEITE} * x_wange`, y: fussY, z: 'stuetze_h / 2', count: '2 * (felder + 1)' }),
    box('Fußplatte', C.fuss, { sx: '160', sy: '160', sz: '12', x: `${SEITE} * x_wange`, y: fussY, z: '6', count: '2 * (felder + 1)' }),
    box('Querstrebe', C.fuss, { sx: '2 * x_wange', sy: '60', sz: '60', x: '0', y: 'fuss_y0 + (fuss_y1 - fuss_y0) * (nr - 1) / felder', z: 'MIN(250; stuetze_h / 2)', count: 'felder + 1', when: 'stuetze_h > 300' }),
    box('Kettenschutz', C.schutz, { sx: '70', sy: '(rollen - 1) * teilung + 2 * schutz_ueber', sz: 'schutz_h', x: 'x_antrieb + seite_antrieb * 35', y: '-(rollen - 1) * teilung / 2', z: 'achse_z', when: 'antrieb <> "zahn"' }),
    box('Riemenschutz', C.schutz, {
      sx: '70', sy: '(rollen - 1 - MAX(0; rollen - 3 * nr) - 3 * (nr - 1)) * teilung + 2 * schutz_ueber', sz: 'schutz_h',
      x: 'x_antrieb + seite_antrieb * 35', y: '(-3 * (nr - 1) - (rollen - 1 - MAX(0; rollen - 3 * nr))) * teilung / 2', z: 'achse_z',
      count: 'antriebe', when: 'antrieb = "zahn"',
    }),
    box('Getriebe', C.motor, { sx: '150', sy: 'getriebe_h', sz: 'getriebe_h', x: 'x_getriebe', y: antriebY, z: 'achse_z', count: 'antriebe' }),
    cyl('Motor', C.motor, 'z', { d: '180', l: 'motor_l', x: 'x_getriebe', y: antriebY, z: 'motor_z', count: 'antriebe' }),
    box('Klemmkasten', C.motor, { sx: '60', sy: '110', sz: 'MIN(100; motor_l)', x: 'x_getriebe + seite_antrieb * 120', y: antriebY, z: 'motor_z', count: 'antriebe' }),
    box('Einfassung links', C.blech, { sx: '10', sy: 'einf_l_l', sz: 'hoehe_ok + 120 - wange_oben', x: '-(breite / 2 + 7,5)', y: 'y_anfang + einf_l_l / 2', z: '(wange_oben + hoehe_ok + 120) / 2', when: 'einfl' }),
    box('Einfassung rechts', C.blech, { sx: '10', sy: 'einf_r_l', sz: 'hoehe_ok + 120 - wange_oben', x: 'breite / 2 + 7,5', y: 'y_anfang + einf_r_l / 2', z: '(wange_oben + hoehe_ok + 120) / 2', when: 'einfr' }),
    // Ausstattung Anfang
    box('Höhenüberwachung Pfosten', C.fuss, { sx: '50', sy: '50', sz: 'hoehe_ok + 600', x: `${SEITE} * x_pfosten`, y: 'hue_y', z: '(hoehe_ok + 600) / 2', count: '2', when: 'hue' }),
    box('Höhenüberwachung Sensor', C.sensor, { sx: '40', sy: '60', sz: '80', x: `${SEITE} * (x_pfosten - 45)`, y: 'hue_y', z: 'hoehe_ok + 250', count: '2', when: 'hue' }),
    box('Höhenüberwachung Träger', C.fuss, { sx: '2 * x_pfosten + 50', sy: '50', sz: '50', x: '0', y: 'hue_y', z: 'hoehe_ok + 575', when: 'hue' }),
    box('Anlaufblech', C.blech, { sx: 'breite * 0,6', sy: 'MAX(20; teilung - durchmesser - 40)', sz: '10', x: '0', y: '-(rollen - nr - 0,5) * teilung', z: 'hoehe_ok - 25', count: 'bleche_n' }),
    box('Anlauftisch Platte', C.blech, { sx: 'breite + 54', sy: 'tisch_l', sz: '20', x: '0', y: 'y_anfang - tisch_l / 2', z: 'hoehe_ok - 10', when: 'tisch' }),
    box('Anlauftisch Fuß', C.fuss, {
      sx: '60', sy: '60', sz: 'hoehe_ok - 20', x: `${SEITE} * x_wange`, y: `WENN(${PAAR} = 0; y_anfang - tisch_l + 60; y_anfang - 60)`,
      z: '(hoehe_ok - 20) / 2', count: 'WENN(tisch_l > 400; 4; 2)', when: 'tisch',
    }),
    cyl('Anlaufeinheit Zylinder', C.motor, 'y', { d: '140', l: '500', x: '0', y: 'vorne - 250', z: 'hoehe_ok + 120', when: 'anleinheit' }),
    cyl('Anlaufeinheit Stange', C.achse, 'y', { d: '50', l: '400', x: '0', y: 'vorne + 100', z: 'hoehe_ok + 120', when: 'anleinheit' }),
    box('Anlaufeinheit Halter', C.fuss, { sx: '80', sy: '80', sz: 'hoehe_ok + 50', x: '0', y: 'vorne - 250', z: '(hoehe_ok + 50) / 2', when: 'anleinheit' }),
    box('Anlaufeinheit Fußplatte', C.fuss, { sx: '200', sy: '200', sz: '12', x: '0', y: 'vorne - 250', z: '6', when: 'anleinheit' }),
    box('Kettenanlauf Gehäuse', C.schutz, { sx: '220', sy: '300', sz: '160', x: '0', y: 'y_anfang + 150', z: 'achse_z - radius - 120', when: 'kettenanlauf' }),
    cyl('Kettenanlauf Rad', C.motor, 'x', { d: '180', l: '30', x: `${SEITE} * 125`, y: 'y_anfang + 150', z: 'achse_z - radius - 120', count: '2', when: 'kettenanlauf' }),
    // Ausstattung Ende
    cyl('Ausrichtrolle', C.rolle, 'x', {
      d: 'WENN(nr = 1; 2 * rv_ro; 2 * rv_rm)', d2: 'WENN(nr = 1; 2 * rv_rm; 2 * rv_ro)', l: 'rv_halb',
      x: `${SEITE} * (rv_halb + 20) / 2`, y: 'rv_y', z: 'rv_z', count: '2', when: 'rv',
    }),
    cyl('Ausrichtrollen Achse', C.achse, 'x', { d: '2 * MIN(25; rv_rm * 0,4)', l: '2 * (x_wange + 26)', x: '0', y: 'rv_y', z: 'rv_z', when: 'rv' }),
    box('Leitplanke', C.blech, {
      sx: '10', sy: 'WURZEL(planke_q ^ 2 + trichter_l ^ 2)', sz: '160', x: `${SEITE} * (breite / 2 + oeffnung / 2) / 2`,
      y: 'y_ende - trichter_l / 2', z: 'hoehe_ok + 100', rot: `${SEITE} * GRAD(ARCTAN(planke_q / trichter_l))`, count: '2', when: 'leitplanken',
    }),
    { ...newPart('Leitkeil links'), shape: 'keil', color: C.keil, sx: 'keil_l', sy: 'keil_b', sz: '200', x: '-keil_x', y: 'y_ende - keil_l / 2', z: 'hoehe_ok + 110', rot: '90', when: 'leitkeile' },
    { ...newPart('Leitkeil rechts'), shape: 'keil', color: C.keil, sx: 'keil_b', sy: 'keil_l', sz: '200', x: 'keil_x', y: 'y_ende - keil_l / 2', z: 'hoehe_ok + 110', when: 'leitkeile' },
  ];

  return {
    id: RT_ID,
    name: rt.name,
    description: 'Aus der fest programmierten Version übernommen. Gleiche Werte, Preise und Bauteile.',
    params: structuredClone(rt.params),
    prices: structuredClone(rt.prices),
    formulas,
    parts,
    docks: rtDocks(),
    rules: rtRules(),
    priceExpr: 'preis_rolle * rollen + preis_antrieb * antriebe + WENN(hue; preis_hue; 0) + preis_bleche * bleche_n'
      + ' + WENN(anleinheit; preis_anleinheit; 0) + WENN(kettenanlauf; preis_kettenanlauf; 0) + WENN(tisch; preis_tisch; 0)'
      + ' + WENN(rv; preis_rv; 0) + WENN(leitplanken; preis_leitplanken; 0) + WENN(leitkeile; preis_leitkeile; 0)',
    summaryExpr: 'rollen & " Rollen · Teilung " & teilung & " · Ø " & durchmesser & " · L " & laenge & " × B " & breite & " · H " & hoehe_ok'
      + ' & " mm · " & WENN(antrieb = "zahn"; "Zahnriemen"; "Kette") & " · WW " & ww & WENN(ausstattung = ""; ""; " · " & ausstattung)',
    originText: rt.originText ?? 'Unterkante (Boden), Mitte der Breite, Mitte der letzten Rolle. Der Transporteur liegt in Förderrichtung (Y) davor.',
  };
}
