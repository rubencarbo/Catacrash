import type { Editor } from '../editor';
import type { Pose, VehicleEntity } from '../model/types';
import { h, toast } from './dom';
import { roleOfKey } from '../physics/marks';

/**
 * Al soltar un vehículo en otro sitio: ¿qué es esa nueva posición? (① inicial, ② en el choque,
 * ③ final, intermedia o solo en este instante). Con la respuesta se recalcula todo y se resume qué
 * ha cambiado en la secuencia (velocidades, inicio, punto de colisión, coherencia).
 */

const NAMES: Record<string, string> = { ini: 'Inicio', col: 'PC1 · en el choque', fin: 'PF · final', mid: 'De paso (antes del choque)', post: 'De paso (después del choque)' };
const HELP: Record<string, string> = {
  post: 'Por dónde pasó después del primer choque (p. ej. donde golpeó otra cosa)',
  ini: 'Dónde estaba al empezar (cuando surgió el peligro)',
  col: 'Dónde estaba en el instante del choque',
  fin: 'Dónde quedó detenido',
  mid: 'Un punto por el que pasó antes del choque',
};

interface Snap {
  speeds: Map<string, { label: string; v: number; vImp: number | null }>;
  start: number;
  impact: { x: number; z: number } | null;
  fix: Map<string, number>;
  sim: unknown;
}

function snapshot(ed: Editor): Snap {
  const p = ed.store.project;
  const sim = ed.world.sim;
  const speeds = new Map<string, { label: string; v: number; vImp: number | null }>();
  for (const v of p.entities) {
    if (v.kind !== 'vehicle' || !v.drive) continue;
    const sv = sim?.vehicles.get(v.id);
    speeds.set(v.id, { label: v.label, v: v.drive.speed, vImp: sv?.impactSpeed != null ? sv.impactSpeed * 3.6 : null });
  }
  const fix = new Map<string, number>();
  for (const [id, f] of sim?.finalFix ?? []) fix.set(id, f.dist);
  return { speeds, start: p.timeline?.start ?? -4, impact: p.impact ? { ...p.impact } : null, fix, sim };
}

const n1 = (v: number) => (Math.round(v * 10) / 10).toString().replace('.', ',');
const coh = (d: number) => (d < 1 ? 'buena' : d < 3 ? 'aceptable' : 'baja');

/** Espera a que la simulación se rehaga y resume las diferencias. */
async function summarize(ed: Editor, before: Snap, what: string) {
  for (let i = 0; i < 60 && ed.world.sim === before.sim; i++) await new Promise((r) => setTimeout(r, 100));
  const after = snapshot(ed);
  const lines: string[] = [];
  for (const [id, b] of before.speeds) {
    const a = after.speeds.get(id);
    if (!a) continue;
    if (Math.abs(a.v - b.v) >= 0.5) lines.push(`${a.label}: ${n1(b.v)} → ${n1(a.v)} km/h`);
    else if (a.vImp !== null && b.vImp !== null && Math.abs(a.vImp - b.vImp) >= 1) lines.push(`${a.label} en el impacto: ${n1(b.vImp)} → ${n1(a.vImp)} km/h`);
  }
  if (Math.abs(after.start - before.start) >= 0.1) lines.push(`la secuencia empieza en ${n1(after.start)} s (antes ${n1(before.start)} s)`);
  if (after.impact && before.impact && Math.hypot(after.impact.x - before.impact.x, after.impact.z - before.impact.z) > 0.2) lines.push('el punto de colisión se ha movido');
  for (const [id, d] of after.fix) {
    const b = before.fix.get(id);
    if (b === undefined || coh(b) !== coh(d)) lines.push(`coherencia de ${after.speeds.get(id)?.label ?? '?'} con el croquis: ${coh(d)}`);
  }
  toast(`${what}. ${lines.length ? 'Cambios: ' + lines.join(' · ') + '.' : 'El resto de la secuencia no cambia.'}`, 'info', 9000);
}

export function askVehicleDrop(ed: Editor, e: VehicleEntity, pose: Pose, suggested: string | null) {
  const before = snapshot(ed);
  const ov: HTMLDivElement = h('div', { class: 'help-overlay move-overlay' });
  const card = h('div', { class: 'help-card move-card' });
  ov.append(card);
  let done = false;
  const finish = () => {
    done = true;
    ov.remove();
  };
  const cancel = () => {
    if (done) return;
    finish();
    ed.store.end();
    ed.store.notify({ type: 'entity', id: e.id });
    toast(`${e.label}: movimiento cancelado.`, 'info', 2500);
  };
  ov.addEventListener('click', (ev) => ev.target === ov && cancel());
  const d = e.drive;
  const m = e.marks ?? {};
  // opciones que afectan a la secuencia
  let recalc = true;
  let movePC = true;
  const fixedSpeed = !!d && d.speedAuto === false;
  const speedOpt = fixedSpeed
    ? h(
        'label',
        { class: 'check' },
        h('input', { type: 'checkbox', checked: false, onchange: (ev: Event) => (recalc = (ev.target as HTMLInputElement).checked) }),
        `Recalcular su velocidad con las posiciones (ahora está fijada en ${n1(d!.speed)} km/h)`,
      )
    : null;
  if (fixedSpeed) recalc = false;
  const pcOpt = ed.store.project.impactLocked
    ? h(
        'label',
        { class: 'check pc-opt' },
        h('input', { type: 'checkbox', checked: true, onchange: (ev: Event) => (movePC = (ev.target as HTMLInputElement).checked) }),
        'Si es la posición del choque (PC1): mover también el punto de colisión',
      )
    : null;

  const choose = (key: string) => {
    finish();
    if (d && fixedSpeed && recalc) d.speedAuto = true;
    ed.commitMark(e, key, pose, { keepImpact: key === 'col' && !movePC });
    if (key !== 'mid' && key !== 'post') ed.selectMark(e.id, key);
    void summarize(ed, before, `${e.label}: posición ${NAMES[key].toLowerCase()} ${(m as Record<string, unknown>)[key] && key !== 'mid' && key !== 'post' ? 'cambiada' : 'añadida'}`);
  };
  const roleBtn = (key: string) =>
    h(
      'button',
      { class: 'move-opt' + (key === suggested ? ' suggested' : ''), onclick: () => choose(key) },
      h('b', {}, NAMES[key] + (key === suggested ? ' · sugerida' : '')),
      h('small', {}, HELP[key] + ((m as Record<string, unknown>)[key] && key !== 'mid' && key !== 'post' ? ' — sustituye a la actual' : '')),
    );
  const kids = [
    h('h2', {}, `Has movido ${e.label}`),
    h('p', { class: 'muted' }, '¿Qué es esta nueva posición? La app recalculará el recorrido, las velocidades y el choque con ella.'),
    h('div', { class: 'move-grid' }, ...['ini', 'mid', 'col', 'post', 'fin'].map(roleBtn)),
    d
      ? h(
          'button',
          {
            class: 'move-opt' + (suggested === null ? ' suggested' : ''),
            onclick: () => {
              finish();
              ed.repositionNow(e, pose);
              void summarize(ed, before, `${e.label}: recolocado en t = ${n1(ed.player?.time ?? 0)} s`);
            },
          },
          h('b', {}, 'Solo en este instante' + (suggested === null ? ' · sugerida' : '')),
          h('small', {}, `Estaba aquí en t = ${n1(ed.player?.time ?? 0)} s, sin ser una posición del croquis`),
        )
      : null,
    speedOpt,
    pcOpt,
    h('div', { class: 'row end' }, h('button', { class: 'btn', onclick: cancel }, 'Cancelar (dejarlo donde estaba)')),
  ];
  card.append(...kids.filter((k): k is NonNullable<typeof k> => !!k));
  document.body.append(ov);
}

/** Se ha arrastrado una posición concreta (A1, A2…): se fija y se resume qué cambia. */
export function markDropped(ed: Editor, e: VehicleEntity, key: string, pose: Pose) {
  const before = snapshot(ed);
  const base = roleOfKey(key);
  const go = (keepImpact: boolean) => {
    ed.commitMark(e, key, pose, { keepImpact });
    void summarize(ed, before, `${e.label}: posición ${NAMES[base].toLowerCase()} movida`);
  };
  if (key !== 'col' || !ed.store.project.impactLocked) return go(false);
  // la posición ② con el punto de colisión del croquis: ¿se mueve el PC con ella?
  const ov: HTMLDivElement = h('div', { class: 'help-overlay move-overlay' });
  const close = () => ov.remove();
  ov.append(
    h(
      'div',
      { class: 'help-card move-card' },
      h('h2', {}, `Has movido la posición del choque (PC1) de ${e.label}`),
      h('p', { class: 'muted' }, 'El punto de colisión (PC) lo marcaba el croquis. ¿Se mueve también?'),
      h('button', { class: 'move-opt suggested', onclick: () => (close(), go(false)) }, h('b', {}, 'Sí, el PC pasa a donde se tocan ahora'), h('small', {}, 'Se deduce de las posiciones de choque de los vehículos')),
      h('button', { class: 'move-opt', onclick: () => (close(), go(true)) }, h('b', {}, 'No, mantener el PC del croquis'), h('small', {}, 'Solo cambia dónde estaba este vehículo')),
      h(
        'div',
        { class: 'row end' },
        h(
          'button',
          {
            class: 'btn',
            onclick: () => {
              close();
              ed.store.end();
              ed.store.notify({ type: 'env' });
            },
          },
          'Cancelar',
        ),
      ),
    ),
  );
  document.body.append(ov);
}
