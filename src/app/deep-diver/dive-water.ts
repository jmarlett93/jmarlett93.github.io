import {
  DataTexture,
  LinearFilter,
  Mesh,
  PlaneGeometry,
  RedFormat,
  RepeatWrapping,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import { DEPTH_LIMIT } from './dive-model';

/** The water is shaded once per art pixel. All color ramps here are in display space. */
export function openWater() {
  const field = new DataTexture(
    Uint8Array.from({ length: 256 * 256 }, () => Math.random() * 256),
    256,
    256,
    RedFormat,
  );
  field.minFilter = field.magFilter = LinearFilter;
  field.wrapS = field.wrapT = RepeatWrapping;
  field.needsUpdate = true;
  const uniforms = {
    field: { value: field },
    size: { value: new Vector2() },
    swimmer: { value: new Vector3() },
    time: { value: 0 },
  };
  const material = new ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `void main() { gl_Position = vec4(position.xy, 0., 1.); }`,
    fragmentShader: `
      uniform sampler2D field;
      uniform vec2 size;
      uniform vec3 swimmer;
      uniform float time;

      float noise(vec2 p) { return texture2D(field, p / 256.).r; }
      float hash(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float current(vec2 p) {
        float value = 0.;
        float weight = .55;
        for (int i = 0; i < 5; i++) {
          value += weight * noise(p);
          p = mat2(1.72, 1.24, -1.24, 1.72) * p + 13.;
          weight *= .48;
        }
        return value;
      }

      // A particle has a fixed address and its own sway, size and glint phase.
      float plankton(vec2 p, float density, float radius) {
        vec2 tile = floor(p);
        float seed = hash(tile);
        vec2 offset = vec2(hash(tile+3.), hash(tile-8.)) - .5;
        offset += .12*vec2(cos(time*.43+seed*62.),sin(time*.71+seed*46.));
        float r = length(fract(p)-.5-offset*.72);
        float glint = .55+.45*sin(time*1.6+seed*183.);
        return step(seed,density) * (1.-smoothstep(0.,radius*(.55+glint),r)) * (.32+.68*glint);
      }

      void main() {
        vec2 px = gl_FragCoord.xy;
        vec2 p = (px-.5*size)/size.y;
        vec2 travel = swimmer.xz * vec2(1.,-1.);
        float depth = -swimmer.y / ${DEPTH_LIMIT}.;
        float light = pow(1.-depth, 2.);
        float t = time*.075;
        vec2 water = p*(1.-.33*depth) + travel*.038;
        vec2 warp = vec2(current(water*3.+t),current(water*3.-t+7.))-.5;
        vec2 eddy = water + .21*warp;
        float clouds = current(eddy*4.5+vec2(t,-t));
        float wisps = current(eddy*vec2(18.,24.)+warp*2.3+t);
        float grain = hash(px)-.5;
        float fleck = noise(eddy*160.)-.5;
        float silt = clouds*.7+wisps*.3+.065*fleck+.056*grain;
        float edge = dot(p*vec2(.86,1.15),p*vec2(.86,1.15));

        // A loose fan of light from above the left shoulder, broken by ripples.
        float fan = (p.x+.64+.025*warp.x)/(1.21-p.y);
        float beam = noise(vec2(fan*13.+t, t*.65+3.))*.55
                   + noise(vec2(fan*43.-t, t*.48+12.))*.32
                   + noise(vec2(fan*124.+2.*t, t+8.))*.13;
        float sun = exp(-2.3*dot(p-vec2(-.31,.53), p-vec2(-.31,.53)));
        float shafts = pow(beam,2.45) * (.25+1.28*sun) * (.94+p.y) * (silt+.56);
        float pool = .65-.56*edge + .43*p.y + .16*sun + .82*(silt-.5);
        vec3 shallow = mix(vec3(.055,.10,.23),vec3(.035,.45,.58),clamp(pool,0.,1.));
        shallow += vec3(.19,.36,.31)*smoothstep(.62,1.27,pool);
        vec3 dark = mix(vec3(.018,.027,.086),vec3(.085,.15,.265),max(0.,pool*.73));
        vec3 col = mix(dark, shallow, light);
        col += vec3(.18,.017,.108)*smoothstep(.49,.81,silt+.18*edge)*(.66+depth);
        col += vec3(.48,.67,.62)*shafts*light;

        // Thin folds of moving surface light. They dissolve before the shafts do.
        vec2 ripples = (water+warp*.33)*10.;
        float ripple = abs(noise(ripples+t)-noise(ripples*.89-t+4.));
        float lace = (1.-smoothstep(.0,.057,ripple)) * smoothstep(.44,.7,silt);
        col += vec3(.33,.58,.5)*lace*light*light;
        col += (.016*grain+.018*fleck) * (.5+light);
        col += vec3(.052,.153,.19)*exp(-13.*dot(p,p));
        // Broad pockets of shadow below the diver, moving more slowly than the algae.
        float veil = smoothstep(.27,.57,clouds+.1*warp.x);
        col *= (1.-.47*edge) * (.68+.32*veil);

        float bloom = smoothstep(.44,.68,silt);
        vec2 drift = travel*.08 - vec2(.021,.009)*time;
        // Near particles move across the lens faster than the distant water as we dive.
        float algae = plankton((p*(1.-depth*.44)+drift)*61.,bloom*.54,.158);
        float dust = plankton((p*(1.-depth*.25)+drift*.52)*99.,.21,.17);
        float sparks = plankton((p*(1.-depth*.56)+drift*1.52)*27.,.23,.097);
        col += vec3(.58,.84,.38)*algae*(.18+light);
        col += vec3(.48,.68,.97)*dust*(.25+.38*light);
        col += vec3(.71,.99,1.)*sparks*(.78+.22*light);
        gl_FragColor = vec4(floor(col*48.+grain+.5)/48.,1.);
      }
    `,
  });
  const mesh = new Mesh(new PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return { mesh, uniforms, field };
}
