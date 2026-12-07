import type { Editor } from '../editor';
import type { Player } from '../anim/player';
import * as THREE from 'three';
import { demoProject } from '../model/demo';
import { templateProject } from '../model/templates';
import type { VehicleEntity } from '../model/types';
import { clear, h, toast } from './dom';
import { openReport } from './reportDialog';
import { openSketchReader } from './sketchDialog';
import { layerBtn } from './navWidget';

/**
 * Versión para el móvil (funciones básicas): ver la escena a pantalla completa con gestos, reproducir
 * el accidente, leer un croquis con la cámara, consultar cada vehículo y abrir el informe. Dibujar el
 * lugar y mover posiciones se hace en el ordenador.
 */

/** Pantalla pequeña: el modo móvil se decide antes de crear la escena (cambia la maquetación). */
export function isSmallScreen() {
  return window.matchMedia('(max-width: 1099px)').matches;
}

const I = (d: string, s = 22) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC = {
  menu: I('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  play: I('<path d="M7 5l12 7-12 7z" fill="currentColor"/>'),
  pause: I('<path d="M8 5v14M16 5v14" stroke-width="3"/>'),
  start: I('<path d="M6 5v14M18 5l-9 7 9 7z" fill="currentColor"/>'),
  impact: I('<path d="M12 2l2 6 6-2-4 5 5 4-6 1 1 6-4-4-4 4 1-6-6-1 5-4-4-5 6 2z"/>'),
  plan: I('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16M12 4v16"/>'),
  cube: I('<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M21 7l-9 5-9-5"/>'),
  frame: I('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'),
  follow: I('<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
  camera: I('<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="4"/>'),
  image: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 16l5-5 4 4 3-3 6 6"/>'),
  report: I('<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h7M9 8h4"/>'),
  example: I('<path d="M4 18l5-6 4 4 7-9"/><rect x="2" y="3" width="20" height="18" rx="2"/>'),
  file: I('<path d="M4 6h6l2 2h8v11H4z"/>'),
  close: I('<path d="M6 6l12 12M18 6L6 18"/>'),
};

const fmt1 = (v: number) => (Math.round(v * 10) / 10).toString().replace('.', ',');

/** Escritorio o móvil según el ancho de la ventana (cambia sola al girar el móvil o redimensionar). */
export function installAutoLayout(ed: Editor, player: Player, opts: { openFile: () => void; first: boolean; exampleLoaded: boolean; onDesktopFirst: () => void }) {
  const mq = window.matchMedia('(max-width: 1099px)');
  let built: { close: () => void } | null = null;
  const apply = (first: boolean) => {
    const mobile = mq.matches;
    document.body.classList.toggle('mobile', mobile);
    ed.touchMode = mobile;
    ed.vp.renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.5 : 2));
    if (mobile && !built) built = buildMobileUI(ed, player, { ...opts, first: first && opts.first });
    if (!mobile) built?.close();
    if (first && !mobile && opts.first) opts.onDesktopFirst();
    // la escena toma el nuevo tamaño del contenedor
    window.dispatchEvent(new Event('resize'));
  };
  apply(true);
  mq.addEventListener('change', () => apply(false));
}

function buildMobileUI(ed: Editor, player: Player, opts: { openFile: () => void; first: boolean; exampleLoaded: boolean }) {
  const store = ed.store;
  const vpEl = document.getElementById('viewport')!;

  // ---------- barra superior (propia: la del escritorio queda oculta) ----------
  const top = h('header', { id: 'm-topbar' });
  document.getElementById('app')!.prepend(top);
  const title = h('div', { class: 'm-title' });
  top.append(
    h('div', { class: 'm-logo', html: '<svg viewBox="0 0 32 32" width="26" height="26"><rect width="32" height="32" rx="7" fill="#f59e0b"/><path d="M9 26L14 6M23 26L18 6M16 9v3M16 16v3M16 23v2" stroke="#111" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>' }),
    title,
    h('button', { class: 'm-icon', 'aria-label': 'Menú', html: IC.menu, onclick: () => openMenu() }),
  );
  const refreshTitle = () => (title.textContent = store.project.name || 'Escenario');
  refreshTitle();

  // ---------- botones flotantes de cámara ----------
  let plan = false;
  const planBtn = h('button', { class: 'm-fab', 'aria-label': 'Planta o 3D', html: IC.plan, onclick: () => togglePlan() });
  const togglePlan = () => {
    plan = !plan;
    if (plan) ed.vp.topView();
    else ed.vp.view3d();
    planBtn.innerHTML = plan ? IC.cube : IC.plan;
  };
  const followBtn = h('button', {
    class: 'm-fab',
    'aria-label': 'Seguir al vehículo',
    html: IC.follow,
    onclick: () => {
      player.setCamera(player.camera === 'seguir' ? 'libre' : 'seguir');
      followBtn.classList.toggle('on', player.camera === 'seguir');
      toast(player.camera === 'seguir' ? 'La cámara sigue al vehículo elegido (toca su chip abajo).' : 'Cámara libre.', 'info', 2500);
    },
  });
  vpEl.append(h('div', { class: 'm-fabs' }, planBtn, followBtn, h('button', { class: 'm-fab', 'aria-label': 'Encuadrar', html: IC.frame, onclick: () => ed.frameAll() }), layerBtn(ed, 'positions', 'm-fab'), layerBtn(ed, 'markings', 'm-fab')));

  // ---------- reproducción ----------
  const playBtn = h('button', { class: 'm-play', 'aria-label': 'Reproducir', html: IC.play, onclick: () => player.toggle() });
  const slider: HTMLInputElement = h('input', { type: 'range', class: 'm-slider', min: 0, max: 1000, value: 0, 'aria-label': 'Instante' });
  const tLabel = h('span', { class: 'm-time' }, '');
  // velocidad de reproducción: un botón que va cambiando (cabe en cualquier pantalla)
  const RATES = [1, 0.5, 0.25, 0.1];
  const rateTxt = () => `${String(player.rate).replace('.', ',')}×`;
  const rate: HTMLButtonElement = h('button', {
    class: 'm-rate',
    'aria-label': 'Velocidad de reproducción',
    onclick: () => {
      player.rate = RATES[(RATES.indexOf(player.rate) + 1) % RATES.length] ?? 1;
      rate.textContent = rateTxt();
      toast(player.rate === 1 ? 'Velocidad real.' : `Cámara lenta: ${rateTxt()}`, 'info', 1500);
    },
  });
  rate.textContent = rateTxt();
  let dragging = false;
  slider.addEventListener('input', () => {
    dragging = true;
    const { start, end } = player.range();
    player.pause();
    player.setTime(start + ((end - start) * Number(slider.value)) / 1000);
  });
  slider.addEventListener('change', () => (dragging = false));
  const chips = h('div', { class: 'm-chips' });
  const bottom = h(
    'div',
    { class: 'm-bottom' },
    chips,
    h(
      'div',
      { class: 'm-transport' },
      h('button', { class: 'm-icon', 'aria-label': 'Al inicio', html: IC.start, onclick: () => (player.pause(), player.setTime(player.range().start)) }),
      playBtn,
      h('button', { class: 'm-icon', 'aria-label': 'Instante del choque', html: IC.impact, onclick: () => (player.pause(), player.setTime(0)) }),
      slider,
      tLabel,
      rate,
    ),
  );
  vpEl.append(bottom);
  let wasPlaying: boolean | null = null;
  const syncTime = () => {
    const { start, end } = player.range();
    if (!dragging) slider.value = String(Math.round(((player.time - start) / (end - start || 1)) * 1000));
    const t = player.time;
    tLabel.textContent = `${t < 0 ? '−' : '+'}${Math.abs(t).toFixed(1).replace('.', ',')} s`;
    if (wasPlaying !== player.playing) {
      wasPlaying = player.playing;
      playBtn.innerHTML = player.playing ? IC.pause : IC.play;
    }
  };
  player.on(syncTime);
  syncTime();

  // ---------- vehículos ----------
  const vehicles = () => store.project.entities.filter((e): e is VehicleEntity => e.kind === 'vehicle' && !e.hidden);
  const renderChips = () => {
    clear(chips);
    const sel = store.selection?.id;
    for (const v of vehicles())
      chips.append(
        h(
          'button',
          { class: 'm-chip' + (v.id === sel ? ' on' : ''), style: `--chip:${v.color}`, onclick: () => (store.select({ id: v.id }), openVehicle(v.id)) },
          h('b', {}, v.label),
          h('span', {}, v.spec.marca ? `${v.spec.marca} ${v.spec.modelo}` : v.name.replace(/^\S+\s·\s/, '').replace(/\s*\(.*\)\s*$/, '')),
        ),
      );
  };

  // hoja inferior (detalles de un vehículo, menú)
  const sheet = h('div', { class: 'm-sheet', role: 'dialog' });
  const shade: HTMLDivElement = h('div', { class: 'm-shade', onclick: () => closeSheet() });
  document.body.append(shade, sheet);
  let sheetFor: string | null = null;
  const closeSheet = () => {
    sheet.classList.remove('open');
    shade.classList.remove('open');
    sheetFor = null;
  };
  const showSheet = (...kids: (Node | string | null)[]) => {
    clear(sheet);
    sheet.append(h('div', { class: 'm-grab' }), h('button', { class: 'm-icon m-close', 'aria-label': 'Cerrar', html: IC.close, onclick: closeSheet }), ...kids.filter((k): k is Node | string => k !== null));
    sheet.classList.add('open');
    shade.classList.add('open');
  };

  const openVehicle = (id: string) => {
    const v = store.get(id);
    if (!v || v.kind !== 'vehicle') return;
    sheetFor = id;
    const sim = ed.world.sim;
    const sv = sim?.vehicles.get(id);
    const c = sim?.contacts.find((x) => (x.a === id || x.b === id) && x.peakForce > 2000);
    const fix = sim?.finalFix.get(id);
    const rows: [string, string][] = [];
    const d = v.drive;
    if (d) rows.push(['Velocidad de llegada', `${fmt1(d.speed)} km/h${d.speedFrom === 'croquis' ? ' (calculada con el croquis)' : d.speedAuto === false ? ' (indicada)' : ''}`]);
    if (sv?.impactSpeed !== null && sv?.impactSpeed !== undefined) rows.push(['En el impacto', `${fmt1(sv.impactSpeed * 3.6)} km/h`]);
    if (c) {
      const mine = c.a === id;
      rows.push(['Δv del choque', `${fmt1((mine ? c.dvA : c.dvB) * 3.6)} km/h`]);
      rows.push(['Aplastamiento', `${fmt1(mine ? c.crushA : c.crushB)} m`]);
    }
    if (sv?.restTime !== null && sv?.restTime !== undefined) rows.push(['Se detiene', `t = +${fmt1(sv.restTime)} s`]);
    const m = v.marks ?? {};
    rows.push(['Posiciones del croquis', [m.ini ? '①' : '', ...(m.mid ?? []).map(() => '·'), m.col ? '②' : '', m.fin ? '③' : ''].filter(Boolean).join(' ') || '—']);
    let coh: HTMLElement | null = null;
    if (fix) {
      const ok = fix.dist < 1 && fix.dh < 20;
      const fair = fix.dist < 3 && fix.dh < 45;
      coh = h('p', { class: ok ? 'm-ok' : fair ? 'm-fair' : 'm-bad' }, `Coherencia con el croquis: ${ok ? 'buena' : fair ? 'aceptable' : 'baja'} — sin corregir, la física lo dejaba a ${fmt1(fix.dist)} m de su ③.`);
    }
    const speedIn: HTMLInputElement | null = d ? h('input', { type: 'number', inputmode: 'decimal', min: 1, max: 250, step: 1, value: Math.round(d.speed) }) : null;
    showSheet(
      h('div', { class: 'm-vh' }, h('span', { class: 'm-dot', style: `background:${v.color}` }), h('h3', {}, `${v.label} · ${v.spec.marca ? `${v.spec.marca} ${v.spec.modelo}` : v.name}`)),
      h('table', { class: 'm-table' }, ...rows.map(([k, val]) => h('tr', {}, h('td', {}, k), h('td', {}, val)))),
      coh,
      d && speedIn
        ? h(
            'div',
            { class: 'm-edit' },
            h('label', {}, h('span', {}, '¿Sabes su velocidad?'), speedIn, h('span', {}, 'km/h')),
            h(
              'div',
              { class: 'm-row' },
              h('button', { class: 'btn primary', onclick: () => applySpeed(v, Number(speedIn.value)) }, 'Usar esta velocidad'),
              d.speedAuto === false ? h('button', { class: 'btn', onclick: () => applySpeed(v, null) }, 'Calcular con el croquis') : null,
            ),
          )
        : h('p', { class: 'muted' }, 'Vehículo parado.'),
    );
  };
  const applySpeed = (v: VehicleEntity, kmh: number | null) => {
    if (!v.drive) return;
    if (kmh !== null && !(kmh > 0)) return toast('Escribe una velocidad válida.', 'error');
    store.edit(
      () => {
        if (kmh === null) v.drive!.speedAuto = true;
        else {
          v.drive!.speed = kmh;
          v.drive!.speedAuto = false;
        }
      },
      { type: 'env' },
    );
    toast(kmh === null ? 'Velocidad recalculada con el croquis.' : `${v.label}: ${kmh} km/h. Recalculado.`);
    setTimeout(() => openVehicle(v.id), 400);
  };

  // ---------- menú ----------
  const fileInput = (capture: boolean) => {
    const i: HTMLInputElement = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
    if (capture) i.setAttribute('capture', 'environment');
    i.onchange = () => {
      const f = i.files?.[0];
      i.remove();
      if (f) {
        closeSheet();
        openSketchReader(ed, f, { replaces: store.project.entities.length > 0 });
      }
    };
    document.body.append(i);
    i.click();
  };
  const item = (icon: string, label: string, sub: string, fn: () => void) => h('button', { class: 'm-item', onclick: fn }, h('span', { class: 'm-item-ic', html: icon }), h('span', {}, h('b', {}, label), h('small', {}, sub)));
  const openMenu = () =>
    showSheet(
      h('h3', {}, 'Catacrash'),
      item(IC.example, 'Croquis nuevo desde cero', 'Vías, vehículos, animales, señales, restos y huellas', () => {
        closeSheet();
        const p = templateProject('vacio', 'convencional', 'Croquis nuevo');
        p.stage = 'plano';
        store.load(p, new Map());
        setTimeout(() => {
          ed.vp.frameBox(new THREE.Box3(new THREE.Vector3(-40, 0, -40), new THREE.Vector3(40, 0, 40)));
          ed.openPalette?.('vias');
        }, 300);
      }),
      item(IC.camera, 'Fotografiar un croquis', 'La app lo lee y monta la escena', () => fileInput(true)),
      item(IC.image, 'Croquis desde la galería', 'Foto o captura que ya tienes', () => fileInput(false)),
      item(IC.report, 'Informe del accidente', 'Cronología, factores y conclusión', () => (closeSheet(), openReport(ed))),
      item(IC.example, 'Ver el ejemplo', 'Colisión frontal en curva', () => {
        closeSheet();
        const dp = demoProject();
        store.load(dp.project, dp.assets);
        setTimeout(() => ed.frameAll(), 300);
      }),
      item(IC.file, 'Abrir un escenario guardado', 'Archivo .json hecho en el ordenador', () => (closeSheet(), opts.openFile())),
      h('p', { class: 'muted m-note' }, 'Gestos: un dedo gira la vista, dos dedos acercan y desplazan. Toca un vehículo para ver sus datos. Mantén el dedo quieto sobre un vehículo, señal o elemento hasta que vibre y arrástralo para moverlo.'),
    );

  // ---------- eventos ----------
  store.on(() => {
    refreshTitle();
    renderChips();
  });
  ed.world.onRebuilt = (() => {
    const prev = ed.world.onRebuilt;
    return () => {
      prev?.();
      renderChips();
      syncTime();
      if (sheetFor) openVehicle(sheetFor);
    };
  })();
  // tocar un vehículo en la escena abre su ficha
  let lastSel: string | null = null;
  store.onSelect(() => {
    const id = store.selection?.id ?? null;
    renderChips();
    if (id && id !== lastSel && !ed.dragging) {
      const e = store.get(id);
      if (e?.kind === 'vehicle') openVehicle(id);
    }
    lastSel = id;
  });
  renderChips();

  if (opts.first)
    setTimeout(
      () =>
        showSheet(
          h('h3', {}, opts.exampleLoaded ? 'Bienvenido a Catacrash' : 'Catacrash en el móvil'),
          h('p', {}, 'Reconstrucción de accidentes a partir del croquis. En el móvil puedes leer un croquis con la cámara, ver y reproducir la escena, consultar los vehículos y el informe.'),
          item(IC.camera, 'Fotografiar un croquis', 'La app lo lee y monta la escena', () => fileInput(true)),
          item(IC.image, 'Croquis desde la galería', 'Foto o captura que ya tienes', () => fileInput(false)),
          item(IC.play, opts.exampleLoaded ? 'Ver el ejemplo' : 'Seguir con el escenario', 'Pulsa ▶ abajo para reproducir', () => closeSheet()),
        ),
      500,
    );
  return { close: closeSheet };
}
