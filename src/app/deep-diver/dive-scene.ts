import {
  BufferGeometry,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  RingGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';
import { buildDiver } from './dive-diver';
import { jellyModel } from './dive-jelly';
import { openWater } from './dive-water';
import {
  CAMERA_HEIGHT,
  DEPTH_LIMIT,
  OBSERVE_GAP_M,
  SPECIES,
  VIEW_HEIGHT,
  cardFor,
  createDiverState,
  depthMeters,
  diveCamera,
  draftSpawn,
  pickSpecies,
  rollBell,
  stepDiver,
  type JellyCard,
  type Species,
  type SwimInput,
} from './dive-model';

function disposeMeshes(group: Object3D) {
  group.traverse((obj) => {
    if (!(obj instanceof Mesh)) return;
    obj.geometry.dispose();
    for (const material of [obj.material].flat()) material.dispose();
  });
}

/** Distant shadows only, well below the interaction plane. */
function shoal() {
  const group = new Group();
  const fish = new BufferGeometry();
  fish.setAttribute(
    'position',
    new Float32BufferAttribute(
      [
        0.6, 0, 0, 0.22, 0, 0.135, -0.42, 0, 0, 0.22, 0, -0.135, -0.34, 0, 0, -0.62, 0, 0.145,
        -0.62, 0, -0.145,
      ],
      3,
    ),
  );
  fish.setIndex([0, 1, 2, 2, 3, 0, 4, 5, 6]);
  const material = new MeshBasicMaterial({
    color: 0x050f24,
    transparent: true,
    opacity: 0.46,
    side: DoubleSide,
    depthWrite: false,
  });
  for (let i = 0; i < 30; i++) {
    const shadow = new Mesh(fish, material);
    const size = 0.3 + Math.random() * 0.55;
    shadow.scale.set(size, size, size);
    shadow.position.set(-Math.random() * 6, Math.random() * 4, (Math.random() - 0.5) * 4);
    shadow.renderOrder = -1;
    group.add(shadow);
  }
  return group;
}

export class DiveScene {
  readonly frames = { n: 0 };
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = diveCamera();
  private readonly water = openWater();
  private readonly rig = buildDiver();
  private readonly body = this.rig.contact.map(() => new Vector3());
  private readonly state = createDiverState();
  private readonly sun = new DirectionalLight(0xfff2d9, 2);
  private readonly fish = shoal();
  private readonly bubbles = Array.from({ length: 12 }, () => ({
    mesh: new Mesh(
      new RingGeometry(0.56, 1, 12),
      new MeshBasicMaterial({ color: 0xc0fcff, transparent: true, depthWrite: false }),
    ),
    age: 3,
    drift: 0,
  }));
  private readonly jellies: ReturnType<typeof jellyModel>[] = [];
  private nextId = 1;
  private nextSpawn = 1.5;
  private nextPuff = 0.1;
  private time = 0;
  private card: JellyCard | null = null;
  private stungUntil = -1;
  private readonly resizeObserver: ResizeObserver;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly reduce: boolean,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false });
    this.scene.add(
      this.water.mesh,
      this.rig.root,
      this.fish,
      this.sun,
      new HemisphereLight(0xe3fbff, 0x526ccc, 1.45),
    );
    this.sun.position.set(-6, 8, -4);
    for (const { mesh } of this.bubbles) {
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 3;
      mesh.visible = false;
      this.scene.add(mesh);
    }
    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
    // The opening shoal gives a size comparison before random visitors arrive.
    const [moon, nettle, mane] = SPECIES;
    const wide = this.camera.aspect / 1.6;
    this.add(mane, 1.94, -5.25 * wide, -0.45, -1.96, 0.19, 0.045, 0.095);
    this.add(nettle, 0.77, 5.56 * wide, 0.8, 2.65, -0.21, 0.05, -0.13);
    this.add(nettle, 0.52, 6.43 * wide, 0.1, 1.45, -0.22, 0.06, -0.09);
    this.add(moon, 0.4, 2.35 * wide, 1.26, -1.18, -0.082, 0.03, 0.084);
    this.add(moon, 0.34, 3.66 * wide, 2.7, -2.5, -0.112, 0.064, 0.068);
    this.add(moon, 0.26, 3.55 * wide, 2.2, -1.7, -0.1, 0.036, 0.1);
    this.add(moon, 0.36, -3.2 * wide, 3.5, 3.4, 0.14, 0.04, -0.08);
    this.add(moon, 0.24, -4.1 * wide, 2.7, 3.9, 0.16, 0.06, -0.1);
  }

  private resize() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight;
    if (!w || !h) return;
    // One shading pass at the art resolution, independent of device pixel ratio.
    const scale = Math.min(1, 640 / w);
    const size = this.water.uniforms.size.value.set(Math.round(w * scale), Math.round(h * scale));
    this.renderer.setSize(size.x, size.y, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  frame(input: SwimInput, dt: number) {
    this.time += dt;
    const clock = this.reduce ? 0 : this.time;
    stepDiver(this.state, input, dt, this.camera, this.reduce);
    const { x, y, z, yaw, pitch, turn, phase, power } = this.state;
    const shade = depthMeters(this.state) / DEPTH_LIMIT;
    this.camera.position.set(x, y + CAMERA_HEIGHT, z);
    this.water.uniforms.swimmer.value.set(x, y, z);
    this.water.uniforms.time.value = clock;
    this.sun.intensity = 2.4 - 1.8 * shade;
    const root = this.rig.root;
    root.position.set(x, y, z);
    this.rig.animate(phase, power, {
      yaw,
      pitch,
      idlePhase: clock * 1.85,
      turn: this.reduce ? 0 : turn,
      roll: 0.055 * Math.sin(clock * 1.5),
    });
    root.updateMatrixWorld();
    this.rig.contact.forEach((joint, i) => this.body[i].setFromMatrixPosition(joint.matrixWorld));
    this.breathe(dt);
    this.passShadows(clock);
    this.drift(dt, clock);
    this.renderer.render(this.scene, this.camera);
    this.frames.n++;
  }

  private passShadows(clock: number) {
    const { x, y, z } = this.state;
    const width = VIEW_HEIGHT * this.camera.aspect * 2.2 + 16;
    const path = clock * 1.13 - x * 0.63 + width * 0.46;
    const lap = Math.floor(path / width);
    const along = path - lap * width - width * 0.5;
    this.fish.position.set(
      x + along,
      y - 12,
      z + Math.sin(lap * 4.7 - z * 0.17 + 1) * 6 + along * 0.27,
    );
    this.fish.children.forEach((fish, i) => {
      fish.rotation.y = -0.27 + 0.17 * Math.sin(clock * 6 + i);
    });
  }

  private breathe(dt: number) {
    if (this.reduce) return;
    this.nextPuff -= dt;
    if (this.nextPuff <= 0) {
      const slot = this.bubbles.find((b) => b.age >= 2.4);
      if (slot) {
        slot.age = 0;
        slot.drift = Math.random() * 0.25 + 0.22;
        this.rig.regulator.getWorldPosition(slot.mesh.position);
      }
      this.nextPuff = this.time % 2.5 < 0.63 ? 0.145 : 1.77;
    }
    for (const b of this.bubbles) {
      b.age += dt;
      b.mesh.visible = b.age < 2.4;
      if (!b.mesh.visible) continue;
      b.mesh.position.y += dt * 1.46;
      b.mesh.position.x += dt * (b.drift + 0.12 * Math.sin(7 * b.age));
      b.mesh.position.z -= dt * (0.62 - b.drift);
      b.mesh.scale.setScalar((0.045 + b.age * 0.048) * b.drift * 1.65);
      b.mesh.material.opacity = 1 - (b.age / 2.4) ** 2;
    }
  }

  private add(
    species: Species,
    diameter: number,
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
  ) {
    const jelly = jellyModel(species, diameter, this.nextId++, new Vector3(vx, vy, vz));
    jelly.group.position.set(this.state.x + x, this.state.y + y, this.state.z + z);
    this.jellies.push(jelly);
    this.scene.add(jelly.group);
  }

  private drift(dt: number, clock: number) {
    this.nextSpawn -= dt;
    if (this.nextSpawn <= 0 && this.jellies.length < 18) {
      const species = pickSpecies(Math.random);
      const diameter = rollBell(species, Math.random);
      const mode = Math.random() < (this.jellies.length < 4 ? 0.75 : 0.39) ? 'below' : 'side';
      const { x, y, z, vx, vy, vz } = draftSpawn(
        mode,
        this.camera,
        diameter / 2,
        depthMeters(this.state),
        Math.random,
      );
      this.add(species, diameter, x, y, z, vx, vy, vz);
      this.nextSpawn = 1.6 + Math.random() * 1.7;
    }
    let nearest: ReturnType<typeof jellyModel> | null = null;
    let best = OBSERVE_GAP_M;
    for (let i = this.jellies.length - 1; i >= 0; i--) {
      const jelly = this.jellies[i];
      const p = jelly.group.position;
      jelly.age += dt;
      jelly.swim(clock, dt, this.reduce);
      if (p.y > -jelly.diameter * 0.5 && jelly.velocity.y > 0) {
        jelly.velocity.y = -0.05;
        jelly.velocity.x = Math.sign(jelly.velocity.x) * 0.32;
      }
      const dy = p.y - this.state.y;
      const halfHeight = VIEW_HEIGHT * 0.5 * (1 - dy / CAMERA_HEIGHT);
      if (
        dy > 9 ||
        dy < -15 ||
        Math.abs(p.x - this.state.x) > halfHeight * this.camera.aspect + 3 ||
        Math.abs(p.z - this.state.z) > halfHeight + 3
      ) {
        this.scene.remove(jelly.group);
        disposeMeshes(jelly.group);
        this.jellies.splice(i, 1);
        continue;
      }
      const gap = jelly.update(clock, this.body, jelly.age);
      if (gap < best) {
        best = gap;
        nearest = jelly;
      }
    }
    if (best < 0 && this.time >= this.stungUntil + 0.7) this.stungUntil = this.time + 2.4;
    if (best < 0 || this.time >= this.stungUntil || !this.card) {
      if (this.card?.id !== nearest?.id)
        this.card = nearest
          ? cardFor(
              nearest.id,
              nearest.species,
              nearest.diameter,
              nearest.species.tentacles(nearest.diameter),
            )
          : null;
    }
  }

  hud() {
    return { depthM: depthMeters(this.state), card: this.card, stung: this.time < this.stungUntil };
  }

  dispose() {
    this.resizeObserver.disconnect();
    disposeMeshes(this.scene);
    this.water.field.dispose();
    this.renderer.dispose();
  }
}
