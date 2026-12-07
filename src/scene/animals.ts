import * as THREE from 'three';
import type { VehicleSpec } from '../model/types';
import { colorMat } from './materials';

/**
 * Animales a escala, construidos por código con pocas piezas (cuerpo, patas, cuello, cabeza,
 * orejas, cola y rasgos propios: cuernas del ciervo, colmillos del jabalí, orejas del conejo…).
 * Convención igual que los vehículos: la cabeza mira hacia −Z local y apoyan en y = 0.
 */
interface AnimalLook {
  color: number;
  /** Altura de las patas como fracción de la altura total. */
  leg: number;
  /** Radio del cuerpo como fracción de la altura. */
  body: number;
  /** Cuello: 0 = cabeza pegada, 1 = cuello largo y alto (caballo). */
  neck: number;
  head: number;
  ears: 'punta' | 'larga' | 'caida' | 'redonda' | 'ninguna';
  tail: 'fina' | 'peluda' | 'bola' | 'crin' | 'corta';
  antlers?: boolean;
  tusks?: boolean;
  belly?: number;
  /** Manchas (vaca). */
  spots?: number;
}

const LOOK: Record<string, AnimalLook> = {
  perro: { color: 0x8a5a2b, leg: 0.5, body: 0.22, neck: 0.4, head: 0.17, ears: 'caida', tail: 'fina', belly: 0xc9a27a },
  gato: { color: 0x7a7470, leg: 0.45, body: 0.22, neck: 0.25, head: 0.2, ears: 'punta', tail: 'fina' },
  conejo: { color: 0x9a8670, leg: 0.25, body: 0.34, neck: 0.1, head: 0.26, ears: 'larga', tail: 'bola', belly: 0xe8e0d4 },
  zorro: { color: 0xc0642a, leg: 0.48, body: 0.2, neck: 0.3, head: 0.18, ears: 'punta', tail: 'peluda', belly: 0xf1e6d8 },
  jabali: { color: 0x3b3028, leg: 0.36, body: 0.32, neck: 0.05, head: 0.24, ears: 'punta', tail: 'corta', tusks: true },
  ciervo: { color: 0x8b5e3c, leg: 0.55, body: 0.17, neck: 0.75, head: 0.11, ears: 'punta', tail: 'corta', antlers: true, belly: 0xd9c3a5 },
  caballo: { color: 0x5b3a22, leg: 0.52, body: 0.2, neck: 0.95, head: 0.12, ears: 'punta', tail: 'crin' },
  vaca: { color: 0xf2efe8, leg: 0.42, body: 0.27, neck: 0.35, head: 0.15, ears: 'redonda', tail: 'fina', spots: 0x2a2522 },
};

const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
  const x = new THREE.Mesh(g, m);
  x.castShadow = true;
  return x;
};
/** Cilindro entre dos puntos. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, m: THREE.Material) {
  const d = b.clone().sub(a);
  const L = d.length();
  const c = mesh(new THREE.CylinderGeometry(r1, r0, L, 7), m);
  c.position.copy(a).addScaledVector(d, 0.5);
  c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return c;
}

export function isAnimalType(t: string) {
  return t in LOOK;
}

export function buildAnimal(sp: VehicleSpec): THREE.Group {
  const k = LOOK[sp.tipo] ?? LOOK.perro;
  const g = new THREE.Group();
  const { L, W, H } = sp;
  const fur = colorMat(k.color, 0.95);
  const dark = colorMat(0x1b1714, 0.7);
  const legH = H * k.leg;
  const bodyR = Math.min(H * k.body, W * 0.55);
  // longitud del tronco: lo que queda tras la cabeza (la cola va aparte)
  const bodyL = Math.max(bodyR * 2.2, L * 0.62);
  const bodyY = legH + bodyR * 0.8;
  const zc = L * 0.04; // el tronco algo retrasado: la cabeza va delante
  const body = mesh(new THREE.CapsuleGeometry(bodyR, Math.max(0.01, bodyL - bodyR * 2), 6, 12).rotateX(Math.PI / 2), fur);
  body.position.set(0, bodyY, zc);
  body.scale.x = Math.min(1, (W * 0.5) / bodyR);
  g.add(body);
  if (k.belly) {
    const b = mesh(new THREE.CapsuleGeometry(bodyR * 0.8, Math.max(0.01, bodyL - bodyR * 2.4), 5, 10).rotateX(Math.PI / 2), colorMat(k.belly, 0.95));
    b.position.set(0, bodyY - bodyR * 0.3, zc);
    b.scale.x = body.scale.x * 0.95;
    g.add(b);
  }
  if (k.spots) {
    const sm = colorMat(k.spots, 0.9);
    for (const [sx, sz, sr] of [
      [1, -0.15, 0.5],
      [-1, 0.2, 0.45],
      [1, 0.28, 0.35],
    ]) {
      const s = mesh(new THREE.SphereGeometry(bodyR * sr, 10, 8), sm);
      s.position.set(sx * bodyR * body.scale.x * 0.62, bodyY + bodyR * 0.25, zc + sz * bodyL);
      s.scale.set(0.5, 1, 1.3);
      g.add(s);
    }
  }
  // patas
  const lr = Math.max(0.012, bodyR * (sp.tipo === 'conejo' ? 0.28 : 0.2));
  const zF = zc - bodyL / 2 + bodyR * 0.7;
  const zR = zc + bodyL / 2 - bodyR * 0.7;
  const xs = Math.min(W * 0.32, bodyR * body.scale.x * 0.6);
  for (const z of [zF, zR])
    for (const sx of [-1, 1]) {
      const top = new THREE.Vector3(sx * xs, bodyY - bodyR * 0.3, z);
      const foot = new THREE.Vector3(sx * xs, 0, z + (sp.tipo === 'conejo' && z === zR ? bodyR * 0.4 : 0));
      g.add(limb(top, foot, lr, lr * 0.7, fur));
      if (sp.tipo === 'caballo' || sp.tipo === 'ciervo' || sp.tipo === 'jabali' || sp.tipo === 'vaca') {
        const hoof = mesh(new THREE.CylinderGeometry(lr * 0.8, lr * 0.9, Math.max(0.02, legH * 0.08), 7), dark);
        hoof.position.set(foot.x, legH * 0.04, foot.z);
        g.add(hoof);
      }
    }
  // cuello y cabeza
  const headR = Math.max(0.03, H * k.head * 0.5);
  const neckBase = new THREE.Vector3(0, bodyY + bodyR * 0.3, zc - bodyL / 2 + bodyR * 0.4);
  const headPos = new THREE.Vector3(0, bodyY + bodyR * 0.3 + H * 0.42 * k.neck, -L / 2 + headR * 1.6);
  if (k.neck > 0.08) g.add(limb(neckBase, headPos, bodyR * 0.55, headR * 0.8, fur));
  const head = mesh(new THREE.SphereGeometry(headR, 12, 10), fur);
  head.position.copy(headPos);
  g.add(head);
  // hocico
  const snoutL = headR * (sp.tipo === 'caballo' || sp.tipo === 'vaca' ? 2.2 : sp.tipo === 'gato' || sp.tipo === 'conejo' ? 0.6 : 1.4);
  const snout = mesh(new THREE.CylinderGeometry(headR * 0.42, headR * 0.7, snoutL, 9).rotateX(-Math.PI / 2 - 0.25), fur);
  snout.position.set(0, headPos.y - headR * 0.25, headPos.z - headR * 0.6 - snoutL * 0.4);
  g.add(snout);
  const nose = mesh(new THREE.SphereGeometry(headR * 0.26, 8, 6), dark);
  nose.position.set(0, headPos.y - headR * 0.35 - snoutL * 0.1, headPos.z - headR * 0.6 - snoutL * 0.88);
  g.add(nose);
  for (const sx of [-1, 1]) {
    const eye = mesh(new THREE.SphereGeometry(headR * 0.13, 6, 5), dark);
    eye.position.set(sx * headR * 0.55, headPos.y + headR * 0.3, headPos.z - headR * 0.65);
    g.add(eye);
    if (k.ears !== 'ninguna') {
      const long = k.ears === 'larga';
      const eh = headR * (long ? 2.6 : k.ears === 'redonda' ? 0.7 : 1.0);
      const ear = mesh(
        k.ears === 'redonda' ? new THREE.SphereGeometry(headR * 0.4, 8, 6) : new THREE.ConeGeometry(headR * (long ? 0.28 : 0.34), eh, 6),
        k.ears === 'caida' ? colorMat(0x5e3b1b, 0.95) : fur,
      );
      if (k.ears === 'caida') {
        ear.position.set(sx * headR * 0.85, headPos.y - headR * 0.1, headPos.z + headR * 0.1);
        ear.rotation.z = sx * 2.7;
      } else if (k.ears === 'redonda') {
        ear.position.set(sx * headR * 1.2, headPos.y + headR * 0.2, headPos.z + headR * 0.2);
        ear.scale.set(1, 0.6, 0.4);
      } else {
        ear.position.set(sx * headR * 0.5, headPos.y + headR * 0.7 + eh * 0.45, headPos.z + headR * 0.2);
        ear.rotation.z = -sx * 0.18;
        ear.rotation.x = long ? 0.25 : 0;
      }
      g.add(ear);
    }
  }
  if (k.antlers) {
    const bone = colorMat(0xd8ccb0, 0.8);
    for (const sx of [-1, 1]) {
      const base = new THREE.Vector3(sx * headR * 0.45, headPos.y + headR * 0.8, headPos.z + headR * 0.1);
      const tip = base.clone().add(new THREE.Vector3(sx * headR * 2.2, headR * 4.5, headR * 1.2));
      g.add(limb(base, tip, headR * 0.12, headR * 0.06, bone));
      for (const f of [0.35, 0.65]) {
        const p = base.clone().lerp(tip, f);
        g.add(limb(p, p.clone().add(new THREE.Vector3(sx * headR * 0.4, headR * 1.4, -headR * 0.9)), headR * 0.08, headR * 0.04, bone));
      }
    }
  }
  if (k.tusks) {
    const ivory = colorMat(0xeee6d2, 0.5);
    for (const sx of [-1, 1]) {
      const t = mesh(new THREE.ConeGeometry(headR * 0.1, headR * 0.6, 5), ivory);
      t.position.set(sx * headR * 0.42, headPos.y - headR * 0.2, headPos.z - headR * 0.6 - snoutL * 0.7);
      t.rotation.z = -sx * 0.5;
      g.add(t);
    }
  }
  if (sp.tipo === 'caballo') {
    // crin sobre el cuello
    const mane = limb(neckBase.clone().add(new THREE.Vector3(0, bodyR * 0.5, 0)), headPos.clone().add(new THREE.Vector3(0, headR * 0.6, headR * 0.6)), bodyR * 0.18, headR * 0.3, dark);
    mane.scale.x = 0.4;
    g.add(mane);
  }
  // cola
  const tailBase = new THREE.Vector3(0, bodyY + bodyR * 0.3, zc + bodyL / 2 - bodyR * 0.1);
  switch (k.tail) {
    case 'bola': {
      const t = mesh(new THREE.SphereGeometry(bodyR * 0.3, 8, 6), colorMat(0xf2ede4, 0.95));
      t.position.copy(tailBase);
      g.add(t);
      break;
    }
    case 'peluda': {
      const t = limb(tailBase, tailBase.clone().add(new THREE.Vector3(0, -bodyR * 0.6, L * 0.32)), bodyR * 0.25, bodyR * 0.45, fur);
      g.add(t);
      const tip = mesh(new THREE.SphereGeometry(bodyR * 0.4, 8, 6), colorMat(0xf4efe6, 0.95));
      tip.position.copy(tailBase).add(new THREE.Vector3(0, -bodyR * 0.6, L * 0.34));
      g.add(tip);
      break;
    }
    case 'crin':
      g.add(limb(tailBase, tailBase.clone().add(new THREE.Vector3(0, -H * 0.4, bodyR * 0.7)), bodyR * 0.18, bodyR * 0.3, dark));
      break;
    case 'corta':
      g.add(limb(tailBase, tailBase.clone().add(new THREE.Vector3(0, -bodyR * 0.5, bodyR * 0.4)), bodyR * 0.08, bodyR * 0.05, fur));
      break;
    default:
      g.add(limb(tailBase, tailBase.clone().add(new THREE.Vector3(0, sp.tipo === 'gato' ? H * 0.35 : -H * 0.2, L * 0.22)), Math.max(0.01, bodyR * 0.12), Math.max(0.008, bodyR * 0.08), fur));
  }
  return g;
}
