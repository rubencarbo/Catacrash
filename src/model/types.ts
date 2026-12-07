// Modelo de datos del escenario. Todo en metros y grados.
// Sistema de ejes: X = este, Z = sur (−Z = norte), Y = altura.

export type ID = string;

/** Punto de control de una entidad lineal. `h` = cota absoluta fijada (null = sigue el terreno). */
export interface CtrlPoint {
  x: number;
  z: number;
  h: number | null;
}

export type ParamValue = number | string | boolean;
export type Params = Record<string, ParamValue>;

// ---------- Carreteras ----------

export type LineType =
  | 'ninguna'
  | 'continua'
  | 'discontinua'
  | 'doble_continua'
  | 'mixta_a'
  | 'mixta_b';

export type BandType =
  | 'carril'
  | 'arcen'
  | 'carril_bici'
  | 'aparcamiento'
  | 'acera'
  | 'cuneta'
  | 'tierra'
  | 'hierba';

/** Banda de la sección transversal. `line` = marca vial en su borde exterior. */
export interface Band {
  type: BandType;
  width: number;
  line: LineType;
}

export interface RoadProfile {
  /** Bandas a la izquierda del eje, del eje hacia fuera. */
  left: Band[];
  /** Bandas a la derecha del eje, del eje hacia fuera. */
  right: Band[];
  /** Marca vial en el eje. */
  center: LineType;
  /** Bombeo (%) hacia ambos lados. */
  bombeo: number;
  /** Peralte (%). Positivo = sube hacia la derecha. Si ≠ 0 sustituye al bombeo. */
  peralte: number;
  /** Anchura del talud (terraplén/desmonte) que une la vía con el terreno. */
  talud: number;
  /** Estado del firme: afecta al aspecto. */
  firme: 'nuevo' | 'normal' | 'desgastado';
}

interface EntityBase {
  id: ID;
  name: string;
  hidden?: boolean;
}

/** Vías tipo del croquis desde cero (recta, curva, cruces, glorieta, incorporación, autovía). */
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

/**
 * Pertenencia a una vía tipo: todas las piezas (vías, glorieta) de un mismo cruce comparten
 * `group`, y se pueden rehacer juntas al cambiar el tipo, la forma o la orientación.
 */
export interface KitRef {
  group: string;
  type: KitId;
  /** Opciones de forma del conjunto (iguales en todas las piezas). */
  opts: KitOpts;
  /** Centro del conjunto. */
  x: number;
  z: number;
  /** Orden de la pieza dentro del conjunto. */
  idx: number;
  /** Sección de esta vía (carriles, arcén, acera…), que se cambia vía a vía. */
  prof?: KitOpts;
  /** Doble calzada con mediana. */
  dual?: boolean;
  /** Se colocó sobre esta vía existente (cruce o glorieta añadidos a una vía que ya estaba). */
  onto?: ID;
}

export interface RoadEntity extends EntityBase {
  kind: 'road';
  points: CtrlPoint[];
  profile: RoadProfile;
  /** Jerarquía en cruces: 0 secundaria, 1 normal, 2 principal. La de mayor rango manda en el solape. */
  priority?: number;
  /** Velocidad máxima genérica de la vía (km/h); las señales R-301 la sustituyen donde las haya. */
  limit?: number | null;
  /** Pieza de una vía tipo. */
  kit?: KitRef;
}

export type AreaMaterial = 'asfalto' | 'hormigon' | 'adoquin' | 'acera' | 'tierra' | 'grava' | 'hierba' | 'cebreado';

/** Superficie poligonal: ensanches de cruces, isletas, explanadas, aparcamientos, plazas… */
export interface AreaEntity extends EntityBase {
  kind: 'area';
  points: CtrlPoint[];
  material: AreaMaterial;
  /** Altura sobre la rasante (0 = enrasada; >0 = isleta con bordillo). */
  raise: number;
  talud: number;
  /** Orientación de las franjas del cebreado (grados). */
  angle: number;
}

/** Glorieta paramétrica. */
export interface RoundaboutEntity extends EntityBase {
  kind: 'roundabout';
  cx: number;
  cz: number;
  /** Cota fija del centro (null = terreno). */
  h: number | null;
  /** Radio exterior de la calzada anular. */
  radius: number;
  /** Ancho de la calzada anular. */
  width: number;
  lanes: number;
  /** Gorjal (anillo montable junto a la isleta). */
  apron: number;
  island: 'hierba' | 'pavimento' | 'tierra';
  outer: 'ninguno' | 'arcen' | 'acera';
  outerWidth: number;
  talud: number;
  /** Pieza de una vía tipo. */
  kit?: KitRef;
}

/** Foto de referencia situada en la escena (360°, panorámica de móvil o foto normal). */
export interface PhotoEntity extends EntityBase {
  kind: 'photo';
  asset: ID;
  x: number;
  z: number;
  /** Altura de la cámara sobre el suelo. */
  height: number;
  /** Rumbo del centro de la imagen (grados desde el norte, sentido horario). */
  heading: number;
  pitch: number;
  roll: number;
  mode: 'esferica' | 'cilindrica' | 'plana';
  /** Campo de visión horizontal (cilíndrica y plana). */
  hfov: number;
  /** alto / ancho */
  aspect: number;
  opacity: number;
}

export interface RiverEntity extends EntityBase {
  kind: 'river';
  points: CtrlPoint[];
  /** Anchura de la lámina de agua. */
  width: number;
  /** Profundidad del cauce bajo la lámina. */
  depth: number;
  /** Anchura de las orillas que se funden con el terreno. */
  bank: number;
  /** Nivel del agua respecto al terreno original en cada punto sin cota fijada. */
  levelOffset: number;
}

export type LinearType =
  | 'muro'
  | 'valla'
  | 'guardarrail'
  | 'barrera_hormigon'
  | 'seto'
  | 'tendido'
  | 'bordillo'
  | 'huella';

export interface LinearEntity extends EntityBase {
  kind: 'linear';
  type: LinearType;
  points: CtrlPoint[];
  params: Params;
}

export interface PropEntity extends EntityBase {
  kind: 'prop';
  type: string;
  x: number;
  z: number;
  /** Rotación en grados sobre la vertical. */
  rot: number;
  /** Elevación adicional sobre el terreno. */
  dy: number;
  params: Params;
}

/** Imagen de calco proyectada sobre el terreno (croquis, captura de mapa, ortofoto). */
export interface OverlayEntity extends EntityBase {
  kind: 'overlay';
  asset: ID;
  cx: number;
  cz: number;
  /** Anchura en metros (el alto se deduce del aspecto). */
  width: number;
  /** alto / ancho de la imagen */
  aspect: number;
  rot: number;
  opacity: number;
  /** Si es true se dibuja también encima de carreteras. */
  onRoads: boolean;
}

// ---------- Vehículos ----------

export type VehicleType =
  | 'urbano'
  | 'compacto'
  | 'berlina'
  | 'familiar'
  | 'coupe'
  | 'suv'
  | 'suv_grande'
  | 'monovolumen'
  | 'todoterreno'
  | 'pickup'
  | 'furgoneta'
  | 'furgon'
  | 'camion'
  | 'tractora'
  | 'autobus'
  | 'moto'
  | 'ciclomotor'
  | 'bicicleta'
  | 'patinete'
  | 'peaton'
  | 'perro'
  | 'gato'
  | 'conejo'
  | 'zorro'
  | 'jabali'
  | 'ciervo'
  | 'caballo'
  | 'vaca';

/** Origen de cada dato de la ficha. */
export type SpecSource = 'catalogo' | 'ficha' | 'estimado' | 'generico';

/** Ficha del vehículo. Longitudes en metros, masas en kg. */
export interface VehicleSpec {
  tipo: VehicleType;
  marca: string;
  modelo: string;
  version: string;
  anio: number | null;
  L: number;
  W: number;
  H: number;
  batalla: number;
  viaD: number;
  viaT: number;
  volD: number;
  volT: number;
  /** Masa en orden de marcha (incluye 75 kg de conductor según la norma UE). */
  masa: number;
  mma: number | null;
  /** Diámetro exterior de la rueda. */
  rueda: number;
  traccion: 'delantera' | 'trasera' | 'total';
  /** Altura del centro de gravedad sobre el suelo. */
  cdgAltura: number;
  /** Distancia del centro de gravedad al eje delantero. */
  cdgEje: number;
  /** Momento de inercia de guiñada (kg·m²). */
  inercia: number;
  /** De dónde sale cada dato (los que faltan se consideran estimados). */
  origen: Partial<Record<SpecKey, SpecSource>>;
  url?: string;
}

export type SpecKey = 'L' | 'W' | 'H' | 'batalla' | 'viaD' | 'viaT' | 'volD' | 'volT' | 'masa' | 'mma' | 'rueda' | 'cdgAltura' | 'cdgEje' | 'inercia';

export type DamageSide = 'frontal' | 'trasera' | 'izquierda' | 'derecha' | 'techo';

/** Zona dañada: tramo de un lado del vehículo (0–1 de izquierda a derecha o de delante atrás). */
export interface DamageZone {
  id: ID;
  side: DamageSide;
  from: number;
  to: number;
  /** Profundidad máxima del aplastamiento (m). */
  depth: number;
  /** Banda de altura afectada (fracción de la altura del vehículo). */
  hFrom: number;
  hTo: number;
  note: string;
}

/** Posición clave de la trayectoria de un vehículo. */
export interface MotionKey {
  id: ID;
  /** Tiempo en segundos (0 = instante del impacto). */
  t: number;
  x: number;
  z: number;
  /** Rumbo fijado (grados). null = sigue la tangente de la trayectoria. */
  heading: number | null;
  /** Velocidad fijada en este punto (km/h). null = se deduce de tiempos y distancias. */
  speed: number | null;
  /** Velocidad justo después de esta clave (km/h): salto de velocidad por el impacto. null = la misma. */
  speedOut?: number | null;
  /** El tramo que empieza aquí deja huella de neumáticos (frenada o derrape). */
  marks: boolean;
}

/** Acción del conductor a partir de un instante (se mantiene hasta otra acción del mismo tipo). */
export interface DriverEvent {
  id: ID;
  t: number;
  /**
   * frenar: valor 0–1 (fracción de la frenada máxima) · acelerar: 0–1 ·
   * soltar: suelta pedales · girar: grados de volante en las ruedas (+ derecha, − izquierda) · recto: vuelve a seguir la ruta
   */
  action: 'frenar' | 'acelerar' | 'soltar' | 'girar' | 'recto';
  value: number;
}

/** Conducción simulada: ruta prevista, velocidad y acciones del conductor. */
export interface Drive {
  path: CtrlPoint[];
  /** Velocidad al inicio de la simulación (km/h). */
  speed: number;
  /** Ajustar el inicio para que el frontal llegue al punto de colisión en t = 0. */
  sync: boolean;
  /** Frenos con ABS (si no, las ruedas se bloquean al frenar a fondo y dejan huella). */
  abs: boolean;
  events: DriverEvent[];
  /** Mostrar y comparar la posición final observada (x, z, rumbo del vehículo). */
  showFinal?: boolean;
  /** Longitud de la huella de frenada medida en el lugar antes del impacto (m), si la hay. */
  skidObs?: number | null;
  /** Punto de salida sobre la ruta (m) cuando no se sincroniza (lo usan las simulaciones alternativas). */
  startS?: number;
  /** Velocidad calculada para que esté en su posición ① al empezar (si no, la indicada). */
  speedAuto?: boolean;
  /** Posición ③ (centro y rumbo) en la que queda en reposo según el croquis (dato, no resultado). */
  finPose?: Pose;
  /** Posiciones del croquis tras el primer choque (por las que pasa antes de ③), en orden. */
  postPoses?: Pose[];
  /** De dónde sale la velocidad: 'croquis' = calculada por cantidad de movimiento con ② y ③. */
  speedFrom?: 'croquis';
  /** Posición ② (centro y rumbo) que debe tener exactamente en t = 0 (la pone el croquis). */
  colPose?: Pose;
  /** Frenada del conductor tras el choque (0–1; por defecto 0,6 pasados 0,8 s). 0 = no frena. */
  postBrake?: number;
  /** Punto que alcanza su frontal en t = 0 (si no, el punto de colisión común). */
  syncPoint?: { x: number; z: number };
}

export interface VehicleEntity extends EntityBase {
  kind: 'vehicle';
  /** Etiqueta corta que se muestra sobre el vehículo (A, B, V1…). */
  label: string;
  spec: VehicleSpec;
  x: number;
  z: number;
  /** Rumbo en grados desde el norte, sentido horario (hacia donde mira el frontal). */
  heading: number;
  color: string;
  plate: string;
  occupants: number;
  cargo: number;
  damage: DamageZone[];
  /** Fotos del vehículo (ids de imágenes guardadas). */
  photos: ID[];
  /** Trayectoria animada (vacía = vehículo estático en x, z, rumbo). */
  motion?: MotionKey[];
  /**
   * Conducción simulada. Si existe, el movimiento lo calcula la física y x, z, rumbo pasan a ser
   * la posición final observada (croquis) con la que se compara el reposo simulado.
   */
  drive?: Drive;
  /**
   * Posiciones observadas en instantes concretos (p. ej. la del croquis en el momento del choque
   * o tras recolocar el vehículo durante el accidente). El ajuste automático las usa como datos.
   */
  pins?: VehiclePin[];
  /**
   * Posiciones del croquis (como A1, A2, A3 en el atestado): inicial, en el instante de la
   * colisión, final y, opcionalmente, intermedias. Con ellas se deriva su recorrido.
   */
  marks?: VehicleMarks;
}

/** Posición (centro del vehículo) y rumbo en grados. */
export interface Pose {
  x: number;
  z: number;
  h: number;
  /** Posición tras el primer choque en la que vuelve a chocar (PC2, PC3…). */
  pc?: boolean;
}

export type MarkRole = 'ini' | 'col' | 'fin' | 'mid' | 'post';

export interface VehicleMarks {
  /** ① Dónde estaba al empezar (cuando empieza la secuencia). */
  ini?: Pose;
  /** ② Dónde estaba en el instante del choque (t = 0). */
  col?: Pose;
  /** ③ Dónde quedó parado. */
  fin?: Pose;
  /** Puntos por los que pasó entre ① y ② (en orden). */
  mid?: Pose[];
  /**
   * Posiciones después del primer choque y antes de quedar parado, en orden: por ejemplo, donde
   * golpeó después contra una farola, un muro u otro vehículo.
   */
  post?: Pose[];
}

/** Punto de colisión marcado en el croquis (puede haber varios: el principal y los secundarios). */
export interface CollisionPoint {
  id: ID;
  x: number;
  z: number;
  /** Qué chocó (texto libre: «A contra B», «A contra la farola»…). */
  note?: string;
}

/** Posición observada de un vehículo en un instante. */
export interface VehiclePin {
  id: ID;
  t: number;
  x: number;
  z: number;
  /** Rumbo (grados). */
  h: number;
}

export type Entity =
  | RoadEntity
  | RiverEntity
  | LinearEntity
  | PropEntity
  | OverlayEntity
  | AreaEntity
  | RoundaboutEntity
  | PhotoEntity
  | VehicleEntity;
export type EntityKind = Entity['kind'];
export type SplineEntity = RoadEntity | RiverEntity | LinearEntity | AreaEntity;

export interface TerrainData {
  /** Lado del terreno cuadrado (m). */
  size: number;
  /** Divisiones por lado. */
  segs: number;
  /** Alturas base (sin carreteras ni ríos), (segs+1)² valores, fila a fila de norte a sur. */
  base: Float32Array;
}

export interface Environment {
  /** Hora local decimal (0–24). */
  hour: number;
  /** Mes 1–12 (para la posición del sol). */
  month: number;
  wet: boolean;
  fog: number;
}

export interface GeoRef {
  lat: number;
  lon: number;
  /** EPSG del sistema UTM usado (p. ej. 25830). */
  epsg: number;
  /** Coordenadas UTM del origen de la escena. */
  e0: number;
  n0: number;
  /** Altitud real que corresponde a la cota 0 de la escena (si se importó elevación). */
  h0?: number;
}

export interface Timeline {
  /** Rango de la animación en segundos (0 = impacto). */
  start: number;
  end: number;
}

export interface Project {
  version: number;
  name: string;
  terrain: TerrainData;
  entities: Entity[];
  env: Environment;
  geo: GeoRef | null;
  timeline?: Timeline;
  /** Punto de colisión previsto (para sincronizar a los vehículos en t = 0). */
  impact?: { x: number; z: number } | null;
  /** Puntos de colisión secundarios (el principal es `impact`). */
  collisions?: CollisionPoint[];
  /**
   * Etapa del trabajo: 'plano' = digitalización en 2D (vista cenital fija, todas las posiciones a la
   * vez, se edita); 'animacion' = el plano aceptado convertido en 3D con movimiento.
   */
  stage?: 'plano' | 'animacion';
  /** El punto de colisión lo fija el croquis (PC): no se recalcula a partir de las posiciones ②. */
  impactLocked?: boolean;
  /** Fotos del lugar usadas para montar la escena (ids de imágenes guardadas). */
  sitePhotos?: string[];
  /** Imagen del croquis original (id de la imagen guardada), si la escena se creó leyéndolo. */
  sketchAsset?: string;
  /** Notas del caso (p. ej. lo leído en el croquis: resumen, causa, sentidos). */
  notes?: string;
}

export interface Selection {
  id: ID;
  /** Índice del punto de control seleccionado (entidades lineales). */
  point?: number;
  /** Posición del croquis seleccionada de un vehículo: 'ini', 'col', 'fin' o 'mid:N'. */
  mark?: string;
}
