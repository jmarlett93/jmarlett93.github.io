import { describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { buildDiver } from './dive-diver';
import { SwimGestures } from './dive-gestures';
import { jellyModel } from './dive-jelly';
import {
  CAMERA_HEIGHT,
  DEPTH_LIMIT,
  DIVE_MPS,
  DIVER_HEIGHT_M,
  SPECIES,
  STROKE_SECONDS,
  SWIM_MPS,
  createDiverState,
  depthMeters,
  diveCamera,
  draftSpawn,
  rollBell,
  stepDiver,
  strandGap,
  type SwimInput,
} from './dive-model';

const camera = diveCamera();
const still = { vertical: 0, forward: 0, lateral: 0 };
function hold(
  state: ReturnType<typeof createDiverState>,
  input: Partial<SwimInput>,
  seconds = 1.5,
) {
  for (let frame = 0; frame < seconds * 60; frame++)
    stepDiver(state, { ...still, ...input }, 1 / 60, camera);
}

describe('overhead swim', () => {
  it.each([
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
  ])(
    'swims along the projected direction (%i, %i) at constant depth and equal distance per stroke',
    (lateral, forward) => {
      const state = createDiverState();
      hold(state, { lateral, forward }, STROKE_SECONDS);
      expect(depthMeters(state)).toBe(8);
      const displacement = new Vector3(state.x, 0, state.z);
      expect(displacement.length()).toBeCloseTo(STROKE_SECONDS * SWIM_MPS);
      const screen = displacement.clone().project(camera).setZ(0).normalize();
      expect(screen.dot(new Vector3(lateral, forward, 0).normalize())).toBeGreaterThan(0.999);
      const rig = buildDiver();
      rig.animate(0, 1, state);
      const head = rig.head.getWorldPosition(new Vector3());
      expect(head.normalize().dot(displacement.normalize())).toBeGreaterThan(0.999);
    },
  );

  it('carries momentum through recovery and across consecutive pulls on both axes', () => {
    const state = createDiverState();
    const rig = buildDiver();
    const hand = rig.limbs[0].hand;
    const point = new Vector3();
    const dt = STROKE_SECONDS / 90;
    let peak = 0;
    let previousSpeed: number | undefined;
    for (let i = 0; i < 3 * 90; i++) {
      rig.animate(state.phase, 1);
      const reach = hand.getWorldPosition(point).z;
      const { x, y } = state;
      stepDiver(state, { ...still, lateral: -1, vertical: -1 }, dt, camera);
      rig.animate(state.phase, 1);
      const speed = (x - state.x) / dt / SWIM_MPS;
      expect(speed).toBeGreaterThan(0.7);
      expect(speed).toBeLessThan(1.4);
      if (previousSpeed !== undefined) expect(Math.abs(speed - previousSpeed)).toBeLessThan(0.035);
      expect((y - state.y) / dt / DIVE_MPS).toBeCloseTo(speed, 8);
      if (speed > 1.25) expect(hand.getWorldPosition(point).z).toBeGreaterThan(reach);
      peak = Math.max(peak, speed);
      previousSpeed = speed;
    }
    expect(peak).toBeGreaterThan(1.25);
  });

  it('preserves travel across frame rates and gives reduced motion a steady speed', () => {
    for (const fps of [10, 60, 120]) {
      const state = createDiverState();
      state.phase = 5.9;
      for (let frame = 0; frame < STROKE_SECONDS * fps; frame++) {
        stepDiver(state, { ...still, forward: 1 }, 1 / fps, camera);
      }
      expect(-state.z).toBeCloseTo(STROKE_SECONDS * SWIM_MPS, 8);
      const z = state.z;
      stepDiver(state, { ...still, forward: 1 }, 0.1, camera, true);
      expect(z - state.z).toBeCloseTo(0.1 * SWIM_MPS, 8);
    }
  });

  it.each([1, -1])(
    'swims straight along the lens axis, then settles without drifting (%i)',
    (vertical) => {
      const state = createDiverState();
      hold(state, { vertical });
      const rig = buildDiver();
      rig.animate(0, 1, state);
      const head = rig.head.getWorldPosition(new Vector3());
      const toward = camera.getWorldDirection(new Vector3()).negate();
      expect(head.normalize().dot(toward) * vertical).toBeGreaterThan(0.999);
      expect(rig.regulator.getWorldPosition(new Vector3()).y * vertical).toBeGreaterThan(0.83);
      const { x, y, z } = state;
      expect(x).toBe(0);
      expect(z).toBe(0);
      expect((y + 8) * vertical).toBeGreaterThan(1);
      hold(state, {});
      expect(Math.abs(state.pitch)).toBeLessThan(0.015);
      expect(state).toMatchObject({ x, y, z });
      hold(state, { vertical }, 40);
      expect(Math.abs(state.y)).toBe(vertical > 0 ? 0 : DEPTH_LIMIT);
    },
  );

  it('keeps the swimming stroke compact and opens up to tread water', () => {
    const rig = buildDiver();
    const [left, right] = rig.limbs;
    const point = new Vector3();
    const finTip = (fin: typeof left.fin) => fin.localToWorld(new Vector3(0, 0, 0.4));
    const kicks: number[] = [];
    const reach: number[] = [];
    for (let i = 0; i < 60; i++) {
      const phase = (i * 2 * Math.PI) / 60;
      rig.animate(phase, 1);
      for (const { side, elbow, hand, fin } of rig.limbs) {
        expect(side * elbow.getWorldPosition(point).x).toBeLessThan(0.28);
        expect(side * hand.getWorldPosition(point).x).toBeGreaterThan(0.04);
        expect(side * finTip(fin).x).toBeLessThan(0.15);
      }
      reach.push(right.hand.getWorldPosition(point).z);
      kicks.push(finTip(left.fin).z - finTip(right.fin).z);
      rig.animate(phase, 0);
      expect(right.elbow.getWorldPosition(point).x).toBeGreaterThan(0.4);
      expect(finTip(right.fin).x).toBeGreaterThan(0.18);
    }
    expect(Math.min(...reach)).toBeLessThan(-1);
    expect(Math.max(...reach)).toBeGreaterThan(-0.65);
    // Both blades must visibly shorten in turn from the overhead camera.
    expect(Math.min(...kicks)).toBeLessThan(-0.12);
    expect(Math.max(...kicks)).toBeGreaterThan(0.12);
  });

  it.each([-1, 1])('leads a turn with the shoulders, then realigns the fins (%i)', (lateral) => {
    const state = createDiverState();
    const rig = buildDiver();
    hold(state, { forward: 1 });
    hold(state, { lateral }, 0.1);
    rig.animate(0, 1, state);
    const [left, right] = rig.limbs;
    const shoulders = () =>
      right.arm.getWorldPosition(new Vector3()).sub(left.arm.getWorldPosition(new Vector3()));
    const hips = () =>
      right.thigh.getWorldPosition(new Vector3()).sub(left.thigh.getWorldPosition(new Vector3()));
    expect(shoulders().normalize().z * lateral).toBeGreaterThan(
      hips().normalize().z * lateral + 0.25,
    );
    expect(shoulders().y * lateral).toBeLessThan(0);
    hold(state, { lateral }, 0.6);
    rig.animate(0, 1, state);
    expect(shoulders().angleTo(hips())).toBeLessThan(0.03);
    for (const { fin } of rig.limbs) {
      expect(fin.getWorldPosition(new Vector3()).x * lateral).toBeLessThan(-0.6);
    }
  });

  it('keeps the entire swimmer small and centered', () => {
    const rig = buildDiver();
    const box = new Box3().setFromObject(rig.root);
    const length = box.max.z - box.min.z;
    expect(length).toBeGreaterThan(DIVER_HEIGHT_M);
    expect(length).toBeLessThan(2.25);
    const min = box.min.clone().project(camera),
      max = box.max.clone().project(camera);
    expect((min.y - max.y) / 2).toBeLessThan(0.2);
    expect(Math.abs(min.y + max.y)).toBeLessThan(0.1);
  });
});

describe('swim gestures', () => {
  it('aims in screen space, upgrades a nearby tap to a rise, then stops', () => {
    const gestures = new SwimGestures();
    gestures.start(1, 60, -80, 320, 0);
    gestures.end(1, 70, false);
    expect(gestures.read(80)).toEqual({ lateral: 0.6, forward: 0.8, vertical: 0 });
    gestures.start(2, 63, -84, 320, 300);
    gestures.end(2, 360, false);
    expect(gestures.read(1859)).toEqual({ lateral: 0.6, forward: 0.8, vertical: 1 });
    expect(gestures.read(1860)).toBeUndefined();
  });

  it('keeps center gestures vertical and never turns a released hold into a tap', () => {
    const gestures = new SwimGestures();
    for (const time of [0, 200]) {
      gestures.start(1, -5, 18, 320, time);
      gestures.end(1, time + 60, false);
    }
    expect(gestures.read(300)).toEqual({ ...still, vertical: 1 });
    gestures.start(1, 0, 0, 320, 2000);
    expect(gestures.read(2200)).toBeUndefined();
    expect(gestures.read(2400)).toEqual({ ...still, vertical: -1 });
    gestures.end(1, 2600, false);
    expect(gestures.read(2601)).toBeUndefined();
  });

  it('lets a new direction replace a tap and cancels dives on interruption', () => {
    const gestures = new SwimGestures();
    gestures.start(1, 100, 0, 320, 0);
    gestures.end(1, 50, false);
    gestures.start(2, -100, 0, 320, 120);
    gestures.end(2, 160, false);
    expect(gestures.read(170)).toMatchObject({ lateral: -1, vertical: 0 });
    gestures.start(3, 0, 100, 320, 300);
    expect(gestures.read(800)).toEqual({ ...still, forward: -1, vertical: -1 });
    gestures.end(3, 810, true);
    expect(gestures.read(820)).toBeUndefined();
    gestures.start(4, 0, 100, 320, 900);
    gestures.clear();
    gestures.end(4, 960, false);
    expect(gestures.read(1200)).toBeUndefined();
  });
});

describe('jellyfish propulsion', () => {
  it.each(SPECIES)('$common pushes on contraction and glides on recovery', (species) => {
    const velocity = new Vector3(0.3, 0.4, 0);
    const jelly = jellyModel(species, species.bellMin, 1, velocity);
    const bell = jelly.group.children[0].children[0];
    const body = [new Vector3(), new Vector3()];
    const period = (2 * Math.PI) / (species.id === 'moon' ? 2.35 : 1.63);
    const dt = period / 60;
    jelly.update(0, body, 1);
    for (let i = 1; i <= 60; i++) {
      const radius = bell.scale.x;
      const start = jelly.group.position.clone();
      jelly.swim(i * dt, dt, false);
      jelly.update(i * dt, body, 1);
      const speed = jelly.group.position.distanceTo(start) / dt;
      expect(speed).toBeGreaterThan(0);
      expect(speed > velocity.length()).toBe(bell.scale.x < radius);
    }
    expect(jelly.group.position.distanceTo(velocity.clone().multiplyScalar(period))).toBeLessThan(
      1e-9,
    );
  });

  it('keeps reduced motion at a steady slow drift', () => {
    const jelly = jellyModel(SPECIES[0], 0.3, 2, new Vector3(1, 0, 0));
    jelly.swim(0, 0.1, true);
    expect(jelly.group.position.x).toBeCloseTo(0.035, 8);
  });
});

describe('jellyfish scale', () => {
  it('keeps moons smaller than her and manes able to dwarf her', () => {
    const moon = SPECIES.find((species) => species.id === 'moon')!;
    const mane = SPECIES.find((species) => species.id === 'mane')!;
    expect(moon.bellMax).toBeLessThan(DIVER_HEIGHT_M);
    expect(mane.bellMax).toBeGreaterThan(DIVER_HEIGHT_M);
    expect(mane.tentacles(2.4)).toBeGreaterThan(20);
    expect(mane.tentacles(0.3)).toBeLessThan(6);
    expect(rollBell(moon, () => 1)).toBeLessThanOrEqual(moon.bellMax);
    expect(rollBell(mane, () => 0)).toBeGreaterThan(1.4);
  });

  it('checks between ribbon vertices, including both ends', () => {
    const a = new Vector3(0, 0, 0),
      b = new Vector3(0, -2, 0);
    expect(strandGap(a, a, b)).toBeLessThan(0);
    expect(strandGap(new Vector3(0.1, -1, 0), a, b)).toBeLessThan(0);
    expect(strandGap(new Vector3(0, -3, 0), a, b)).toBeGreaterThan(0.8);
  });

  it('uses the moving bell and its rendered ribbons for stings', () => {
    const jelly = jellyModel(SPECIES[1], 0.6, 1, new Vector3(0.3, 0, 0));
    const probe = new Vector3();
    expect(jelly.update(1, [probe, probe], 1)).toBeLessThan(0);
    const mantle = jelly.group.children[0];
    const ribbon = mantle.children[1] as import('three').Mesh;
    probe.fromBufferAttribute(ribbon.geometry.getAttribute('position'), 16);
    mantle.localToWorld(probe);
    expect(jelly.update(1, [probe, probe], 1)).toBeLessThan(0);
    probe.set(12, 0, 0);
    expect(jelly.update(1, [probe, probe], 1)).toBeGreaterThan(3.4);
  });

  it('starts side crossings offscreen and sends deep traffic upward', () => {
    const side = draftSpawn('side', camera, 0.4, 8, () => 0.8);
    expect(Math.abs(new Vector3(side.x, side.y, side.z).project(camera).x)).toBeGreaterThan(1);
    expect(side.vx * side.x).toBeLessThan(0);
    const below = draftSpawn('below', camera, 0.4, 8, () => 0.2);
    expect(below.y).toBeLessThan(-10);
    expect(below.vy).toBeGreaterThan(0);
    expect(camera.position.y).toBe(CAMERA_HEIGHT);
  });
});
