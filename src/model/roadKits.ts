import { newId } from './store';
import type { Band, CtrlPoint, Entity, LineType, RoadEntity, RoadProfile, RoundaboutEntity } from './types';

/**
 * Vías tipo para dibujar un croquis desde cero: recta, curva, cruces, glorieta, incorporación y
 * autovía. Todas se generan con la sección elegida (carriles por sentido, ancho de carril, arcén,
 * acera, mediana, línea central) y se colocan donde se hace clic con la orientación indicada.
 * Después cada vía sigue siendo editable como cualquier otra.
 */
export type KitId = 'recta' | 'curva' | 'cruceT' | 'cruceX' | 'glorieta' | 'incorporacion' | 'autovia';

export interface KitOpts {
  /** 2 = doble sentido; 1 = sentido único. */
  sentidos: 1 | 2;
  /** Carriles por sentido. */
  carriles: number;
  anchoCarril: number;
  arcen: number;
  acera: number;
  /** Ancho de la mediana (autovía / doble calzada). */
  mediana: number;
  linea: LineType;
  largo: number;
  /** Radio de la curva o de la glorieta. */
  radio: number;
  /** Ángulo de la curva (giro total) o de la vía que cruza. */
  angulo: number;
  /** Orientación de la vía principal (grados desde el norte). */
  rumbo: number;
  limite: number;
}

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

/** Construye las entidades de la vía tipo con centro en (x, z). */
export function buildKit(id: KitId, o: KitOpts, x: number, z: number): Entity[] {
  // en local: la vía principal va de sur a norte (−Z); se gira `rumbo` y se traslada a (x, z)
  const c = Math.cos(o.rumbo * R);
  const s = Math.sin(o.rumbo * R);
  const P = (lx: number, lz: number): CtrlPoint => ({ x: Math.round((x + lx * c - lz * s) * 100) / 100, z: Math.round((z + lx * s + lz * c) * 100) / 100, h: null });
  const line = (x0: number, z0: number, x1: number, z1: number) => {
    const n = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) / 25));
    return Array.from({ length: n + 1 }, (_, i) => P(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n));
  };
  const L = Math.max(20, o.largo);
  const road = (name: string, points: CtrlPoint[], profile = kitProfile(o), priority = 1): RoadEntity => ({ id: newId('r'), kind: 'road', name, points, profile, priority, limit: o.limite });
  const E: Entity[] = [];
  switch (id) {
    case 'recta':
      E.push(road('Carretera', line(0, L / 2, 0, -L / 2)));
      break;
    case 'autovia':
      E.push(road('Autovía', line(0, L / 2, 0, -L / 2), kitProfile(o, true), 2));
      break;
    case 'curva': {
      // recta de entrada, arco de radio R y ángulo A (a la derecha) y recta de salida
      const Rr = Math.max(10, o.radio);
      const A = Math.max(10, Math.min(180, o.angulo)) * R;
      const t = Math.max(15, (L - Rr * A) / 2);
      const pts: CtrlPoint[] = [P(0, t + (Rr * A) / 2), P(0, (Rr * A) / 2)];
      // arco centrado en (Rr, z0) recorrido desde el ángulo π
      const z0 = (Rr * A) / 2;
      const steps = Math.max(4, Math.round(A / (12 * R)));
      const arc: [number, number][] = [];
      for (let i = 1; i <= steps; i++) {
        const a = (A * i) / steps;
        arc.push([Rr - Rr * Math.cos(a), z0 - Rr * Math.sin(a)]);
      }
      for (const [ax, az] of arc) pts.push(P(ax, az));
      const [ex, ez] = arc[arc.length - 1];
      // dirección de salida: tangente al final del arco
      const dx = Math.sin(A);
      const dz = -Math.cos(A);
      pts.push(P(ex + dx * t, ez + dz * t));
      E.push(road('Carretera', pts));
      break;
    }
    case 'cruceT':
    case 'cruceX': {
      E.push(road('Vía principal', line(0, L / 2, 0, -L / 2), kitProfile(o), 2));
      const a = (o.angulo || 90) * R;
      const ux = Math.sin(a);
      const uz = -Math.cos(a);
      const minor = kitProfile({ ...o, carriles: 1, sentidos: 2, mediana: 0 });
      if (id === 'cruceT') E.push(road('Vía secundaria', line(0, 0, ux * (L / 2), uz * (L / 2)), minor, 0));
      else E.push(road('Vía secundaria', line(-ux * (L / 2), -uz * (L / 2), ux * (L / 2), uz * (L / 2)), minor, 0));
      break;
    }
    case 'glorieta': {
      const lanes = Math.max(1, Math.min(3, Math.round(o.carriles)));
      const width = lanes * o.anchoCarril + 1;
      const radius = Math.max(width + 4, o.radio > 40 ? 22 : o.radio);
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
      };
      E.push(rb);
      const r0 = radius - 2;
      const arm = Math.max(r0 + 20, L / 2);
      const prof = kitProfile({ ...o, sentidos: 2 });
      E.push(road('Acceso norte', line(0, -r0, 0, -arm), prof), road('Acceso sur', line(0, r0, 0, arm), prof), road('Acceso este', line(r0, 0, arm, 0), prof), road('Acceso oeste', line(-r0, 0, -arm, 0), prof));
      break;
    }
    case 'incorporacion': {
      // vía principal de sentido único hacia el norte y ramal que se incorpora por la derecha
      const main = kitProfile({ ...o, sentidos: 1, carriles: Math.max(2, o.carriles), arcen: Math.max(o.arcen, 1.5) });
      E.push(road('Vía principal', line(0, L / 2, 0, -L / 2), main, 2));
      const w = halfWidth(main);
      const xr = w - o.anchoCarril / 2 - Math.max(o.arcen, 1.5);
      // el ramal llega en curva suave y acaba paralelo al carril derecho
      const ramp: CtrlPoint[] = [];
      const z1 = L * 0.15;
      const z0 = L / 2;
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const zz = z0 - (z0 - z1) * t;
        const off = (1 - t) ** 2 * 28;
        ramp.push(P(xr + o.anchoCarril + off, zz));
      }
      ramp.push(P(xr + o.anchoCarril, z1 - 40));
      const rp = kitProfile({ ...o, sentidos: 1, carriles: 1, arcen: 1 });
      E.push(road('Ramal de incorporación', ramp, rp, 0));
      break;
    }
  }
  return E;
}
