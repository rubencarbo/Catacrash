import { newId } from './store';
import type { Band, CtrlPoint, Entity, KitId, KitOpts, KitRef, Project, RoadEntity, RoadProfile, RoundaboutEntity } from './types';

/**
 * Vías tipo para dibujar un croquis desde cero: recta, curva, cruces, glorieta, incorporación y
 * autovía. Todas se generan con la sección elegida (carriles por sentido, ancho de carril, arcén,
 * acera, mediana, línea central) y se colocan donde se hace clic con la orientación indicada.
 * Las piezas de una misma vía tipo comparten grupo: se mueven juntas y se pueden rehacer
 * (cambiar el tipo, la longitud, el ángulo o la orientación) sin perder lo cambiado en cada vía.
 */
export type { KitId, KitOpts };

export const KITS: { id: KitId; label: string; svg: string; uses: (keyof KitOpts)[] }[] = [
  { id: 'recta', label: 'Recta', svg: '<path d="M30 4v52" stroke-width="10"/><path d="M30 6v48" class="mk" stroke-dasharray="5 5"/>', uses: ['largo'] },
  { id: 'curva', label: 'Curva', svg: '<path d="M10 56C10 30 28 12 56 10" stroke-width="10" fill="none"/><path d="M10 54C11 30 29 13 54 10" class="mk" stroke-dasharray="5 5" fill="none"/>', uses: ['radio', 'angulo', 'largo'] },
  { id: 'cruceT', label: 'Cruce en T', svg: '<path d="M30 4v52M30 30h28" stroke-width="10"/><path d="M30 6v48" class="mk" stroke-dasharray="5 5"/>', uses: ['angulo', 'largo'] },
  { id: 'cruceX', label: 'Cruce en X', svg: '<path d="M30 4v52M4 30h52" stroke-width="10"/><path d="M30 6v48" class="mk" stroke-dasharray="5 5"/>', uses: ['angulo', 'largo'] },
  { id: 'glorieta', label: 'Rotonda', svg: '<circle cx="30" cy="30" r="14" stroke-width="8" fill="none"/><path d="M30 2v14M30 44v14M2 30h14M44 30h14" stroke-width="8"/>', uses: ['radio', 'largo'] },
  { id: 'incorporacion', label: 'Incorporación', svg: '<path d="M24 4v52" stroke-width="10"/><path d="M52 56C50 40 36 30 30 14" stroke-width="7" fill="none"/>', uses: ['largo'] },
  { id: 'autovia', label: 'Autovía (doble calzada)', svg: '<path d="M20 4v52M40 4v52" stroke-width="9"/><path d="M30 4v52" stroke="#5c8a3a" stroke-width="3"/>', uses: ['largo', 'mediana'] },
];

/** Tipos de vía: rellenan las opciones de una vez (luego se pueden cambiar). */
export const KIT_STYLES: { id: string; label: string; opts: Partial<KitOpts> }[] = [
  { id: 'convencional', label: 'Carretera convencional', opts: { sentidos: 2, carriles: 1, anchoCarril: 3.5, arcen: 1.0, acera: 0, linea: 'discontinua', limite: 90 } },
  { id: 'secundaria', label: 'Carretera secundaria', opts: { sentidos: 2, carriles: 1, anchoCarril: 3.0, arcen: 0.3, acera: 0, linea: 'discontinua', limite: 70 } },
  { id: 'urbana', label: 'Calle urbana', opts: { sentidos: 2, carriles: 1, anchoCarril: 3.25, arcen: 0, acera: 2.5, linea: 'discontinua', limite: 50 } },
  { id: 'avenida', label: 'Avenida (2+2)', opts: { sentidos: 2, carriles: 2, anchoCarril: 3.25, arcen: 0, acera: 3, linea: 'doble_continua', limite: 50 } },
  { id: 'unico', label: 'Calle de sentido único', opts: { sentidos: 1, carriles: 2, anchoCarril: 3.0, arcen: 0, acera: 2, linea: 'continua', limite: 50 } },
  { id: 'autovia', label: 'Autovía / autopista', opts: { sentidos: 2, carriles: 2, anchoCarril: 3.5, arcen: 2.5, acera: 0, mediana: 4, linea: 'ninguna', limite: 120 } },
  { id: 'camino', label: 'Camino', opts: { sentidos: 2, carriles: 1, anchoCarril: 2.5, arcen: 0, acera: 0, linea: 'ninguna', limite: 30 } },
];

export const DEFAULT_KIT: KitOpts = { sentidos: 2, carriles: 1, anchoCarril: 3.5, arcen: 1.0, acera: 0, mediana: 4, linea: 'discontinua', largo: 200, radio: 60, angulo: 90, rumbo: 0, limite: 90 };

/** Bandas de un sentido, del eje hacia fuera. `inner`: arcén interior (doble calzada). */
function side(o: KitOpts, inner = 0): Band[] {
  const out: Band[] = [];
  if (inner > 0) out.push({ type: 'arcen', width: inner, line: 'continua' });
  const n = Math.max(1, Math.round(o.carriles));
  for (let i = 0; i < n; i++) out.push({ type: 'carril', width: o.anchoCarril, line: i === n - 1 ? (o.arcen > 0 || o.acera > 0 ? 'continua' : 'ninguna') : 'discontinua' });
  if (o.arcen > 0) out.push({ type: 'arcen', width: o.arcen, line: 'ninguna' });
  if (o.acera > 0) out.push({ type: 'acera', width: o.acera, line: 'ninguna' });
  return out;
}

export function kitProfile(o: KitOpts, dual = false): RoadProfile {
  const base = { bombeo: 2, peralte: 0, talud: o.acera > 0 ? 2 : 4, firme: 'normal' as const };
  if (dual) {
    // doble calzada: mediana de hierba en el eje y un sentido a cada lado
    const half = Math.max(0.5, o.mediana / 2);
    const s = side({ ...o, sentidos: 2 }, 1.0);
    return { ...base, center: 'ninguna', left: [{ type: 'hierba', width: half, line: 'ninguna' }, ...s], right: [{ type: 'hierba', width: half, line: 'ninguna' }, ...s] };
  }
  if (o.sentidos === 1) {
    // sentido único: todos los carriles a la derecha del eje (el eje es el borde izquierdo)
    const left: Band[] = [];
    if (o.arcen > 0) left.push({ type: 'arcen', width: Math.min(1, o.arcen), line: 'ninguna' });
    if (o.acera > 0) left.push({ type: 'acera', width: o.acera, line: 'ninguna' });
    return { ...base, center: o.arcen > 0 ? 'continua' : 'ninguna', left, right: side(o) };
  }
  return { ...base, center: o.linea, left: side(o), right: side(o) };
}

/** Ancho total de calzada + arcenes de un lado (para colocar accesos e incorporaciones). */
export function halfWidth(p: RoadProfile, which: 'left' | 'right' = 'right') {
  return p[which].filter((b) => b.type === 'carril' || b.type === 'arcen' || b.type === 'hierba').reduce((a, b) => a + b.width, 0);
}

const R = Math.PI / 180;
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Partes de la sección que se cambian vía a vía (el resto es la forma del conjunto). */
export const PROFILE_KEYS = ['sentidos', 'carriles', 'anchoCarril', 'arcen', 'acera', 'mediana', 'linea', 'limite'] as const;

export interface KitExtra {
  /** Grupo al que pertenecen las piezas (al rehacer se conserva). */
  group?: string;
  /** Vía existente sobre la que se coloca un cruce, una glorieta o una incorporación. */
  onto?: RoadEntity | null;
}

/** Construye las entidades de la vía tipo con centro en (x, z). */
export function buildKit(id: KitId, o: KitOpts, x: number, z: number, extra: KitExtra = {}): Entity[] {
  // en local: la vía principal va de sur a norte (−Z); se gira `rumbo` y se traslada a (x, z)
  const c = Math.cos(o.rumbo * R);
  const s = Math.sin(o.rumbo * R);
  const P = (lx: number, lz: number): CtrlPoint => ({ x: r2(x + lx * c - lz * s), z: r2(z + lx * s + lz * c), h: null });
  const line = (x0: number, z0: number, x1: number, z1: number) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 40));
    return Array.from({ length: n + 1 }, (_, i) => P(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n));
  };
  const group = extra.group ?? newId('k');
  const onto = extra.onto ?? null;
  const L = Math.max(20, o.largo);
  const E: Entity[] = [];
  let idx = 0;
  const ref = (prof?: KitOpts, dual = false): KitRef => ({ group, type: id, opts: { ...o }, x: r2(x), z: r2(z), idx: idx++, prof: prof ? { ...prof } : undefined, dual: dual || undefined, onto: onto?.id });
  /** Añade una vía (si `skip`, solo se reserva su número de pieza: ya existe en el plano). */
  const road = (name: string, points: CtrlPoint[], prof: KitOpts = o, priority = 1, dual = false, skip = false) => {
    const k = ref(prof, dual);
    if (skip) return;
    E.push({ id: newId('r'), kind: 'road', name, points, profile: kitProfile(prof, dual), priority, limit: prof.limite, kit: k } as RoadEntity);
  };
  const ontoPri = onto?.priority ?? 1;
  switch (id) {
    case 'recta':
      road('Carretera', line(0, L / 2, 0, -L / 2));
      break;
    case 'autovia':
      road('Autovía', line(0, L / 2, 0, -L / 2), o, 2, true);
      break;
    case 'curva': {
      // recta de entrada, arco de radio R y ángulo A (a la derecha; negativo: a la izquierda) y recta de salida
      const Rr = Math.max(10, o.radio);
      const sg = o.angulo < 0 ? -1 : 1;
      const A = Math.max(10, Math.min(180, Math.abs(o.angulo))) * R;
      const t = Math.max(15, (L - Rr * A) / 2);
      const z0 = (Rr * A) / 2;
      const pts: CtrlPoint[] = [P(0, t + z0), P(0, z0)];
      const steps = Math.max(4, Math.round(A / (12 * R)));
      let ex = 0;
      let ez = z0;
      for (let i = 1; i <= steps; i++) {
        const a = (A * i) / steps;
        ex = sg * (Rr - Rr * Math.cos(a));
        ez = z0 - Rr * Math.sin(a);
        pts.push(P(ex, ez));
      }
      pts.push(P(ex + sg * Math.sin(A) * t, ez - Math.cos(A) * t));
      road('Carretera', pts);
      break;
    }
    case 'cruceT':
    case 'cruceX': {
      road('Vía principal', line(0, L / 2, 0, -L / 2), o, 2, false, !!onto);
      const a = (o.angulo || 90) * R;
      const ux = Math.sin(a);
      const uz = -Math.cos(a);
      const minor: KitOpts = { ...o, carriles: 1, sentidos: 2, mediana: 0 };
      const pri = onto ? Math.max(0, ontoPri - 1) : 0;
      if (id === 'cruceT') road('Vía secundaria', line(0, 0, ux * (L / 2), uz * (L / 2)), minor, pri);
      else road('Vía secundaria', line(-ux * (L / 2), -uz * (L / 2), ux * (L / 2), uz * (L / 2)), minor, pri);
      break;
    }
    case 'glorieta': {
      const lanes = Math.max(1, Math.min(3, Math.round(o.carriles)));
      const width = lanes * o.anchoCarril + 1;
      const radius = Math.max(width + 4, Math.min(80, o.radio));
      const ct = P(0, 0);
      const rb: RoundaboutEntity = {
        id: newId('g'),
        kind: 'roundabout',
        name: 'Rotonda',
        cx: ct.x,
        cz: ct.z,
        h: null,
        radius,
        width,
        lanes,
        apron: 1.5,
        island: 'hierba',
        outer: o.acera > 0 ? 'acera' : 'arcen',
        outerWidth: o.acera > 0 ? o.acera : 1,
        talud: 4,
        kit: ref(),
      };
      E.push(rb);
      const r0 = radius - 2;
      const arm = Math.max(r0 + 20, L / 2);
      const prof: KitOpts = { ...o, sentidos: 2 };
      // sobre una vía existente, esa vía hace de accesos norte y sur
      road('Acceso norte', line(0, -r0, 0, -arm), prof, 1, false, !!onto);
      road('Acceso sur', line(0, r0, 0, arm), prof, 1, false, !!onto);
      road('Acceso este', line(r0, 0, arm, 0), prof);
      road('Acceso oeste', line(-r0, 0, -arm, 0), prof);
      break;
    }
    case 'incorporacion': {
      // vía principal de sentido único hacia el norte y ramal que se incorpora por la derecha
      const mainOpts: KitOpts = { ...o, sentidos: 1, carriles: Math.max(2, o.carriles), arcen: Math.max(o.arcen, 1.5) };
      // sobre una vía de doble sentido, el ramal entra por el lado de la calzada que le toca
      let main = kitProfile(mainOpts);
      if (onto) {
        const q = onto.points;
        let hd = o.rumbo;
        let dmin = Infinity;
        for (let i = 0; i + 1 < q.length; i++) {
          const d = Math.hypot((q[i].x + q[i + 1].x) / 2 - x, (q[i].z + q[i + 1].z) / 2 - z);
          if (d < dmin) (dmin = d), (hd = Math.atan2(q[i + 1].x - q[i].x, -(q[i + 1].z - q[i].z)) / R);
        }
        const back = Math.abs(((o.rumbo - hd + 540) % 360) - 180) > 90;
        main = { ...onto.profile, right: back ? onto.profile.left : onto.profile.right };
      }
      road('Vía principal', line(0, L / 2, 0, -L / 2), mainOpts, 2, false, !!onto);
      // eje del carril de la derecha de la vía principal
      const bands = main.right;
      let w = 0;
      let lane = o.anchoCarril;
      for (const b of bands) {
        if (b.type === 'carril') lane = b.width;
        if (b.type === 'carril' || b.type === 'hierba' || (b.type === 'arcen' && w === 0)) w += b.width;
        else break;
      }
      const xr = w - lane / 2;
      // el ramal llega en curva suave y acaba paralelo al carril derecho
      const ramp: CtrlPoint[] = [];
      const z1 = L * 0.15;
      const z0 = L / 2;
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const off = (1 - t) ** 2 * 28;
        ramp.push(P(xr + lane + off, z0 - (z0 - z1) * t));
      }
      ramp.push(P(xr + lane, z1 - 40));
      road('Ramal de incorporación', ramp, { ...o, sentidos: 1, carriles: 1, arcen: 1 }, onto ? Math.max(0, ontoPri - 1) : 0);
      break;
    }
  }
  return E;
}

// ---------- vías tipo como conjunto ----------

type KitPiece = RoadEntity | RoundaboutEntity;
const isPiece = (e: Entity): e is KitPiece => (e.kind === 'road' || e.kind === 'roundabout') && !!e.kit;

/** Piezas de un conjunto, por orden. */
export function kitMembers(p: Project, group: string): KitPiece[] {
  return p.entities.filter((e): e is KitPiece => isPiece(e) && e.kit!.group === group).sort((a, b) => a.kit!.idx - b.kit!.idx);
}

/** Cuántas piezas tiene el conjunto de esta entidad (1 si no es de una vía tipo). */
export const kitSize = (p: Project, e: Entity) => (isPiece(e) ? kitMembers(p, e.kit!.group).length : 1);

export const KIT_LABEL: Record<KitId, string> = { recta: 'Recta', curva: 'Curva', cruceT: 'Cruce en T', cruceX: 'Cruce en X', glorieta: 'Rotonda', incorporacion: 'Incorporación', autovia: 'Autovía' };

/**
 * Rehace un conjunto con otro tipo u otras opciones de forma, en el mismo sitio. Las piezas que
 * siguen existiendo conservan su identificador, su nombre y (si no cambia el tipo) su sección.
 * Devuelve el id de la pieza principal.
 */
export function rebuildKit(p: Project, group: string, change: { type?: KitId; opts?: Partial<KitOpts> }): string | null {
  const old = kitMembers(p, group);
  if (!old.length) return null;
  const k = old[0].kit!;
  const type = change.type ?? k.type;
  const opts: KitOpts = { ...k.opts, ...(change.opts ?? {}) };
  const onto = k.onto ? (p.entities.find((e) => e.id === k.onto && e.kind === 'road') as RoadEntity | undefined) ?? null : null;
  // una glorieta o un cruce puesto sobre otra vía solo se puede convertir en otra pieza de ese tipo
  const canOnto = type === 'cruceT' || type === 'cruceX' || type === 'glorieta' || type === 'incorporacion';
  const fresh = buildKit(type, opts, k.x, k.z, { group, onto: canOnto ? onto : null }) as KitPiece[];
  const same = type === k.type;
  for (const n of fresh) {
    const o = old.find((x) => x.kit!.idx === n.kit!.idx && x.kind === n.kind);
    if (!o) continue;
    n.id = o.id;
    n.hidden = o.hidden;
    if (!same) continue;
    n.name = o.name;
    if (n.kind === 'road' && o.kind === 'road' && !!o.kit!.dual === !!n.kit!.dual) {
      n.profile = o.profile;
      n.limit = o.limit;
      n.priority = o.priority;
      n.kit!.prof = o.kit!.prof;
    } else if (n.kind === 'roundabout' && o.kind === 'roundabout') {
      Object.assign(n, { lanes: o.lanes, width: o.width, apron: o.apron, island: o.island, outer: o.outer, outerWidth: o.outerWidth, h: o.h });
      n.radius = Math.max(o.width + 4, Math.min(80, opts.radio));
    }
  }
  // sustituir en el sitio (mismo orden en la lista) y añadir o quitar lo que cambie
  const keep = new Set(fresh.map((e) => e.id));
  const byId = new Map(fresh.map((e) => [e.id, e]));
  const out: Entity[] = [];
  for (const e of p.entities) {
    if (isPiece(e) && e.kit!.group === group) {
      if (keep.has(e.id)) {
        out.push(byId.get(e.id)!);
        byId.delete(e.id);
      }
    } else out.push(e);
  }
  out.push(...byId.values());
  p.entities = out;
  return fresh[0]?.id ?? null;
}

/** Desplaza un conjunto entero (o una vía suelta). */
export function moveKit(p: Project, e: Entity, dx: number, dz: number) {
  const list: Entity[] = isPiece(e) ? kitMembers(p, e.kit!.group) : [e];
  for (const m of list) {
    if ('points' in m) for (const q of m.points) (q.x = r2(q.x + dx)), (q.z = r2(q.z + dz));
    else if (m.kind === 'roundabout') (m.cx = r2(m.cx + dx)), (m.cz = r2(m.cz + dz));
    if (isPiece(m)) (m.kit!.x = r2(m.kit!.x + dx)), (m.kit!.z = r2(m.kit!.z + dz));
  }
}

// ---------- sección de una vía ----------

const isDual = (pr: RoadProfile) => pr.right[0]?.type === 'hierba' && pr.left[0]?.type === 'hierba';

/** Opciones de sección de una vía (de la vía tipo o deducidas de su perfil). */
export function roadOpts(r: RoadEntity): KitOpts {
  if (r.kit?.prof) return { ...DEFAULT_KIT, ...r.kit.opts, ...r.kit.prof };
  const pr = r.profile;
  const dual = isDual(pr);
  const lanes = (b: Band[]) => b.filter((x) => x.type === 'carril');
  const nl = lanes(pr.left).length;
  const nr = lanes(pr.right).length;
  const firstLane = lanes(pr.right)[0] ?? lanes(pr.left)[0];
  const after = (b: Band[], t: Band['type']) => {
    let seen = false;
    for (const x of b) {
      if (x.type === 'carril') seen = true;
      else if (seen && x.type === t) return x.width;
    }
    return 0;
  };
  const side = nr >= nl ? pr.right : pr.left;
  return {
    ...DEFAULT_KIT,
    sentidos: nl > 0 && nr > 0 ? 2 : 1,
    carriles: Math.max(1, nl > 0 && nr > 0 ? Math.max(nl, nr) : nl + nr),
    anchoCarril: firstLane?.width ?? 3.5,
    arcen: after(side, 'arcen'),
    acera: after(side, 'acera'),
    mediana: dual ? r2(pr.right[0].width * 2) : DEFAULT_KIT.mediana,
    linea: pr.center,
    limite: r.limit ?? 50,
  };
}

/** Cambia la sección de una vía (carriles, arcén, acera…); en la principal de un conjunto, también la del conjunto. */
export function setRoadOpts(p: Project, r: RoadEntity, o: KitOpts) {
  const dual = r.kit?.dual ?? isDual(r.profile);
  const old = r.profile;
  r.profile = { ...kitProfile(o, dual), bombeo: old.bombeo, peralte: old.peralte, firme: old.firme };
  r.limit = o.limite;
  if (!r.kit) return;
  r.kit.prof = { ...o };
  if (r.kit.idx === 0) {
    const pick = Object.fromEntries(PROFILE_KEYS.map((k) => [k, o[k]])) as Partial<KitOpts>;
    for (const m of kitMembers(p, r.kit.group)) m.kit!.opts = { ...m.kit!.opts, ...pick };
  }
}

// ---------- unir con lo que ya hay ----------

export interface RoadTrace {
  road: RoadEntity;
  /** Eje muestreado. */
  pts: { x: number; z: number }[];
}

export interface KitPlan {
  x: number;
  z: number;
  opts: KitOpts;
  onto: RoadEntity | null;
  /** Sección copiada de la vía a la que se une. */
  prof: KitOpts | null;
  /** Qué se ha hecho (para avisar). */
  note: string;
}

/** Punto más cercano del eje de alguna vía. */
function nearestAxis(traces: RoadTrace[], x: number, z: number) {
  let best: { t: RoadTrace; x: number; z: number; d: number; hd: number; i: number; side: number } | null = null;
  for (const t of traces) {
    const P = t.pts;
    for (let i = 0; i + 1 < P.length; i++) {
      const a = P[i];
      const b = P[i + 1];
      const vx = b.x - a.x;
      const vz = b.z - a.z;
      const L2 = vx * vx + vz * vz || 1;
      const u = Math.max(0, Math.min(1, ((x - a.x) * vx + (z - a.z) * vz) / L2));
      const px = a.x + vx * u;
      const pz = a.z + vz * u;
      const d = Math.hypot(x - px, z - pz);
      if (!best || d < best.d) {
        const hd = ((Math.atan2(vx, -vz) / R) % 360 + 360) % 360;
        // lado: >0 a la derecha del sentido de los puntos
        const side = vx * (z - pz) - vz * (x - px) < 0 ? -1 : 1;
        best = { t, x: px, z: pz, d, hd, i, side };
      }
    }
  }
  return best;
}

const half = (r: RoadEntity) => Math.max(halfWidth(r.profile, 'right'), halfWidth(r.profile, 'left'));

/**
 * Decide cómo encaja una vía tipo nueva con las que ya hay:
 *  - un cruce, una glorieta o una incorporación soltados encima de una vía se apoyan en ella
 *    (se orientan con ella y solo se añade lo que falta);
 *  - una recta, curva o autovía soltada junto al extremo de una vía la continúa, con su misma sección.
 */
export function planKit(id: KitId, o: KitOpts, x: number, z: number, traces: RoadTrace[]): KitPlan {
  const plan: KitPlan = { x, z, opts: { ...o }, onto: null, prof: null, note: '' };
  if (!traces.length) return plan;
  const crossing = id === 'cruceT' || id === 'cruceX' || id === 'glorieta' || id === 'incorporacion';
  if (crossing) {
    const n = nearestAxis(traces, x, z);
    if (n && n.d <= half(n.t.road) + 4) {
      plan.x = r2(n.x);
      plan.z = r2(n.z);
      plan.onto = n.t.road;
      // a la derecha del sentido de los puntos: ramal / vía secundaria a ese lado
      const right = n.side > 0;
      plan.opts.rumbo = Math.round(right ? n.hd : (n.hd + 180) % 360);
      if (id === 'incorporacion' && n.t.road.profile.left.every((b) => b.type !== 'carril')) plan.opts.rumbo = Math.round(n.hd);
      plan.note = `Unida a «${n.t.road.name}»`;
    }
    return plan;
  }
  // continuar una vía desde su extremo
  let best: { road: RoadEntity; x: number; z: number; hd: number; d: number } | null = null;
  for (const t of traces) {
    const P = t.pts;
    if (P.length < 2) continue;
    for (const [e, f] of [
      [P[P.length - 1], P[P.length - 2]],
      [P[0], P[1]],
    ]) {
      const d = Math.hypot(x - e.x, z - e.z);
      if (d < 15 && (!best || d < best.d)) best = { road: t.road, x: e.x, z: e.z, hd: ((Math.atan2(e.x - f.x, -(e.z - f.z)) / R) % 360 + 360) % 360, d };
    }
  }
  if (!best) return plan;
  plan.opts.rumbo = Math.round(best.hd);
  // la vía nueva empieza justo en el extremo: se mide dónde cae su primer punto con centro en 0,0
  const probe = buildKit(id, plan.opts, 0, 0, { group: 'probe' })[0] as RoadEntity;
  const p0 = probe.points[0];
  plan.x = r2(best.x - p0.x);
  plan.z = r2(best.z - p0.z);
  plan.prof = id === 'autovia' ? null : roadOpts(best.road);
  plan.note = `Continúa «${best.road.name}»`;
  return plan;
}

/** Coloca una vía tipo según el plan (con la sección de la vía a la que se une, si la hay). */
export function placeKit(p: Project, id: KitId, plan: KitPlan): Entity[] {
  const ents = buildKit(id, plan.opts, plan.x, plan.z, { onto: plan.onto });
  if (plan.prof) for (const e of ents) if (e.kind === 'road') setRoadOpts(p, e, { ...roadOpts(e), ...Object.fromEntries(PROFILE_KEYS.map((k) => [k, plan.prof![k]])) });
  p.entities.push(...ents);
  return ents;
}
