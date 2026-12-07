import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { newId, type Store } from './model/store';
import type { Entity, LinearType, MarkRole, OverlayEntity, PropEntity, VehicleEntity, VehicleSpec } from './model/types';
import type { Viewport } from './scene/viewport';
import type { World } from './scene/world';
import { Handles, type HandleKind } from './tools/handles';
import { DEG } from './scene/utils';
import type { Player } from './anim/player';
import { repositionVehicle, type Pose, type RepositionResult } from './physics/reposition';
import { Dial, headingText, roadHeadings } from './tools/dial';
import { applyAllMarks, getMark, setMark } from './physics/marks';
import { pickEntity } from './tools/basic';
import { kitMembers, moveKit } from './model/roadKits';
import { toast } from './ui/dom';

export interface ToolEvent {
  e: PointerEvent | MouseEvent;
  ground: THREE.Vector3 | null;
  ray: THREE.Raycaster;
}

export interface Tool {
  id: string;
  label: string;
  icon: string;
  key: string;
  hint: string;
  /** Permite arrastrar tiradores de la selección mientras está activa. */
  handles?: boolean;
  activate?(): void;
  deactivate?(): void;
  /** Devuelve true si captura el arrastre (desactiva la cámara). */
  down?(ev: ToolEvent): boolean;
  move?(ev: ToolEvent): void;
  up?(ev: ToolEvent): void;
  click?(ev: ToolEvent): void;
  dblclick?(ev: ToolEvent): void;
  rightClick?(ev: ToolEvent): void;
  onKey?(e: KeyboardEvent): boolean;
  options?(el: HTMLElement): void;
  /** La herramienta está a mitad de una acción propia (p. ej. colocando un vehículo nuevo). */
  busy?(): boolean;
}

interface HandleDrag {
  kind: HandleKind;
  index: number;
  id: string;
  grab?: THREE.Vector2;
}

export class Editor {
  tools = new Map<string, Tool>();
  tool!: Tool;
  handles: Handles;
  gizmo: TransformControls;
  private selBox: THREE.BoxHelper | null = null;
  cursor: THREE.Vector3 | null = null;
  private downAt: { x: number; y: number; button: number } | null = null;
  private captured = false;
  private handleDrag: HandleDrag | null = null;
  private toolListeners: ((t: Tool) => void)[] = [];
  private cursorListeners: ((p: THREE.Vector3 | null) => void)[] = [];

  constructor(
    public store: Store,
    public vp: Viewport,
    public world: World,
  ) {
    this.handles = new Handles(vp.scene, world);
    this.gizmo = new TransformControls(vp.camera, vp.renderer.domElement);
    this.gizmo.setSize(0.9);
    this.gizmo.showY = false;
    vp.scene.add(this.gizmo.getHelper());
    this.gizmo.addEventListener('dragging-changed', (ev) => {
      vp.controls.enabled = !ev.value;
      if (ev.value) {
        this.player?.pause();
        this.vehicleMoved = false;
        store.begin();
      } else {
        // un vehículo recolocado en el instante actual: adaptar la reconstrucción
        const sel = store.selection && store.get(store.selection.id);
        if (this.vehicleMoved && sel && sel.kind === 'vehicle' && this.gizmo.object) {
          const obj = this.gizmo.object;
          const eu = new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ');
          this.vehicleMoved = false;
          this.commitVehicle(sel, { x: obj.position.x, z: obj.position.z, h: ((-eu.y / DEG) % 360 + 360) % 360 });
          return;
        }
        this.vehicleMoved = false;
        store.end();
        const id = store.selection?.id;
        if (id) store.notify({ type: 'entity', id });
      }
    });
    this.gizmo.addEventListener('objectChange', () => this.onGizmoChange());

    const dom = vp.dom;
    dom.addEventListener('pointerdown', (e) => this.onDown(e), { capture: true });
    dom.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('pointercancel', (e) => {
      this.pointers.delete(e.pointerId);
      this.cancelHold();
    });
    dom.addEventListener('dblclick', (e) => {
      const tgt = e.target as HTMLElement;
      if (tgt !== this.vp.renderer.domElement) return;
      const ev = this.event(e);
      if (this.tool.dblclick) return void this.tool.dblclick(ev);
      // doble clic en el suelo: acercarse a ese punto
      if (ev.ground) this.vp.focus(ev.ground, Math.max(12, Math.min(60, this.vp.camera.position.distanceTo(this.vp.controls.target) * 0.6)));
    });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => this.onKey(e));

    this.dial = new Dial(vp.scene, world);
    this.tipEl = document.createElement('div');
    this.tipEl.className = 'dial-tip';
    vp.dom.append(this.tipEl);
    vp.onFrame(() => this.dial.update(vp.camera));
    store.onSelect(() => this.refreshSelection());
    world.onRebuilt = () => this.refreshSelection();
    vp.onFrame(() => {
      this.handles.update(vp.camera, vp.renderer.domElement.clientHeight);
      this.selBox?.update();
    });
  }

  // ---------- herramientas ----------
  register(t: Tool) {
    this.tools.set(t.id, t);
    if (!this.tool) this.tool = t;
  }
  setTool(id: string) {
    const t = this.tools.get(id);
    if (!t || t === this.tool) return;
    this.tool.deactivate?.();
    this.tool = t;
    t.activate?.();
    this.refreshSelection();
    for (const l of this.toolListeners) l(t);
  }
  onToolChange(fn: (t: Tool) => void) {
    this.toolListeners.push(fn);
  }
  onCursor(fn: (p: THREE.Vector3 | null) => void) {
    this.cursorListeners.push(fn);
  }

  // ---------- consulta del suelo ----------
  /** Punto del suelo bajo el puntero: calzadas y agua tienen prioridad sobre el terreno. */
  groundPick(rc: THREE.Raycaster): THREE.Vector3 | null {
    const t = this.world.terrain.raycast(rc.ray);
    const surf = this.store.project.entities
      .filter((e) => (e.kind === 'road' || e.kind === 'river' || e.kind === 'roundabout' || e.kind === 'area') && !e.hidden)
      .map((e) => this.world.objects.get(e.id))
      .filter((o): o is THREE.Object3D => !!o);
    const hit = rc.intersectObjects(surf, true)[0];
    if (hit && (!t || hit.distance <= t.distanceTo(rc.ray.origin) + 0.5)) return hit.point.clone();
    return t;
  }

  event(e: PointerEvent | MouseEvent): ToolEvent {
    const ray = this.vp.raycaster(e);
    return { e, ray, ground: this.groundPick(ray) };
  }

  // ---------- puntero ----------
  private onDown(e: PointerEvent) {
    const tgt = e.target as HTMLElement;
    if (tgt.closest('.labels-layer .label button')) return;
    // la barra de tiempo, la brújula y demás controles superpuestos no son clics en la escena
    if (tgt !== this.vp.renderer.domElement && !tgt.closest('.labels-layer')) return;
    this.downAt = { x: e.clientX, y: e.clientY, button: e.button };
    this.pressConsumed = false;
    this.pointers.add(e.pointerId);
    this.cancelHold();
    if (e.button !== 0) return;
    // colocando algo con un clic (paleta del plano): el clic es para eso, aunque caiga sobre otro elemento
    if (this.pickOnce) return;
    // etiquetas y símbolos de la escena (A, A1, PC, señal…): pulsar y arrastrar mueve su elemento
    const tag = tgt.closest('[data-entity],[data-pc]') as HTMLElement | null;
    // (si se está colocando algo con un clic, la etiqueta no se queda el clic)
    if (tag && !this.pickOnce && (this.tool.id === 'select' || this.touchMode) && this.pointers.size === 1) {
      e.preventDefault();
      if (this.grabTag(tag, e)) return;
    }
    // móvil: solo la pulsación larga mueve elementos (con dos dedos, nunca)
    if (this.touchMode) {
      if (this.pointers.size === 1) this.startHold(e, 450);
      return;
    }
    if (this.gizmo.object && this.gizmo.axis) return; // lo gestiona el gizmo
    const ev = this.event(e);
    const sel = this.store.selection;
    if (this.tool.handles && sel) {
      const h = this.handles.pick(ev.ray);
      if (h) {
        this.startHandleDrag(sel.id, h.kind, h.index, ev);
        this.capture();
        return;
      }
    }
    // puntos de colisión (PC): se arrastran
    if (this.tool.id === 'select' && this.startPcDrag(ev)) return;
    // dial: flecha de giro del objeto seleccionado
    if (this.tool.id === 'select' || this.tool.id === 'vehicle') {
      if (this.dial.target && this.dial.pick(ev.ray)) {
        this.startDial(this.dial.target, 'rot', ev, e, this.store.selection?.mark);
        return;
      }
    }
    // posiciones del croquis (A1, A2, A3…): pulsar las selecciona y arrastrar las mueve
    if (this.tool.id === 'select' || (this.tool.id === 'vehicle' && !this.tool.busy?.())) {
      const hit = ev.ray.intersectObjects(this.world.markObjects(), true).find((h) => (h.object as THREE.Mesh).isMesh);
      if (hit) {
        let o: THREE.Object3D | null = hit.object;
        while (o && !o.userData.mark) o = o.parent;
        const id = o?.userData.entityId as string | undefined;
        const key = o?.userData.mark as string | undefined;
        if (id && key) {
          const cur = this.store.selection;
          if (cur?.id !== id || cur.mark !== key) this.selectMark(id, key);
          this.startDial(id, 'move', ev, e, key);
          return;
        }
      }
    }
    // mantener pulsado sobre un vehículo u objeto y arrastrar lo mueve (y lo selecciona si no lo estaba)
    if (this.tool.id === 'select' || (this.tool.id === 'vehicle' && !this.tool.busy?.())) {
      const id = pickEntity(this, ev);
      const ent = id ? this.store.get(id) : null;
      if (ent && (ent.kind === 'vehicle' || ent.kind === 'prop') && !this.gizmoOn) {
        if (this.store.selection?.id !== id) this.select(id);
        this.startDial(id!, 'move', ev, e);
        return;
      }
      // huellas, muros, vallas, guardarraíles…: estrechos, se arrastran directamente
      if (ent && ent.kind === 'linear' && this.tool.id === 'select' && this.startEntityMove(id!, ev)) return;
    }
    if (this.tool.down?.(ev)) this.capture();
    // carreteras, áreas, vallas, glorietas, fotos…: mantener pulsado sin mover y arrastrar
    else if (this.tool.id === 'select') this.startHold(e, 400);
  }

  /** Empieza a mover el elemento de una etiqueta o símbolo (vehículo, posición, señal, PC…). */
  private grabTag(tag: HTMLElement, pe: PointerEvent): boolean {
    const ev = this.event(pe);
    const pc = tag.dataset.pc;
    if (pc) {
      const obj = this.world.collisionObjects().find((o) => o.userData.collision === pc);
      if (!obj) return false;
      this.pcDrag = { id: pc, obj, moved: false };
      this.pressConsumed = true;
      this.capture();
      return true;
    }
    const id = tag.dataset.entity!;
    const ent = this.store.get(id);
    if (!ent) return false;
    const mark = tag.dataset.mark;
    if (mark && ent.kind === 'vehicle') {
      this.startDial(id, 'move', ev, pe, mark);
      this.selectMark(id, mark);
      return true;
    }
    if (ent.kind === 'vehicle' || ent.kind === 'prop') {
      this.startDial(id, 'move', ev, pe);
      if (this.store.selection?.id !== id) this.select(id);
      return true;
    }
    return this.startEntityMove(id, ev);
  }

  /** Mover un elemento entero (carretera, huella, muro, glorieta, foto…) con el puntero. */
  private startEntityMove(id: string, ev: ToolEvent): boolean {
    const ent = this.store.get(id);
    const obj = this.world.objects.get(id);
    if (!ent || !obj || !ev.ground || ent.kind === 'overlay') return false;
    this.select(id);
    // las piezas de una vía tipo (cruce, glorieta…) se mueven juntas
    const ids = (ent.kind === 'road' || ent.kind === 'roundabout') && ent.kit ? kitMembers(this.store.project, ent.kit.group).map((m) => m.id) : [id];
    const objs = ids.map((i) => this.world.objects.get(i)).filter((o): o is THREE.Object3D => !!o).map((o) => ({ obj: o, base: o.position.clone() }));
    this.entMove = { id, objs, start: ev.ground.clone(), base: obj.position.clone(), dx: 0, dz: 0 };
    this.pressConsumed = true;
    this.capture();
    this.vp.renderer.domElement.style.cursor = 'grabbing';
    return true;
  }

  // ---------- mantener pulsado para mover ----------
  /** Se está moviendo algo con el puntero (para no abrir fichas a mitad del gesto). */
  get dragging() {
    return !!(this.dialDrag || this.entMove || this.handleDrag || this.pcDrag);
  }
  private pointers = new Set<number>();
  private hold: { timer: number; x: number; y: number } | null = null;
  private entMove: { id: string; objs: { obj: THREE.Object3D; base: THREE.Vector3 }[]; start: THREE.Vector3; base: THREE.Vector3; dx: number; dz: number } | null = null;

  private startHold(e: PointerEvent, ms: number) {
    const { clientX: x, clientY: y } = e;
    const pe = e;
    this.hold = {
      x,
      y,
      timer: window.setTimeout(() => {
        this.hold = null;
        this.beginHoldMove(pe);
      }, ms),
    };
  }
  private cancelHold() {
    if (this.hold) clearTimeout(this.hold.timer);
    this.hold = null;
  }

  /** Pasado el tiempo de pulsación: lo que haya bajo el puntero pasa a moverse con él. */
  private beginHoldMove(pe: PointerEvent) {
    if (this.dialDrag || this.handleDrag || this.entMove || this.pcDrag) return;
    const ev = this.event(pe);
    let label = '';
    if (this.startPcDrag(ev)) {
      navigator.vibrate?.(25);
      this.showTip('Moviendo el punto de colisión: arrastra y suelta');
      return;
    }
    const hit = ev.ray.intersectObjects(this.world.markObjects(), true).find((h) => (h.object as THREE.Mesh).isMesh);
    if (hit) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.mark) o = o.parent;
      const id = o?.userData.entityId as string | undefined;
      const key = o?.userData.mark as string | undefined;
      if (id && key) {
        this.startDial(id, 'move', ev, pe, key);
        this.selectMark(id, key);
        label = 'esta posición';
      }
    }
    if (!label) {
      const id = pickEntity(this, ev);
      const ent = id ? this.store.get(id) : null;
      if (!ent || !id) return;
      if (ent.kind === 'vehicle' || ent.kind === 'prop') {
        this.startDial(id, 'move', ev, pe);
        if (this.store.selection?.id !== id) this.select(id);
      } else if (!this.startEntityMove(id, ev)) return;
      label = ent.name || 'el elemento';
    }
    navigator.vibrate?.(25);
    this.showTip(`Moviendo ${label}: arrastra y suelta`);
  }

  // ---------- puntos de colisión ----------
  private pcDrag: { id: string; obj: THREE.Object3D; moved: boolean } | null = null;
  private startPcDrag(ev: ToolEvent): boolean {
    const g = ev.ground;
    if (!g) return false;
    const hit = this.world.collisionObjects().find((o) => Math.hypot(o.position.x - g.x, o.position.z - g.z) < 1.1);
    if (!hit) return false;
    this.pcDrag = { id: hit.userData.collision as string, obj: hit, moved: false };
    this.pressConsumed = true;
    this.capture();
    this.vp.renderer.domElement.style.cursor = 'grabbing';
    return true;
  }
  private endPcDrag() {
    const d = this.pcDrag!;
    this.pcDrag = null;
    this.showTip(null);
    this.vp.renderer.domElement.style.cursor = '';
    if (!d.moved) return;
    const { x, z } = d.obj.position;
    this.store.edit(() => {
      const p = this.store.project;
      if (d.id === 'main') {
        p.impact = { x, z };
        p.impactLocked = true;
      } else {
        const c = p.collisions?.find((q) => q.id === d.id);
        if (c) Object.assign(c, { x, z });
      }
    }, { type: 'env' });
    toast('Punto de colisión movido.', 'info', 2000);
  }

  private dragEntity(ev: ToolEvent) {
    const m = this.entMove!;
    const g = ev.ground ?? this.planeHit(ev.ray, m.base.y);
    if (!g) return;
    m.dx = g.x - m.start.x;
    m.dz = g.z - m.start.z;
    for (const o of m.objs) o.obj.position.set(o.base.x + m.dx, o.base.y, o.base.z + m.dz);
    this.vp.invalidate();
  }

  private endEntityMove() {
    const m = this.entMove!;
    this.entMove = null;
    this.showTip(null);
    this.vp.renderer.domElement.style.cursor = '';
    const e = this.store.get(m.id);
    if (!e || Math.hypot(m.dx, m.dz) < 0.05) {
      for (const o of m.objs) o.obj.position.copy(o.base);
      return;
    }
    const { dx, dz } = m;
    this.store.edit(() => {
      if (e.kind === 'road' || e.kind === 'roundabout' || 'points' in e) moveKit(this.store.project, e, dx, dz);
      else if (e.kind === 'photo') (e.x += dx), (e.z += dz);
    }, m.objs.length > 1 ? { type: 'entities' } : { type: 'entity', id: m.id });
    toast(`Movido ${(Math.round(Math.hypot(dx, dz) * 10) / 10).toString().replace('.', ',')} m: ${e.name || 'elemento'}. Ctrl+Z para deshacer.`);
  }

  /** La pulsación actual empezó un arrastre (al soltar no es un clic sobre lo que haya debajo). */
  private pressConsumed = false;

  private startDial(id: string, mode: 'rot' | 'move', ev: ToolEvent, pe: PointerEvent, mark?: string) {
    this.pressConsumed = true;
    const obj = mark ? this.world.markObject(id, mark) : this.world.objects.get(id);
    const ent = this.store.get(id);
    const pose = mark && ent?.kind === 'vehicle' ? getMark(ent, mark) : this.currentPose(id);
    if (!obj || !pose) return;
    const g = ev.ground ?? this.planeHit(ev.ray, obj.position.y);
    this.player?.pause();
    this.store.begin();
    this.dialDrag = { id, mode, grab: new THREE.Vector2(g ? obj.position.x - g.x : 0, g ? obj.position.z - g.z : 0), x: pe.clientX, y: pe.clientY, moved: false, h: pose.h, mark };
    this.vp.renderer.domElement.style.cursor = mode === 'move' ? 'grabbing' : 'alias';
    this.capture();
  }

  private dragDial(ev: ToolEvent) {
    const d = this.dialDrag!;
    const obj = d.mark ? this.world.markObject(d.id, d.mark) : this.world.objects.get(d.id);
    const e = this.store.get(d.id);
    if (!obj || !e) return;
    const pe = ev.e as PointerEvent;
    if (!d.moved && Math.hypot(pe.clientX - d.x, pe.clientY - d.y) < 4) return;
    d.moved = true;
    const g = ev.ground ?? this.planeHit(ev.ray, obj.position.y);
    if (!g) return;
    if (d.mode === 'rot') {
      let h = ((Math.atan2(g.x - obj.position.x, -(g.z - obj.position.z)) / DEG) % 360 + 360) % 360;
      let note = '';
      if (pe.shiftKey) {
        h = Math.round(h / 15) * 15;
        note = ' · pasos de 15°';
      } else {
        for (const rh of roadHeadings(this.world, obj.position.x, obj.position.z)) {
          const dd = Math.abs(((h - rh + 540) % 360) - 180);
          if (dd < 7) {
            h = rh;
            note = ' · alineado con la vía';
          }
        }
      }
      d.h = h;
      const eu = new THREE.Euler().setFromQuaternion(obj.quaternion, 'YXZ');
      obj.rotation.set(eu.x, -h * DEG, eu.z, 'YXZ');
      if (e.kind === 'prop' && !d.mark) {
        e.rot = h;
        this.world.placeProp(obj, e);
      }
      this.showTip(`Rumbo ${headingText(h)}${note}  (Mayús: pasos de 15°)`, pe.clientX, pe.clientY);
    } else {
      const x = g.x + d.grab.x;
      const z = g.z + d.grab.y;
      obj.position.set(x, this.world.surfaceHeight(x, z), z);
      if (e.kind === 'prop' && !d.mark) {
        e.x = x;
        e.z = z;
        this.world.placeProp(obj, e);
      }
      this.showTip(d.mark ? 'Suelta para fijar esta posición' : e.kind === 'vehicle' ? 'Suelta para recolocarlo en este instante' : 'Moviendo', pe.clientX, pe.clientY);
    }
  }

  private lastHover = 0;
  /** Cursor de «agarrar» sobre vehículos y objetos, y de giro sobre la flecha del dial. */
  private hoverCursor(ev: ToolEvent, e: PointerEvent) {
    const cv = this.vp.renderer.domElement;
    if (e.buttons) return;
    const now = performance.now();
    if (now - this.lastHover < 70) return;
    this.lastHover = now;
    const canMove = this.tool.id === 'select' || (this.tool.id === 'vehicle' && !this.tool.busy?.());
    if (!canMove || this.gizmoOn) {
      cv.style.cursor = '';
      return;
    }
    if (this.dial.target && this.dial.pick(ev.ray)) {
      cv.style.cursor = 'alias';
      return;
    }
    const id = pickEntity(this, ev);
    const ent = id ? this.store.get(id) : null;
    cv.style.cursor = ent && (ent.kind === 'vehicle' || ent.kind === 'prop') ? 'grab' : '';
  }

  /** Empieza a girar el objeto seleccionado desde un control externo (icono de rotación). */
  beginRotate(pe: PointerEvent) {
    const id = this.store.selection?.id;
    if (!id) return;
    this.startDial(id, 'rot', this.event(pe), pe, this.store.selection?.mark);
    if (this.dialDrag) this.dialDrag.moved = true;
  }

  private endDial() {
    const d = this.dialDrag!;
    this.dialDrag = null;
    this.showTip(null);
    this.vp.renderer.domElement.style.cursor = '';
    const e = this.store.get(d.id);
    const obj = d.mark ? this.world.markObject(d.id, d.mark) : this.world.objects.get(d.id);
    if (!d.moved || !e || !obj) {
      this.store.end();
      return;
    }
    if (e.kind === 'vehicle' && d.mark) {
      const pose = { x: obj.position.x, z: obj.position.z, h: d.h };
      if (this.onMarkDrop) return this.onMarkDrop(e, d.mark, pose);
      return this.commitMark(e, d.mark, pose);
    }
    if (e.kind === 'vehicle') return this.commitVehicle(e, { x: obj.position.x, z: obj.position.z, h: d.h });
    this.store.end();
    this.store.notify({ type: 'entity', id: d.id });
  }

  private capture() {
    this.captured = true;
    this.vp.controls.enabled = false;
  }

  private onMove(e: PointerEvent) {
    const ev = this.event(e);
    this.cursor = ev.ground;
    for (const l of this.cursorListeners) l(ev.ground);
    if (this.hold && Math.hypot(e.clientX - this.hold.x, e.clientY - this.hold.y) > 8) this.cancelHold();
    if (this.pcDrag) {
      const g = ev.ground;
      if (g) {
        this.pcDrag.obj.position.x = g.x;
        this.pcDrag.obj.position.z = g.z;
        this.pcDrag.moved = true;
      }
    } else if (this.entMove) this.dragEntity(ev);
    else if (this.dialDrag) this.dragDial(ev);
    else if (this.handleDrag) this.dragHandle(ev);
    else {
      this.tool.move?.(ev);
      this.hoverCursor(ev, e);
    }
  }

  private onUp(e: PointerEvent) {
    const d = this.downAt;
    this.downAt = null;
    this.pointers.delete(e.pointerId);
    this.cancelHold();
    const ev = this.event(e);
    if (this.pcDrag) {
      const moved = this.pcDrag.moved;
      this.endPcDrag();
      if (this.captured) {
        this.captured = false;
        this.vp.controls.enabled = true;
      }
      if (moved) return;
    }
    if (this.entMove) {
      this.endEntityMove();
      if (this.captured) {
        this.captured = false;
        this.vp.controls.enabled = true;
      }
      return;
    }
    const wasDrag = !!this.dialDrag?.moved;
    if (this.dialDrag) this.endDial();
    else if (this.handleDrag) {
      this.handleDrag = null;
      this.store.end();
    } else if (this.captured) this.tool.up?.(ev);
    if (this.captured) {
      this.captured = false;
      this.vp.controls.enabled = true;
    }
    if (!d || wasDrag || this.pressConsumed) return;
    const moved = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    if (moved < 5 && !this.gizmo.dragging) {
      if (d.button === 0 && this.pickOnce && ev.ground) {
        const f = this.pickOnce;
        this.pickOnce = null;
        f(ev.ground);
        return;
      }
      if (d.button === 0) this.tool.click?.(ev);
      else if (d.button === 2) {
        // clic derecho sobre una vía: abrir su editor (carriles, arcén, tipo…)
        if (this.editRoad && (this.tool.id === 'select' || !this.tool.rightClick)) {
          const id = pickEntity(this, ev);
          const ent = id ? this.store.get(id) : null;
          if (ent && (ent.kind === 'road' || ent.kind === 'roundabout')) {
            this.select(id);
            this.editRoad(id!);
            return;
          }
        }
        this.tool.rightClick?.(ev);
      }
    }
  }

  // ---------- tiradores ----------
  private startHandleDrag(id: string, kind: HandleKind, index: number, ev: ToolEvent) {
    const e = this.store.get(id);
    if (!e) return;
    this.store.begin();
    if (kind === 'routeMid' && e.kind === 'vehicle' && e.drive) {
      const P = e.drive.path;
      const a = P[index];
      const b = P[index + 1];
      P.splice(index + 1, 0, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, h: null });
      kind = 'route';
      index = index + 1;
      this.store.notify({ type: 'entity', id });
    }
    if (kind === 'mid' && 'points' in e) {
      const a = e.points[index];
      const b = e.points[(index + 1) % e.points.length];
      e.points.splice(index + 1, 0, { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, h: a.h !== null && b.h !== null ? (a.h + b.h) / 2 : null });
      kind = 'point';
      index = index + 1;
      this.store.select({ id, point: index });
      this.store.notify({ type: 'entity', id });
    } else if (kind === 'point' || kind === 'route') {
      this.store.select({ id, point: index });
    }
    const drag: HandleDrag = { kind, index, id };
    if (kind === 'ovCenter' && e.kind === 'overlay' && ev.ground) drag.grab = new THREE.Vector2(e.cx - ev.ground.x, e.cz - ev.ground.z);
    if (kind === 'center' && ev.ground) {
      if (e.kind === 'roundabout') drag.grab = new THREE.Vector2(e.cx - ev.ground.x, e.cz - ev.ground.z);
      if (e.kind === 'photo') drag.grab = new THREE.Vector2(e.x - ev.ground.x, e.z - ev.ground.z);
    }
    this.handleDrag = drag;
  }

  private dragHandle(ev: ToolEvent) {
    const d = this.handleDrag!;
    const e = this.store.get(d.id);
    const g = ev.ground ?? this.planeHit(ev.ray);
    if (!e || !g) return;
    if (d.kind === 'point' && 'points' in e) {
      e.points[d.index].x = g.x;
      e.points[d.index].z = g.z;
    } else if (d.kind === 'route' && e.kind === 'vehicle' && e.drive?.path[d.index]) {
      e.drive.path[d.index].x = g.x;
      e.drive.path[d.index].z = g.z;
    } else if (d.kind === 'impact' && this.store.project.impact) {
      this.store.project.impact.x = g.x;
      this.store.project.impact.z = g.z;
      this.store.notify({ type: 'env' });
      return;
    } else if (d.kind === 'center' && e.kind === 'roundabout') {
      e.cx = g.x + (d.grab?.x ?? 0);
      e.cz = g.z + (d.grab?.y ?? 0);
    } else if (d.kind === 'center' && e.kind === 'photo') {
      e.x = g.x + (d.grab?.x ?? 0);
      e.z = g.z + (d.grab?.y ?? 0);
    } else if (d.kind === 'radius' && e.kind === 'roundabout') {
      e.radius = Math.max(e.width + 1.5, Math.hypot(g.x - e.cx, g.z - e.cz));
    } else if (e.kind === 'overlay') {
      if (d.kind === 'ovCenter') {
        e.cx = g.x + (d.grab?.x ?? 0);
        e.cz = g.z + (d.grab?.y ?? 0);
      } else if (d.kind === 'ovCorner') {
        const lx = d.index === 0 || d.index === 3 ? -1 : 1;
        const lz = d.index < 2 ? -e.aspect : e.aspect;
        const vx = g.x - e.cx;
        const vz = g.z - e.cz;
        const len = Math.hypot(vx, vz);
        e.width = Math.max(1, (2 * len) / Math.hypot(1, e.aspect));
        const shift = (ev.e as PointerEvent).shiftKey;
        if (!shift) e.rot = ((Math.atan2(vz, vx) - Math.atan2(lz, lx)) / DEG + 360) % 360;
      }
    }
    this.store.notify({ type: 'entity', id: d.id });
  }

  /** Intersección con un plano horizontal (fuera del terreno). */
  planeHit(rc: THREE.Raycaster, y = 0) {
    const p = new THREE.Vector3();
    return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p) ? p : null;
  }

  // ---------- gizmo de objetos ----------
  private onGizmoChange() {
    const sel = this.store.selection;
    const e = sel && this.store.get(sel.id);
    const obj = this.gizmo.object;
    if (!e || !obj) return;
    if (e.kind === 'vehicle') {
      // se mueve el vehículo tal como está en el instante actual; al soltarlo se recalcula
      obj.position.y = this.world.surfaceHeight(obj.position.x, obj.position.z);
      this.vehicleMoved = true;
      return;
    }
    if (e.kind !== 'prop') return;
    e.x = obj.position.x;
    e.z = obj.position.z;
    e.rot = ((-obj.rotation.y / DEG) % 360 + 360) % 360;
    this.world.placeProp(obj, e);
    this.inspectorSync?.();
  }
  inspectorSync: (() => void) | null = null;
  /** Dial de giro del objeto seleccionado. */
  dial: Dial;
  private dialDrag: { id: string; mode: 'rot' | 'move'; grab: THREE.Vector2; x: number; y: number; moved: boolean; h: number; mark?: string } | null = null;
  private tipEl: HTMLDivElement;
  /** El gizmo de ejes solo aparece al pulsar G o R; normalmente se usa el dial. */
  private gizmoOn = false;

  /**
   * Aplica una nueva posición/rumbo a un vehículo en el instante actual (dentro de una edición
   * ya abierta con store.begin): recalcula la reconstrucción y la cierra.
   */
  /** Recoloca el vehículo solo en el instante actual (recalcula su recorrido o lo toma como observado). */
  repositionNow(e: VehicleEntity, pose: Pose) {
    const res: RepositionResult = repositionVehicle(this.world, e, this.player?.time ?? 0, pose);
    this.store.end();
    this.store.notify({ type: 'env' });
    toast(res.message);
    if (res.needsFit) this.onNeedsFit?.(e.id);
  }

  /** Posición del croquis que corresponde al instante actual (sugerencia al mover un vehículo). */
  suggestedMark(e: VehicleEntity): string | null {
    const t = this.player?.time ?? 0;
    const r = this.player?.range() ?? { start: -4, end: 4 };
    const sv = this.world.sim?.vehicles.get(e.id);
    const tc = sv?.firstContact ?? 0;
    const tr = sv?.restTime ?? null;
    if (t <= r.start + 0.05) return 'ini';
    if (Math.abs(t - tc) < 0.06 || Math.abs(t) < 0.06) return 'col';
    if (tr !== null && t >= tr - 0.01) return 'fin';
    if (t < tc) return 'mid';
    return null;
  }

  commitVehicle(e: VehicleEntity, pose: Pose) {
    // con conducción o posiciones del croquis: se pregunta qué es la nueva posición
    if ((e.marks || e.drive) && this.askVehicleDrop) return this.askVehicleDrop(e, pose, this.suggestedMark(e));
    if (e.marks) {
      // con posiciones de croquis: el instante decide qué posición es
      const t = this.player?.time ?? 0;
      const r = this.player?.range() ?? { start: -4, end: 4 };
      const sv = this.world.sim?.vehicles.get(e.id);
      const tc = sv?.firstContact ?? 0;
      const tr = sv?.restTime ?? null;
      let key: string | null = null;
      if (t <= r.start + 0.05) key = 'ini';
      else if (Math.abs(t - tc) < 0.06 || Math.abs(t) < 0.06) key = 'col';
      else if (tr !== null && t >= tr - 0.01) key = 'fin';
      else if (t < tc) key = 'mid';
      if (key) {
        const names: Record<string, string> = { ini: 'de inicio', col: 'del choque (PC1)', fin: 'final (PF)', mid: 'de paso' };
        this.commitMark(e, key, pose);
        toast(`${e.label}: posición ${names[key]} fijada aquí.`);
        if (key !== 'mid') this.selectMark(e.id, key);
        return;
      }
    }
    const res: RepositionResult = repositionVehicle(this.world, e, this.player?.time ?? 0, pose);
    this.store.end();
    this.store.notify({ type: 'env' });
    toast(res.message);
    if (res.needsFit) this.onNeedsFit?.(e.id);
  }

  /** Fija una posición del croquis de un vehículo (dentro de una edición abierta) y lo recalcula todo. */
  commitMark(e: VehicleEntity, key: string, pose: Pose | null, opts: { keepImpact?: boolean } = {}) {
    setMark(e, key, pose);
    // al mover una posición de choque, el punto de colisión vuelve a deducirse de las posiciones ②
    // (salvo que se quiera mantener el PC del croquis)
    if (key === 'col' && !opts.keepImpact) delete this.store.project.impactLocked;
    applyAllMarks(this.world, this.store.project);
    this.store.end();
    this.store.notify({ type: 'env' });
  }

  /** Objeto 3D de la selección actual (una posición del croquis o el propio objeto). */
  selectedObject(): THREE.Object3D | undefined {
    const sel = this.store.selection;
    if (!sel) return undefined;
    return sel.mark ? this.world.markObject(sel.id, sel.mark) : this.world.objects.get(sel.id);
  }

  selectMark(id: string, key: string) {
    this.store.select({ id, mark: key });
  }

  /** Gira (o recoloca) un vehículo u objeto en una sola acción deshacible. */
  setPose(id: string, pose: Pose) {
    const e = this.store.get(id);
    if (!e) return;
    const mk = this.store.selection?.id === id ? this.store.selection.mark : undefined;
    this.store.begin();
    if (e.kind === 'vehicle' && mk) return this.commitMark(e, mk, pose);
    if (e.kind === 'vehicle') return this.commitVehicle(e, pose);
    if (e.kind === 'prop') {
      e.x = pose.x;
      e.z = pose.z;
      e.rot = ((pose.h % 360) + 360) % 360;
    }
    this.store.end();
    this.store.notify({ type: 'entity', id });
  }

  /** Posición y rumbo actuales (en el instante de la animación) de un vehículo u objeto. */
  currentPose(id: string): Pose | null {
    const e = this.store.get(id);
    if (!e) return null;
    const mk = this.store.selection?.id === id ? this.store.selection.mark : undefined;
    if (e.kind === 'vehicle' && mk) return getMark(e, mk);
    if (e.kind === 'vehicle') {
      const f = this.world.vehiclePose(e);
      return { x: f.x, z: f.z, h: f.h };
    }
    if (e.kind === 'prop') return { x: e.x, z: e.z, h: e.rot };
    return null;
  }

  private showTip(text: string | null, x = 0, y = 0) {
    if (!text) {
      this.tipEl.style.display = 'none';
      return;
    }
    const r = this.vp.dom.getBoundingClientRect();
    this.tipEl.textContent = text;
    this.tipEl.style.display = 'block';
    this.tipEl.style.left = `${x - r.left + 16}px`;
    this.tipEl.style.top = `${y - r.top + 14}px`;
  }
  /** Se ha arrastrado el vehículo seleccionado durante el gesto actual del gizmo. */
  private vehicleMoved = false;
  /** Tras recolocar un vehículo después del choque: buscar velocidades que lo reproduzcan. */
  onNeedsFit: ((id: string) => void) | null = null;
  /** Texto de ayuda contextual en la barra de estado. */
  setHint: ((s: string) => void) | null = null;
  /** Vuelve a dibujar el panel de opciones de la herramienta activa. */
  refreshOptions: (() => void) | null = null;
  /** Entra en el modo «coincidir foto» para la foto indicada. */
  photoMatch: ((id: string) => void) | null = null;
  /** Prepara una foto de referencia para colocarla con el próximo clic (herramienta Fotos). */
  preparePhoto: ((blob: Blob, name: string) => Promise<void>) | null = null;
  /** Empieza a colocar una posición del croquis (① ② ③ o intermedia) de un vehículo. */
  placeMark: ((id: string, role: MarkRole) => void) | null = null;
  /** Empieza a colocar un vehículo, peatón o animal nuevo con sus posiciones en orden (A1, A2…). */
  addVehicle: ((spec: VehicleSpec, at?: { x: number; z: number }) => void) | null = null;
  /** Abrir el editor de una vía (clic derecho o «Modificar vía»). */
  editRoad: ((id: string) => void) | null = null;
  /** Plano: mostrar todos los puntos de la vía seleccionada para doblarla (si no, solo los extremos). */
  shapeEdit = false;
  private shapeFor = '';
  /** Abre la paleta del plano 2D en una pestaña. */
  openPalette: ((tab: 'vias' | 'vehiculos' | 'animales' | 'senales' | 'entorno' | 'restos') => void) | null = null;
  /** Empieza la calibración de escala de un calco (dos clics y la distancia real). */
  calibrateOverlay: ((id: string) => void) | null = null;
  /** Captura el próximo clic sobre el suelo (p. ej. fijar el punto de colisión). */
  pickOnce: ((p: THREE.Vector3) => void) | null = null;
  /** Reproductor de la animación (lo asigna main). */
  player: Player | null = null;
  /**
   * Modo táctil (móvil): un dedo mueve la cámara; para mover un elemento hay que mantener el dedo
   * quieto sobre él hasta que vibre y después arrastrar. Sin tiradores ni flechas de giro.
   */
  touchMode = false;
  /** Empieza a dibujar un elemento lineal del tipo indicado (lo asigna la herramienta). */
  drawLinear: ((t: LinearType) => void) | null = null;
  /** Al soltar una posición del croquis movida (A1, A2…): la fija y resume los cambios. */
  onMarkDrop: ((e: VehicleEntity, key: string, pose: Pose) => void) | null = null;
  /** Al soltar un vehículo movido: pregunta qué posición es (lo asigna la interfaz). */
  askVehicleDrop: ((e: VehicleEntity, pose: Pose, suggested: string | null) => void) | null = null;
  /** Abre la herramienta de vehículos para cambiar la ficha del vehículo indicado. */
  vehicleChangeSpec: ((id: string) => void) | null = null;

  setGizmoMode(mode: 'translate' | 'rotate') {
    this.gizmo.setMode(mode);
    this.gizmo.showX = mode === 'translate';
    this.gizmo.showZ = mode === 'translate';
    this.gizmo.showY = mode === 'rotate';
  }

  // ---------- selección ----------
  select(id: string | null, point?: number) {
    this.store.select(id ? { id, point } : null);
  }

  refreshSelection() {
    const sel = this.store.selection;
    const e = sel ? this.store.get(sel.id) : undefined;
    if (this.selBox) {
      this.vp.scene.remove(this.selBox);
      this.selBox.geometry.dispose();
      this.selBox = null;
    }
    this.gizmo.detach();
    this.dial.show(null);
    this.handles.clear();
    this.world.showGhostFor(sel?.id ?? null);
    if (!e) return;
    const obj = sel?.mark ? this.world.markObject(e.id, sel.mark) : this.world.objects.get(e.id);
    if ((e.kind === 'prop' || e.kind === 'linear' || e.kind === 'vehicle') && obj && obj.visible) {
      this.selBox = new THREE.BoxHelper(obj, 0xffb020);
      (this.selBox.material as THREE.LineBasicMaterial).depthTest = false;
      this.selBox.renderOrder = 9;
      this.vp.scene.add(this.selBox);
    }
    const gt = e.kind === 'vehicle' ? this.world.gizmoTarget(e) : obj;
    const editing = this.tool.id === 'select' || this.tool.id === 'vehicle';
    if (this.gizmoOn && (e.kind === 'prop' || e.kind === 'vehicle') && gt && obj?.visible && editing) this.gizmo.attach(gt);
    this.dial.show(editing && !this.gizmoOn ? e : null, sel?.mark);
    if (this.shapeFor !== e.id) (this.shapeEdit = false), (this.shapeFor = e.id);
    if (this.tool.handles) this.handles.show(e, sel?.point, document.body.classList.contains('plano') && !this.shapeEdit);
  }

  // ---------- acciones ----------
  deleteSelection() {
    const sel = this.store.selection;
    if (!sel) return;
    const e = this.store.get(sel.id);
    if (!e) return;
    if (sel.mark && e.kind === 'vehicle') {
      this.store.begin();
      this.commitMark(e, sel.mark, null);
      this.select(e.id);
      return;
    }
    if (sel.point !== undefined && e.kind === 'vehicle' && e.drive && e.drive.path.length > 2) {
      this.store.edit(() => e.drive!.path.splice(sel.point!, 1), { type: 'entity', id: e.id });
      this.select(e.id);
      return;
    }
    if (sel.point !== undefined && 'points' in e && e.points.length > (e.kind === 'area' ? 3 : 2)) {
      this.store.edit(() => e.points.splice(sel.point!, 1), { type: 'entity', id: e.id });
      this.select(e.id);
      return;
    }
    this.store.remove(e.id);
  }

  duplicateSelection() {
    const sel = this.store.selection;
    const e = sel && this.store.get(sel.id);
    if (!e) return;
    const c = structuredClone(e) as Entity;
    c.id = newId();
    c.name = e.name + ' (copia)';
    if ((c.kind === 'road' || c.kind === 'roundabout') && c.kit) delete c.kit;
    if (c.kind === 'prop' || c.kind === 'vehicle') {
      c.x += c.kind === 'vehicle' ? c.spec.W + 1 : 2;
      c.z += 2;
    } else if ('points' in c) c.points.forEach((p) => ((p.x += 3), (p.z += 3)));
    else if (c.kind === 'roundabout') c.cx += c.radius * 2.5;
    else if (c.kind === 'photo') c.x += 2;
    else if (c.kind === 'overlay') c.cx += 5;
    this.store.add(c);
    this.select(c.id);
  }

  focusSelection() {
    const sel = this.store.selection;
    const e = sel && this.store.get(sel.id);
    if (!e) return;
    const obj = this.world.objects.get(e.id);
    let c: THREE.Vector3;
    let r = 15;
    if (obj) {
      const box = new THREE.Box3().setFromObject(obj);
      const s = new THREE.Sphere();
      box.getBoundingSphere(s);
      c = s.center;
      r = Math.max(6, s.radius * 2.2);
    } else if (e.kind === 'overlay') {
      const o = e as OverlayEntity;
      c = new THREE.Vector3(o.cx, this.world.terrain.height(o.cx, o.cz), o.cz);
      r = o.width;
    } else return;
    this.vp.focus(c, r);
  }

  /** Encuadra todo el escenario dibujado (carreteras, vehículos, objetos, calcos). */
  frameAll() {
    const box = new THREE.Box3();
    for (const e of this.store.project.entities) {
      if (e.hidden) continue;
      if (e.kind === 'overlay') {
        const o = e as OverlayEntity;
        box.expandByPoint(new THREE.Vector3(o.cx - o.width / 2, 0, o.cz - o.width / 2));
        box.expandByPoint(new THREE.Vector3(o.cx + o.width / 2, 0, o.cz + o.width / 2));
        continue;
      }
      if ('points' in e && e.points.length) for (const p of e.points) box.expandByPoint(new THREE.Vector3(p.x, this.world.surfaceHeight(p.x, p.z), p.z));
      else if ('x' in e && 'z' in e) box.expandByPoint(new THREE.Vector3(e.x, this.world.surfaceHeight(e.x, e.z), e.z));
      else if (e.kind === 'roundabout') {
        box.expandByPoint(new THREE.Vector3(e.cx - e.radius, 0, e.cz - e.radius));
        box.expandByPoint(new THREE.Vector3(e.cx + e.radius, 0, e.cz + e.radius));
      }
    }
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(80, 1, 80));
    // escenarios muy extensos: centrarse en lo principal sin alejarse demasiado
    const size = box.getSize(new THREE.Vector3());
    if (size.length() > 600) box.setFromCenterAndSize(box.getCenter(new THREE.Vector3()), new THREE.Vector3(300, size.y, 300));
    this.vp.frameBox(box);
  }

  private onKey(e: KeyboardEvent) {
    const tgt = e.target as HTMLElement;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable)) return;
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.store.redo();
      else this.store.undo();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      this.store.redo();
      return;
    }
    if (ctrl && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      this.duplicateSelection();
      return;
    }
    if (ctrl) return;
    if (this.tool.onKey?.(e)) {
      e.preventDefault(); // la herramienta lo ha usado (la cámara no debe reaccionar)
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      this.deleteSelection();
      return;
    }
    if (e.key === 'Escape') {
      if (this.gizmoOn) {
        this.gizmoOn = false;
        return this.refreshSelection();
      }
      if (this.tool.id !== 'select') this.setTool('select');
      else this.select(null);
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'f') return this.focusSelection();
    if (k === 'p') return this.vp.isTop ? this.vp.view3d() : this.vp.topView();
    const sel = this.store.selection && this.store.get(this.store.selection.id);
    if ((sel?.kind === 'prop' || sel?.kind === 'vehicle') && (k === 'g' || k === 'r')) {
      this.gizmoOn = true;
      this.setGizmoMode(k === 'g' ? 'translate' : 'rotate');
      return this.refreshSelection();
    }
    for (const t of this.tools.values()) if (t.key === k) return this.setTool(t.id);
  }
}

export type { PropEntity };
