import { MathUtils, PerspectiveCamera, Vector3 } from 'three';

// One unit is one meter. Y is up. The fixed overhead camera sees +X right and −Z up.
export const VIEW_HEIGHT = 11.5;
const FOV = 48;
export const CAMERA_HEIGHT = VIEW_HEIGHT / (2 * Math.tan((FOV * Math.PI) / 360));
export const DIVER_HEIGHT_M = 1.68;
export const DEPTH_LIMIT = 40;
export const SWIM_MPS = 1.45;
export const DIVE_MPS = 1.15;
export const STROKE_SECONDS = 1.5;
const STROKE_RATE = (2 * Math.PI) / STROKE_SECONDS;
export const OBSERVE_GAP_M = 3.4;

export function diveCamera() {
  const camera = new PerspectiveCamera(FOV, 1, 0.1, 70);
  camera.up.set(0, 0, -1);
  camera.position.y = CAMERA_HEIGHT;
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

export type SwimInput = {
  vertical: number; // W/S: toward/away from camera
  lateral: number;
  forward: number; // up/down arrows in the image plane
};

export type DiverState = {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  turn: number; // Signed shoulder lead over the hips, in radians.
  phase: number;
  power: number;
};

export type SpeciesId = 'moon' | 'nettle' | 'mane';

export type Species = {
  id: SpeciesId;
  common: string;
  latin: string;
  sting: string;
  note: string;
  stingNote: string;
  bellMin: number;
  bellMax: number;
  strands: number;
  oralStrands: number;
  weight: number;
  tentacles: (bellDiameter: number) => number;
};

/** Aurelia 5–40 cm. Chrysaora bell to ~80 cm, threads to ~5 m. Cyanea bell to 2.4 m, threads to ~30 m. */
export const SPECIES: readonly Species[] = [
  {
    id: 'moon',
    common: 'Moon jelly',
    latin: 'Aurelia aurita',
    sting: 'Mild',
    note: 'Four rings. Most people never feel it.',
    stingNote: 'A faint itch. Already gone.',
    bellMin: 0.08,
    bellMax: 0.4,
    strands: 22,
    oralStrands: 0,
    weight: 0.42,
    tentacles: (d) => d * 0.85,
  },
  {
    id: 'nettle',
    common: 'Sea nettle',
    latin: 'Chrysaora fuscescens',
    sting: 'Painful',
    note: 'An amber bell trails ribbons longer than the diver.',
    stingNote: 'Hot lines across the suit.',
    bellMin: 0.25,
    bellMax: 0.8,
    strands: 16,
    oralStrands: 4,
    weight: 0.36,
    tentacles: (d) => 1.6 + d * 4.2,
  },
  {
    id: 'mane',
    common: "Lion's mane",
    latin: 'Cyanea capillata',
    sting: 'Severe',
    note: 'The threads arrive before the bell.',
    stingNote: 'The mane reached you first.',
    bellMin: 0.3,
    bellMax: 2.4,
    strands: 58,
    oralStrands: 8,
    weight: 0.22,
    tentacles: (d) => {
      const t = (d - 0.3) / (2.4 - 0.3);
      return 4 + Math.min(1, Math.max(0, t)) * 26;
    },
  },
];

export type JellyCard = {
  id: number;
  common: string;
  latin: string;
  bell: string;
  tentacles: string;
  sting: string;
  note: string;
  stingNote: string;
};

export function createDiverState(): DiverState {
  return { x: 0, y: -8, z: 0, yaw: -0.48, pitch: 0, turn: 0, phase: 0, power: 0 };
}

export function depthMeters(state: DiverState): number {
  return -state.y;
}

const PULL_START = 0.16;
const PULL_END = 0.62;
export const armPull = (cycle: number) => MathUtils.smoothstep(cycle, PULL_START, PULL_END);

// Momentum peaks just after mid-pull and carries through the reach. Integrating
// the speed waves keeps distance per stroke unchanged, even across a frame skip.
const PEAK_PHASE = 2 * Math.PI * ((PULL_START + PULL_END) / 2 + 0.05);
function strokeTravel(phase: number): number {
  const pull = phase - PEAK_PHASE;
  const surge = 0.3 * Math.sin(pull) + 0.03 * Math.sin(2 * pull);
  const flutter = 0.005 * Math.sin(4 * phase);
  return (phase + surge + flutter) / (2 * Math.PI);
}

export function stepDiver(
  state: DiverState,
  input: SwimInput,
  dt: number,
  camera: PerspectiveCamera,
  reduce = false,
): void {
  const { lateral, forward, vertical } = input;
  const plane = Math.hypot(lateral, forward);
  const moving = Boolean(plane || vertical);
  state.power += (Number(moving) - state.power) * (1 - Math.exp(-5 * dt));
  // A fresh stroke starts with the reach. Steering mid-stroke never resets it.
  if (!moving && state.power < 0.01) state.phase = 0;
  const previous = state.phase;
  if (moving) state.phase += STROKE_RATE * (reduce ? 0.46 : 1) * dt;
  const travel =
    moving && !reduce ? STROKE_SECONDS * (strokeTravel(state.phase) - strokeTravel(previous)) : dt;

  // Matrix columns remain well-defined even when the optical axis is straight down.
  const m = camera.matrixWorld.elements;
  const dx = m[0] * lateral + m[4] * forward;
  const dz = m[2] * lateral + m[6] * forward;
  const speed = SWIM_MPS / Math.max(1, plane);
  state.x += dx * speed * travel;
  state.z += dz * speed * travel;
  state.y = Math.min(0, Math.max(-DEPTH_LIMIT, state.y + vertical * DIVE_MPS * travel));

  // The mask faces local −Z. At pitch +π/2 the crown (+Y) points +Z,
  // so turn half a revolution to present an upright face to the overhead camera.
  const yaw = plane ? Math.atan2(-dx, -dz) : vertical > 0 ? Math.PI : state.yaw;
  const pitch = vertical ? Math.atan2(vertical * DIVE_MPS, plane ? SWIM_MPS : 0) : 0;
  const delta = yaw - state.yaw;
  const turn = Math.atan2(Math.sin(delta), Math.cos(delta));
  // Two successive eases: shoulders track the heading, hips track the shoulders.
  // Integrating both over dt gives the same brief lead even at low frame rates.
  const t = 9 * dt;
  const decay = Math.exp(-t);
  state.yaw += turn * (1 - decay);
  state.turn = Math.max(-0.5, Math.min(0.5, (state.turn + turn * t) * decay));
  state.pitch += (pitch - state.pitch) * (1 - Math.exp(-(vertical ? 6 : 3.5) * dt));
}

export function formatSpan(meters: number): string {
  if (meters < 1) return `${Math.round(meters * 100)} cm`;
  return `${(Math.round(meters * 10) / 10).toFixed(1)} m`;
}

export function cardFor(
  id: number,
  species: Species,
  bellDiameter: number,
  tentacleLength: number,
): JellyCard {
  return {
    id,
    common: species.common,
    latin: species.latin,
    bell: formatSpan(bellDiameter),
    tentacles: formatSpan(tentacleLength),
    sting: species.sting,
    note: species.note,
    stingNote: species.stingNote,
  };
}

export function pickSpecies(rng: () => number): Species {
  const total = SPECIES.reduce((sum, species) => sum + species.weight, 0);
  let r = rng() * total;
  for (const species of SPECIES) {
    r -= species.weight;
    if (r <= 0) return species;
  }
  return SPECIES[0]!;
}

/** One draw. Giants (bell ≳ 1.5 m) are the rare mane. */
export function rollBell(species: Species, rng: () => number): number {
  const u = rng();
  let t = u;
  if (species.id === 'mane') {
    t = u < 0.22 ? 0.58 + (u / 0.22) * 0.42 : ((u - 0.22) / 0.78) ** 2;
  } else if (species.id === 'moon') {
    t = 0.3 + u * 0.7;
  }
  return species.bellMin + t * (species.bellMax - species.bellMin);
}

export type SpawnDraft = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
};

/** The side entrance is just outside the perspective frustum at the bell's depth. */
export function draftSpawn(
  mode: 'side' | 'below',
  camera: PerspectiveCamera,
  radius: number,
  depth: number,
  rng: () => number,
): SpawnDraft {
  const sign = rng() < 0.5 ? -1 : 1;
  const y = mode === 'below' ? -10 - rng() * 4 : Math.min(depth - radius, (rng() - 0.5) * 5);
  const half = (VIEW_HEIGHT / 2) * (1 - y / CAMERA_HEIGHT);
  return {
    x: sign * (mode === 'below' ? rng() * VIEW_HEIGHT * 0.45 : half * camera.aspect + radius),
    y,
    z: (rng() - 0.5) * VIEW_HEIGHT * 0.88,
    vx: -sign * (mode === 'below' ? 0.08 : 0.36 + rng() * 0.32),
    vy: mode === 'below' ? 0.5 + rng() * 0.32 : (rng() - 0.35) * 0.14,
    vz: (rng() - 0.5) * 0.22,
  };
}

/** Shortest distance to the same centerline segments that form a rendered ribbon. */
export function strandGap(point: Vector3, start: Vector3, end: Vector3): number {
  const x = end.x - start.x,
    y = end.y - start.y,
    z = end.z - start.z;
  const px = point.x - start.x,
    py = point.y - start.y,
    pz = point.z - start.z;
  const t = Math.max(0, Math.min(1, (x * px + y * py + z * pz) / (x * x + y * y + z * z || 1)));
  return Math.sqrt((px - t * x) ** 2 + (py - t * y) ** 2 + (pz - t * z) ** 2) - 0.13;
}
