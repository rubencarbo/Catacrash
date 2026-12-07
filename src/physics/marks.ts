import type { CtrlPoint, MarkRole, Pose, Project, RoadEntity, VehicleEntity } from '../model/types';
import { footSpeed, onFoot } from '../vehicles/spec';
import type { World } from '../scene/world';
import { Path } from './path';
import { initialSpeedFor } from './fit';
import { momentumSpeeds, type MomentumVehicle } from './momentum';
import { MU, simulate, type SimInput } from './sim';

/**
 * Posiciones del croquis → recorrido simulado.
 *
 * El usuario sitúa cada vehículo como en el croquis del atestado: ① dónde estaba al empezar,
 * ② dónde estaba en el instante del choque, ③ dónde quedó y, si quiere, puntos intermedios.
 * Aquí se deduce la conducción: una ruta que pasa por esas posiciones siguiendo la carretera,
 * llegada a ② exactamente en t = 0 y ③ como posición final con la que se compara la física.
 */

export const ROLES: Record<MarkRole, { n: string; name: string; long: string; help: string }> = {
  ini: { n: '1', name: 'Inicial', long: 'Posición inicial', help: 'Dónde estaba al empezar la secuencia (por ejemplo, cuando apareció el peligro).' },
  col: { n: 'PC', name: 'Choque (PC1)', long: 'Posición en el choque (PC1)', help: 'Dónde estaba exactamente en el instante del choque.' },
  fin: { n: 'PF', name: 'Final (PF)', long: 'Posición final (PF)', help: 'Dónde quedó detenido después del accidente.' },
  mid: { n: '·', name: 'Intermedia', long: 'Posición intermedia', help: 'Un punto por el que pasó entre la inicial y la del choque.' },
  post: { n: '+', name: 'Tras el choque', long: 'Posición después del choque', help: 'Por dónde pasó después del primer choque: por ejemplo, donde golpeó contra una farola, un muro u otro vehículo.' },
};

const fwd = (h: number): [number, number] => [Math.sin((h * Math.PI) / 180), -Math.cos((h * Math.PI) / 180)];

/** Distancia del centro al eje trasero (la ruta la sigue el eje trasero). */
function rearOffset(e: VehicleEntity) {
  const sp = e.spec;
  return sp.batalla ? sp.volD + sp.batalla - sp.L / 2 : 0;
}
export function rearPoint(e: VehicleEntity, p: Pose): CtrlPoint {
  const [fx, fz] = fwd(p.h);
  const d = rearOffset(e);
  return { x: p.x - fx * d, z: p.z - fz * d, h: null };
}
export function frontPoint(e: VehicleEntity, p: Pose) {
  const [fx, fz] = fwd(p.h);
  return { x: p.x + (fx * e.spec.L) / 2, z: p.z + (fz * e.spec.L) / 2 };
}

/** Lista de posiciones de un vehículo con su papel (para dibujarlas y seleccionarlas). */
export function markList(e: VehicleEntity): { key: string; role: MarkRole; pose: Pose; label: string; tag: string }[] {
  const m = e.marks;
  if (!m) return [];
  // en orden de tiempo, como se numeran en el croquis: A1, A2, A3…
  const seq: { key: string; role: MarkRole; pose: Pose }[] = [];
  if (m.ini) seq.push({ key: 'ini', role: 'ini', pose: m.ini });
  const first = m.ini ?? m.col;
  const last = m.col ?? m.ini;
  const mids = (m.mid ?? []).map((p, i) => ({ key: `mid:${i}`, role: 'mid' as MarkRole, pose: p }));
  if (first && last) {
    const [dx, dz] = [last.x - first.x, last.z - first.z];
    mids.sort((a, b) => (a.pose.x - first.x) * dx + (a.pose.z - first.z) * dz - ((b.pose.x - first.x) * dx + (b.pose.z - first.z) * dz));
  }
  seq.push(...mids);
  if (m.col) seq.push({ key: 'col', role: 'col', pose: m.col });
  (m.post ?? []).forEach((p, i) => seq.push({ key: `post:${i}`, role: 'post', pose: p }));
  if (m.fin) seq.push({ key: 'fin', role: 'fin', pose: m.fin });
  let pc = m.col ? 1 : 0;
  return seq.map((x, i) => ({
    ...x,
    label: `${e.label}${i + 1}`,
    // lo que es esa posición, como en el croquis: inicio, PC1, PC2… (choques) y PF (final)
    tag: x.role === 'ini' ? 'inicio' : x.role === 'col' ? 'PC1' : x.role === 'fin' ? 'PF' : x.role === 'post' && x.pose.pc ? `PC${++pc}` : '',
  }));
}

export type SeqTag = 'paso' | 'pc' | 'pf';

/**
 * Cambia lo que es una posición (de paso, choque o final) reordenando el modelo a partir de la
 * secuencia en el tiempo: antes del primer choque van la inicial y las de paso; el primer PC es la
 * posición en el choque; después, las de paso y los demás choques (PC2…); PF es la final.
 * Devuelve la clave nueva de esa posición.
 */
export function retagMark(e: VehicleEntity, key: string, tag: SeqTag): string | null {
  const list = markList(e).map((x) => ({ pose: { ...x.pose }, tag: (x.role === 'fin' ? 'pf' : x.role === 'col' || x.pose.pc ? 'pc' : 'paso') as SeqTag, me: x.key === key }));
  const it = list.find((x) => x.me);
  if (!it) return null;
  it.tag = tag;
  // solo puede haber una final: la última marcada como PF (las demás pasan a ser de paso)
  if (tag === 'pf') for (const x of list) if (!x.me && x.tag === 'pf') x.tag = 'paso';
  const fin = list.find((x) => x.tag === 'pf');
  const rest = list.filter((x) => x !== fin);
  const iPc = rest.findIndex((x) => x.tag === 'pc');
  const m: NonNullable<VehicleEntity['marks']> = {};
  const clean = (p: Pose): Pose => ({ x: p.x, z: p.z, h: p.h });
  const before = iPc < 0 ? rest : rest.slice(0, iPc);
  if (before.length) m.ini = clean(before[0].pose);
  if (before.length > 1) m.mid = before.slice(1).map((x) => clean(x.pose));
  if (iPc >= 0) {
    m.col = clean(rest[iPc].pose);
    const after = rest.slice(iPc + 1);
    if (after.length) m.post = after.map((x) => (x.tag === 'pc' ? { ...clean(x.pose), pc: true } : clean(x.pose)));
  }
  if (fin) m.fin = clean(fin.pose);
  e.marks = m;
  // la clave nueva de la posición cambiada
  const target = it.pose;
  const found = markList(e).find((x) => x.pose.x === target.x && x.pose.z === target.z && x.pose.h === target.h);
  return found?.key ?? null;
}

/** Papel de una posición a partir de su clave ('mid:2' → 'mid', 'post:0' → 'post', 'col' → 'col'). */
export function roleOfKey(key: string): MarkRole {
  return key.startsWith('mid') ? 'mid' : key.startsWith('post') ? 'post' : (key as MarkRole);
}

export function getMark(e: VehicleEntity, key: string): Pose | null {
  const m = e.marks;
  if (!m) return null;
  if (key.startsWith('mid:')) return m.mid?.[Number(key.slice(4))] ?? null;
  if (key.startsWith('post:')) return m.post?.[Number(key.slice(5))] ?? null;
  return (m[key as 'ini' | 'col' | 'fin'] as Pose | undefined) ?? null;
}
export function setMark(e: VehicleEntity, key: string, p: Pose | null) {
  const m = (e.marks ??= {});
  const pose: Pose | null = p ? { x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100, h: Math.round((((p.h % 360) + 360) % 360) * 10) / 10 } : null;
  // PC2, PC3…: se conserva al mover la posición (pc: false lo quita)
  const prevPc = key.startsWith('post:') ? m.post?.[Number(key.slice(5))]?.pc : undefined;
  if (pose && (p?.pc ?? prevPc) && (key === 'post' || key.startsWith('post:'))) pose.pc = true;
  if (key === 'mid') {
    if (pose) (m.mid ??= []).push(pose);
  } else if (key === 'post') {
    if (pose) (m.post ??= []).push(pose);
  } else if (key.startsWith('post:')) {
    const i = Number(key.slice(5));
    if (pose && m.post) m.post[i] = pose;
    else if (m.post) m.post.splice(i, 1);
  } else if (key.startsWith('mid:')) {
    const i = Number(key.slice(4));
    if (pose && m.mid) m.mid[i] = pose;
    else if (m.mid) m.mid.splice(i, 1);
  } else if (pose) m[key as 'ini' | 'col' | 'fin'] = pose;
  else delete m[key as 'ini' | 'col' | 'fin'];
}

// ---------------------------------------------------------------------------

interface RoadHit {
  road: RoadEntity;
  s: number;
  lat: number;
}

/** Proyección sobre la carretera más cercana (y alineada con el rumbo, si se da). */
function onRoad(world: World, roads: RoadEntity[], x: number, z: number, h?: number): RoadHit | null {
  let best: { road: RoadEntity; i: number; score: number } | null = null;
  const [fx, fz] = h === undefined ? [0, 0] : fwd(h);
  for (const r of roads) {
    const S = world.samples.get(r.id);
    if (!S) continue;
    for (let i = 0; i < S.length; i++) {
      const d = Math.hypot(S[i].x - x, S[i].z - z);
      if (d > 14) continue;
      const align = h === undefined ? 1 : Math.abs(S[i].tx * fx + S[i].tz * fz);
      const score = d + 10 * (1 - align);
      if (!best || score < best.score) best = { road: r, i, score };
    }
  }
  if (!best) return null;
  const S = world.samples.get(best.road.id)!;
  const q = S[best.i];
  return { road: best.road, s: q.s, lat: (x - q.x) * -q.tz + (z - q.z) * q.tx };
}

function roadPoint(world: World, road: RoadEntity, s: number, lat: number): CtrlPoint {
  const S = world.samples.get(road.id)!;
  let lo = 0;
  let hi = S.length - 1;
  s = Math.max(S[0].s, Math.min(S[hi].s, s));
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (S[m].s <= s) lo = m;
    else hi = m;
  }
  const a = S[lo];
  const b = S[hi];
  const u = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
  const x = a.x + (b.x - a.x) * u;
  const z = a.z + (b.z - a.z) * u;
  const tx = a.tx + (b.tx - a.tx) * u;
  const tz = a.tz + (b.tz - a.tz) * u;
  const l = Math.hypot(tx, tz) || 1;
  return { x: x + (-tz / l) * lat, z: z + (tx / l) * lat, h: null };
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Puntos interiores de un tramo entre dos posiciones: por la carretera si ambas están sobre la misma vía. */
function between(world: World, roads: RoadEntity[], a: CtrlPoint, ha: number, b: CtrlPoint, hb: number): CtrlPoint[] {
  const ra = onRoad(world, roads, a.x, a.z, ha);
  const rb = onRoad(world, roads, b.x, b.z, hb);
  const dist = Math.hypot(b.x - a.x, b.z - a.z);
  if (ra && rb && ra.road.id === rb.road.id && Math.abs(rb.s - ra.s) > 4) {
    const n = Math.max(1, Math.ceil(Math.abs(rb.s - ra.s) / 6));
    const out: CtrlPoint[] = [];
    for (let k = 1; k < n; k++) {
      const u = k / n;
      out.push(roadPoint(world, ra.road, ra.s + (rb.s - ra.s) * u, ra.lat + (rb.lat - ra.lat) * smooth(u)));
    }
    return out;
  }
  // fuera de la vía: tramo recto que sale y llega con el rumbo de cada posición
  if (dist < 10) return [];
  const [fax, faz] = fwd(ha);
  const [fbx, fbz] = fwd(hb);
  const k = Math.min(6, dist / 4);
  return [
    { x: a.x + fax * k, z: a.z + faz * k, h: null },
    { x: b.x - fbx * k, z: b.z - fbz * k, h: null },
  ];
}

/** Prolongación por la carretera (o recta) desde una posición, hacia delante (+) o hacia atrás (−). */
function extend(world: World, roads: RoadEntity[], p: CtrlPoint, h: number, len: number): CtrlPoint[] {
  const r = onRoad(world, roads, p.x, p.z, h);
  const dir = Math.sign(len);
  if (r) {
    const S = world.samples.get(r.road.id)!;
    const i = S.reduce((bi, q, k) => (Math.abs(q.s - r.s) < Math.abs(S[bi].s - r.s) ? k : bi), 0);
    const [fx, fz] = fwd(h);
    const along = S[i].tx * fx + S[i].tz * fz >= 0 ? 1 : -1; // sentido de marcha respecto al trazado
    const out: CtrlPoint[] = [];
    for (let d = 6; d <= Math.abs(len); d += 6) out.push(roadPoint(world, r.road, r.s + along * dir * d, r.lat));
    return out;
  }
  const [fx, fz] = fwd(h);
  return [Math.abs(len) / 2, Math.abs(len)].map((d) => ({ x: p.x + fx * d * dir, z: p.z + fz * d * dir, h: null }));
}

/** Límite de velocidad de la vía bajo un punto (para la velocidad por defecto). */
function defaultSpeed(world: World, roads: RoadEntity[], e: VehicleEntity, p: Pose) {
  if (onFoot(e.spec.tipo)) return footSpeed(e.spec.tipo);
  if (e.spec.tipo === 'bicicleta' || e.spec.tipo === 'patinete') return 18;
  const r = onRoad(world, roads, p.x, p.z, p.h);
  return r?.road.limit ? Math.round(r.road.limit * 0.9) : 50;
}

/**
 * Deduce la conducción de un vehículo a partir de sus posiciones del croquis.
 * Sin ① ni ② el vehículo queda parado (en ③ si la hay).
 */
export function applyMarks(world: World, e: VehicleEntity) {
  const m = e.marks;
  if (!m) return;
  const roads = world.store.project.entities.filter((x): x is RoadEntity => x.kind === 'road');
  if (m.fin) {
    e.x = m.fin.x;
    e.z = m.fin.z;
    e.heading = m.fin.h;
  }
  // una sola posición (p. ej. un animal o un coche aparcado): se queda quieto ahí
  const only = m.ini && !m.col && !m.fin && !m.mid?.length && !m.post?.length ? m.ini : null;
  if (only) {
    e.x = only.x;
    e.z = only.z;
    e.heading = only.h;
    delete e.drive;
    return;
  }
  if (!m.ini && !m.col) {
    if (!m.fin && m.mid?.length) {
      e.x = m.mid[0].x;
      e.z = m.mid[0].z;
      e.heading = m.mid[0].h;
    }
    delete e.drive;
    return;
  }
  // posiciones en orden: ① · intermedias (ordenadas a lo largo del recorrido) · ②
  const first = m.ini ?? m.col!;
  const last = m.col ?? m.ini!;
  const [dx, dz] = [last.x - first.x, last.z - first.z];
  const mids = [...(m.mid ?? [])].sort((a, b) => (a.x - first.x) * dx + (a.z - first.z) * dz - ((b.x - first.x) * dx + (b.z - first.z) * dz));
  const keys: Pose[] = [];
  if (m.ini) keys.push(m.ini);
  keys.push(...mids);
  if (m.col) keys.push(m.col);
  const pts: CtrlPoint[] = [];
  const r0 = rearPoint(e, keys[0]);
  // viene de atrás por su carril (también con posición ①: pasa por ella en su instante)
  pts.push(...extend(world, roads, r0, keys[0].h, m.ini ? -250 : -150).reverse());
  pts.push(r0);
  for (let i = 1; i < keys.length; i++) {
    const a = rearPoint(e, keys[i - 1]);
    const b = rearPoint(e, keys[i]);
    const mid = between(world, roads, a, keys[i - 1].h, b, keys[i].h);
    // llegar a la posición con el rumbo dibujado: un punto de aproximación en su dirección
    const [fx, fz] = fwd(keys[i].h);
    const appr = { x: b.x - fx * 5, z: b.z - fz * 5, h: null };
    const kept = mid.filter((q) => Math.hypot(q.x - b.x, q.z - b.z) > 8);
    pts.push(...kept, appr, b);
  }
  // después: sigue en la dirección que llevaba (la física decide el resto)
  const lastKey = keys[keys.length - 1];
  pts.push(...extend(world, roads, rearPoint(e, lastKey), lastKey.h, m.col ? 30 : 200));
  const path = pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) > 0.4);
  const d = (e.drive ??= { path: [], speed: defaultSpeed(world, roads, e, first), sync: false, abs: true, events: [], showFinal: false, speedAuto: true });
  d.path = path;
  d.showFinal = !!m.fin;
  if (m.col) {
    d.sync = true;
    d.syncPoint = frontPoint(e, m.col);
    d.colPose = { ...m.col };
    if (m.fin) d.finPose = { ...m.fin };
    else delete d.finPose;
    if (m.post?.length) d.postPoses = m.post.map((q) => ({ ...q }));
    else delete d.postPoses;
    delete d.startS;
  } else {
    d.sync = false;
    delete d.syncPoint;
    delete d.colPose;
    delete d.finPose;
    delete d.postPoses;
    // la posición inicial está al empezar la secuencia
    d.startS = new Path(path).project(r0.x, r0.z);
  }
}

/**
 * Pone al día todo lo que depende de las posiciones: la conducción de cada vehículo, el punto de
 * colisión común (para el marcador y el análisis) y el inicio de la secuencia, de modo que el
 * vehículo que antes estaba en su posición inicial aparezca ahí al empezar.
 */
export function applyAllMarks(world: World, p: Project) {
  const vehicles = p.entities.filter((x): x is VehicleEntity => x.kind === 'vehicle' && !!x.marks);
  if (!vehicles.length) return;
  for (const v of vehicles) applyMarks(world, v);
  const cols = vehicles.filter((v) => v.marks?.col).map((v) => frontPoint(v, v.marks!.col!));
  if (cols.length && !p.impactLocked) p.impact = { x: cols.reduce((s, c) => s + c.x, 0) / cols.length, z: cols.reduce((s, c) => s + c.z, 0) / cols.length };
  // Velocidades. El croquis no las dice, pero sus posiciones son datos: con ② (choque) y ③ (reposo)
  // de los vehículos implicados se calculan por cantidad de movimiento, como en un atestado.
  const roads = p.entities.filter((x): x is RoadEntity => x.kind === 'road');
  const input = world.simInput();
  const fromCroquis = new Set<string>();
  let postStop = 0;
  const mv: MomentumVehicle[] = vehicles
    .filter((v) => v.drive && v.marks?.col && v.marks?.fin && v.drive.speedAuto !== false)
    .map((v) => ({ v, col: v.marks!.col!, fin: v.marks!.fin!, via: v.marks!.post, inHeading: v.marks!.col!.h, surface: input.surfaceKind(v.marks!.col!.x, v.marks!.col!.z), wet: p.env.wet, prior: priorSpeed(world, p, roads, v) }));
  // también entran los que tienen velocidad fijada a mano (su cantidad de movimiento cuenta)
  const res = mv.length >= 2 ? momentumSpeeds(mv) : null;
  for (const v of vehicles) delete v.drive?.speedFrom;
  if (res) {
    for (const x of mv) {
      const vImp = res.vIn.get(x.v.id);
      if (vImp === undefined) continue;
      const d = x.v.drive!;
      const pedals = d.events.some((e) => e.t < 0 && (e.action === 'frenar' || e.action === 'acelerar' || e.action === 'soltar'));
      d.speed = Math.round((pedals ? initialSpeedFor(x.v, input, Math.max(3, vImp)) : Math.max(3, vImp)) * 10) / 10;
      d.speedFrom = 'croquis';
      fromCroquis.add(x.v.id);
      const mu = MU[x.surface][x.wet ? 1 : 0];
      postStop = Math.max(postStop, 0.8 + (res.vOut.get(x.v.id) ?? 0) / 3.6 / (0.45 * mu * 9.81));
    }
  }
  if (fromCroquis.size) refineSpeeds(input, vehicles.filter((v) => fromCroquis.has(v.id)));
  // Inicio de la secuencia: cada vehículo pasa por su ① en el instante que le corresponde a su
  // velocidad; la secuencia empieza cuando el primero está en su ①. Los que no tienen la velocidad
  // calculada por el croquis ni fijada se suponen en su ① a la vez que el primero.
  const legs: { v: VehicleEntity; d: number; brake: number; auto: boolean; vRef: number }[] = [];
  for (const v of vehicles) {
    const m = v.marks!;
    if (!m.ini || !m.col || !v.drive) continue;
    const path = new Path(v.drive.path);
    const a = rearPoint(v, m.ini);
    const b = rearPoint(v, m.col);
    const d = Math.abs(path.project(b.x, b.z) - path.project(a.x, a.z));
    const fb = v.drive.events.filter((x) => x.action === 'frenar' && x.t < 0).sort((x, y) => x.t - y.t)[0];
    const auto = v.drive.speedAuto !== false && !fromCroquis.has(v.id);
    legs.push({ v, d, brake: fb ? -fb.t : 0, auto, vRef: (auto ? defaultSpeed(world, roads, v, m.ini) : v.drive.speed) / 3.6 });
  }
  if (legs.length || postStop) {
    const known = legs.filter((l) => !l.auto).map((l) => l.d / Math.max(0.5, l.vRef));
    const free = legs.filter((l) => l.auto).map((l) => l.d / Math.max(0.5, l.vRef));
    let T = Math.max(0.8, ...known, ...(known.length ? [] : free));
    T = Math.min(12, T);
    for (const l of legs) {
      if (!l.auto) continue;
      // con frenada antes del choque recorre algo menos: se compensa la velocidad inicial
      const dec = 0.8 * 9.81;
      const tb = Math.min(l.brake, T);
      const v0 = (l.d + 0.5 * dec * tb * tb) / T;
      l.v.drive!.speed = Math.max(3, Math.round(v0 * 3.6));
    }
    const start = legs.length ? Math.max(-12.25, Math.min(-1, Math.floor((-T - 0.25) * 4) / 4)) : (p.timeline?.start ?? -4);
    // fin: hasta que todos se han detenido
    const end = Math.max(4, Math.min(15, Math.ceil(postStop + 1)));
    p.timeline = { start, end: Math.max(end, Math.min(p.timeline?.end ?? 4, 15)) };
  }
}

/** Resultados del afinado ya calculados (mismos datos → mismas velocidades, sin repetir simulaciones). */
const refineCache = new Map<string, number[]>();

/**
 * Afinado de las velocidades del croquis: unas pocas simulaciones (Gauss–Newton) para que la física,
 * sin corregir nada, deje a cada vehículo lo más cerca posible de su ③. Parte de las velocidades
 * por cantidad de movimiento, que ya suelen estar cerca.
 */
export function refineSpeeds(input: SimInput, list: VehicleEntity[]) {
  const all = input.vehicles;
  const key = JSON.stringify([all.map((v) => [v.id, v.spec.masa, v.spec.L, v.occupants, v.cargo, v.marks, v.drive?.events, v.drive?.postBrake, v.drive?.path.length]), input.wet, input.obstacles.length, list.map((v) => v.drive!.speed)]);
  const hit = refineCache.get(key);
  if (hit) {
    list.forEach((v, i) => (v.drive!.speed = hit[i]));
    return;
  }
  const targets = list.map((v) => v.marks!.fin!);
  const err = (x: number[]) => {
    const copies = all.map((v) => {
      const i = list.indexOf(v);
      return i < 0 || !v.drive ? v : { ...v, drive: { ...v.drive, speed: x[i] } };
    });
    const res = simulate({ ...input, vehicles: copies, start: Math.max(input.start, -3), end: 10 });
    const r: number[] = [];
    list.forEach((v, i) => {
      const sv = res.vehicles.get(v.id);
      const f = sv?.frames[sv.frames.length - 1];
      if (!f) {
        r.push(0, 0, 0, ...(v.marks!.post ?? []).map(() => 20));
        return;
      }
      const dh = ((targets[i].h - f.h + 540) % 360) - 180;
      r.push(f.x - targets[i].x, f.z - targets[i].z, dh / 15);
      // y que pase cerca de sus posiciones tras el choque (p. ej. donde golpeó la farola)
      for (const wp of v.marks!.post ?? []) {
        let dmin = Infinity;
        for (const fr of sv!.frames) if (sv!.firstContact !== null && fr.t >= sv!.firstContact) dmin = Math.min(dmin, Math.hypot(fr.x - wp.x, fr.z - wp.z));
        r.push(isFinite(dmin) ? dmin : 20);
      }
    });
    return r;
  };
  const cost = (r: number[]) => r.reduce((a, b) => a + b * b, 0);
  let x = list.map((v) => v.drive!.speed);
  let r = err(x);
  let c = cost(r);
  let lambda = 1;
  for (let it = 0; it < 4 && c > 0.5; it++) {
    // jacobiano por diferencias (2 km/h)
    const J = x.map((_, j) => {
      const xp = [...x];
      xp[j] += 2;
      const rp = err(xp);
      return rp.map((v, k) => (v - r[k]) / 2);
    });
    const n = x.length;
    const A = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => J[i].reduce((a, v, k) => a + v * J[j][k], 0)));
    const g = Array.from({ length: n }, (_, i) => J[i].reduce((a, v, k) => a + v * r[k], 0));
    let improved = false;
    for (let tries = 0; tries < 3 && !improved; tries++) {
      const M = A.map((row, i) => row.map((v, j) => v + (i === j ? lambda * (A[i][i] + 1e-3) : 0)));
      let step: number[];
      if (n === 1) step = [-g[0] / M[0][0]];
      else {
        const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
        step = [-(g[0] * M[1][1] - M[0][1] * g[1]) / det, -(M[0][0] * g[1] - M[1][0] * g[0]) / det];
      }
      const xn = x.map((v, i) => Math.max(5, Math.min(200, v + Math.max(-25, Math.min(25, step[i] || 0)))));
      const rn = err(xn);
      const cn = cost(rn);
      if (cn < c) {
        x = xn;
        r = rn;
        c = cn;
        lambda *= 0.4;
        improved = true;
      } else lambda *= 4;
    }
    if (!improved) break;
  }
  x = x.map((v) => Math.round(v * 10) / 10);
  list.forEach((v, i) => (v.drive!.speed = x[i]));
  if (refineCache.size > 200) refineCache.clear();
  refineCache.set(key, x);
}

/**
 * Velocidad habitual de llegada al choque (km/h), solo como apoyo cuando el croquis no basta:
 * la de la vía o, si encaraba un STOP o un ceda el paso justo antes, la de salir de él.
 */
function priorSpeed(world: World, p: Project, roads: RoadEntity[], v: VehicleEntity): number {
  const c = v.marks!.col!;
  const [fx, fz] = fwd(c.h);
  for (const e of p.entities) {
    if (e.kind !== 'prop' || e.type !== 'senal' || (e.params.senal !== 'stop' && e.params.senal !== 'ceda')) continue;
    const dx = e.x - c.x;
    const dz = e.z - c.z;
    const ahead = dx * fx + dz * fz;
    const ang = Math.abs(((e.rot - c.h + 540) % 360) - 180);
    if (Math.hypot(dx, dz) < 30 && ahead < 6 && ang < 60) return e.params.senal === 'stop' ? 20 : 35;
  }
  return defaultSpeed(world, roads, v, c);
}

/** Instante en que el vehículo pasa más cerca de una posición (según la simulación). */
export function timeAtMark(world: World, e: VehicleEntity, pose: Pose): number | null {
  const sv = world.sim?.vehicles.get(e.id);
  if (!sv) return null;
  let best: { t: number; d: number } | null = null;
  for (const f of sv.frames) {
    const d = Math.hypot(f.x - pose.x, f.z - pose.z);
    if (!best || d < best.d) best = { t: f.t, d };
  }
  return best && best.d < 3 ? best.t : null;
}
