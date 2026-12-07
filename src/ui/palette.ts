import type { Editor } from '../editor';
import { growTerrainFor, LINEAR_DEFS } from '../model/defaults';
import { DEFAULT_KIT, KIT_STYLES, KITS, kitProfile, placeKit, planKit, type KitId, type KitOpts, type RoadTrace } from '../model/roadKits';
import { newId } from '../model/store';
import type { CtrlPoint, Entity, LinearEntity, Params, PropEntity, RoadEntity, VehicleEntity, VehicleType } from '../model/types';
import { CATALOG } from '../scene/props';
import { roadHeadings } from '../tools/dial';
import { genericSpec, TYPICAL } from '../vehicles/spec';
import { clear, h, toast } from './dom';
import { roadAt, roadEditor, roadPreview, sectionControls, shapeControls, chips, typeCards } from './roadPanel';
import * as THREE from 'three';

/**
 * Paleta del plano 2D: todo lo que se puede añadir a un croquis, ordenado en pestañas.
 * Cada elemento se arrastra al plano y se suelta donde va (o se pulsa y después se hace clic en el
 * plano); queda orientado con la vía cercana. Después se arrastra para moverlo y se gira con sus
 * flechas. Con una vía seleccionada, la pestaña Vías la modifica (carriles, arcén, tipo…).
 */
export type PaletteTab = 'vias' | 'vehiculos' | 'animales' | 'senales' | 'entorno' | 'restos';

const TABS: [PaletteTab, string][] = [
  ['vias', 'Vías'],
  ['vehiculos', 'Vehículos'],
  ['animales', 'Animales'],
  ['senales', 'Señales'],
  ['entorno', 'Entorno'],
  ['restos', 'Restos y huellas'],
];

const I = (d: string) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC = {
  car: I('<path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/>'),
  truck: I('<path d="M2 6h12v10H2zM14 10h4l3 3v3h-7z"/><circle cx="6" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/>'),
  bike: I('<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h5l3 7M10 9l-1-3"/>'),
  ped: I('<circle cx="12" cy="4.5" r="2"/><path d="M12 7v7M12 14l-3 7M12 14l3 7M8 10l4-2 4 2"/>'),
  paw: I('<circle cx="7" cy="9" r="1.8"/><circle cx="12" cy="6.5" r="1.8"/><circle cx="17" cy="9" r="1.8"/><path d="M8 17c0-3 2-5 4-5s4 2 4 5-2 3-4 3-4 0-4-3z"/>'),
  pc: I('<circle cx="12" cy="12" r="7"/><path d="M8 8l8 8M16 8l-8 8"/>'),
  sign: I('<path d="M12 22V11"/><circle cx="12" cy="7" r="5"/>'),
  tree: I('<circle cx="12" cy="9" r="6"/><path d="M12 15v6"/>'),
  lamp: I('<path d="M8 21V5h7M15 5v3"/><path d="M13 8h4l-2 3z"/>'),
  skid: I('<path d="M6 21C8 14 8 8 7 3M12 21c2-7 2-13 1-18"/>'),
  stain: I('<path d="M5 14c0-4 5-5 7-8 2 3 7 4 7 8a7 5 0 0 1-14 0z"/>'),
  debris: I('<path d="M4 18l3-2 1 3zM10 12l3-1-1 3zM16 17l4 1-3 2zM14 6l2-2 1 3zM6 8l2 1-2 1z"/>'),
  box: I('<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>'),
  wall: I('<path d="M3 18h18M3 13h18M3 8h18M7 8v5M15 8v5M11 13v5M19 13v5"/>'),
  pen: I('<path d="M4 20l4-1 11-11-3-3L5 16z"/>'),
};

const VEHICLES: [VehicleType, string, string][] = [
  ['compacto', 'Turismo', IC.car],
  ['suv', 'SUV / todoterreno', IC.car],
  ['furgoneta', 'Furgoneta', IC.truck],
  ['furgon', 'Furgón', IC.truck],
  ['camion', 'Camión', IC.truck],
  ['autobus', 'Autobús', IC.truck],
  ['moto', 'Moto', IC.bike],
  ['ciclomotor', 'Ciclomotor', IC.bike],
  ['bicicleta', 'Bicicleta', IC.bike],
  ['patinete', 'Patinete', IC.bike],
  ['peaton', 'Peatón', IC.ped],
];
const ANIMALS: VehicleType[] = ['perro', 'gato', 'conejo', 'zorro', 'jabali', 'ciervo', 'caballo', 'vaca'];

interface Ctx {
  ed: Editor;
  /** Pide un clic en el plano y llama a fn con el punto. */
  atClick: (msg: string, fn: (x: number, z: number) => void) => void;
  /** Coloca un punto de colisión en (x, z). */
  collisionAt: (x: number, z: number) => void;
  close: () => void;
  /** Empieza o termina un arrastre desde la paleta (en el móvil, la hoja se aparta). */
  dragging?: (on: boolean) => void;
  /** Volver a mostrar la paleta (en el móvil, tras elegir algo en el plano). */
  reopen?: () => void;
}

/** Algo que se coloca en un punto del plano: con un clic después de pulsar, o arrastrándolo. */
interface Placer {
  msg: string;
  at: (x: number, z: number) => void;
}

export function buildPalette(c: Ctx) {
  const { ed, atClick } = c;
  const store = ed.store;
  const el = h('div', { class: 'plano-palette' });
  const tabsEl = h('div', { class: 'pp-tabs', role: 'tablist' });
  const body = h('div', { class: 'pp-body' });
  el.append(tabsEl, body);
  let tab: PaletteTab = 'vias';
  let kit: KitId = 'recta';
  const opts: KitOpts = { ...DEFAULT_KIT };
  let style = 'convencional';
  let skidLen = 15;

  // ---------- arrastrar al plano ----------
  let drag: { act: Placer; x0: number; y0: number; on: boolean; touch: boolean; held: boolean; timer: number; ghost: HTMLElement | null; label: string; icon: string } | null = null;
  let justDragged = 0;
  const overMap = (x: number, y: number) => {
    const t = document.elementFromPoint(x, y) as HTMLElement | null;
    return !!t && (t === ed.vp.renderer.domElement || !!t.closest('.labels-layer'));
  };
  const beginDrag = () => {
    if (!drag || drag.on) return;
    drag.on = true;
    navigator.vibrate?.(20);
    drag.ghost = h('div', { class: 'pp-drag' }, h('span', { class: 'pp-ic', html: drag.icon }), h('span', {}, drag.label));
    document.body.append(drag.ghost);
    document.body.classList.add('pal-drag');
    c.dragging?.(true);
  };
  const moveGhost = (x: number, y: number) => {
    if (!drag?.ghost) return;
    drag.ghost.style.left = `${x}px`;
    drag.ghost.style.top = `${y}px`;
    drag.ghost.classList.toggle('ok', overMap(x, y));
  };
  const endDrag = (x: number, y: number, drop: boolean) => {
    const d = drag;
    drag = null;
    if (!d) return;
    clearTimeout(d.timer);
    if (!d.on) return;
    justDragged = performance.now();
    d.ghost?.remove();
    document.body.classList.remove('pal-drag');
    c.dragging?.(false);
    if (!drop) return;
    if (!overMap(x, y)) return void toast('Suéltalo encima del plano.', 'info', 2500);
    const g = ed.groundPick(ed.vp.raycaster({ clientX: x, clientY: y }));
    if (!g) return;
    ed.pickOnce = null;
    ed.setHint?.('');
    d.act.at(g.x, g.z);
  };
  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dist = Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0);
    if (!drag.on) {
      if (!drag.touch && dist > 6) beginDrag();
      else if (drag.touch && !drag.held && dist > 10) {
        // el dedo se desliza sin esperar: es para desplazar la lista
        clearTimeout(drag.timer);
        drag = null;
        return;
      }
    }
    moveGhost(e.clientX, e.clientY);
  });
  window.addEventListener('pointerup', (e) => drag && endDrag(e.clientX, e.clientY, true));
  window.addEventListener('pointercancel', (e) => drag && endDrag(e.clientX, e.clientY, false));
  // mientras se arrastra con el dedo, la lista no se desplaza
  el.addEventListener('touchmove', (e) => drag?.on && e.preventDefault(), { passive: false });
  const startDrag = (e: PointerEvent, act: Placer, icon: string, label: string) => {
    if (e.button !== 0) return;
    const touch = e.pointerType !== 'mouse';
    drag = { act, x0: e.clientX, y0: e.clientY, on: false, touch, held: false, timer: 0, ghost: null, label, icon };
    if (touch)
      drag.timer = window.setTimeout(() => {
        if (!drag) return;
        drag.held = true;
        beginDrag();
        moveGhost(drag.x0, drag.y0);
      }, 280);
  };

  /** `click`: qué hace pulsarlo (por defecto, pedir un clic en el plano para colocarlo). */
  const item = (icon: string, label: string, act: Placer | (() => void), title = '', click?: () => void) =>
    typeof act === 'function'
      ? h('button', { class: 'pp-item', title: title || label, onclick: act }, h('span', { class: 'pp-ic', html: icon }), h('span', {}, label))
      : h(
          'button',
          {
            class: 'pp-item drag',
            title: `${title || label} · arrástralo al plano (o pulsa y haz clic donde va)`,
            onpointerdown: (e: Event) => startDrag(e as PointerEvent, act, icon, label),
            onclick: () => performance.now() - justDragged > 300 && (click ? click() : atClick(act.msg, act.at)),
          },
          h('span', { class: 'pp-ic', html: icon }),
          h('span', {}, label),
        );
  const group = (title: string, ...items: (HTMLElement | null)[]) => h('div', { class: 'pp-group' }, h('div', { class: 'pp-title' }, title), h('div', { class: 'pp-items' }, ...items));

  // ---------- colocar ----------
  const headingAt = (x: number, z: number) => roadHeadings(ed.world, x, z)[0] ?? 0;
  const prop = (type: string, name: string, params: Params = {}, rotOff = 0): Placer => ({
    msg: `Haz clic donde va: ${name.toLowerCase()}`,
    at: (x, z) => {
      const pe: PropEntity = { id: newId('p'), kind: 'prop', type, name, x, z, rot: (headingAt(x, z) + rotOff) % 360, dy: 0, params: { ...(CATALOG[type]?.defaults ?? {}), ...params } };
      store.add(pe);
      ed.select(pe.id);
      toast(`${name}: arrástralo para moverlo y gíralo con las flechas.`, 'info', 3500);
    },
  });
  const participant = (tipo: VehicleType): Placer => ({
    msg: '',
    at: (x, z) => {
      c.close();
      ed.addVehicle?.(genericSpec(tipo), { x, z });
    },
  });
  const addParticipant = (tipo: VehicleType) => {
    c.close();
    ed.addVehicle?.(genericSpec(tipo));
  };
  const pItem = (icon: string, label: string, tipo: VehicleType, title = '') => item(icon, label, participant(tipo), title, () => addParticipant(tipo));
  const linear = (type: LinearEntity['type'], name: string, pts: (x: number, z: number, hd: number) => CtrlPoint[], params: Params = {}): Placer => ({
    msg: `Haz clic donde empieza: ${name.toLowerCase()}`,
    at: (x, z) => {
      const hd = headingAt(x, z);
      const e: LinearEntity = { id: newId('l'), kind: 'linear', type, name, points: pts(x, z, hd), params: { ...LINEAR_DEFS[type].defaults, ...params } };
      store.add(e);
      ed.select(e.id);
      toast(`${name}: arrástrala para moverla.`, 'info', 3500);
    },
  });
  /** Huella tipo: recta, con desvío, derrape en curva o de una sola rueda. */
  const skid = (kind: 'recta' | 'desvio' | 'derrape' | 'moto'): Placer => {
    const names = { recta: 'Frenada recta', desvio: 'Frenada con desvío', derrape: 'Derrape en curva', moto: 'Huella de moto' };
    const pl = (L: number) =>
      linear(
        'huella',
        `${names[kind]} (${L} m)`,
        (x, z, hd) => {
          const f = [Math.sin((hd * Math.PI) / 180), -Math.cos((hd * Math.PI) / 180)];
          const r = [-f[1], f[0]];
          // a lo largo (u, 0–1) y hacia la derecha (v, m)
          const path: [number, number][] =
            kind === 'desvio'
              ? [[0, 0], [0.45, 0], [0.75, 0.35], [1, 1.4]]
              : kind === 'derrape'
                ? [[0, 0], [0.25, 0.25], [0.5, 1.0], [0.75, 2.3], [1, 4.2]].map(([u, v]) => [u, (v * L) / 15] as [number, number])
                : [[0, 0], [0.5, 0], [1, 0]];
          return path.map(([u, v]) => ({ x: x + f[0] * u * L + r[0] * v, z: z + f[1] * u * L + r[1] * v, h: null }));
        },
        kind === 'moto' ? { ruedas: 1, ancho: 0.14 } : kind === 'derrape' ? { ruedas: 2, separacion: 1.55, ancho: 0.3 } : {},
      );
    return { msg: pl(skidLen).msg, at: (x, z) => pl(skidLen).at(x, z) };
  };

  // ---------- vías ----------
  /** Ejes de las vías que ya hay (para unir la nueva con ellas). */
  const traces = (): RoadTrace[] =>
    store.project.entities
      .filter((e): e is RoadEntity => e.kind === 'road' && !e.hidden)
      .map((road) => {
        const S = ed.world.samples.get(road.id);
        const pts = S && S.length > 1 ? S.filter((_, i) => i % 4 === 0 || i === S.length - 1).map((q) => ({ x: q.x, z: q.z })) : road.points.map((q) => ({ x: q.x, z: q.z }));
        return { road, pts };
      });
  const kitAt = (id: KitId) => (x: number, z: number) => {
    const first = !store.project.entities.some((e) => e.kind === 'road' || e.kind === 'roundabout');
    const plan = planKit(id, kitOpts(id), x, z, traces());
    let ents: Entity[] = [];
    store.edit(() => ((ents = placeKit(store.project, id, plan)), growTerrainFor(store.project)), { type: 'entities' });
    ed.select(ents[0]?.id ?? null);
    if (first) {
      const box = new THREE.Box3();
      for (const e of ents) {
        if (e.kind === 'road') for (const p of e.points) box.expandByPoint(new THREE.Vector3(p.x, 0, p.z));
        else if (e.kind === 'roundabout') box.expandByPoint(new THREE.Vector3(e.cx, 0, e.cz));
      }
      if (!box.isEmpty()) setTimeout(() => ed.vp.frameBox(box.expandByScalar(10)), 200);
    }
    const where = document.body.classList.contains('mobile') ? 'con «✎ Modificar vía»' : 'en el panel de la izquierda';
    toast(`${plan.note ? plan.note + '. ' : ''}Ya puedes cambiarle carriles, arcén o tipo ${where}.`, 'info', 5000);
  };
  const kitPlacer = (id: KitId): Placer => ({ msg: `Haz clic donde va: ${KITS.find((k) => k.id === id)!.label.toLowerCase()}`, at: kitAt(id) });
  /** Opciones con los ajustes propios de cada tipo (radio de rotonda, carriles de autovía…). */
  const kitOpts = (id: KitId): KitOpts => {
    const o = { ...opts };
    if (id === 'autovia' && o.carriles < 2) Object.assign(o, KIT_STYLES.find((s) => s.id === 'autovia')!.opts);
    if (id === 'glorieta' && o.radio > 40) o.radio = 20;
    if (id === 'curva' && o.radio < 25) o.radio = 60;
    return o;
  };
  const chooseKit = (id: KitId) => {
    if (id === 'autovia' && opts.carriles < 2) style = 'autovia';
    Object.assign(opts, kitOpts(id));
    kit = id;
  };

  const newRoadView = () => {
    const wrap = h('div', {});
    const hasRoads = store.project.entities.some((e) => (e.kind === 'road' || e.kind === 'roundabout') && !e.hidden);
    const dual = kit === 'autovia';
    wrap.append(
      h('p', { class: 'muted pb-help' }, 'Arrastra una vía al plano (o elígela y pulsa «Colocar»). Si la sueltas encima de otra vía o junto a su final, se unen.'),
      typeCards(kit, (k) => (chooseKit(k), draw()), (k, e) => startDrag(e, kitPlacer(k), `<svg viewBox="0 0 60 60" width="22" height="22" stroke="currentColor" stroke-linecap="round">${KITS.find((x) => x.id === k)!.svg}</svg>`, KITS.find((x) => x.id === k)!.label)),
      chips(
        'Tipo',
        style,
        KIT_STYLES.map((st) => [st.id, st.label.replace('Carretera ', '').replace('Calle de ', '').replace(' / autopista', ''), st.label] as [string, string, string]),
        (v) => {
          style = v;
          Object.assign(opts, KIT_STYLES.find((s) => s.id === v)!.opts);
          draw();
        },
      ),
      roadPreview(kitProfile(opts, dual)),
      ...sectionControls(opts, dual, (patch) => (Object.assign(opts, patch), draw()), kit === 'glorieta'),
      ...shapeControls(kit, opts, (patch) => (Object.assign(opts, patch), draw())),
      h(
        'div',
        { class: 'row end' },
        hasRoads
          ? h(
              'button',
              {
                class: 'btn',
                title: 'Elegir en el plano la vía que quieres cambiar (también: clic derecho sobre ella)',
                onclick: () => {
                  const list = store.project.entities.filter((e) => (e.kind === 'road' || e.kind === 'roundabout') && !e.hidden);
                  if (list.length === 1) return ed.select(list[0].id);
                  atClick('Haz clic en la vía que quieres cambiar', (x, z) => {
                    const id = roadAt(ed, x, z);
                    if (id) ed.select(id);
                    else toast('Ahí no hay ninguna vía. Prueba otra vez con «Modificar una vía».', 'info', 3000);
                    c.reopen?.();
                  });
                },
              },
              '✎ Modificar una vía',
            )
          : null,
        h('button', { class: 'btn primary', onclick: () => atClick(kitPlacer(kit).msg, kitPlacer(kit).at) }, 'Colocar en el plano ▸'),
      ),
      group(
        'Otros trazos',
        item(IC.pen, 'Carretera a mano', () => (c.close(), ed.setTool('road')), 'Dibuja el eje de una carretera punto a punto'),
        item(IC.wall, 'Muro', () => (c.close(), ed.drawLinear?.('muro'))),
        item(IC.wall, 'Valla', () => (c.close(), ed.drawLinear?.('valla'))),
        item(IC.wall, 'Guardarraíl', () => (c.close(), ed.drawLinear?.('guardarrail'))),
        item(IC.wall, 'Bordillo', () => (c.close(), ed.drawLinear?.('bordillo'))),
      ),
    );
    return wrap;
  };
  const selectedRoad = () => {
    const sel = store.selection;
    const e = sel && !sel.mark ? store.get(sel.id) : undefined;
    return e && (e.kind === 'road' || e.kind === 'roundabout') ? e.id : null;
  };
  const kitView = () => {
    const id = selectedRoad();
    return (id && roadEditor(ed, id, () => ed.select(null))) || newRoadView();
  };

  const views: Record<PaletteTab, () => HTMLElement> = {
    vias: kitView,
    vehiculos: () =>
      h(
        'div',
        {},
        h('p', { class: 'muted pb-help' }, 'Arrastra el vehículo al plano donde estaba al principio (A1); después haz clic en A2, A3… Al colocar cada una indica si es de paso, un choque (PC) o la final (PF).'),
        group('Vehículos y personas', ...VEHICLES.map(([t, l, ic]) => pItem(ic, l, t, `Añadir: ${TYPICAL[t].label}`)), item(IC.car, 'Modelo concreto…', () => (c.close(), ed.setTool('vehicle')), 'Buscar marca y modelo en el catálogo')),
        group('Choque', item(IC.pc, 'Punto de colisión', { msg: 'Haz clic en el punto de colisión', at: c.collisionAt }, 'Marcar un punto de colisión (PC1, PC2…)')),
      ),
    animales: () =>
      h(
        'div',
        {},
        h('p', { class: 'muted pb-help' }, 'Como los vehículos: arrástralo a su primera posición y haz clic en las siguientes (1, 2, 3…). Si no se mueve, pulsa «Terminar» tras la primera.'),
        group('Animales', ...ANIMALS.map((t) => pItem(IC.paw, TYPICAL[t].label, t))),
      ),
    senales: () =>
      h(
        'div',
        {},
        group(
          'Señales verticales',
          item(IC.sign, 'STOP', prop('senal', 'Señal de STOP', { senal: 'stop' })),
          item(IC.sign, 'Ceda el paso', prop('senal', 'Ceda el paso', { senal: 'ceda' })),
          item(IC.sign, 'Velocidad máxima', prop('senal', 'Límite de velocidad', { senal: 'velocidad', valor: '50' })),
          item(IC.sign, 'Prohibido adelantar', prop('senal', 'Prohibido adelantar', { senal: 'adelantar' })),
          item(IC.sign, 'Dirección prohibida', prop('senal', 'Dirección prohibida', { senal: 'entrada' })),
          item(IC.sign, 'Paso de peatones', prop('senal', 'Señal de paso de peatones', { senal: 'paso_peatones' })),
          item(IC.sign, 'Curva peligrosa', prop('senal', 'Curva peligrosa', { senal: 'curva_der' })),
          item(IC.sign, 'Intersección', prop('senal', 'Intersección', { senal: 'interseccion' })),
          item(IC.lamp, 'Semáforo', prop('semaforo', 'Semáforo')),
        ),
        group(
          'Marcas viales',
          item(IC.wall, 'Paso de peatones', prop('paso_peatones', 'Paso de peatones', {}, 90)),
          item(IC.wall, 'Línea de STOP', prop('linea_detencion', 'Línea de detención (STOP)', { tipo: 'continua', texto_stop: true })),
          item(IC.wall, 'Línea de ceda', prop('linea_detencion', 'Línea de ceda el paso', { tipo: 'discontinua', texto_stop: false })),
          item(IC.wall, 'Flecha', prop('flecha', 'Flecha')),
        ),
      ),
    entorno: () =>
      h(
        'div',
        {},
        group(
          'Vegetación',
          item(IC.tree, 'Árbol', prop('arbol', 'Árbol')),
          item(IC.tree, 'Pino', prop('arbol', 'Pino', { especie: 'pino', altura: 10 })),
          item(IC.tree, 'Arbusto', prop('arbol', 'Arbusto', { especie: 'arbusto', altura: 1.5, copa: 2 })),
          item(IC.box, 'Roca', prop('roca', 'Roca')),
        ),
        group(
          'Urbano',
          item(IC.lamp, 'Farola', prop('farola', 'Farola')),
          item(IC.sign, 'Poste', prop('poste', 'Poste')),
          item(IC.sign, 'Bolardo', prop('bolardo', 'Bolardo')),
          item(IC.box, 'Banco', prop('banco', 'Banco')),
          item(IC.box, 'Papelera', prop('papelera', 'Papelera')),
          item(IC.box, 'Contenedor', prop('contenedor', 'Contenedor')),
          item(IC.box, 'Marquesina', prop('marquesina', 'Marquesina de autobús')),
          item(IC.box, 'Jardinera', prop('jardinera', 'Jardinera')),
          item(IC.sign, 'Cono', prop('cono', 'Cono de tráfico')),
          item(IC.box, 'Edificio', prop('edificio', 'Edificio')),
          item(IC.box, 'Caseta', prop('caseta', 'Caseta')),
        ),
      ),
    restos: () => {
      const len = h('input', { type: 'number', min: 1, max: 150, step: 1, value: skidLen, onchange: (e: Event) => (skidLen = Math.max(1, Math.min(150, Number((e.target as HTMLInputElement).value) || skidLen))) });
      return h(
        'div',
        {},
        group(
          'Huellas en el suelo',
          item(IC.skid, 'Frenada recta', skid('recta'), 'Dos huellas paralelas en línea recta (frenada con ruedas bloqueadas)'),
          item(IC.skid, 'Frenada con desvío', skid('desvio'), 'Frenada que se tuerce al final (volantazo o impacto)'),
          item(IC.skid, 'Derrape en curva', skid('derrape'), 'Huellas curvas de derrape lateral'),
          item(IC.skid, 'Moto / una rueda', skid('moto'), 'Una sola huella estrecha'),
          item(IC.pen, 'Dibujar a mano', () => (c.close(), ed.drawLinear?.('huella'), toast('Dibuja la huella: clic en cada punto, doble clic o Intro para terminar.', 'info', 5000))),
          h('label', { class: 'kit-f' }, h('span', {}, 'Longitud'), len, h('small', {}, 'm')),
        ),
        group(
          'Manchas',
          item(IC.stain, 'Aceite', prop('mancha', 'Mancha de aceite', { tipo: 'aceite' })),
          item(IC.stain, 'Gasóleo', prop('mancha', 'Mancha de gasóleo', { tipo: 'gasoil', forma: 'reguero', largo: 6, ancho: 0.8 })),
          item(IC.stain, 'Agua', prop('mancha', 'Charco de agua', { tipo: 'agua', largo: 3, ancho: 2 })),
          item(IC.stain, 'Refrigerante', prop('mancha', 'Refrigerante', { tipo: 'refrigerante', forma: 'salpicado' })),
          item(IC.stain, 'Arena / sepiolita', prop('mancha', 'Arena', { tipo: 'arena', largo: 3, ancho: 2.5 })),
          item(IC.stain, 'Tierra / barro', prop('mancha', 'Tierra', { tipo: 'tierra', forma: 'salpicado', largo: 4, ancho: 3 })),
        ),
        group(
          'Restos y objetos',
          item(IC.debris, 'Restos del choque', prop('restos', 'Restos del choque', { tipo: 'mezcla' })),
          item(IC.debris, 'Cristales', prop('restos', 'Cristales', { tipo: 'cristales', cantidad: 80 })),
          item(IC.car, 'Pieza suelta', prop('pieza', 'Pieza suelta')),
          item(IC.box, 'Objeto en la vía', prop('objeto', 'Objeto en la vía')),
          item(IC.box, 'Neumático', prop('objeto', 'Neumático', { forma: 'neumatico', ancho: 0.65, alto: 0.2 })),
          item(IC.box, 'Piedra', prop('objeto', 'Piedra', { forma: 'piedra', largo: 0.5, ancho: 0.4, alto: 0.3, color: '#8b867c' })),
        ),
      );
    },
  };

  let shownTab: PaletteTab | null = null;
  const draw = () => {
    clear(tabsEl);
    for (const [k, l] of TABS) tabsEl.append(h('button', { class: 'pp-tab' + (k === tab ? ' on' : ''), role: 'tab', 'aria-selected': String(k === tab), onclick: () => ((tab = k), draw()) }, l));
    // al redibujar la misma pestaña se conserva el desplazamiento
    const top = shownTab === tab ? body.scrollTop : 0;
    clear(body);
    body.append(views[tab]());
    body.scrollTop = top;
    shownTab = tab;
  };
  draw();
  // la pestaña Vías muestra el editor de la vía seleccionada (y sus valores al cambiarlos)
  let lastSel: string | null = null;
  store.onSelect(() => {
    const id = selectedRoad();
    if (id) tab = 'vias';
    if (tab === 'vias' && id !== lastSel) draw();
    lastSel = id;
  });
  store.on(() => tab === 'vias' && selectedRoad() && !drag && draw());
  return {
    el,
    setTab(t: PaletteTab) {
      tab = t;
      draw();
    },
  };
}

/** Participantes visibles (vehículos, peatones y animales). */
export const participants = (ed: Editor) => ed.store.project.entities.filter((e): e is VehicleEntity => e.kind === 'vehicle' && !e.hidden);
