import * as THREE from 'three';
import type { Params } from '../model/types';
import { colorMat } from './materials';
import { rng } from './utils';

/**
 * Restos y vestigios en la vía: manchas de líquidos (aceite, gasóleo, agua, refrigerante) o de
 * arena, restos sueltos del vehículo (cristales, plásticos, piezas) y objetos de distintas formas.
 * Todo a escala real y construido por código; las manchas se pegan al firme.
 */
const n = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
const s = (v: unknown, d: string) => (typeof v === 'string' ? v : d);

export const STAINS: [string, string][] = [
  ['aceite', 'Aceite'],
  ['gasoil', 'Gasóleo / combustible'],
  ['agua', 'Agua'],
  ['refrigerante', 'Refrigerante / otro líquido'],
  ['arena', 'Arena / sepiolita'],
  ['tierra', 'Tierra / barro'],
];
const STAIN_LOOK: Record<string, { color: number; opacity: number; rough: number }> = {
  aceite: { color: 0x111111, opacity: 0.85, rough: 0.12 },
  gasoil: { color: 0x2c2a33, opacity: 0.7, rough: 0.05 },
  agua: { color: 0x2a3138, opacity: 0.55, rough: 0.04 },
  refrigerante: { color: 0x3f8a5c, opacity: 0.6, rough: 0.08 },
  arena: { color: 0xcdb58a, opacity: 0.95, rough: 1 },
  tierra: { color: 0x6a5039, opacity: 0.92, rough: 1 },
};
const stainMats = new Map<string, THREE.Material>();
function stainMat(tipo: string) {
  let m = stainMats.get(tipo);
  if (!m) {
    const k = STAIN_LOOK[tipo] ?? STAIN_LOOK.aceite;
    m = new THREE.MeshStandardMaterial({ color: k.color, roughness: k.rough, metalness: tipo === 'gasoil' ? 0.3 : 0, transparent: true, opacity: k.opacity, depthWrite: false });
    stainMats.set(tipo, m);
  }
  return m;
}

/** Contorno irregular (charco) de radios rx, rz. */
function blobShape(rx: number, rz: number, seed: number, rough = 0.28) {
  const r = rng(seed);
  const sh = new THREE.Shape();
  const N = 28;
  const ph = [r() * 6, r() * 6, r() * 6];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    const k = 1 + rough * (0.5 * Math.sin(a * 2 + ph[0]) + 0.3 * Math.sin(a * 3 + ph[1]) + 0.2 * Math.sin(a * 5 + ph[2]));
    const x = Math.cos(a) * rx * k;
    const y = Math.sin(a) * rz * k;
    if (i === 0) sh.moveTo(x, y);
    else sh.lineTo(x, y);
  }
  return sh;
}

export function stain(P: Params, seed: number): THREE.Object3D {
  const g = new THREE.Group();
  const tipo = s(P.tipo, 'aceite');
  const L = n(P.largo, 2);
  const W = n(P.ancho, 1.2);
  const forma = s(P.forma, 'charco');
  const mat = stainMat(tipo);
  const add = (sh: THREE.Shape, x: number, z: number, y = 0.014) => {
    // forma en XY con +Y hacia delante (−Z del mundo tras girar)
    const m = new THREE.Mesh(new THREE.ShapeGeometry(sh).rotateX(-Math.PI / 2), mat);
    m.position.set(x, y, z);
    m.receiveShadow = true;
    m.renderOrder = 2;
    g.add(m);
  };
  if (forma === 'reguero') {
    // rastro alargado de gotas y manchas (pérdida en marcha)
    const r = rng(seed);
    const k = Math.max(3, Math.round(L / 0.5));
    for (let i = 0; i < k; i++) {
      const t = i / (k - 1);
      const rr = (W / 2) * (0.35 + 0.65 * (1 - t) * r());
      add(blobShape(rr, rr * (1 + r()), seed + i, 0.35), (r() - 0.5) * W * 0.3, L / 2 - t * L, 0.014 + i * 0.0004);
    }
  } else if (forma === 'salpicado') {
    const r = rng(seed);
    add(blobShape(W * 0.35, L * 0.35, seed), 0, 0);
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2;
      const d = 0.35 + r() * 0.2;
      const rr = Math.min(W, L) * (0.04 + r() * 0.08);
      add(blobShape(rr, rr, seed + 7 * i, 0.3), Math.cos(a) * W * d, Math.sin(a) * L * d, 0.0145);
    }
  } else add(blobShape(W / 2, L / 2, seed), 0, 0);
  return g;
}

export const DEBRIS: [string, string][] = [
  ['cristales', 'Cristales'],
  ['plasticos', 'Plásticos y embellecedores'],
  ['piezas', 'Piezas metálicas'],
  ['mezcla', 'Mezcla (cristal, plástico, piezas)'],
];

/** Restos sueltos repartidos en una zona (más densos en el centro). */
export function debrisField(P: Params, seed: number): THREE.Object3D {
  const g = new THREE.Group();
  const tipo = s(P.tipo, 'mezcla');
  const L = n(P.largo, 3);
  const W = n(P.ancho, 2);
  const count = Math.round(n(P.cantidad, 40));
  const r = rng(seed);
  const glass = colorMat(0xbcd7e0, 0.1, 0.1);
  const plastic = colorMat(s(P.color, '#222222'), 0.6);
  const metal = colorMat(0x8a8d90, 0.4, 0.7);
  // un único objeto por material con todas sus piezas (pocas llamadas de dibujo)
  const parts: Record<string, THREE.BufferGeometry[]> = { g: [], p: [], m: [] };
  for (let i = 0; i < count; i++) {
    const kind = tipo === 'cristales' ? 'g' : tipo === 'plasticos' ? 'p' : tipo === 'piezas' ? 'm' : (['g', 'g', 'p', 'm'] as const)[Math.floor(r() * 4)];
    const sz = kind === 'g' ? 0.02 + r() * 0.04 : kind === 'p' ? 0.04 + r() * 0.12 : 0.05 + r() * 0.15;
    const geo = kind === 'g' ? new THREE.TetrahedronGeometry(sz) : new THREE.BoxGeometry(sz, Math.max(0.006, sz * 0.15), sz * (0.4 + r()));
    geo.scale(1, kind === 'g' ? 0.15 : 1, 1);
    // gaussiana aproximada: más restos cerca del centro
    const gx = (r() + r() + r() - 1.5) / 1.5;
    const gz = (r() + r() + r() - 1.5) / 1.5;
    geo.rotateY(r() * Math.PI * 2);
    geo.translate((gx * W) / 2, sz * 0.1 + 0.01, (gz * L) / 2);
    parts[kind].push(geo);
  }
  const mats: Record<string, THREE.Material> = { g: glass, p: plastic, m: metal };
  for (const k of ['g', 'p', 'm']) {
    if (!parts[k].length) continue;
    const merged = mergeSimple(parts[k]);
    const m = new THREE.Mesh(merged, mats[k]);
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/** Une geometrías no indexadas o indexadas en una sola (posición y normal). */
function mergeSimple(list: THREE.BufferGeometry[]) {
  const pos: number[] = [];
  const nor: number[] = [];
  for (const g0 of list) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    g.computeVertexNormals();
    pos.push(...(g.getAttribute('position').array as Float32Array));
    nor.push(...(g.getAttribute('normal').array as Float32Array));
    g0.dispose();
    if (g !== g0) g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

export const PARTS: [string, string][] = [
  ['paragolpes', 'Paragolpes'],
  ['retrovisor', 'Retrovisor'],
  ['tapacubos', 'Tapacubos'],
  ['rueda', 'Rueda'],
  ['faro', 'Faro / piloto'],
  ['capo', 'Capó / chapa'],
  ['matricula', 'Matrícula'],
];

/** Una pieza suelta del vehículo, reconocible desde arriba. */
export function carPart(P: Params): THREE.Object3D {
  const g = new THREE.Group();
  const tipo = s(P.tipo, 'paragolpes');
  const col = s(P.color, '#c62828');
  const paint = colorMat(col, 0.35, 0.2);
  const black = colorMat(0x1c1c1c, 0.7);
  const m = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number) => {
    const x = new THREE.Mesh(geo, mat);
    x.position.y = y;
    x.castShadow = true;
    g.add(x);
    return x;
  };
  switch (tipo) {
    case 'retrovisor':
      m(new THREE.BoxGeometry(0.22, 0.12, 0.14), paint, 0.06);
      break;
    case 'tapacubos':
      m(new THREE.CylinderGeometry(0.19, 0.19, 0.03, 20), colorMat(0xb8bcc0, 0.35, 0.6), 0.015);
      break;
    case 'rueda': {
      const t = m(new THREE.TorusGeometry(0.26, 0.1, 10, 24).rotateX(Math.PI / 2), black, 0.1);
      t.scale.y = 1.8;
      m(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 18), colorMat(0x9a9ea2, 0.4, 0.6), 0.1);
      break;
    }
    case 'faro':
      m(new THREE.BoxGeometry(0.45, 0.12, 0.22), colorMat(0xdfe7ea, 0.1, 0.2), 0.06);
      break;
    case 'capo':
      m(new THREE.BoxGeometry(1.4, 0.04, 1.0), paint, 0.05).rotation.z = 0.06;
      break;
    case 'matricula':
      m(new THREE.BoxGeometry(0.52, 0.01, 0.11), colorMat(0xf4f4f4, 0.5), 0.01);
      break;
    default: {
      // paragolpes: pieza curvada y larga
      const sh = new THREE.Shape();
      sh.absarc(0, 0, 1.1, Math.PI * 0.62, Math.PI * 0.38, true);
      sh.absarc(0, 0, 0.92, Math.PI * 0.38, Math.PI * 0.62, false);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, 0, 1.0);
      m(geo, paint, 0);
    }
  }
  return g;
}

export const SHAPES: [string, string][] = [
  ['caja', 'Caja'],
  ['neumatico', 'Neumático'],
  ['saco', 'Saco / bolsa'],
  ['piedra', 'Piedra'],
  ['pale', 'Palé'],
  ['bidon', 'Bidón'],
  ['rama', 'Rama / tronco'],
  ['cilindro', 'Cilindro'],
  ['esfera', 'Esfera / balón'],
];

/** Objeto en la vía de forma, tamaño y color elegibles. */
export function roadObject(P: Params, seed: number): THREE.Object3D {
  const g = new THREE.Group();
  const forma = s(P.forma, 'caja');
  const L = n(P.largo, 0.6);
  const W = n(P.ancho, 0.4);
  const H = n(P.alto, 0.4);
  const mat = colorMat(s(P.color, '#a0703c'), 0.8);
  const add = (geo: THREE.BufferGeometry, mm: THREE.Material = mat) => {
    const x = new THREE.Mesh(geo, mm);
    x.castShadow = true;
    x.receiveShadow = true;
    g.add(x);
    return x;
  };
  switch (forma) {
    case 'neumatico': {
      const t = add(new THREE.TorusGeometry(Math.max(0.1, W / 2 - 0.1), 0.1, 10, 24).rotateX(Math.PI / 2), colorMat(0x1c1c1c, 0.8));
      t.position.y = 0.1;
      t.scale.y = Math.max(1, H / 0.2);
      break;
    }
    case 'saco': {
      const geo = new THREE.SphereGeometry(0.5, 14, 10);
      geo.scale(W, H, L);
      add(geo).position.y = H * 0.45;
      break;
    }
    case 'piedra': {
      const geo = new THREE.IcosahedronGeometry(0.5, 1);
      const p = geo.getAttribute('position') as THREE.BufferAttribute;
      const r = rng(seed);
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (0.85 + r() * 0.3), p.getY(i) * (0.85 + r() * 0.3), p.getZ(i) * (0.85 + r() * 0.3));
      geo.computeVertexNormals();
      geo.scale(W, H, L);
      add(geo, colorMat(s(P.color, '#8b867c'), 0.95, 0, 'flat')).position.y = H * 0.4;
      break;
    }
    case 'pale': {
      const wood = colorMat(s(P.color, '#b48a5a'), 0.9);
      for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(W, 0.022, L / 7).translate(0, H - 0.011, (i * L) / 5), wood);
      for (const x of [-1, 0, 1]) add(new THREE.BoxGeometry(0.1, H - 0.022, L).translate((x * (W - 0.1)) / 2, (H - 0.022) / 2, 0), wood);
      break;
    }
    case 'bidon':
      add(new THREE.CylinderGeometry(W / 2, W / 2, H, 18).translate(0, H / 2, 0), colorMat(s(P.color, '#1f5fa8'), 0.5, 0.3));
      break;
    case 'rama': {
      const t = add(new THREE.CylinderGeometry(W * 0.35, W / 2, L, 8).rotateX(Math.PI / 2), colorMat(s(P.color, '#5a4634'), 1));
      t.position.y = W / 2;
      break;
    }
    case 'cilindro':
      add(new THREE.CylinderGeometry(W / 2, W / 2, H, 18).translate(0, H / 2, 0));
      break;
    case 'esfera':
      add(new THREE.SphereGeometry(W / 2, 16, 12).translate(0, W / 2, 0));
      break;
    default:
      add(new THREE.BoxGeometry(W, H, L).translate(0, H / 2, 0));
  }
  return g;
}
