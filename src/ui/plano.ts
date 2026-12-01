import type { Editor } from '../editor';
import type { Player } from '../anim/player';
import { newId } from '../model/store';
import type { Params, PropEntity, VehicleEntity } from '../model/types';
import { markList } from '../physics/marks';
import { CATALOG } from '../scene/props';
import { roadHeadings } from '../tools/dial';
import * as THREE from 'three';
import { clear, h, toast } from './dom';

/**
 * Trabajo en dos pasos:
 *  1. Plano 2D (digitalización): vista cenital fija, sin tiempo. Se ve todo a la vez: la vía y sus
 *     elementos, cada vehículo en todas sus posiciones (A1, A2, A3…), los puntos de colisión y las
 *     huellas. Aquí se corrige y se completa lo leído del croquis y las fotos.
 *  2. Accidente en 3D: al aceptar el plano, las posiciones se convierten en movimiento.
 */

const I = (d: string) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC = {
  car: I('<path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="19" r="1.5"/><circle cx="16.5" cy="19" r="1.5"/>'),
  pos: I('<rect x="3" y="9" width="6" height="11" rx="1.5"/><rect x="15" y="4" width="6" height="11" rx="1.5" stroke-dasharray="2 2"/><path d="M9 13h6"/>'),
  pc: I('<circle cx="12" cy="12" r="7"/><path d="M8 8l8 8M16 8l-8 8"/>'),
  stop: '<svg viewBox="0 0 24 24" width="20" height="20"><polygon points="7,1 17,1 23,7 23,17 17,23 7,23 1,17 1,7" fill="#d32f2f"/><text x="12" y="15" font-size="6.5" font-weight="700" text-anchor="middle" fill="#fff" font-family="Arial">STOP</text></svg>',
  ceda: '<svg viewBox="0 0 24 24" width="20" height="20"><polygon points="2,3 22,3 12,21" fill="#fff" stroke="#d32f2f" stroke-width="3" stroke-linejoin="round"/></svg>',
  vel: '<svg viewBox="0 0 24 24" width="20" height="20"><circle cx="12" cy="12" r="10" fill="#fff" stroke="#d32f2f" stroke-width="3"/><text x="12" y="15.5" font-size="8" font-weight="700" text-anchor="middle" fill="#111" font-family="Arial">50</text></svg>',
  sem: '<svg viewBox="0 0 24 24" width="20" height="20"><rect x="7" y="1" width="10" height="22" rx="3" fill="#222"/><circle cx="12" cy="6" r="2.4" fill="#e53935"/><circle cx="12" cy="12" r="2.4" fill="#fbc02d"/><circle cx="12" cy="18" r="2.4" fill="#43a047"/></svg>',
  tree: I('<circle cx="12" cy="9" r="6"/><path d="M12 15v6"/>'),
  lamp: I('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M5 19l2-2"/>'),
  post: I('<circle cx="12" cy="12" r="3"/>'),
  skid: I('<path d="M4 20C8 14 9 8 8 3M10 21c4-6 5-12 4-18"/>'),
  road: I('<path d="M8 3L5 21M16 3l3 18M12 4v3M12 10v4M12 17v3"/>'),
  wall: I('<path d="M3 18h18M3 13h18M3 8h18M7 8v5M15 8v5M11 13v5M19 13v5"/>'),
  rail: I('<path d="M3 10h18M3 14h18M6 10v8M12 10v8M18 10v8"/>'),
  ok: I('<path d="M5 12l5 5 9-10"/>'),
  back: I('<path d="M15 5l-7 7 7 7"/>'),
};

export function installPlano(ed: Editor, player: Player) {
  const store = ed.store;
  const vpEl = document.getElementById('viewport')!;

  // ---------- barra del plano (paso 1) ----------
  const bar = h('div', { class: 'plano-bar' });
  const palette = h('div', { class: 'plano-palette' });
  const pcList = h('div', { class: 'plano-pcs' });
  vpEl.append(bar);
  // ---------- barra del paso 2: volver al plano ----------
  const back = h(
    'div',
    { class: 'anim-bar' },
    h('b', { class: 'ab-title' }, 'Paso 2 · Accidente en 3D'),
    h('button', { class: 'btn', title: 'Volver al plano 2D para corregir posiciones o elementos', onclick: () => setStage('plano') }, h('span', { html: IC.back }), 'Plano 2D'),
  );
  vpEl.append(back);

  const apply = () => {
    const plano = (store.project.stage ?? 'animacion') === 'plano';
    document.body.classList.toggle('plano', plano);
    ed.world.setPlano(plano);
    ed.vp.setPlano(plano);
    if (plano) {
      player.pause();
      player.setCamera('libre');
    }
    renderBar();
  };
  /** Encuadre del accidente: posiciones de los vehículos, puntos de colisión y huellas. */
  const frameAccident = () => {
    const p = store.project;
    const box = new THREE.Box3();
    const add = (x: number, z: number) => box.expandByPoint(new THREE.Vector3(x, 0, z));
    for (const e of p.entities) {
      if (e.kind === 'vehicle') {
        const ml = markList(e);
        if (ml.length) for (const m of ml) add(m.pose.x, m.pose.z);
        else add(e.x, e.z);
      } else if (e.kind === 'linear' && e.type === 'huella') for (const q of e.points) add(q.x, q.z);
    }
    if (p.impact) add(p.impact.x, p.impact.z);
    for (const c of p.collisions ?? []) add(c.x, c.z);
    if (box.isEmpty()) ed.frameAll();
    else ed.vp.frameBox(box.expandByScalar(8));
  };
  const setStage = (st: 'plano' | 'animacion') => {
    store.edit(() => (store.project.stage = st), { type: 'env' });
    apply();
    setTimeout(frameAccident, 50);
    if (st === 'animacion') {
      player.setTime(player.range().start);
      setTimeout(() => player.play(), 900);
    }
  };

  // ---------- añadir elementos ----------
  const atClick = (msg: string, fn: (x: number, z: number) => void) => {
    ed.setTool('select');
    ed.setHint?.(msg);
    toast(msg, 'info', 3500);
    ed.pickOnce = (p) => {
      ed.setHint?.('');
      fn(p.x, p.z);
    };
  };
  const addProp = (type: string, name: string, params: Params = {}) =>
    atClick(`Haz clic donde está: ${name.toLowerCase()}`, (x, z) => {
      const rot = roadHeadings(ed.world, x, z)[0] ?? 0;
      const pe: PropEntity = { id: newId('p'), kind: 'prop', type, name, x, z, rot, dy: 0, params: { ...(CATALOG[type]?.defaults ?? {}), ...params } };
      store.add(pe);
      ed.select(pe.id);
      toast(`${name} añadida. Arrástrala para moverla y gírala con su flecha naranja.`, 'info', 4000);
    });
  const addPosition = (role: 'mid' | 'post') => {
    const sel = store.selection && store.get(store.selection.id);
    const v = sel?.kind === 'vehicle' ? (sel as VehicleEntity) : null;
    if (!v) return toast('Selecciona primero el vehículo (toca una de sus posiciones) y después añade la posición.', 'error', 5000);
    ed.placeMark?.(v.id, role);
  };
  const addCollision = () =>
    atClick('Haz clic en el punto de colisión', (x, z) => {
      store.edit(
        () => {
          const p = store.project;
          if (!p.impact || !p.impactLocked) {
            p.impact = { x, z };
            p.impactLocked = true;
          } else (p.collisions ??= []).push({ id: newId('pc'), x, z });
        },
        { type: 'env' },
      );
      toast('Punto de colisión añadido. Arrástralo para ajustarlo.', 'info', 3500);
    });

  const item = (icon: string, label: string, fn: () => void, title = '') => h('button', { class: 'pp-item', title: title || label, onclick: fn }, h('span', { class: 'pp-ic', html: icon }), h('span', {}, label));
  const group = (title: string, ...items: HTMLElement[]) => h('div', { class: 'pp-group' }, h('div', { class: 'pp-title' }, title), h('div', { class: 'pp-items' }, ...items));
  palette.append(
    group(
      'Vehículos',
      item(IC.car, 'Vehículo', () => ed.setTool('vehicle'), 'Añadir un vehículo: se coloca su posición en el choque, la inicial y la final'),
      item(IC.pos, '+ Antes del choque', () => addPosition('mid'), 'Otra posición del vehículo seleccionado antes del choque (movimientos previos)'),
      item(IC.pos, '+ Después del choque', () => addPosition('post'), 'Otra posición del vehículo seleccionado después del primer choque (p. ej. donde golpeó una farola)'),
      item(IC.pc, 'Punto de colisión', addCollision, 'Marcar un punto de colisión (puede haber varios)'),
    ),
    group(
      'Señales y objetos',
      item(IC.stop, 'STOP', () => addProp('senal', 'Señal de STOP', { senal: 'stop' })),
      item(IC.ceda, 'Ceda el paso', () => addProp('senal', 'Ceda el paso', { senal: 'ceda' })),
      item(IC.vel, 'Velocidad', () => addProp('senal', 'Límite de velocidad', { senal: 'velocidad', valor: '50' })),
      item(IC.sem, 'Semáforo', () => addProp('semaforo', 'Semáforo')),
      item(IC.lamp, 'Farola', () => addProp('farola', 'Farola')),
      item(IC.tree, 'Árbol', () => addProp('arbol', 'Árbol')),
      item(IC.post, 'Poste', () => addProp('poste', 'Poste')),
    ),
    group(
      'Trazos',
      item(IC.skid, 'Huella de frenada', () => (ed.drawLinear?.('huella'), toast('Dibuja la huella: clic en cada punto, doble clic o Intro para terminar.', 'info', 5000))),
      item(IC.road, 'Carretera', () => ed.setTool('road')),
      item(IC.wall, 'Muro', () => ed.drawLinear?.('muro')),
      item(IC.rail, 'Guardarraíl', () => ed.drawLinear?.('guardarrail')),
    ),
  );

  let open = false;
  const renderBar = () => {
    clear(bar);
    const p = store.project;
    const vehicles = p.entities.filter((e): e is VehicleEntity => e.kind === 'vehicle' && !e.hidden);
    const nPos = vehicles.reduce((a, v) => a + markList(v).length, 0);
    const nPc = (p.impact ? 1 : 0) + (p.collisions?.length ?? 0);
    clear(pcList);
    if (p.collisions?.length)
      pcList.append(
        h('span', { class: 'muted' }, 'Puntos de colisión secundarios:'),
        ...p.collisions.map((c, i) =>
          h(
            'button',
            { class: 'btn small', title: 'Quitar este punto de colisión', onclick: () => store.edit(() => (p.collisions = p.collisions!.filter((x) => x.id !== c.id)), { type: 'env' }) },
            `PC${i + 2} ✕`,
          ),
        ),
      );
    bar.append(
      h(
        'div',
        { class: 'pb-head' },
        h('div', { class: 'pb-step' }, h('b', {}, 'Paso 1 · Plano 2D'), h('span', { class: 'muted' }, ` ${vehicles.length} vehículo(s) · ${nPos} posiciones · ${nPc} punto(s) de colisión`)),
        h('button', { class: 'btn' + (open ? ' on' : ''), onclick: () => ((open = !open), renderBar()) }, open ? 'Cerrar' : '+ Añadir'),
        h('button', { class: 'btn primary', onclick: () => openAccept() }, h('span', { html: IC.ok }), 'Aceptar plano → 3D'),
      ),
    );
    if (open) bar.append(h('div', { class: 'pb-body' }, h('p', { class: 'muted pb-help' }, 'Corrige lo que no esté bien: arrastra cualquier elemento para moverlo y gíralo con su flecha naranja. Cada vehículo se ve en todas sus posiciones a la vez (A1, A2, A3…).'), palette, pcList));
  };
  store.on((c) => {
    if (c.type === 'all') apply();
    else if (document.body.classList.contains('plano')) renderBar();
  });

  // ---------- aceptar el plano ----------
  const openAccept = () => {
    const p = store.project;
    const vehicles = p.entities.filter((e): e is VehicleEntity => e.kind === 'vehicle' && !e.hidden);
    const warn: string[] = [];
    const rows: HTMLElement[] = [];
    for (const v of vehicles) {
      const ml = markList(v);
      const m = v.marks ?? {};
      if (!ml.length) {
        rows.push(h('li', {}, `${v.label}: parado en su sitio (sin posiciones).`));
        continue;
      }
      const seq = ml.map((x) => `${x.label}${x.role === 'col' ? ' (choque)' : x.role === 'fin' ? ' (final)' : x.role === 'post' ? ' (tras el choque)' : x.role === 'ini' ? ' (inicial)' : ''}`).join(' → ');
      rows.push(h('li', {}, `${v.label}: ${seq}${v.drive ? ` · ${Math.round(v.drive.speed)} km/h${v.drive.speedFrom === 'croquis' ? ' (calculada con el croquis)' : ''}` : ''}`));
      if (!m.col && (m.ini || m.fin)) warn.push(`${v.label} no tiene posición en el choque: no se sabe dónde chocó.`);
      if (m.col && !m.fin) warn.push(`${v.label} no tiene posición final: la física decidirá dónde se para.`);
      if (m.col && !m.ini && !(m.mid ?? []).length) warn.push(`${v.label} no tiene posición inicial: llegará por su carril.`);
    }
    if (!p.impact) warn.push('No hay punto de colisión marcado: se deducirá de las posiciones en el choque.');
    const ov: HTMLDivElement = h('div', { class: 'help-overlay', onclick: (e: Event) => e.target === ov && ov.remove() });
    ov.append(
      h(
        'div',
        { class: 'help-card accept-card' },
        h('h2', {}, 'Crear el accidente en 3D'),
        h('p', { class: 'muted' }, 'Las posiciones del plano se convertirán en movimiento respetándolas todas: cada vehículo pasará por sus posiciones en orden, chocará en el punto de colisión y terminará en su posición final.'),
        h('ul', { class: 'sketch-list' }, ...rows),
        warn.length ? h('div', { class: 'accept-warn' }, h('b', {}, 'A revisar (puedes seguir igualmente):'), h('ul', { class: 'sketch-list' }, ...warn.map((w) => h('li', {}, w)))) : h('p', {}, '✔ Todo listo.'),
        h(
          'div',
          { class: 'row end' },
          h('button', { class: 'btn', onclick: () => ov.remove() }, 'Seguir editando el plano'),
          h(
            'button',
            {
              class: 'btn primary big',
              disabled: !vehicles.length,
              onclick: () => {
                ov.remove();
                setStage('animacion');
                toast('Accidente en 3D: pulsa ▶ para verlo. Con «Plano 2D» (arriba) vuelves a corregir posiciones.', 'info', 6000);
              },
            },
            'Crear el accidente en 3D ▶',
          ),
        ),
      ),
    );
    document.body.append(ov);
  };

  apply();
  return { setStage, apply, frameAccident };
}
