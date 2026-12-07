import type { Pose, VehicleEntity } from '../model/types';
import { onFoot } from '../vehicles/spec';
import { MU, type SurfaceKind } from './sim';

/**
 * Velocidades a partir del croquis por el método de las cantidades de movimiento (el que se usa en
 * los atestados): las posiciones ② (choque) y ③ (reposo) son datos medidos.
 *  1. Tras el choque, cada vehículo recorre de ② a ③ frenado por los neumáticos (y girando o no):
 *     de esa distancia sale su velocidad justo después del choque, u = √(2·a·d), con la dirección
 *     de ② a ③.
 *  2. En el choque se conserva la cantidad de movimiento: mA·vA + mB·vB = mA·uA + mB·uB, con las
 *     direcciones de llegada (rumbos en ②). Son dos ecuaciones (x, z) con dos incógnitas: las
 *     velocidades de llegada vA y vB.
 * Si las dos direcciones de llegada son casi paralelas (frontal puro o alcance) el sistema no
 * determina las dos velocidades por separado: se resuelve igual, apoyándose en la velocidad habitual
 * de la vía, y conviene afinarlo con el ajuste por simulación.
 */

const G = 9.81;
/** Tiempo de reacción tras el choque antes de frenar (igual que la simulación). */
const T_REACT = 0.8;

export function vehicleMass(v: VehicleEntity) {
  const extra = onFoot(v.spec.tipo) ? 0 : Math.max(0, v.occupants - 1) * 75 + v.cargo;
  return Math.max(30, v.spec.masa + extra);
}

const angDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

/**
 * Velocidad (m/s) tras el choque para recorrer d metros hasta pararse, con el mismo modelo que la
 * simulación: arrastre por daños (≈ 0,2·μg) durante el tiempo de reacción y después la frenada del
 * conductor; si gira mucho, desliza de lado (≈ 0,75·μg desde el principio).
 */
export function postImpactSpeed(d: number, mu: number, rotDeg: number, postBrake = 0.6): number {
  if (d <= 0.05) return 0;
  const a1 = 0.2 * mu * G;
  const a2 = Math.max(0.2, postBrake) * 0.95 * mu * G;
  const roll = (u: number) => {
    const t1 = Math.min(T_REACT, u / a1);
    const u1 = u - a1 * t1;
    return u * t1 - 0.5 * a1 * t1 * t1 + (u1 * u1) / (2 * a2);
  };
  let lo = 0;
  let hi = 80;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (roll(m) < d) lo = m;
    else hi = m;
  }
  const uRoll = lo;
  const uRot = Math.sqrt(2 * 0.75 * mu * G * d);
  const k = Math.min(1, rotDeg / 90);
  return uRoll * (1 - k) + uRot * k;
}

export interface MomentumVehicle {
  v: VehicleEntity;
  col: Pose;
  fin: Pose;
  /** Dirección de llegada al choque (rumbo en grados). */
  inHeading: number;
  surface: SurfaceKind;
  wet: boolean;
  /** Vehículo parado en el momento del choque (velocidad de llegada 0). */
  parked?: boolean;
  /** Posiciones después del choque (antes de la final), en orden. */
  via?: Pose[];
  /** Velocidad habitual de llegada (km/h) en la que apoyarse si el croquis no basta. */
  prior?: number;
}

export interface MomentumResult {
  /** Velocidad de llegada al choque (km/h) por vehículo. */
  vIn: Map<string, number>;
  /** Velocidad justo después del choque (km/h). */
  vOut: Map<string, number>;
  /** Calidad del sistema (seno del ángulo entre direcciones de llegada): cerca de 0 = mal condicionado. */
  conditioning: number;
  /** Parte de la cantidad de movimiento tras el choque que explican las velocidades (0–1). */
  consistency: number;
}

export function momentumSpeeds(list: MomentumVehicle[]): MomentumResult | null {
  const moving = list.filter((x) => !x.parked);
  if (!moving.length || list.length < 2) return null;
  const P = [0, 0];
  const out = new Map<string, number>();
  for (const x of list) {
    // recorrido tras el choque: por las posiciones posteriores (si las hay) hasta la final; la
    // dirección de salida es la del primer tramo
    const pts = [x.col, ...(x.via ?? []), x.fin];
    let d = 0;
    let rot = 0;
    for (let i = 1; i < pts.length; i++) {
      d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
      rot += angDiff(pts[i].h, pts[i - 1].h);
    }
    const lx = pts[1].x - x.col.x;
    const lz = pts[1].z - x.col.z;
    const l = Math.hypot(lx, lz) || 1;
    const dx = (lx / l) * d;
    const dz = (lz / l) * d;
    const mu = MU[x.surface][x.wet ? 1 : 0];
    const u = postImpactSpeed(d, mu, rot, x.v.drive?.postBrake ?? 0.6);
    out.set(x.v.id, u * 3.6);
    if (d > 0.05) {
      const m = vehicleMass(x.v);
      P[0] += (m * u * dx) / d;
      P[1] += (m * u * dz) / d;
    }
  }
  const dirOf = (h: number) => [Math.sin((h * Math.PI) / 180), -Math.cos((h * Math.PI) / 180)];
  const vIn = new Map<string, number>();
  for (const x of list) if (x.parked) vIn.set(x.v.id, 0);
  if (moving.length > 2) return null;
  // Mínimos cuadrados con un apoyo débil en la velocidad habitual: si el croquis es coherente manda
  // la cantidad de movimiento; si no lo es (posiciones imprecisas), las velocidades no se disparan
  // ni salen negativas, y la incoherencia se verá al llegar a ③.
  const Pm = Math.hypot(P[0], P[1]);
  const sP = 0.15 * Pm + 2000; // incertidumbre de la cantidad de movimiento tras el choque (kg·m/s)
  const sV = 25 / 3.6; // incertidumbre del apoyo (m/s)
  const cols = moving.map((x) => dirOf(x.inHeading).map((c) => c * vehicleMass(x.v)));
  const prior = moving.map((x) => Math.max(2, (x.prior ?? 50) / 3.6));
  const n = moving.length;
  // ecuaciones normales: (MᵀM/sP² + I/sV²) v = MᵀP/sP² + prior/sV²
  const N = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (cols[i][0] * cols[j][0] + cols[i][1] * cols[j][1]) / (sP * sP) + (i === j ? 1 / (sV * sV) : 0)));
  const rhs = Array.from({ length: n }, (_, i) => (cols[i][0] * P[0] + cols[i][1] * P[1]) / (sP * sP) + prior[i] / (sV * sV));
  const solve = (fixed: (number | null)[]) => {
    const free = fixed.map((f, i) => (f === null ? i : -1)).filter((i) => i >= 0);
    const r = rhs.map((v, i) => v - fixed.reduce((acc: number, f, j) => acc + (f === null ? 0 : N[i][j] * f), 0));
    const out = fixed.map((f) => f ?? 0);
    if (free.length === 1) out[free[0]] = r[free[0]] / N[free[0]][free[0]];
    else if (free.length === 2) {
      const [i, j] = free;
      const det = N[i][i] * N[j][j] - N[i][j] * N[j][i];
      out[i] = (r[i] * N[j][j] - N[i][j] * r[j]) / det;
      out[j] = (N[i][i] * r[j] - N[j][i] * r[i]) / det;
    }
    return out;
  };
  const vMin = 5 / 3.6; // un vehículo que llega de ① a ② no está parado
  let v = solve(moving.map(() => null));
  for (let k = 0; k < n; k++) {
    const bad = v.findIndex((x) => x < vMin);
    if (bad < 0) break;
    const fixed: (number | null)[] = v.map((x, i) => (i === bad || x < vMin ? vMin : null));
    v = solve(fixed).map((x) => Math.max(vMin, x));
  }
  moving.forEach((x, i) => vIn.set(x.v.id, v[i] * 3.6));
  // qué parte de la cantidad de movimiento explican esas velocidades (1 = toda)
  const Px = cols.reduce((acc, c, i) => acc + c[0] * v[i], 0);
  const Pz = cols.reduce((acc, c, i) => acc + c[1] * v[i], 0);
  const fitQ = Pm > 1 ? Math.max(0, 1 - Math.hypot(Px - P[0], Pz - P[1]) / Pm) : 1;
  const cond = n === 2 ? Math.abs(cols[0][0] * cols[1][1] - cols[0][1] * cols[1][0]) / (vehicleMass(moving[0].v) * vehicleMass(moving[1].v)) : 1;
  return { vIn, vOut: out, conditioning: cond, consistency: fitQ };
}
