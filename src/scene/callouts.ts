import * as THREE from 'three';
import type { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

/**
 * Etiquetas con línea de unión: «A1 · inicial», «A», «PC1»… se colocan separadas del objeto
 * (preferentemente encima o debajo), sin taparse entre sí ni tapar los vehículos, y una línea recta
 * las une con el objeto. Se recalcula en cada fotograma, después de que CSS2DRenderer haya
 * decidido qué etiquetas se ven.
 */

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const hit = (a: Rect, b: Rect, pad = 3) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
/** ¿Se cortan los segmentos p1-p2 y p3-p4? */
function cross(p: number[], q: number[]) {
  const [x1, y1, x2, y2] = p;
  const [x3, y3, x4, y4] = q;
  const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
  if (Math.abs(d) < 1e-9) return false;
  const u = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
  const v = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
  return u > 0.02 && u < 0.98 && v > 0.02 && v < 0.98;
}
const overlapArea = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

// direcciones candidatas (en orden de preferencia: encima, debajo, diagonales, lados)
const DIRS: [number, number][] = [
  [0, -1],
  [0, 1],
  [0.8, -0.8],
  [-0.8, -0.8],
  [0.8, 0.8],
  [-0.8, 0.8],
  [1, 0],
  [-1, 0],
];

export class Callouts {
  private items = new Set<CSS2DObject>();
  private svg: SVGSVGElement;
  private prev = new Map<HTMLElement, number>();
  private v = new THREE.Vector3();

  constructor(
    private camera: THREE.Camera,
    private layer: HTMLElement,
  ) {
    this.svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svg.setAttribute('class', 'callout-lines');
    layer.prepend(this.svg);
  }

  add(o: CSS2DObject) {
    o.element.classList.add('callout');
    this.items.add(o);
  }

  /** Punto de la pantalla (px) de una posición del mundo, o null si queda detrás de la cámara. */
  private screen(p: THREE.Vector3, w: number, h: number): [number, number] | null {
    this.v.copy(p).project(this.camera);
    if (this.v.z > 1) return null;
    return [((this.v.x + 1) / 2) * w, ((1 - this.v.y) / 2) * h];
  }

  /** Rectángulo en pantalla de la huella de un vehículo (o de la caja de su objeto). */
  private footprintRect(obj: THREE.Object3D, w: number, h: number): Rect | null {
    const fp = obj.userData.footprint as { L: number; W: number; H: number } | undefined;
    if (!fp) return null;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        for (const y of [0, fp.H]) {
          const p = new THREE.Vector3((sx * fp.W) / 2, y, (sz * fp.L) / 2).applyMatrix4(obj.matrixWorld);
          const s = this.screen(p, w, h);
          if (!s) return null;
          x0 = Math.min(x0, s[0]);
          y0 = Math.min(y0, s[1]);
          x1 = Math.max(x1, s[0]);
          y1 = Math.max(y1, s[1]);
        }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  update() {
    const w = this.layer.clientWidth;
    const h = this.layer.clientHeight;
    this.svg.setAttribute('width', String(w));
    this.svg.setAttribute('height', String(h));
    while (this.svg.firstChild) this.svg.firstChild.remove();
    const shown: { o: CSS2DObject; el: HTMLElement; anchor: [number, number]; fp: Rect | null; ew: number; eh: number }[] = [];
    for (const o of this.items) {
      const el = o.element;
      if (!el.isConnected) {
        this.items.delete(o);
        this.prev.delete(el);
        continue;
      }
      if (el.style.display === 'none' || !o.parent) continue;
      const host = o.parent;
      host.updateWorldMatrix(true, false);
      const a = this.screen(new THREE.Vector3().setFromMatrixPosition(host.matrixWorld), w, h);
      if (!a) continue;
      shown.push({ o, el, anchor: a, fp: this.footprintRect(host, w, h), ew: el.offsetWidth, eh: el.offsetHeight });
    }
    // obstáculos: los propios vehículos y posiciones (para no taparlos)
    const obstacles: Rect[] = shown.map((s) => s.fp).filter((r): r is Rect => !!r);
    const placed: Rect[] = [];
    const leaders: number[][] = [];
    // primero las etiquetas de objetos más arriba en pantalla (orden estable)
    shown.sort((a, b) => a.anchor[1] - b.anchor[1] || a.anchor[0] - b.anchor[0]);
    for (const s of shown) {
      const [ax, ay] = s.anchor;
      const base = s.fp ? Math.max(s.fp.w, s.fp.h) / 2 : 10;
      const candidates: Rect[] = [];
      for (const ring of [0, 1, 2, 3])
        for (const [dx, dy] of DIRS) {
          const d = base + 22 + ring * 30;
          const cx = ax + dx * (d + s.ew / 2);
          const cy = ay + dy * (d + s.eh / 2);
          candidates.push({ x: cx - s.ew / 2, y: cy - s.eh / 2, w: s.ew, h: s.eh });
        }
      const inView = (r: Rect) => r.x >= 2 && r.y >= 2 && r.x + r.w <= w - 2 && r.y + r.h <= h - 2;
      const leaderOf = (r: Rect) => [ax, ay, Math.max(r.x, Math.min(ax, r.x + r.w)), Math.max(r.y, Math.min(ay, r.y + r.h))];
      const cost = (r: Rect) => {
        let c = 0;
        const ld = leaderOf(r);
        for (const o of leaders) if (cross(ld, o)) c += 40;
        // la línea tampoco debe atravesar otras etiquetas
        for (const p of placed) if (segRect(ld, p)) c += 25;
        for (const p of placed) c += overlapArea(r, p) * 4 + (hit(r, p) ? 50 : 0);
        for (const ob of obstacles) c += overlapArea(r, ob) + (hit(r, ob, 0) ? 20 : 0);
        if (!inView(r)) c += 5000;
        return c;
      };
      // la posición anterior, si sigue libre (evita que las etiquetas salten)
      const pi = this.prev.get(s.el);
      let best = pi !== undefined && pi < candidates.length && cost(candidates[pi]) === 0 ? pi : -1;
      // si no, la primera libre en orden de preferencia; y si ninguna lo está, la que menos tape
      if (best < 0) best = candidates.findIndex((r) => cost(r) === 0);
      if (best < 0) {
        let bc = Infinity;
        candidates.forEach((r, i) => {
          const c = cost(r) + i * 0.01;
          if (c < bc) {
            bc = c;
            best = i;
          }
        });
      }
      this.prev.set(s.el, best);
      const r = candidates[best];
      placed.push(r);
      leaders.push(leaderOf(r));
      s.el.style.transform = `translate(${Math.round(r.x)}px, ${Math.round(r.y)}px)`;
      // línea: del objeto al borde más cercano de la etiqueta
      const ex = Math.max(r.x, Math.min(ax, r.x + r.w));
      const ey = Math.max(r.y, Math.min(ay, r.y + r.h));
      const color = getComputedStyle(s.el).borderTopColor || '#fff';
      const ns = 'http://www.w3.org/2000/svg';
      const halo = document.createElementNS(ns, 'line');
      for (const [k, val] of Object.entries({ x1: ax, y1: ay, x2: ex, y2: ey })) halo.setAttribute(k, String(val));
      halo.setAttribute('class', 'cl-halo');
      const line = document.createElementNS(ns, 'line');
      for (const [k, val] of Object.entries({ x1: ax, y1: ay, x2: ex, y2: ey })) line.setAttribute(k, String(val));
      line.setAttribute('stroke', color);
      line.setAttribute('class', 'cl-line');
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', String(ax));
      dot.setAttribute('cy', String(ay));
      dot.setAttribute('r', '3.2');
      dot.setAttribute('fill', color);
      dot.setAttribute('class', 'cl-dot');
      this.svg.append(halo, line, dot);
    }
  }
}

/** ¿Atraviesa el segmento el rectángulo? */
function segRect(sg: number[], r: Rect) {
  const [x1, y1, x2, y2] = sg;
  const c = [
    [r.x, r.y, r.x + r.w, r.y],
    [r.x + r.w, r.y, r.x + r.w, r.y + r.h],
    [r.x + r.w, r.y + r.h, r.x, r.y + r.h],
    [r.x, r.y + r.h, r.x, r.y],
  ];
  return c.some((e) => cross([x1, y1, x2, y2], e));
}
