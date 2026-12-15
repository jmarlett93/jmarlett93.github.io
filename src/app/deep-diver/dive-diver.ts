import {
  BufferGeometry,
  CatmullRomCurve3,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Mesh,
  MeshPhongMaterial,
  Object3D,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { armPull } from './dive-model';

// Cross sections down the swimmer's spine: local −Z is the face, +Y is the back.
type Section = [z: number, width: number, thickness: number];
function contour(sections: Section[]) {
  const vertices: number[] = [],
    indices: number[] = [];
  const sides = 16;
  sections.forEach(([z, w, h], i) => {
    for (let j = 0; j < sides; j++) {
      const angle = (j * Math.PI * 2) / sides;
      vertices.push(w * Math.cos(angle), h * Math.sin(angle), z);
      if (!i) continue;
      const a = (i - 1) * sides + j,
        b = (i - 1) * sides + ((j + 1) % sides);
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildDiver() {
  const root = new Group();
  const joint = (parent: Object3D, x: number, y: number, z: number) => {
    const group = new Group();
    group.position.set(x, y, z);
    parent.add(group);
    return group;
  };
  const paint = (color: number, shine = 28) =>
    new MeshPhongMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.31,
      shininess: shine,
      specular: 0x27384b,
      side: DoubleSide,
    });
  const suit = paint(0x10142b),
    black = paint(0x070c18),
    trim = paint(0x3ddfd3);
  const gold = paint(0xffb33d),
    steel = paint(0xb0e5ef),
    hair = paint(0x512535),
    skin = paint(0xffad76);
  const glass = paint(0x2685a2, 75),
    sphere = new SphereGeometry(1, 16, 12);
  function part(
    parent: Object3D,
    geometry: BufferGeometry,
    mat: MeshPhongMaterial,
    x = 0,
    y = 0,
    z = 0,
  ) {
    const mesh = new Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  function oval(
    parent: Object3D,
    mat: MeshPhongMaterial,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) {
    const mesh = part(parent, sphere, mat, x, y, z);
    mesh.scale.set(w, h, d);
    return mesh;
  }
  function pipe(parent: Object3D, material: MeshPhongMaterial, r: number, ...points: number[][]) {
    const path = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
    return part(parent, new TubeGeometry(path, 16, r, 6), material);
  }

  // Pivot at the waist, keeping the upper meshes in their original rest frame.
  const waist = joint(root, 0, 0, -0.17);
  const chest = joint(waist, 0, 0, 0.17);
  part(
    chest,
    contour([
      [-0.64, 0.07, 0.06],
      [-0.58, 0.18, 0.1],
      [-0.5, 0.215, 0.12],
      [-0.34, 0.165, 0.135],
      [-0.22, 0.123, 0.092],
      [-0.15, 0.13, 0.096],
      [-0.06, 0, 0],
    ]),
    suit,
  );
  part(
    root,
    contour([
      [-0.28, 0, 0],
      [-0.19, 0.126, 0.094],
      [-0.08, 0.155, 0.108],
      [0.015, 0.17, 0.112],
      [0.09, 0.12, 0.075],
      [0.11, 0, 0],
    ]),
    suit,
  );
  const head = joint(chest, 0, 0, -0.735);
  oval(head, skin, 0, 0, 0, 0.134, 0.145, 0.139);
  oval(head, hair, 0, 0.059, 0.029, 0.145, 0.123, 0.137);
  oval(head, hair, -0.035, 0.154, 0.106, 0.098, 0.08, 0.082);
  oval(head, gold, -0.016, 0.127, 0.068, 0.093, 0.024, 0.066);
  oval(head, black, 0, 0.005, -0.035, 0.149, 0.044, 0.113);
  oval(head, black, 0, 0.005, -0.112, 0.148, 0.073, 0.063);
  for (const side of [-1, 1]) {
    oval(head, glass, side * 0.065, 0.01, -0.153, 0.058, 0.048, 0.024);
    oval(head, steel, side * 0.065 - 0.014, 0.025, -0.175, 0.027, 0.011, 0.005);
  }
  const regulator = oval(head, black, 0, -0.084, -0.132, 0.053, 0.048, 0.04);
  oval(head, steel, 0, -0.084, -0.169, 0.032, 0.03, 0.008);
  pipe(
    chest,
    black,
    0.015,
    [0, -0.084, -0.867],
    [0.17, -0.04, -0.8],
    [0.238, 0.123, -0.643],
    [0.06, 0.17, -0.56],
  );
  // Tank runs parallel to the back. Separate bands and valve read even at sprite size.
  part(
    chest,
    contour([
      [-0.59, 0.01, 0.01],
      [-0.55, 0.07, 0.07],
      [-0.49, 0.09, 0.09],
      [-0.135, 0.09, 0.09],
      [-0.1, 0.076, 0.076],
      [-0.095, 0, 0],
    ]),
    gold,
    0,
    0.152,
  );
  oval(chest, steel, 0, 0.155, -0.589, 0.044, 0.044, 0.04);
  for (const z of [-0.47, -0.19])
    part(
      chest,
      contour([
        [z - 0.025, 0.094, 0.094],
        [z + 0.025, 0.094, 0.094],
      ]),
      black,
      0,
      0.152,
    );
  pipe(chest, steel, 0.009, [-0.04, 0.233, -0.41], [-0.04, 0.233, -0.24]);
  const limbs = [-1, 1].map((side) => {
    pipe(
      chest,
      trim,
      0.012,
      [side * 0.17, 0.066, -0.55],
      [side * 0.122, 0.07, -0.34],
      [side * 0.094, 0.063, -0.21],
      [side * 0.11, 0.05, -0.16],
    );
    const arm = joint(chest, side * 0.177, 0, -0.515);
    part(
      arm,
      contour([
        [-0.064, 0, 0],
        [0, 0.068, 0.067],
        [0.18, 0.05, 0.05],
        [0.295, 0.042, 0.046],
      ]),
      suit,
    );
    const elbow = joint(arm, 0, 0, 0.278);
    part(
      elbow,
      contour([
        [-0.03, 0.039, 0.03],
        [0.04, 0.053, 0.05],
        [0.22, 0.038, 0.035],
        [0.27, 0.035, 0.03],
      ]),
      black,
    );
    oval(elbow, side > 0 ? gold : trim, 0, 0, 0.214, 0.042, 0.041, 0.027);
    const hand = oval(elbow, skin, 0, 0, 0.293, 0.05, 0.032, 0.085);
    oval(elbow, skin, -side * 0.039, 0, 0.272, 0.018, 0.02, 0.038);
    const thigh = joint(root, side * 0.082, 0, 0);
    part(
      thigh,
      contour([
        [-0.05, 0.06, 0.06],
        [0.065, 0.092, 0.095],
        [0.18, 0.083, 0.082],
        [0.38, 0.055, 0.055],
        [0.41, 0.05, 0.04],
      ]),
      suit,
    );
    const calf = joint(thigh, 0, 0, 0.393);
    part(
      calf,
      contour([
        [-0.035, 0.041, 0.04],
        [0.08, 0.058, 0.056],
        [0.16, 0.062, 0.058],
        [0.33, 0.033, 0.034],
        [0.415, 0.037, 0.04],
      ]),
      black,
    );
    oval(calf, trim, 0, 0, 0.319, 0.04, 0.04, 0.018);
    const fin = joint(calf, 0, 0, 0.381);
    part(
      fin,
      contour([
        [-0.04, 0.036, 0.036],
        [0.05, 0.056, 0.047],
        [0.155, 0.076, 0.025],
        [0.384, 0.119, 0.018],
        [0.413, 0.099, 0.009],
        [0.42, 0, 0],
      ]),
      suit,
    );
    for (const edge of [-1, 1])
      pipe(
        fin,
        trim,
        0.011,
        [edge * 0.036, 0.023, 0.088],
        [edge * 0.066, 0.014, 0.23],
        [edge * 0.091, 0.005, 0.395],
      );
    part(
      fin,
      contour([
        [0.328, 0.09, 0.019],
        [0.367, 0.098, 0.017],
      ]),
      gold,
    );
    return { side, arm, elbow, hand, thigh, calf, fin };
  });
  const contact = [head, root, ...limbs.flatMap((l) => [l.elbow, l.hand, l.calf, l.fin])];
  function animate(
    phase: number,
    power: number,
    { yaw = 0, pitch = 0, turn = 0, roll = 0, idlePhase = phase } = {},
  ) {
    const { lerp, smoothstep } = MathUtils;
    const lead = turn * Math.cos(pitch);
    root.rotation.set(pitch, yaw - lead, roll * Math.cos(pitch), 'YXZ');
    // Positive yaw turns left (−X); positive roll dips that shoulder.
    waist.rotation.set(0, lead, 0.42 * lead, 'YXZ');
    const vertical = Math.abs(Math.sin(pitch));
    head.scale.setScalar(1 + 0.25 * Math.max(0, Math.sin(pitch)));

    // Glide, catch, draw under the chest, then reach forward with hands together.
    // Soften the pull during a change of heading without restarting the cycle.
    const cycle = (phase / (2 * Math.PI)) % 1;
    const stroke = 1 - Math.abs(lead);
    const pull = stroke * (armPull(cycle) - smoothstep(cycle, 0.66, 0.98));
    const sweep = stroke * (smoothstep(cycle, 0.12, 0.35) - smoothstep(cycle, 0.35, 0.62));
    for (const { side, arm, elbow, thigh, calf, fin } of limbs) {
      const tread = side * Math.sin(idlePhase);
      // Arms point along +Z at rest: flexing around X brings them below the
      // torso and then forward (−Z). Leave a little room for the mask on ascent.
      arm.rotation.x = lerp(-0.12 + 0.15 * tread, 2.87 - 2.12 * pull, power);
      arm.rotation.y =
        side * lerp(1.28 + 0.24 * Math.cos(idlePhase / 2), 0.075 + 0.24 * sweep, power);
      elbow.rotation.x = power * (0.06 + 2.14 * pull - 0.36 * sweep);
      elbow.rotation.y =
        side *
        lerp(
          1.08 + 0.24 * Math.sin(idlePhase / 2),
          -0.51 + 0.095 * pull + 0.47 * sweep + 0.36 * vertical,
          power,
        );

      // Two narrow flutter kicks per stroke. Fold the knee as the thigh
      // starts down, then let the blade follow so the kick reads from above.
      const kick = side * Math.sin(phase * 2);
      const bend = (0.5 + 0.5 * side * Math.cos(phase * 2)) ** 2;
      thigh.rotation.y = side * lerp(0.133 + 0.048 * tread, 0.038, power);
      thigh.rotation.x = lerp(0.035 + 0.115 * tread, 0.13 + 0.31 * kick, power);
      calf.rotation.x =
        -0.12 - lerp(0.14 * Math.max(0, tread), 0.64 * bend, power) - 0.36 * vertical;
      fin.rotation.x =
        0.1 +
        side * lerp(0.21 * Math.sin(idlePhase - 0.9), -0.35 * Math.cos(phase * 2 - 0.35), power) -
        0.2 * vertical;
      fin.rotation.y = side * lerp(0.1 + 0.06 * tread, 0.025, power);
    }
  }
  animate(0, 0);
  return { root, head, regulator, limbs, contact, animate };
}
