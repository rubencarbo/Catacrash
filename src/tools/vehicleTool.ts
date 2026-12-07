import * as THREE from 'three';
import type { Editor, Tool } from '../editor';
import { newId } from '../model/store';
import type { MarkRole, Pose, SpecKey, VehicleEntity, VehicleSpec, VehicleType } from '../model/types';
import { buildVehicle } from '../scene/vehicle3d';
import { clear, fmt, h, toast } from '../ui/dom';
import { ICON } from '../ui/icons';
import { headingText, roadHeadings } from './dial';
import { frontPoint, markList, ROLES, type SeqTag } from '../physics/marks';
import { loadCatalog, loadLibrary, removeFromLibrary, searchCatalog, type SavedVehicle } from '../vehicles/catalog';
import { completeSpec, genericSpec, onFoot, parsePastedSpec, specFromRecord, TYPICAL, type CatalogRecord } from '../vehicles/spec';
import { pickEntity } from './basic';



const COLORS = ['#c62828', '#1565c0', '#f2f2f2', '#2e7d32', '#212121', '#9e9e9e', '#f9a825', '#6d4c41'];

export function specTitle(s: VehicleSpec) {
  const name = [s.marca, s.modelo].filter(Boolean).join(' ');
  return name ? `${name}${s.version && !s.version.toLowerCase().startsWith(s.modelo.toLowerCase()) ? ' · ' + s.version : ''}` : TYPICAL[s.tipo].label;
}

export function nextLabel(ed: Editor) {
  const used = new Set(ed.store.project.entities.filter((e): e is VehicleEntity => e.kind === 'vehicle').map((e) => e.label));
  for (let i = 0; i < 26; i++) {
    const l = String.fromCharCode(65 + i);
    if (!used.has(l)) return l;
  }
  return `V${used.size + 1}`;
}

/** Herramienta de vehículos: genéricos, catálogo de modelos reales, biblioteca propia y ficha pegada. */
export function vehicleTool(ed: Editor): Tool {
  let tab: 'genericos' | 'catalogo' | 'biblioteca' | 'ficha' = 'genericos';
  let pending: VehicleSpec | null = null;
  let heading = 0;
  let ghost: THREE.Object3D | null = null;
  let query = '';
  let results: CatalogRecord[] = [];
  let catalogCount = 0;
  let catalogError = '';
  let library: SavedVehicle[] = [];
  let pasted = '';
  let pastedType: VehicleType = 'compacto';
  let applyTo: string | null = null;

  const clearGhost = () => {
    if (ghost) ed.vp.scene.remove(ghost);
    ghost = null;
  };
  const makeGhost = () => {
    clearGhost();
    if (!pending) return;
    const tmp = { id: 'ghost', kind: 'vehicle', name: '', label: '', spec: pending, x: 0, z: 0, heading: 0, color: '#9aa4ad', plate: '', occupants: 1, cargo: 0, damage: [], photos: [] } as VehicleEntity;
    const g = new THREE.Group();
    g.rotation.order = 'YXZ';
    g.add(buildVehicle(tmp));
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const ghostOf = (mm: THREE.Material) => {
        const c = mm.clone();
        c.transparent = true;
        c.opacity = 0.5;
        c.depthWrite = false;
        return c;
      };
      m.material = Array.isArray(m.material) ? m.material.map(ghostOf) : ghostOf(m.material);
      m.castShadow = false;
    });
    g.visible = false;
    ghost = g;
    ed.vp.scene.add(g);
  };

  /** Usa una ficha: o bien para colocar un vehículo nuevo, o para sustituir la del seleccionado. */
  const use = (spec: VehicleSpec) => {
    if (applyTo) {
      const e = ed.store.get(applyTo);
      if (e && e.kind === 'vehicle') {
        ed.store.edit(() => (e.spec = structuredClone(spec)), { type: 'entity', id: e.id });
        toast(`${e.label}: ficha cambiada a ${specTitle(spec)}.`);
      }
      applyTo = null;
      ed.setTool('select');
      ed.select(e?.id ?? null);
      return;
    }
    pending = spec;
    markFor = null;
    makeGhost();
    showBanner();
    ed.refreshOptions?.();
  };

  /** Alinea el rumbo con la carretera más cercana (en el sentido más parecido al actual). */
  const roadHeading = (x: number, z: number): number | null => {
    let best: { d: number; tx: number; tz: number } | null = null;
    for (const e of ed.store.project.entities) {
      if (e.kind !== 'road') continue;
      const S = ed.world.samples.get(e.id);
      if (!S) continue;
      for (const s of S) {
        const d = Math.hypot(s.x - x, s.z - z);
        if (d < 8 && (!best || d < best.d)) best = { d, tx: s.tx, tz: s.tz };
      }
    }
    if (!best) return null;
    const hdg = ((Math.atan2(best.tx, -best.tz) * 180) / Math.PI + 360) % 360;
    const diff = Math.abs(((hdg - heading + 540) % 360) - 180);
    return diff > 90 ? (hdg + 180) % 360 : hdg;
  };

  /** Qué posición del croquis se está colocando y, si es de un vehículo ya creado, de cuál. */
  let role: MarkRole = 'col';
  let markFor: string | null = null;
  /**
   * Colocación en orden de tiempo (A1, A2, A3…): cada clic es la posición siguiente y se indica
   * si es de paso, un punto de colisión (PC1, PC2…) o la posición final (PF).
   */
  let seq = true;
  let tag: SeqTag = 'paso';
  const roleFor = (v: VehicleEntity | null, t: SeqTag): MarkRole => {
    const m = v?.marks ?? {};
    if (t === 'pf') return 'fin';
    if (t === 'pc') return m.col ? 'post' : 'col';
    if (!m.ini && !m.col && !m.mid?.length) return 'ini';
    return m.col ? 'post' : 'mid';
  };
  let aim: { x: number; z: number; dragged: boolean } | null = null;
  let placedAt = 0;

  // Aviso guiado en la escena («¿Dónde estaba A al empezar?»)
  const banner = h('div', { class: 'guide-banner' });
  ed.vp.dom.append(banner);
  const showBanner = () => {
    clear(banner);
    if (!pending) {
      banner.style.display = 'none';
      return;
    }
    const v = markFor ? (ed.store.get(markFor) as VehicleEntity | undefined) : null;
    const who = v ? v.label : nextLabel(ed);
    if (seq) {
      const n = (v ? markList(v).length : 0) + 1;
      const nPc = v ? (v.marks?.col ? 1 : 0) + (v.marks?.post ?? []).filter((p) => p.pc).length : 0;
      const tagBtn = (t: SeqTag, txt: string, tip: string) =>
        h('button', { class: `btn small seq-tag tag-${t}` + (tag === t ? ' on' : ''), title: tip, onclick: () => ((tag = t), showBanner(), ed.refreshOptions?.()) }, txt);
      banner.append(
        h('span', { class: `gb-n mark-${tag === 'pc' ? 'col' : tag === 'pf' ? 'fin' : n === 1 ? 'ini' : 'mid'}` }, `${who}${n}`),
        h(
          'div',
          {},
          h('strong', {}, n === 1 ? `¿Dónde estaba ${who} al principio?` : `¿Dónde estaba ${who} después? (posición ${who}${n})`),
          h('span', {}, 'Haz clic en ese sitio (pulsa y arrastra para marcar hacia dónde iba). Esta posición es:'),
          h(
            'span',
            { class: 'seq-tags' },
            tagBtn('paso', n === 1 ? 'Inicio' : 'De paso', 'Una posición por la que pasó (sin chocar)'),
            tagBtn('pc', `PC${nPc + 1} · choque`, 'Aquí chocó (punto de colisión)'),
            tagBtn('pf', 'PF · final', 'Aquí quedó parado (posición final)'),
          ),
        ),
        h('button', { class: 'btn small', onclick: () => finish() }, v ? 'Terminar' : 'Cancelar'),
      );
      banner.style.display = 'flex';
      return;
    }
    const q: Record<MarkRole, string> = {
      col: `¿Dónde estaba ${who} en el instante del choque?`,
      ini: `¿Dónde estaba ${who} al empezar (por ejemplo, cuando apareció el peligro)?`,
      fin: `¿Dónde quedó ${who} al final?`,
      mid: `¿Por dónde pasó ${who}? (posición intermedia)`,
      post: `¿Dónde estaba ${who} después del choque? (por ejemplo, donde golpeó contra otra cosa)`,
    };
    banner.append(
      h('span', { class: `gb-n mark-${role}` }, ROLES[role].n === '·' ? '·' : ROLES[role].n),
      h('div', {}, h('strong', {}, q[role]), h('span', {}, 'Haz clic en ese sitio. Si pulsas y arrastras, marcas hacia dónde iba. Q/E: girar.')),
      markFor ? h('button', { class: 'btn small', onclick: () => next(true) }, 'No lo sé · saltar') : '',
      h('button', { class: 'btn small', onclick: () => stop() }, markFor ? 'Terminar' : 'Cancelar'),
    );
    banner.style.display = 'flex';
  };
  /** La colocación empezó desde la paleta del plano: al terminar se vuelve a seleccionar. */
  let fromPal = false;
  const stop = () => {
    pending = null;
    markFor = null;
    if (fromPal) {
      fromPal = false;
      setTimeout(() => ed.tool.id === 'vehicle' && ed.setTool('select'), 0);
    }
    seq = true;
    tag = 'paso';
    role = 'col'; // el siguiente vehículo empieza por su posición en el choque
    clearGhost();
    showBanner();
    ed.refreshOptions?.();
  };
  let lastTag: SeqTag = 'paso';
  /** Termina la colocación (o la cancela si aún no hay vehículo). */
  const finish = () => {
    if (!markFor) return stop();
    lastTag = 'pf';
    next(false);
  };
  /** Un PC2, PC3…: si no hay ya un punto de colisión ahí, se añade en el frontal. */
  const addCollisionNear = (v: VehicleEntity, pose: Pose) => {
    const p = ed.store.project;
    const f = frontPoint(v, pose);
    const near = [p.impact, ...(p.collisions ?? [])].some((c) => c && Math.hypot(c.x - f.x, c.z - f.z) < 4);
    if (!near) (p.collisions ??= []).push({ id: newId('pc'), x: Math.round(f.x * 100) / 100, z: Math.round(f.z * 100) / 100, note: `${v.label} (${markList(v).length + 1})` });
  };
  /** Siguiente posición que falta del mismo vehículo (orden: ② choque → ① inicial → ③ final). */
  const next = (skipped = false) => {
    const v = markFor ? (ed.store.get(markFor) as VehicleEntity | undefined) : null;
    if (!v) return stop();
    if (seq && !skipped && lastTag !== 'pf') {
      // sigue con la posición siguiente del mismo vehículo
      tag = 'paso';
      showBanner();
      ed.refreshOptions?.();
      return;
    }
    if (seq) {
      const id = v.id;
      stop();
      ed.setTool('select');
      ed.select(id);
      const ml = markList(v);
      toast(`${v.label}: ${ml.length} posición(es) (${ml.map((m) => m.label).join(', ')}). Arrastra cualquiera para corregirla; con su barra puedes marcarla como PC o PF.`, 'info', 6000);
      return;
    }
    const order: MarkRole[] = ['col', 'ini', 'fin'];
    const i = order.indexOf(role);
    const rest = order.slice(i + 1).filter((r) => !v.marks?.[r as 'ini' | 'col' | 'fin']);
    if (role === 'mid' || !rest.length) {
      const id = v.id;
      stop();
      ed.setTool('select');
      ed.select(id);
      toast(`${v.label} colocado. ${skipped ? '' : ''}Puedes mover o girar cualquiera de sus posiciones, o añadir otro vehículo.`, 'info', 6000);
      return;
    }
    role = rest[0];
    if (role === 'ini' && v.marks?.col) heading = v.marks.col.h;
    if (role === 'fin' && v.marks?.col) heading = v.marks.col.h;
    showBanner();
    ed.refreshOptions?.();
  };
  ed.addVehicle = (spec, at) => {
    ed.setTool('vehicle');
    markFor = null;
    seq = true;
    tag = 'paso';
    fromPal = true;
    use(spec);
    // soltado en el plano: su primera posición es ahí (orientado con la vía)
    if (at) {
      const rh = roadHeading(at.x, at.z);
      if (rh !== null) heading = rh;
      place(at.x, at.z);
    }
  };
  ed.placeMark = (id, r) => {
    const v = ed.store.get(id) as VehicleEntity | undefined;
    if (!v) return;
    ed.setTool('vehicle');
    markFor = id;
    role = r;
    seq = false;
    pending = v.spec;
    heading = v.marks?.col?.h ?? v.marks?.ini?.h ?? v.heading;
    makeGhost();
    showBanner();
    ed.refreshOptions?.();
  };

  /** Coloca en (x, z) con el rumbo actual: un vehículo nuevo o una posición del que se está colocando. */
  const place = (x: number, z: number) => {
    if (!pending) return;
    const pose: Pose = { x, z, h: heading };
    lastTag = tag;
    if (markFor) {
      const v = ed.store.get(markFor) as VehicleEntity | undefined;
      if (!v) return stop();
      if (seq) role = roleFor(v, tag);
      ed.store.begin();
      if (seq && tag === 'pc' && role === 'post') {
        pose.pc = true;
        addCollisionNear(v, pose);
      }
      ed.commitMark(v, role, pose);
      next();
      return;
    }
    if (seq) role = roleFor(null, tag);
    const n = ed.store.project.entities.filter((e) => e.kind === 'vehicle').length;
    const label = nextLabel(ed);
    const e: VehicleEntity = {
      id: newId('v'),
      kind: 'vehicle',
      name: `${label} · ${specTitle(pending)}`,
      label,
      spec: structuredClone(pending),
      x,
      z,
      heading,
      color: pending.tipo === 'peaton' ? '#3d6e9e' : COLORS[n % COLORS.length],
      plate: '',
      occupants: onFoot(pending.tipo) ? 0 : 1,
      cargo: 0,
      damage: [],
      photos: [],
      marks: {},
    };
    ed.store.add(e);
    ed.store.begin();
    ed.commitMark(e, role, pose);
    // y a continuación, las demás posiciones de este vehículo
    markFor = e.id;
    pending = e.spec;
    next(false);
    if (pending) makeGhost();
  };

  const doSearch = async () => {
    try {
      const list = await loadCatalog();
      catalogCount = list.length;
      catalogError = '';
      results = searchCatalog(list, query);
    } catch (err) {
      catalogError = (err as Error).message;
    }
    ed.refreshOptions?.();
  };

  const tool: Tool = {
    id: 'vehicle',
    label: 'Vehículos y peatones',
    icon: ICON.car,
    key: 'h',
    hint: 'Elige un vehículo y haz clic donde va (se alinea solo con el carril) o pulsa y arrastra en el sentido de la marcha · Q/E: girar · Mayús: sin alinear',
    busy() {
      return !!pending || !!applyTo;
    },
    activate() {
      loadLibrary().then((l) => {
        library = l;
        if (tab === 'biblioteca') ed.refreshOptions?.();
      });
    },
    deactivate() {
      clearGhost();
      pending = null;
      applyTo = null;
      markFor = null;
      banner.style.display = 'none';
    },
    down(ev) {
      // con un vehículo elegido: pulsar fija el sitio y arrastrar marca el sentido de la marcha
      if (!pending || !ev.ground) return false;
      aim = { x: ev.ground.x, z: ev.ground.z, dragged: false };
      return true;
    },
    up(ev) {
      if (!aim) return;
      const a = aim;
      aim = null;
      ed.setHint?.(tool.hint ?? '');
      if (a.dragged) place(a.x, a.z);
      else if (ev.ground) place(ev.ground.x, ev.ground.z);
      placedAt = performance.now();
    },
    move(ev) {
      if (!ghost || !pending) return;
      if (aim) {
        if (!ev.ground) return;
        const dx = ev.ground.x - aim.x;
        const dz = ev.ground.z - aim.z;
        if (Math.hypot(dx, dz) > 0.8) {
          aim.dragged = true;
          heading = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
          if (!(ev.e as PointerEvent).shiftKey)
            for (const rh of roadHeadings(ed.world, aim.x, aim.z)) if (Math.abs(((heading - rh + 540) % 360) - 180) < 7) heading = rh;
          ghost.rotation.set(0, (-heading * Math.PI) / 180, 0, 'YXZ');
          ed.setHint?.(`Sentido de la marcha: ${headingText(heading)} · suelta para colocarlo`);
        }
        return;
      }
      if (!ev.ground) {
        ghost.visible = false;
        return;
      }
      if (!(ev.e as PointerEvent).shiftKey) {
        const rh = roadHeading(ev.ground.x, ev.ground.z);
        if (rh !== null) heading = rh;
      }
      ghost.visible = true;
      ghost.position.set(ev.ground.x, ed.world.surfaceHeight(ev.ground.x, ev.ground.z), ev.ground.z);
      ghost.rotation.set(0, (-heading * Math.PI) / 180, 0, 'YXZ');
    },
    click(ev) {
      // el clic que acompaña a la colocación no debe seleccionar lo que haya debajo
      if (performance.now() - placedAt < 400) return;
      if (!pending) ed.select(pickEntity(ed, ev));
    },
    onKey(e) {
      const k = e.key.toLowerCase();
      if (pending && (k === 'q' || k === 'e')) {
        heading = (heading + (k === 'e' ? 15 : -15) + 360) % 360;
        if (ghost) ghost.rotation.y = (-heading * Math.PI) / 180;
        return true;
      }
      if (e.key === 'Escape' && markFor) {
        if (seq) finish();
        else next(true);
        return true;
      }
      if (e.key === 'Escape' && (pending || applyTo)) {
        pending = null;
        applyTo = null;
        clearGhost();
        showBanner();
        ed.refreshOptions?.();
        return true;
      }
      return false;
    },
    options(el) {
      if (applyTo) {
        const v = ed.store.get(applyTo);
        el.append(h('p', { class: 'muted' }, `Elige la nueva ficha para ${v?.name ?? 'el vehículo'} (Esc para cancelar).`));
      }
      if (pending) {
        el.append(
          h(
            'div',
            { class: 'pending-box' },
            h('strong', {}, specTitle(pending)),
            h('div', { class: 'muted' }, `${fmt(pending.L)} × ${fmt(pending.W)} × ${fmt(pending.H)} m · ${pending.masa.toLocaleString('es-ES')} kg`),
            h('div', {}, 'Haz clic en la escena donde estaba (pulsa y arrastra para indicar hacia dónde iba). Sobre una carretera se alinea solo con el carril.'),
            h('button', { class: 'btn small', onclick: () => ((pending = null), clearGhost(), ed.refreshOptions?.()) }, 'Cancelar'),
          ),
        );
      }
      // qué posición del croquis se coloca
      if (!applyTo && !seq) {
        const roleBox = h('div', { class: 'role-box' });
        roleBox.append(h('div', { class: 'cat-title' }, markFor ? `Posición de ${(ed.store.get(markFor) as VehicleEntity | undefined)?.label ?? ''}` : 'Colocar como'));
        const row = h('div', { class: 'role-row' });
        for (const r of ['ini', 'col', 'fin'] as MarkRole[])
          row.append(
            h(
              'button',
              { class: `role-btn mark-${r}` + (r === role ? ' on' : ''), title: ROLES[r].help, onclick: () => ((role = r), showBanner(), ed.refreshOptions?.()) },
              h('span', { class: 'rb-n' }, ROLES[r].n),
              ROLES[r].name,
            ),
          );
        roleBox.append(row, h('p', { class: 'muted' }, `${ROLES[role].long}: ${ROLES[role].help} ${markFor ? '' : 'Después te pediré las demás (puedes saltarlas si no las sabes).'}`));
        el.append(roleBox);
      }
      const tabs = h('div', { class: 'seg' });
      for (const [k, l] of [
        ['genericos', 'Genéricos'],
        ['catalogo', 'Catálogo'],
        ['biblioteca', 'Mi biblioteca'],
        ['ficha', 'Pegar ficha'],
      ] as [typeof tab, string][])
        tabs.append(
          h(
            'button',
            {
              class: k === tab ? 'active' : '',
              onclick: async () => {
                tab = k;
                if (k === 'biblioteca') library = await loadLibrary();
                ed.refreshOptions?.();
              },
            },
            l,
          ),
        );
      el.append(tabs);

      if (tab === 'genericos') {
        let group = '';
        let grid: HTMLElement | null = null;
        for (const [k, t] of Object.entries(TYPICAL) as [VehicleType, (typeof TYPICAL)[VehicleType]][]) {
          if (t.grupo !== group) {
            group = t.grupo;
            el.append(h('div', { class: 'cat-title' }, group));
            grid = h('div', { class: 'catalog' });
            el.append(grid);
          }
          grid!.append(h('button', { class: 'cat-item', onclick: () => use(genericSpec(k)), title: `${fmt(t.L)} × ${fmt(t.W)} × ${fmt(t.H)} m · ${t.masa} kg` }, t.label));
        }
        el.append(h('p', { class: 'muted' }, 'Medidas típicas del tipo. Después puedes ajustar cualquier dato en el inspector.'));
      } else if (tab === 'catalogo') {
        const input = h('input', {
          type: 'search',
          placeholder: 'Marca, modelo, año… (p. ej. «seat leon 2016»)',
          value: query,
          oninput: (e: Event) => {
            query = (e.target as HTMLInputElement).value;
            clearTimeout((input as unknown as { _t: number })._t);
            (input as unknown as { _t: number })._t = window.setTimeout(async () => {
              await doSearch();
              const again = el.querySelector('input[type=search]') as HTMLInputElement | null;
              again?.focus();
              again?.setSelectionRange(query.length, query.length);
            }, 220);
          },
        });
        el.append(input);
        if (catalogError) el.append(h('p', { class: 'muted' }, catalogError));
        else if (catalogCount) el.append(h('p', { class: 'muted' }, query ? `${results.length === 60 ? 'Más de 60' : results.length} resultados de ${catalogCount.toLocaleString('es-ES')} generaciones.` : `${catalogCount.toLocaleString('es-ES')} generaciones de turismos y furgonetas.`));
        else loadCatalog().then((l) => ((catalogCount = l.length), ed.refreshOptions?.())).catch((e) => ((catalogError = (e as Error).message), ed.refreshOptions?.()));
        const list = h('div', { class: 'results' });
        for (const r of results) {
          const sp = specFromRecord(r);
          const years = `${r.desde ?? '¿?'}–${r.hasta ?? ''}`;
          list.append(
            h(
              'button',
              { class: 'result', onclick: () => use(sp) },
              h('span', { class: 'r-title' }, r.generacion),
              h('span', { class: 'r-meta' }, `${years} · ${r.carroceria ?? r.tipo ?? ''}`),
              h('span', { class: 'r-meta' }, `${fmt(sp.L)} × ${fmt(sp.W)} × ${fmt(sp.H)} m · batalla ${fmt(sp.batalla)} · ${sp.masa.toLocaleString('es-ES')} kg${sp.origen.masa === 'estimado' ? ' (est.)' : ''}`),
            ),
          );
        }
        el.append(list, h('p', { class: 'muted' }, 'Datos de auto-data.net por generación (una versión representativa). Revisa el peso de la versión concreta en su ficha técnica.'));
      } else if (tab === 'biblioteca') {
        if (!library.length) el.append(h('p', { class: 'muted' }, 'Aún no has guardado vehículos. Selecciona uno en la escena y pulsa «Guardar en mi biblioteca».'));
        for (const v of library)
          el.append(
            h(
              'div',
              { class: 'band-row', style: 'grid-template-columns:1fr auto' },
              h('button', { class: 'result', onclick: () => use(structuredClone(v.spec)) }, h('span', { class: 'r-title' }, v.name), h('span', { class: 'r-meta' }, `${fmt(v.spec.L)} × ${fmt(v.spec.W)} × ${fmt(v.spec.H)} m · ${v.spec.masa} kg`)),
              h('button', {
                class: 'icon-btn small danger',
                title: 'Quitar de la biblioteca',
                html: ICON.trash,
                onclick: async () => {
                  await removeFromLibrary(v.name);
                  library = await loadLibrary();
                  ed.refreshOptions?.();
                },
              }),
            ),
          );
      } else {
        const ta = h('textarea', {
          rows: 9,
          placeholder: 'Pega aquí el texto de la ficha: auto-data, km77, ultimatespecs, la ficha técnica ITV… (Longitud, Anchura, Altura, Distancia entre ejes, Vías, Voladizos, Peso en orden de marcha, neumáticos…)',
          oninput: (e: Event) => (pasted = (e.target as HTMLTextAreaElement).value),
        });
        ta.value = pasted;
        const typeSel = h('select', { onchange: (e: Event) => (pastedType = (e.target as HTMLSelectElement).value as VehicleType) });
        for (const [k, t] of Object.entries(TYPICAL)) typeSel.append(h('option', { value: k, selected: k === pastedType }, t.label));
        const out = h('div', {});
        el.append(
          ta,
          h('label', { class: 'field' }, h('span', {}, 'Tipo'), typeSel),
          h(
            'button',
            {
              class: 'btn primary',
              onclick: () => {
                const { values, tyre, found } = parsePastedSpec(pasted);
                if (!found.length) {
                  out.replaceChildren(h('p', { class: 'muted' }, 'No he encontrado medidas reconocibles. Comprueba que el texto incluya las etiquetas (Longitud, Anchura…) seguidas de sus valores.'));
                  return;
                }
                const origen: VehicleSpec['origen'] = {};
                for (const k of found) origen[k as SpecKey] = 'ficha';
                if (tyre) origen.rueda = 'ficha';
                const spec = completeSpec({ tipo: pastedType, ...values, rueda: tyre ?? undefined, origen });
                out.replaceChildren(
                  h('p', { class: 'muted' }, `Leídos: ${found.join(', ')}${tyre ? ', rueda' : ''}. El resto se estima.`),
                  h('button', { class: 'btn', onclick: () => use(spec) }, applyTo ? 'Aplicar al vehículo' : 'Usar esta ficha'),
                );
              },
            },
            'Leer datos',
          ),
          out,
        );
      }
    },
  };
  ed.vehicleChangeSpec = (id: string) => {
    applyTo = id;
    ed.setTool('vehicle');
    ed.refreshOptions?.();
  };
  return tool;
}
