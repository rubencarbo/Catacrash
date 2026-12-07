import type { Editor } from '../editor';
import { KIT_LABEL, KITS, kitMembers, rebuildKit, roadOpts, setRoadOpts } from '../model/roadKits';
import type { KitId, KitOpts, LineType, RoadEntity, RoadProfile, RoundaboutEntity } from '../model/types';
import { h } from './dom';
import { growTerrainFor } from '../model/defaults';

/**
 * Piezas sencillas para elegir y cambiar vías: botones − / + con el valor en medio, una vista de la
 * vía desde arriba que cambia al momento y el editor de la vía seleccionada (clic derecho sobre
 * ella o «Modificar vía»).
 */

const fmt = (v: number, dec: number) => (Math.round(v * 10 ** dec) / 10 ** dec).toFixed(dec).replace('.', ',');

/** Valor con botones − y + a los lados. */
export function stepper(label: string, value: number, o: { step: number; min: number; max: number; unit?: string; dec?: number; zero?: string; set: (v: number) => void }) {
  const dec = o.dec ?? (o.step < 1 ? (o.step < 0.1 ? 2 : 1) : 0);
  const go = (d: number) => {
    const v = Math.round((value + d) / o.step) * o.step;
    const nv = Math.min(o.max, Math.max(o.min, Math.round(v * 1000) / 1000));
    if (nv !== value) o.set(nv);
  };
  const txt = value === 0 && o.zero ? o.zero : `${fmt(value, dec)}${o.unit ? ' ' + o.unit : ''}`;
  return h(
    'div',
    { class: 'stp' },
    h('span', { class: 'stp-l' }, label),
    h('button', { class: 'stp-b', title: `Menos ${label.toLowerCase()}`, disabled: value <= o.min, onclick: () => go(-o.step) }, '−'),
    h('b', { class: 'stp-v' }, txt),
    h('button', { class: 'stp-b', title: `Más ${label.toLowerCase()}`, disabled: value >= o.max, onclick: () => go(o.step) }, '+'),
  );
}

/** Fila de opciones excluyentes (como pestañas pequeñas). */
export function chips<T extends string>(label: string, value: T, list: [T, string, string?][], set: (v: T) => void) {
  return h(
    'div',
    { class: 'stp' },
    h('span', { class: 'stp-l' }, label),
    h('div', { class: 'stp-chips' }, ...list.map(([v, l, tip]) => h('button', { class: 'stp-chip' + (v === value ? ' on' : ''), title: tip ?? l, onclick: () => v !== value && set(v) }, l))),
  );
}

const LINES: [LineType, string, string][] = [
  ['discontinua', '- - -', 'Línea discontinua (se puede adelantar)'],
  ['continua', '———', 'Línea continua'],
  ['doble_continua', '═══', 'Doble línea continua'],
  ['ninguna', 'Sin línea', 'Sin línea central'],
];

const BAND_COLOR: Record<string, string> = { carril: '#575d66', arcen: '#6c727b', acera: '#c3bcae', hierba: '#5c8a3a', aparcamiento: '#4e545c', carril_bici: '#8a4b3c', cuneta: '#7a7564', tierra: '#9a8466' };

/** La vía vista desde arriba: carriles con flechas de sentido, arcenes, aceras y líneas. */
export function roadPreview(p: RoadProfile): HTMLElement {
  const top = [...p.left].reverse();
  const bands = [...top, ...p.right];
  const total = bands.reduce((a, b) => a + b.width, 0) || 1;
  const k = Math.min(10, 70 / total);
  const W = 240;
  const H = Math.max(18, total * k);
  let y = 0;
  const parts: string[] = [];
  const lineAt = (yy: number, t: LineType) => {
    const l = (dy: number, dash = '') => `<line x1="0" x2="${W}" y1="${yy + dy}" y2="${yy + dy}" stroke="#fff" stroke-width="1.4"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
    if (t === 'continua') parts.push(l(0));
    else if (t === 'discontinua') parts.push(l(0, '9 7'));
    else if (t === 'doble_continua') parts.push(l(-1.4), l(1.4));
    else if (t === 'mixta_a' || t === 'mixta_b') parts.push(l(-1.4), l(1.4, '9 7'));
  };
  top.forEach((b, i) => {
    const hgt = b.width * k;
    parts.push(`<rect x="0" y="${y}" width="${W}" height="${hgt + 0.3}" fill="${BAND_COLOR[b.type] ?? '#666'}"/>`);
    if (b.type === 'carril') parts.push(`<text x="${W / 2}" y="${y + hgt / 2 + 4}" text-anchor="middle" font-size="11" fill="#e9e9e9">◀</text>`);
    if (i === 0) lineAt(y, b.line);
    y += hgt;
  });
  const yc = y;
  p.right.forEach((b) => {
    const hgt = b.width * k;
    parts.push(`<rect x="0" y="${y}" width="${W}" height="${hgt + 0.3}" fill="${BAND_COLOR[b.type] ?? '#666'}"/>`);
    if (b.type === 'carril') parts.push(`<text x="${W / 2}" y="${y + hgt / 2 + 4}" text-anchor="middle" font-size="11" fill="#e9e9e9">▶</text>`);
    y += hgt;
  });
  // líneas: las de cada banda van en su borde exterior
  let yy = yc;
  for (let i = top.length - 1; i >= 0; i--) {
    const b = top[i];
    yy -= b.width * k;
    if (i > 0) lineAt(yy, b.line);
  }
  yy = yc;
  for (const b of p.right) {
    yy += b.width * k;
    lineAt(yy, b.line);
  }
  lineAt(yc, p.center);
  return h('div', { class: 'road-prev', html: `<svg viewBox="0 -2 ${W} ${H + 4}" width="100%" height="${H + 4}" preserveAspectRatio="none">${parts.join('')}</svg>` });
}

/** Controles de la sección (carriles, sentidos, anchos, línea, velocidad) sobre un objeto de opciones. */
export function sectionControls(o: KitOpts, dual: boolean, set: (patch: Partial<KitOpts>) => void, glorieta = false): HTMLElement[] {
  const out: HTMLElement[] = [];
  if (!dual && !glorieta)
    out.push(
      chips('Sentidos', String(o.sentidos) as '1' | '2', [
        ['2', '⇅ Doble', 'Doble sentido de circulación'],
        ['1', '↑ Único', 'Un solo sentido'],
      ], (v) => set({ sentidos: Number(v) as 1 | 2 })),
    );
  out.push(
    stepper(glorieta ? 'Carriles' : o.sentidos === 1 && !dual ? 'Carriles' : 'Carriles por sentido', o.carriles, { step: 1, min: 1, max: glorieta ? 3 : 5, set: (v) => set({ carriles: v }) }),
    stepper('Ancho de carril', o.anchoCarril, { step: 0.25, min: 2.5, max: 4.5, unit: 'm', dec: 2, set: (v) => set({ anchoCarril: v }) }),
    stepper('Arcén', o.arcen, { step: 0.5, min: 0, max: 3.5, unit: 'm', zero: 'Sin arcén', set: (v) => set({ arcen: v }) }),
    stepper('Acera', o.acera, { step: 0.5, min: 0, max: 6, unit: 'm', zero: 'Sin acera', set: (v) => set({ acera: v }) }),
  );
  if (dual) out.push(stepper('Mediana', o.mediana, { step: 1, min: 1, max: 20, unit: 'm', set: (v) => set({ mediana: v }) }));
  if (o.sentidos === 2 && !dual && !glorieta) out.push(chips('Línea central', LINES.some((l) => l[0] === o.linea) ? o.linea : 'discontinua', LINES, (v) => set({ linea: v })));
  if (!glorieta) out.push(stepper('Velocidad máxima', o.limite, { step: 10, min: 10, max: 130, unit: 'km/h', set: (v) => set({ limite: v }) }));
  return out;
}

/** Controles de forma de una vía tipo (longitud, radio, ángulo, orientación). */
export function shapeControls(type: KitId, o: KitOpts, set: (patch: Partial<KitOpts>) => void, joined = false): HTMLElement[] {
  const uses = KITS.find((k) => k.id === type)!.uses;
  const out: HTMLElement[] = [stepper(type === 'glorieta' ? 'Largo de los accesos' : 'Longitud', o.largo, { step: 20, min: 40, max: 1000, unit: 'm', set: (v) => set({ largo: v }) })];
  if (uses.includes('radio')) out.push(stepper(type === 'glorieta' ? 'Radio de la rotonda' : 'Radio de la curva', o.radio, { step: type === 'glorieta' ? 2 : 10, min: type === 'glorieta' ? 10 : 10, max: type === 'glorieta' ? 80 : 500, unit: 'm', set: (v) => set({ radio: v }) }));
  if (uses.includes('angulo')) {
    const a = Math.abs(o.angulo);
    out.push(stepper(type === 'curva' ? 'Cuánto gira' : 'Ángulo del cruce', a, { step: 15, min: type === 'curva' ? 15 : 30, max: type === 'curva' ? 180 : 150, unit: '°', set: (v) => set({ angulo: Math.sign(o.angulo || 1) * v }) }));
    if (type === 'curva')
      out.push(chips('Gira hacia', o.angulo < 0 ? 'izq' : 'der', [['izq', '↰ Izquierda'], ['der', '↱ Derecha']], (v) => set({ angulo: (v === 'izq' ? -1 : 1) * a })));
  }
  if (!joined)
    out.push(
      h(
        'div',
        { class: 'stp' },
        h('span', { class: 'stp-l' }, 'Girar'),
        h(
          'div',
          { class: 'stp-chips' },
          h('button', { class: 'stp-chip', title: 'Girar 15° a la izquierda', onclick: () => set({ rumbo: (o.rumbo + 345) % 360 }) }, '⟲ 15°'),
          h('button', { class: 'stp-chip', title: 'Girar 15° a la derecha', onclick: () => set({ rumbo: (o.rumbo + 15) % 360 }) }, '⟳ 15°'),
          h('button', { class: 'stp-chip', title: 'Girar 90°', onclick: () => set({ rumbo: (o.rumbo + 90) % 360 }) }, '90°'),
        ),
      ),
    );
  return out;
}

const kitSvg = (svg: string) => `<svg viewBox="0 0 60 60" stroke="currentColor" stroke-linecap="round">${svg}</svg>`;

/** Fila de tipos de vía (dibujos pequeños). */
export function typeCards(cur: KitId | null, pick: (k: KitId) => void, drag?: (k: KitId, e: PointerEvent) => void) {
  const wrap = h('div', { class: 'kit-grid' });
  for (const k of KITS)
    wrap.append(
      h(
        'button',
        {
          class: 'kit-card' + (k.id === cur ? ' on' : ''),
          title: drag ? `${k.label}: pulsa para elegirla o arrástrala al plano` : `Convertir en: ${k.label}`,
          onclick: () => pick(k.id),
          onpointerdown: drag ? (e: Event) => drag(k.id, e as PointerEvent) : undefined,
        },
        h('span', { class: 'kit-svg', html: kitSvg(k.svg) }),
        h('span', {}, k.id === 'autovia' ? 'Autovía' : k.id === 'incorporacion' ? 'Incorpora\u00ADción' : k.label),
      ),
    );
  return wrap;
}

/** Editor de la vía (o glorieta) seleccionada. */
export function roadEditor(ed: Editor, id: string, done: () => void): HTMLElement | null {
  const store = ed.store;
  const e = store.get(id) as RoadEntity | RoundaboutEntity | undefined;
  if (!e || (e.kind !== 'road' && e.kind !== 'roundabout')) return null;
  const p = store.project;
  const kit = e.kit;
  const members = kit ? kitMembers(p, kit.group) : [e];
  const roads = members.filter((m): m is RoadEntity => m.kind === 'road');
  const edit = (fn: () => void) => store.edit(() => (fn(), growTerrainFor(p)), { type: 'entities' });
  const wrap = h('div', { class: 'road-ed' });
  const title = kit ? `${KIT_LABEL[kit.type]}${members.length > 1 ? ` · ${e.name}` : ''}` : e.name;
  wrap.append(
    h('div', { class: 'road-ed-head' }, h('span', { class: 'road-ed-ic' }, '✎'), h('div', {}, h('small', { class: 'muted' }, 'Modificando'), h('b', {}, title)), h('button', { class: 'btn small primary', onclick: done }, 'Hecho')),
  );
  // tipo del conjunto (convertir un cruce en glorieta, una recta en curva…)
  if (kit) {
    wrap.append(
      h('div', { class: 'pp-title' }, 'Cambiar el tipo'),
      typeCards(kit.type, (t) => {
        if (t === kit.type) return;
        let nid: string | null = null;
        const opts: Partial<KitOpts> = t === 'glorieta' && kit.opts.radio > 40 ? { radio: 20 } : t === 'curva' && kit.opts.radio < 25 ? { radio: 60 } : {};
        edit(() => (nid = rebuildKit(p, kit.group, { type: t, opts })));
        if (nid) ed.select(nid);
      }),
    );
  }
  if (e.kind === 'road') {
    const o = roadOpts(e);
    const dual = !!kit?.dual || (e.profile.right[0]?.type === 'hierba' && e.profile.left[0]?.type === 'hierba');
    const set = (patch: Partial<KitOpts>) => edit(() => setRoadOpts(p, e, { ...o, ...patch }));
    wrap.append(
      h('div', { class: 'pp-title' }, roads.length > 1 ? `Esta vía: ${e.name}` : 'Carriles y anchos'),
      roadPreview(e.profile),
      ...sectionControls(o, dual, set),
    );
    if (roads.length > 1)
      wrap.append(
        h(
          'button',
          {
            class: 'btn small',
            title: 'Poner esta misma sección (carriles, arcén, acera…) en todas las vías del conjunto',
            onclick: () => edit(() => roads.forEach((r) => r !== e && setRoadOpts(p, r, { ...roadOpts(r), sentidos: o.sentidos, carriles: o.carriles, anchoCarril: o.anchoCarril, arcen: o.arcen, acera: o.acera, linea: o.linea }))),
          },
          'Igual en todas las vías del cruce',
        ),
      );
  } else {
    const rb = e;
    const lw = (rb.width - 1) / Math.max(1, rb.lanes);
    const set = (fn: () => void) => edit(() => (fn(), rb.kit && (rb.kit.opts = { ...rb.kit.opts, radio: rb.radius }), rb.kit && rb.kit.idx === 0 && members.forEach((m) => (m.kit!.opts.radio = rb.radius))));
    wrap.append(
      h('div', { class: 'pp-title' }, 'Rotonda'),
      stepper('Carriles del anillo', rb.lanes, { step: 1, min: 1, max: 3, set: (v) => set(() => ((rb.lanes = v), (rb.width = Math.round((v * lw + 1) * 100) / 100), (rb.radius = Math.max(rb.radius, rb.width + 4)))) }),
      stepper('Radio de la rotonda', rb.radius, { step: 2, min: Math.ceil(rb.width + 4), max: 80, unit: 'm', set: (v) => set(() => (rb.radius = v)) }),
      chips('Centro', rb.island, [['hierba', 'Césped'], ['pavimento', 'Pavimento'], ['tierra', 'Tierra']], (v) => set(() => (rb.island = v))),
      chips('Borde', rb.outer, [['arcen', 'Arcén'], ['acera', 'Acera'], ['ninguno', 'Nada']], (v) => set(() => ((rb.outer = v), v === 'acera' && rb.outerWidth < 1.5 && (rb.outerWidth = 2.5)))),
    );
  }
  // forma del conjunto
  if (kit) {
    const ko = kit.opts;
    wrap.append(
      h('div', { class: 'pp-title' }, members.length > 1 ? 'Forma de todo el conjunto' : 'Forma'),
      ...shapeControls(kit.type, ko, (patch) => edit(() => rebuildKit(p, kit.group, { opts: patch })), !!kit.onto),
    );
  }
  const shapeBtn = h(
    'button',
    {
      class: 'btn small' + (ed.shapeEdit ? ' on' : ''),
      title: 'Muestra todos los puntos de la vía: arrástralos para doblarla; los blancos añaden un punto nuevo',
      onclick: () => {
        ed.shapeEdit = !ed.shapeEdit;
        ed.refreshSelection();
        shapeBtn.classList.toggle('on', ed.shapeEdit);
      },
    },
    'Doblar la vía (puntos)',
  );
  wrap.append(
    h('p', { class: 'muted pb-help' }, 'Para moverla: mantén pulsado sobre ella y arrastra. Los puntos naranjas de los extremos la alargan o acortan.'),
    h(
      'div',
      { class: 'row' },
      e.kind === 'road' ? shapeBtn : null,
      h(
        'button',
        {
          class: 'btn small danger',
          onclick: () => {
            const ids = new Set(members.map((m) => m.id));
            edit(() => (p.entities = p.entities.filter((x) => !ids.has(x.id))));
            ed.select(null);
          },
        },
        members.length > 1 ? 'Borrar el conjunto' : 'Borrar la vía',
      ),
    ),
  );
  return wrap;
}

/** Vía (o glorieta) bajo un punto del suelo. */
export function roadAt(ed: Editor, x: number, z: number): string | null {
  let best: { id: string; d: number } | null = null;
  for (const e of ed.store.project.entities) {
    if (e.hidden) continue;
    if (e.kind === 'roundabout') {
      const d = Math.hypot(x - e.cx, z - e.cz) - e.radius;
      if (d < 2 && (!best || d < best.d)) best = { id: e.id, d };
    } else if (e.kind === 'road') {
      const S = ed.world.samples.get(e.id);
      if (!S) continue;
      const hw = Math.max(...[e.profile.left, e.profile.right].map((b) => b.reduce((a, c) => a + c.width, 0)));
      for (const s of S) {
        const d = Math.hypot(x - s.x, z - s.z) - hw;
        if (d < 1 && (!best || d < best.d)) best = { id: e.id, d };
      }
    }
  }
  return best?.id ?? null;
}
