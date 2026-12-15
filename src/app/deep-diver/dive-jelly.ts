import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Vector3,
} from 'three';
import { strandGap, type Species } from './dive-model';

const TAU = Math.PI * 2;

/** An open canopy, not an ellipsoid. A scalloped skirt rolls inward at the lip. */
function canopy(species: Species) {
  const positions: number[] = [],
    uvs: number[] = [],
    triangles: number[] = [];
  const lobes = species.id === 'mane' ? 8 : 16;
  const frill = species.id === 'mane' ? 0.145 : species.id === 'moon' ? 0.009 : 0.046;
  const sides = 96,
    rows = 18;
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    for (let j = 0; j <= sides; j++) {
      const a = (j * TAU) / sides;
      const ridge = Math.cos(lobes * a) * frill;
      const r = Math.sin(t * 1.83) * (1 + ridge * t * t);
      const y = Math.cos(t * 1.83) * (species.id === 'nettle' ? 0.88 : 0.62) + ridge * t * t * t;
      positions.push(r * Math.cos(a), y, r * Math.sin(a));
      uvs.push(j / sides, t);
      if (i && j) {
        const b = i * (sides + 1) + j;
        triangles.push(b - sides - 2, b, b - 1, b, b - sides - 2, b - sides - 1);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(triangles);
  geo.computeVertexNormals();
  return geo;
}

// Each ribbon has its own phase. The folded inner arms are much shorter than the fishing threads.
function train(species: Species, diameter: number) {
  const count = species.strands + species.oralStrands;
  const length = species.tentacles(diameter);
  const steps = Math.max(12, Math.ceil(length * 5));
  const points = new BufferAttribute(new Float32Array(count * (steps + 1) * 6), 3).setUsage(
    DynamicDrawUsage,
  );
  const color: number[] = [],
    indices: number[] = [];
  const mane = species.id === 'mane',
    moon = species.id === 'moon';
  const strands = Array.from({ length: count }, (_, i) => {
    const arm = i >= species.strands;
    const angle = arm
      ? (TAU * (i - species.strands)) / species.oralStrands
      : (TAU * i) / species.strands;
    const hue = new Color(arm ? 0xffb85e : moon ? 0x93efff : mane ? 0xffdcab : 0xff6094);
    const phase = i * 13.74;
    const reach =
      (arm ? Math.min(diameter * 2.45, length * 0.61) : length) * (0.84 + 0.16 * Math.cos(phase));
    for (let k = 0; k <= steps; k++) {
      const base = 2 * (i * (steps + 1) + k);
      const alpha =
        (arm ? 0.88 : mane ? 0.55 : 0.78) *
        (0.84 + 0.16 * Math.cos(phase)) *
        (1 - (k / steps) ** 2);
      for (const side of [-1, 1]) {
        const brightness = arm ? 0.76 + 0.24 * side * Math.sin(k * 1.48 + phase) : 1;
        color.push(hue.r * brightness, hue.g * brightness, hue.b * brightness, alpha);
      }
      if (k > 0) indices.push(base - 2, base - 1, base, base, base - 1, base + 1);
    }
    return { angle, phase, reach, arm };
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', points);
  geometry.setAttribute('color', new Float32BufferAttribute(color, 4));
  geometry.setIndex(indices);
  return { geometry, points, steps, strands };
}

export function jellyModel(species: Species, diameter: number, id: number, velocity: Vector3) {
  const group = new Group();
  const moon = species.id === 'moon',
    mane = species.id === 'mane';
  const radius = diameter / 2;
  const uniforms = { fade: { value: 1 }, pulse: { value: 0 } };
  const bell = new Mesh(
    canopy(species),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      uniforms,
      defines: { MOON: moon ? 1 : 0, MANE: mane ? 1 : 0 },
      vertexShader: `
      varying vec2 st;
      varying vec3 n;
      void main(){
        st=uv;
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
      fragmentShader: `
      varying vec2 st;
      varying vec3 n;
      uniform float fade, pulse;
      void main(){
        float a=st.x*6.2831853;
        float t=st.y;
        float r=sin(t*1.83);
        vec2 disk=vec2(cos(a),sin(a))*r;
        float rim=pow(1.-abs(normalize(n).z),2.);
        float ribs=pow(.5+.5*cos(16.*a+.62*sin(7.*t+pulse)),5.)*smoothstep(.12,.8,t);
        float edge=smoothstep(.89,.99,t);
        float glint=pow(max(0.,dot(normalize(n),normalize(vec3(-.54,.49,.7)))),9.);
        float pearl=step(.90,fract(sin(dot(floor(disk*35.),vec2(17.31,93.24)))*4571.)) * t;
        vec3 col;
        float alpha;
        #if MOON
          vec2 q=abs(mat2(.8,.6,-.6,.8)*disk)-.239;
          float rings=1.-smoothstep(.025,.085,abs(length(q)-.17));
          col=mix(vec3(.59,.39,.99),vec3(.28,.91,1.),t);
          col+=vec3(.55,.42,.46)*rings;
          alpha=.52+.45*rings;
        #elif MANE
          float petal=r+.09*cos(a*8.)+.04*sin(26.*a+pulse);
          col=mix(vec3(1.,.82,.38),vec3(1.,.35,.25),smoothstep(.01,.63,petal));
          col=mix(col,vec3(.29,.98,.92),smoothstep(.43,1.13,petal));
          alpha=.87-.5*t;
        #else
          col=mix(vec3(1.,.74,.15),vec3(1.,.16,.27),t);
          col+=vec3(.12,.31,.035)*ribs;
          alpha=.89;
        #endif
        float shine=.62*rim+.25*ribs+.52*edge+.32*pearl+.48*glint;
        gl_FragColor=vec4(col+vec3(.72,.84,.94)*shine,fade*min(1.,alpha+shine*.84));
      }
    `,
    }),
  );
  bell.renderOrder = 2;
  const { geometry, points, steps, strands } = train(species, diameter);
  const tails = new Mesh(
    geometry,
    new ShaderMaterial({
      uniforms,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      forceSinglePass: true,
      vertexShader: `varying vec4 tint; void main(){tint=color;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec4 tint; uniform float fade; void main(){gl_FragColor=vec4(sqrt(tint.rgb),tint.a*fade);}`,
    }),
  );
  tails.frustumCulled = false;
  tails.renderOrder = 1;
  // Local +Y follows the pulse; the skirt and tentacles share that frame.
  const mantle = new Group();
  mantle.add(bell, tails);
  group.add(mantle);
  const glow = new Mesh(
    new PlaneGeometry(1, 1),
    new ShaderMaterial({
      uniforms: {
        ...uniforms,
        hue: { value: new Color(moon ? 0x86bfff : mane ? 0xff7b55 : 0xff4079) },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 st; void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st; uniform vec3 hue; uniform float fade,pulse;
      void main(){float d=length(st-.5);gl_FragColor=vec4(hue,fade*(.42+.06*pulse)*pow(max(0.,1.-2.*d),3.));}`,
    }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.scale.setScalar(diameter * 3.8);
  glow.position.y = -radius;
  group.add(glow);

  const previous = new Vector3(),
    point = new Vector3();
  const localBody: Vector3[] = [];
  const rate = moon ? 2.35 : 1.63;
  const pulseAt = (time: number) => Math.sin(time * rate + id * 2.35);

  function swim(time: number, dt: number, reduce: boolean) {
    // A narrowing bell adds thrust; reopening slows the glide. Integrating the
    // change in radius keeps travel over a whole cycle independent of frame rate.
    const stroke = pulseAt(time - dt) - pulseAt(time);
    group.position.addScaledVector(velocity, reduce ? 0.35 * dt : dt + (0.78 * stroke) / rate);
  }

  function update(time: number, body: Vector3[], age: number) {
    const pulse = pulseAt(time);
    const heading = Math.atan2(-velocity.z, velocity.x);
    const tilt = (moon ? 0.48 : mane ? 0.84 : 1.03) + pulse * 0.13 - 0.6 * Math.max(0, velocity.y);
    mantle.rotation.set(0, heading + 0.14 * Math.sin(0.57 * time + id), -tilt, 'YXZ');
    const r = radius * (1 + 0.065 * pulse);
    bell.scale.set(r, radius * (1 - 0.18 * pulse), r);
    uniforms.pulse.value = pulse;
    mantle.updateWorldMatrix(true, false);
    const dy = group.position.y - body[1].y;
    const separation = Math.hypot(group.position.x - body[1].x, group.position.z - body[1].z);
    // The camera may pass through a jelly. Fade out before its bell covers the player.
    const near = Math.min(1, Math.max(0, (7 - dy) / 3));
    const far = Math.max(0, Math.min(1, (dy + 14) / 11));
    const overlap = Math.min(0.82, Math.max(0, (radius + 0.85 - separation) / 1.3));
    const clear = 1 - overlap * Math.min(1, Math.max(0, dy + 0.5));
    uniforms.fade.value = near * far * clear * Math.min(1, age);
    group.visible = uniforms.fade.value > 0;
    if (!group.visible) return Infinity;
    let gap = Infinity;
    for (let i = 0; i < body.length; i++) {
      const local = (localBody[i] ??= new Vector3());
      mantle.worldToLocal(local.copy(body[i]));
      gap = Math.min(gap, local.length() - r - 0.1);
    }
    for (let i = 0; i < strands.length; i++) {
      const { angle, phase, reach, arm } = strands[i];
      const root = r * (arm ? 0.33 : 0.95);
      const x = Math.cos(angle),
        z = Math.sin(angle);
      const wave = time * 1.45 + phase;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps,
          distance = t * reach;
        const curl = 0.15 * distance + t * radius;
        const bend =
          1.6 * Math.sin(0.53 * distance - time * 0.78) + 0.65 * Math.sin(distance * 1.23 + wave);
        const spread = root * (1 - 0.29 * t) + 0.035 * distance;
        point.set(
          x * spread + curl * 0.62 * Math.sin(wave + 0.9 * distance),
          -radius * 0.16 - distance * 0.93,
          z * spread +
            curl * bend * 0.56 +
            0.14 * distance * Math.sin(0.9 * time - 0.38 * distance + id),
        );
        const width = arm
          ? radius * (0.16 + 0.12 * Math.sin(k * 2.31 + phase))
          : moon
            ? 0.012
            : 0.016;
        const w = width * (1 - 0.68 * t);
        const v = (i * (steps + 1) + k) * 2;
        points.setXYZ(v, point.x + w * 0.25, point.y, point.z + w);
        points.setXYZ(v + 1, point.x - w * 0.25, point.y, point.z - w);
        if (k && gap > -0.13) {
          for (const probe of localBody) {
            if (Math.abs(probe.y - point.y) < 4)
              gap = Math.min(gap, strandGap(probe, previous, point) - w);
          }
        }
        previous.copy(point);
      }
    }
    points.needsUpdate = true;
    return gap;
  }
  return { group, swim, update, velocity, id, species, diameter, age: 0 };
}
