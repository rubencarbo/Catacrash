import type { Editor } from '../editor';
import type { Player } from '../anim/player';
import { newId } from '../model/store';
import type { VehicleEntity } from '../model/types';
import { markList } from '../physics/marks';
import { buildPalette, type PaletteTab } from './palette';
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
  ok: I('<path d="M5 12l5 5 9-10"/>'),
  back: I('<path d="M15 5l-7 7 7 7"/>'),
};

export function installPlano(ed: Editor, player: Player) {
  const store = ed.store;
  const vpEl = document.getElementById('viewport')!;

  // ---------- barra del plano (paso 1) ----------
  const bar = h('div', { class: 'plano-bar' });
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
    syncSide();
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
  const isMobile = () => document.body.classList.contains('mobile');
  const atClick = (msg: string, fn: (x: number, z: number) => void) => {
    ed.setTool('select');
    ed.setHint?.(msg);
    toast(msg, 'info', 3500);
    // en el móvil la paleta se recoge para dejar ver el plano (con «+ Añadir» vuelve a la misma pestaña)
    if (isMobile()) {
      open = false;
      renderBar();
    }
    ed.pickOnce = (p) => {
      ed.setHint?.('');
      fn(p.x, p.z);
    };
  };
  const collisionAt = (x: number, z: number) => {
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
  };
  const pal = buildPalette({
    ed,
    atClick,
    collisionAt,
    close: () => isMobile() && ((open = false), renderBar()),
    // en el móvil, al arrastrar algo la hoja se aparta para soltarlo en el plano
    dragging: (on) => !on && isMobile() && ((open = false), renderBar()),
    reopen: () => isMobile() && ((open = true), renderBar()),
  });
  const palette = pal.el;
  // en el ordenador, la paleta va en un panel lateral fijo (a la izquierda del plano)
  const side = h('aside', { class: 'plano-side' });
  document.getElementById('app')!.append(side);
  /** La paleta lateral se ve en el plano mientras se edita o se colocan posiciones. */
  const syncSide = () => {
    const t = ed.tool;
    const show = document.body.classList.contains('plano') && !isMobile() && (t.id === 'select' || (t.id === 'vehicle' && !!t.busy?.()));
    document.body.classList.toggle('pal-side', show);
    if (!isMobile() && palette.parentElement !== side) side.append(palette);
  };
  ed.onToolChange(() => setTimeout(syncSide, 0));
  window.addEventListener('resize', () => (syncSide(), renderBar()));
  ed.editRoad = () => openPalette('vias');

  let open = false;
  const selRoad = () => {
    const sel = store.selection;
    const e = sel && !sel.mark ? store.get(sel.id) : undefined;
    return !!e && (e.kind === 'road' || e.kind === 'roundabout');
  };
  store.onSelect(() => isMobile() && document.body.classList.contains('plano') && renderBar());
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
        isMobile() && !open && selRoad() ? h('button', { class: 'btn', onclick: () => openPalette('vias') }, '✎ Modificar vía') : null,
        isMobile() ? h('button', { class: 'btn' + (open ? ' on' : ''), onclick: () => ((open = !open), renderBar()) }, open ? 'Cerrar' : '+ Añadir') : null,
        h('button', { class: 'btn primary', onclick: () => openAccept() }, h('span', { html: IC.ok }), 'Aceptar plano → 3D'),
      ),
    );
    if (isMobile()) {
      if (open) bar.append(h('div', { class: 'pb-body' }, palette, pcList));
    } else {
      if (palette.parentElement !== side) side.append(palette);
      if (pcList.childNodes.length) bar.append(h('div', { class: 'pb-pcs' }, pcList));
    }
  };
  store.on((c) => {
    if (c.type === 'all') apply();
    else if (document.body.classList.contains('plano')) (renderBar(), syncSide());
  });

  // ---------- aceptar el plano ----------
  const openAccept = () => {
    const p = store.project;
    const vehicles = p.entities.filter((e): e is VehicleEntity => e.kind === 'vehicle' && !e.hidden);
    const warn: { text: string; fix?: [string, () => void] }[] = [];
    const rows: HTMLElement[] = [];
    for (const v of vehicles) {
      const ml = markList(v);
      const m = v.marks ?? {};
      if (!ml.length) {
        rows.push(h('li', {}, `${v.label}: parado en su sitio (sin posiciones).`));
        continue;
      }
      const seq = ml.map((x) => (x.tag ? `${x.label} (${x.tag})` : x.label)).join(' → ');
      rows.push(h('li', {}, `${v.label}: ${seq}${v.drive ? ` · ${Math.round(v.drive.speed)} km/h${v.drive.speedFrom === 'croquis' ? ' (calculada con el croquis)' : ''}` : ''}`));
      if (!m.col && ml.length > 1) warn.push({ text: `${v.label}: ninguna posición está marcada como PC (choque). Selecciona la posición donde chocó y pulsa «PC».` });
      if (m.col && !m.fin) warn.push({ text: `${v.label} no tiene posición final (PF): la física decidirá dónde se para.` });
      if (m.col && !m.ini && !(m.mid ?? []).length) warn.push({ text: `${v.label} no tiene posición inicial: llegará por su carril.` });
      // dudas: tramos con mucho giro sin posiciones intermedias → mejor un punto más
      const turn = (a: number, b: number) => Math.abs(((b - a + 540) % 360) - 180);
      for (let i = 0; i + 1 < ml.length; i++) {
        const a = ml[i];
        const b = ml[i + 1];
        const d = Math.hypot(b.pose.x - a.pose.x, b.pose.z - a.pose.z);
        const g = turn(a.pose.h, b.pose.h);
        const before = b.role === 'col' || b.role === 'mid';
        if (before && g > 60 && d > 6)
          warn.push({
            text: `${v.label}: entre ${a.label} y ${b.label} gira ${Math.round(g)}° en ${Math.round(d)} m. ¿Por dónde pasó? Un punto intermedio lo deja claro; si no, la trayectoria seguirá la carretera.`,
            fix: ['Añadir posición intermedia', () => ed.placeMark?.(v.id, 'mid')],
          });
        else if (!before && g > 150 && d > 10 && b.role === 'fin' && a.role === 'col' && !(m.post ?? []).length)
          warn.push({
            text: `${v.label}: tras el choque gira ${Math.round(g)}° hasta ${b.label}. Si golpeó algo más por el camino, añade esa posición (PC2); si no, lo decide la física.`,
            fix: ['Añadir posición tras el choque', () => ed.placeMark?.(v.id, 'post')],
          });
      }
    }
    if (!p.impact) warn.push({ text: 'No hay punto de colisión marcado: se deducirá de las posiciones en el choque.' });
    const ov: HTMLDivElement = h('div', { class: 'help-overlay', onclick: (e: Event) => e.target === ov && ov.remove() });
    ov.append(
      h(
        'div',
        { class: 'help-card accept-card' },
        h('h2', {}, 'Crear el accidente en 3D'),
        h('p', { class: 'muted' }, 'Las posiciones del plano se convertirán en movimiento respetándolas todas: cada vehículo pasará por sus posiciones en orden, chocará en el punto de colisión y terminará en su posición final.'),
        h('ul', { class: 'sketch-list' }, ...rows),
        warn.length
          ? h(
              'div',
              { class: 'accept-warn' },
              h('b', {}, 'Dudas (puedes seguir igualmente y lo decidirá la física):'),
              h('ul', { class: 'sketch-list' }, ...warn.map((w) => h('li', {}, w.text, w.fix ? h('button', { class: 'btn small', onclick: () => (ov.remove(), w.fix![1]()) }, w.fix[0]) : null))),
            )
          : h('p', {}, '✔ Todo listo.'),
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

  const openPalette = (t: PaletteTab) => {
    open = true;
    pal.setTab(t);
    renderBar();
    syncSide();
  };
  ed.openPalette = openPalette;
  apply();
  return { setStage, apply, frameAccident, openPalette };
}
