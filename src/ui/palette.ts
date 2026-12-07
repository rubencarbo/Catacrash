import type { Editor } from '../editor';
import { LINEAR_DEFS } from '../model/defaults';
import { buildKit, DEFAULT_KIT, KIT_STYLES, KITS, type KitId, type KitOpts } from '../model/roadKits';
import { newId } from '../model/store';
import type { CtrlPoint, LinearEntity, LineType, Params, PropEntity, VehicleEntity, VehicleType } from '../model/types';
import { CATALOG } from '../scene/props';
import { roadHeadings } from '../tools/dial';
import { genericSpec, TYPICAL } from '../vehicles/spec';
import { clear, h, toast } from './dom';
import * as THREE from 'three';

/**
 * Paleta del plano 2D: todo lo que se puede añadir a un croquis, ordenado en pestañas.
 * Cada botón pide un clic en el plano y coloca el elemento ahí (orientado con la vía cercana);
 * después se arrastra para moverlo, se gira con sus flechas y se ajusta en el panel.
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
  addCollision: () => void;
  close: () => void;
}

export function buildPalette(c: Ctx) {
  const { ed, atClick } = c;
  const store = ed.store;
  const el = h('div', { class: 'plano-palette' });
  let tab: PaletteTab = 'vias';
  let kit: KitId = 'recta';
  const opts: KitOpts = { ...DEFAULT_KIT };
  let skidLen = 15;

  const item = (icon: string, label: string, fn: () => void, title = '') => h('button', { class: 'pp-item', title: title || label, onclick: fn }, h('span', { class: 'pp-ic', html: icon }), h('span', {}, label));
  const group = (title: string, ...items: (HTMLElement | null)[]) => h('div', { class: 'pp-group' }, h('div', { class: 'pp-title' }, title), h('div', { class: 'pp-items' }, ...items));

  // ---------- colocar ----------
  const headingAt = (x: number, z: number) => roadHeadings(ed.world, x, z)[0] ?? 0;
  const addProp = (type: string, name: string, params: Params = {}, rotOff = 0) =>
    atClick(`Haz clic donde va: ${name.toLowerCase()}`, (x, z) => {
      const pe: PropEntity = { id: newId('p'), kind: 'prop', type, name, x, z, rot: (headingAt(x, z) + rotOff) % 360, dy: 0, params: { ...(CATALOG[type]?.defaults ?? {}), ...params } };
      store.add(pe);
      ed.select(pe.id);
      toast(`${name}: arrástralo para moverlo, gíralo con las flechas y cambia sus medidas en el panel.`, 'info', 4500);
    });
  const addParticipant = (tipo: VehicleType) => {
    c.close();
    ed.addVehicle?.(genericSpec(tipo));
  };
  const addLinear = (type: LinearEntity['type'], name: string, pts: (x: number, z: number, hd: number) => CtrlPoint[], params: Params = {}) =>
    atClick(`Haz clic donde empieza: ${name.toLowerCase()}`, (x, z) => {
      const hd = headingAt(x, z);
      const e: LinearEntity = { id: newId('l'), kind: 'linear', type, name, points: pts(x, z, hd), params: { ...LINEAR_DEFS[type].defaults, ...params } };
      store.add(e);
      ed.select(e.id);
      toast(`${name}: arrástrala para moverla; selecciona sus puntos para cambiar la forma.`, 'info', 4500);
    });
  /** Huella tipo: recta, con desvío, derrape en curva o de una sola rueda. */
  const skid = (kind: 'recta' | 'desvio' | 'derrape' | 'moto') => {
    const names = { recta: 'Frenada recta', desvio: 'Frenada con desvío', derrape: 'Derrape en curva', moto: 'Huella de moto' };
    addLinear(
      'huella',
      `${names[kind]} (${skidLen} m)`,
      (x, z, hd) => {
        const L = skidLen;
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
  };
  const placeKit = () =>
    atClick(`Haz clic donde va el centro de: ${KITS.find((k) => k.id === kit)!.label.toLowerCase()}`, (x, z) => {
      const ents = buildKit(kit, opts, x, z);
      store.edit(() => store.project.entities.push(...ents), { type: 'entities' });
      ed.select(ents[0]?.id ?? null);
      // encuadre de lo colocado
      const box = new THREE.Box3();
      for (const e of ents) {
        if (e.kind === 'road') for (const p of e.points) box.expandByPoint(new THREE.Vector3(p.x, 0, p.z));
        else if (e.kind === 'roundabout') box.expandByPoint(new THREE.Vector3(e.cx, 0, e.cz));
      }
      if (!box.isEmpty()) setTimeout(() => ed.vp.frameBox(box.expandByScalar(10)), 200);
      toast('Vía colocada. Arrástrala para moverla; en el panel puedes cambiar carriles, arcenes y aceras de cada vía.', 'info', 6000);
    });

  // ---------- pestaña Vías ----------
  const kitView = () => {
    const wrap = h('div', {});
    const styles = h('div', { class: 'pp-items' });
    for (const st of KIT_STYLES)
      styles.append(h('button', { class: 'btn small', title: 'Rellena las opciones con los valores típicos', onclick: () => (Object.assign(opts, st.opts), draw()) }, st.label));
    const cards = h('div', { class: 'tpl-grid kit-grid' });
    for (const k of KITS)
      cards.append(
        h(
          'button',
          { class: 'tpl' + (k.id === kit ? ' on' : ''), onclick: () => ((kit = k.id), k.id === 'autovia' && opts.carriles < 2 && Object.assign(opts, KIT_STYLES.find((s) => s.id === 'autovia')!.opts), draw()) },
          h('span', { class: 'tpl-svg', html: `<svg viewBox="0 0 60 60" stroke="currentColor" stroke-linecap="round">${k.svg}</svg>` }),
          h('strong', {}, k.label),
        ),
      );
    const uses = KITS.find((k) => k.id === kit)!.uses;
    const numF = (key: keyof KitOpts, label: string, unit: string, min: number, max: number, step: number) =>
      h(
        'label',
        { class: 'kit-f' },
        h('span', {}, label),
        h('input', { type: 'number', min, max, step, value: opts[key] as number, onchange: (e: Event) => ((opts[key] as number) = Math.min(max, Math.max(min, Number((e.target as HTMLInputElement).value) || (opts[key] as number)))) }),
        unit ? h('small', {}, unit) : null,
      );
    const selF = (label: string, value: string, list: [string, string][], set: (v: string) => void) => {
      const s = h('select', { onchange: (e: Event) => (set((e.target as HTMLSelectElement).value), draw()) });
      for (const [v, l] of list) s.append(h('option', { value: v, selected: v === value }, l));
      return h('label', { class: 'kit-f' }, h('span', {}, label), s);
    };
    const dual = kit === 'autovia';
    const form = h(
      'div',
      { class: 'kit-form' },
      kit === 'glorieta' || dual || kit === 'incorporacion'
        ? null
        : selF('Sentidos', String(opts.sentidos), [['2', 'Doble sentido'], ['1', 'Sentido único']], (v) => (opts.sentidos = Number(v) as 1 | 2)),
      numF('carriles', kit === 'glorieta' ? 'Carriles del anillo' : 'Carriles por sentido', '', 1, 4, 1),
      numF('anchoCarril', 'Ancho de carril', 'm', 2.5, 4.5, 0.05),
      numF('arcen', 'Arcén', 'm', 0, 3.5, 0.1),
      numF('acera', 'Acera', 'm', 0, 6, 0.1),
      dual ? numF('mediana', 'Mediana', 'm', 1, 20, 0.5) : null,
      opts.sentidos === 2 && !dual && kit !== 'glorieta'
        ? selF('Línea central', opts.linea, [['discontinua', 'Discontinua'], ['continua', 'Continua'], ['doble_continua', 'Doble continua'], ['mixta_a', 'Continua + discontinua'], ['ninguna', 'Sin línea']], (v) => (opts.linea = v as LineType))
        : null,
      uses.includes('radio') ? numF('radio', kit === 'glorieta' ? 'Radio exterior' : 'Radio de la curva', 'm', 8, 500, 1) : null,
      uses.includes('angulo') ? numF('angulo', kit === 'curva' ? 'Ángulo de giro' : 'Ángulo del cruce', '°', 10, 170, 5) : null,
      numF('largo', kit === 'glorieta' ? 'Largo de los accesos' : 'Longitud', 'm', 20, 1000, 10),
      numF('limite', 'Velocidad máxima', 'km/h', 10, 130, 10),
      h(
        'div',
        { class: 'kit-f kit-rot' },
        h('span', {}, 'Orientación'),
        h('button', { class: 'btn small', title: 'Girar 15° a la izquierda', onclick: () => ((opts.rumbo = (opts.rumbo + 345) % 360), draw()) }, '⟲ 15°'),
        h('b', { class: 'kit-rumbo' }, `${opts.rumbo}°`),
        h('button', { class: 'btn small', title: 'Girar 15° a la derecha', onclick: () => ((opts.rumbo = (opts.rumbo + 15) % 360), draw()) }, '⟳ 15°'),
        h('button', { class: 'btn small', title: 'Girar 90°', onclick: () => ((opts.rumbo = (opts.rumbo + 90) % 360), draw()) }, '90°'),
      ),
    );
    wrap.append(
      group('Tipo de vía', ...Array.from(styles.children) as HTMLElement[]),
      cards,
      form,
      h('div', { class: 'row end' }, h('button', { class: 'btn primary', onclick: placeKit }, 'Colocar en el plano ▸')),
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

  const views: Record<PaletteTab, () => HTMLElement> = {
    vias: kitView,
    vehiculos: () =>
      h(
        'div',
        {},
        h('p', { class: 'muted pb-help' }, 'Elige el tipo y haz clic en su posición inicial (A1); después en A2, A3… Al colocar cada una indica si es de paso, un choque (PC) o la final (PF).'),
        group('Vehículos y personas', ...VEHICLES.map(([t, l, ic]) => item(ic, l, () => addParticipant(t), `Añadir: ${TYPICAL[t].label}`)), item(IC.car, 'Modelo concreto…', () => (c.close(), ed.setTool('vehicle')), 'Buscar marca y modelo en el catálogo')),
        group('Choque', item(IC.pc, 'Punto de colisión', c.addCollision, 'Marcar un punto de colisión (PC1, PC2…)')),
      ),
    animales: () =>
      h(
        'div',
        {},
        h('p', { class: 'muted pb-help' }, 'Como los vehículos: haz clic en sus posiciones en orden (1, 2, 3…). Si no se mueve, marca solo una.'),
        group('Animales', ...ANIMALS.map((t) => item(IC.paw, TYPICAL[t].label, () => addParticipant(t)))),
      ),
    senales: () =>
      h(
        'div',
        {},
        group(
          'Señales verticales',
          item(IC.sign, 'STOP', () => addProp('senal', 'Señal de STOP', { senal: 'stop' })),
          item(IC.sign, 'Ceda el paso', () => addProp('senal', 'Ceda el paso', { senal: 'ceda' })),
          item(IC.sign, 'Velocidad máxima', () => addProp('senal', 'Límite de velocidad', { senal: 'velocidad', valor: '50' })),
          item(IC.sign, 'Prohibido adelantar', () => addProp('senal', 'Prohibido adelantar', { senal: 'adelantar' })),
          item(IC.sign, 'Dirección prohibida', () => addProp('senal', 'Dirección prohibida', { senal: 'entrada' })),
          item(IC.sign, 'Paso de peatones', () => addProp('senal', 'Señal de paso de peatones', { senal: 'paso_peatones' })),
          item(IC.sign, 'Curva peligrosa', () => addProp('senal', 'Curva peligrosa', { senal: 'curva_der' })),
          item(IC.sign, 'Intersección', () => addProp('senal', 'Intersección', { senal: 'interseccion' })),
          item(IC.lamp, 'Semáforo', () => addProp('semaforo', 'Semáforo')),
        ),
        group(
          'Marcas viales',
          item(IC.wall, 'Paso de peatones', () => addProp('paso_peatones', 'Paso de peatones', {}, 90)),
          item(IC.wall, 'Línea de STOP', () => addProp('linea_detencion', 'Línea de detención (STOP)', { tipo: 'continua', texto_stop: true })),
          item(IC.wall, 'Línea de ceda', () => addProp('linea_detencion', 'Línea de ceda el paso', { tipo: 'discontinua', texto_stop: false })),
          item(IC.wall, 'Flecha', () => addProp('flecha', 'Flecha')),
        ),
      ),
    entorno: () =>
      h(
        'div',
        {},
        group(
          'Vegetación',
          item(IC.tree, 'Árbol', () => addProp('arbol', 'Árbol')),
          item(IC.tree, 'Pino', () => addProp('arbol', 'Pino', { especie: 'pino', altura: 10 })),
          item(IC.tree, 'Arbusto', () => addProp('arbol', 'Arbusto', { especie: 'arbusto', altura: 1.5, copa: 2 })),
          item(IC.box, 'Roca', () => addProp('roca', 'Roca')),
        ),
        group(
          'Urbano',
          item(IC.lamp, 'Farola', () => addProp('farola', 'Farola')),
          item(IC.sign, 'Poste', () => addProp('poste', 'Poste')),
          item(IC.sign, 'Bolardo', () => addProp('bolardo', 'Bolardo')),
          item(IC.box, 'Banco', () => addProp('banco', 'Banco')),
          item(IC.box, 'Papelera', () => addProp('papelera', 'Papelera')),
          item(IC.box, 'Contenedor', () => addProp('contenedor', 'Contenedor')),
          item(IC.box, 'Marquesina', () => addProp('marquesina', 'Marquesina de autobús')),
          item(IC.box, 'Jardinera', () => addProp('jardinera', 'Jardinera')),
          item(IC.sign, 'Cono', () => addProp('cono', 'Cono de tráfico')),
          item(IC.box, 'Edificio', () => addProp('edificio', 'Edificio')),
          item(IC.box, 'Caseta', () => addProp('caseta', 'Caseta')),
        ),
      ),
    restos: () => {
      const len = h('input', { type: 'number', min: 1, max: 150, step: 1, value: skidLen, onchange: (e: Event) => (skidLen = Math.max(1, Math.min(150, Number((e.target as HTMLInputElement).value) || skidLen))) });
      return h(
        'div',
        {},
        group(
          'Huellas en el suelo',
          item(IC.skid, 'Frenada recta', () => skid('recta'), 'Dos huellas paralelas en línea recta (frenada con ruedas bloqueadas)'),
          item(IC.skid, 'Frenada con desvío', () => skid('desvio'), 'Frenada que se tuerce al final (volantazo o impacto)'),
          item(IC.skid, 'Derrape en curva', () => skid('derrape'), 'Huellas curvas de derrape lateral'),
          item(IC.skid, 'Moto / una rueda', () => skid('moto'), 'Una sola huella estrecha'),
          item(IC.pen, 'Dibujar a mano', () => (c.close(), ed.drawLinear?.('huella'), toast('Dibuja la huella: clic en cada punto, doble clic o Intro para terminar.', 'info', 5000))),
          h('label', { class: 'kit-f' }, h('span', {}, 'Longitud'), len, h('small', {}, 'm')),
        ),
        group(
          'Manchas',
          item(IC.stain, 'Aceite', () => addProp('mancha', 'Mancha de aceite', { tipo: 'aceite' })),
          item(IC.stain, 'Gasóleo', () => addProp('mancha', 'Mancha de gasóleo', { tipo: 'gasoil', forma: 'reguero', largo: 6, ancho: 0.8 })),
          item(IC.stain, 'Agua', () => addProp('mancha', 'Charco de agua', { tipo: 'agua', largo: 3, ancho: 2 })),
          item(IC.stain, 'Refrigerante', () => addProp('mancha', 'Refrigerante', { tipo: 'refrigerante', forma: 'salpicado' })),
          item(IC.stain, 'Arena / sepiolita', () => addProp('mancha', 'Arena', { tipo: 'arena', largo: 3, ancho: 2.5 })),
          item(IC.stain, 'Tierra / barro', () => addProp('mancha', 'Tierra', { tipo: 'tierra', forma: 'salpicado', largo: 4, ancho: 3 })),
        ),
        group(
          'Restos y objetos',
          item(IC.debris, 'Restos del choque', () => addProp('restos', 'Restos del choque', { tipo: 'mezcla' })),
          item(IC.debris, 'Cristales', () => addProp('restos', 'Cristales', { tipo: 'cristales', cantidad: 80 })),
          item(IC.car, 'Pieza suelta', () => addProp('pieza', 'Pieza suelta')),
          item(IC.box, 'Objeto en la vía', () => addProp('objeto', 'Objeto en la vía')),
          item(IC.box, 'Neumático', () => addProp('objeto', 'Neumático', { forma: 'neumatico', ancho: 0.65, alto: 0.2 })),
          item(IC.box, 'Piedra', () => addProp('objeto', 'Piedra', { forma: 'piedra', largo: 0.5, ancho: 0.4, alto: 0.3, color: '#8b867c' })),
        ),
      );
    },
  };

  const draw = () => {
    clear(el);
    const tabs = h('div', { class: 'pp-tabs', role: 'tablist' });
    for (const [k, l] of TABS) tabs.append(h('button', { class: 'pp-tab' + (k === tab ? ' on' : ''), role: 'tab', 'aria-selected': String(k === tab), onclick: () => ((tab = k), draw()) }, l));
    el.append(tabs, views[tab]());
  };
  draw();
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
