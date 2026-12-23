import * as THREE from 'three/webgpu';
import {
  Fn, abs, cameraPosition, clamp, cos, cross, cubeTexture, dot, exp, float, length, max, mix,
  modelWorldMatrix, mx_fractal_noise_float, mx_fractal_noise_vec3, mx_noise_float, normalize,
  positionLocal, positionWorld, pow, reflect, select, sin, smoothstep, uniform, vec3, vec4,
} from 'three/tsl';
import { bakeCube } from './bake';
import { moonShadowAt, saturateDot, sunColor, sunDirection } from './shading';

export interface EarthDetail {
  size: number;
  octaves: number;
  /** Extra per-pixel noise along coastlines. */
  fineCoast: boolean;
}

const fbm = (p: THREE.Node<'vec3'>, octaves: number) => mx_fractal_noise_float(p, octaves, 2.03, 0.52, 1);

/** R: elevation (0.5 is sea level), G: moisture, B: city lights, A: cloud cover. */
function surfaceField(octaves: number) {
  return (p: THREE.Node<'vec3'>) =>
    Fn(() => {
      const warp = mx_fractal_noise_vec3(p.mul(1.9).add(4.2), 4, 2.0, 0.5, 1).mul(0.32);
      const continents = fbm(p.mul(1.35).add(warp).add(vec3(2.7, 8.1, 1.3)), octaves);
      const ranges = fbm(p.mul(4.5).add(19.1), 5).abs().oneMinus().pow(3);
      const raw = continents.sub(0.07);
      const height = raw.add(ranges.mul(0.16).mul(smoothstep(0.02, 0.2, raw)));
      const elevation = clamp(height.mul(0.95).add(0.5), 0, 1);

      const moisture = clamp(fbm(p.mul(2.4).add(31.7), 5).mul(1.1).add(0.5), 0, 1);

      // City lights: clusters of bright specks, denser near coasts.
      const land = smoothstep(0.502, 0.51, elevation);
      const coastal = smoothstep(0.51, 0.62, elevation).oneMinus().mul(0.65).add(0.35);
      const region = smoothstep(-0.02, 0.4, fbm(p.mul(7).add(57.3), 4));
      const towns = smoothstep(0.08, 0.5, mx_noise_float(p.mul(55)));
      const specks = smoothstep(0.12, 0.55, mx_noise_float(p.mul(170).add(11)));
      const lit = towns.mul(specks.mul(0.85).add(0.25)).add(specks.mul(0.18));
      const habitable = smoothstep(0.72, 0.86, abs(p.y)).oneMinus();
      const cities = clamp(lit.mul(region).mul(coastal).mul(land).mul(habitable).mul(1.5), 0, 1);

      // Clouds: warped noise, stretched along the equator, banded by latitude.
      const swirl = mx_fractal_noise_vec3(p.mul(2.1).add(71.9), 4, 2.0, 0.55, 1).mul(0.55);
      const banding = cos(p.y.mul(9.5)).mul(0.09);
      const body = fbm(p.mul(vec3(2.1, 3.9, 2.1)).add(swirl).add(13.4), octaves);
      const wisps = fbm(p.mul(vec3(7, 12, 7)).add(swirl.mul(2.2)), 5);
      const cloud = smoothstep(-0.03, 0.6, body.add(banding).add(wisps.mul(0.3)));

      return vec4(elevation, moisture, cities, cloud);
    })();
}

export async function createEarth(renderer: THREE.WebGPURenderer, detail: EarthDetail) {
  let target = await bakeCube(renderer, detail.size, THREE.UnsignedByteType, surfaceField(detail.octaves));
  const surface = cubeTexture(target.texture);
  const cloudDrift = uniform(0);
  const cloudsShown = uniform(1);
  const fineCoast = uniform(detail.fineCoast ? 1 : 0);

  const rotateY = (v: THREE.Node<'vec3'>, a: THREE.Node<'float'>) =>
    vec3(v.x.mul(cos(a)).add(v.z.mul(sin(a))), v.y, v.z.mul(cos(a)).sub(v.x.mul(sin(a))));
  const toWorld = (v: THREE.Node<'vec3'>) => normalize(modelWorldMatrix.mul(vec4(v, 0)).xyz);

  const ground = new THREE.MeshBasicNodeMaterial();
  ground.colorNode = Fn(() => {
    const dir = normalize(positionLocal);
    const s = surface.sample(dir);
    const lat = abs(dir.y);

    const coastNoise = mx_noise_float(dir.mul(140)).mul(0.012).add(mx_noise_float(dir.mul(420)).mul(0.005));
    const elevation = s.r.add(coastNoise.mul(fineCoast));
    const land = smoothstep(0.497, 0.505, elevation);
    const altitude = clamp(elevation.sub(0.5).mul(2.4), 0, 1);

    // Surface colours (linear).
    const shallow = vec3(0.012, 0.14, 0.2);
    const deep = vec3(0.003, 0.018, 0.075);
    const ocean = mix(shallow, deep, smoothstep(0.0, 0.07, float(0.5).sub(elevation)));

    const forest = vec3(0.018, 0.07, 0.016);
    const grass = vec3(0.09, 0.14, 0.035);
    const desert = vec3(0.42, 0.27, 0.12);
    const tundra = vec3(0.13, 0.11, 0.07);
    const rock = vec3(0.16, 0.12, 0.09);
    const arid = smoothstep(0.42, 0.56, s.g).oneMinus().mul(smoothstep(0.5, 0.68, lat).oneMinus());
    const terrain = mix(grass, forest, smoothstep(0.48, 0.62, s.g)).toVar();
    terrain.assign(mix(terrain, desert, arid));
    terrain.assign(mix(terrain, tundra, smoothstep(0.66, 0.8, lat)));
    terrain.assign(mix(terrain, rock, smoothstep(0.25, 0.6, altitude)));
    terrain.assign(mix(terrain, vec3(0.75), smoothstep(0.82, 1.08, altitude.add(lat.mul(0.3)))));

    const iceEdge = lat.add(s.g.sub(0.5).mul(0.16)).add(coastNoise.mul(1.5)).add(land.mul(0.025));
    const ice = smoothstep(0.875, 0.905, iceEdge);
    const albedo = mix(mix(ocean, terrain, land), vec3(0.72, 0.78, 0.84), ice);

    // Relief from the elevation gradient.
    const axis = select(abs(dir.y).lessThan(0.99), vec3(0, 1, 0), vec3(1, 0, 0));
    const t1 = normalize(cross(axis, dir));
    const t2 = cross(dir, t1);
    const step = float(0.004);
    const h0 = max(s.r, 0.5);
    const d1 = max(surface.sample(dir.add(t1.mul(step))).r, 0.5).sub(h0);
    const d2 = max(surface.sample(dir.add(t2.mul(step))).r, 0.5).sub(h0);
    const bumped = normalize(dir.sub(t1.mul(d1).add(t2.mul(d2)).mul(2.2).mul(ice.oneMinus())));

    const smoothNormal = toWorld(dir);
    const normal = toWorld(bumped);
    const view = normalize(cameraPosition.sub(positionWorld));
    const facing = dot(smoothNormal, sunDirection);
    const eclipse = moonShadowAt(positionWorld);

    // Soft terminator, warming towards sunset.
    const day = smoothstep(-0.12, 0.2, facing);
    const diffuse = saturateDot(normal, sunDirection).mul(0.92).add(day.mul(0.08)).mul(day);
    const light = mix(vec3(1.0, 0.45, 0.2), sunColor, smoothstep(-0.02, 0.24, facing)).mul(eclipse);

    // Cloud shadows fall slightly away from the Sun.
    const localSun = normalize(vec4(sunDirection, 0).mul(modelWorldMatrix).xyz);
    const under = surface.sample(rotateY(dir.add(localSun.mul(0.012)), cloudDrift.negate())).a;
    const shade = under.mul(cloudsShown).mul(0.45).oneMinus();
    const cover = surface.sample(rotateY(dir, cloudDrift.negate())).a.mul(cloudsShown);

    const color = albedo.mul(light).mul(diffuse).mul(shade).mul(1.7).toVar();

    const mirrored = saturateDot(reflect(sunDirection.negate(), smoothNormal), view);
    const glint = pow(mirrored, 260).mul(1.6).add(pow(mirrored, 26).mul(0.13));
    color.addAssign(light.mul(glint).mul(land.oneMinus()).mul(ice.oneMinus()).mul(day).mul(cover.oneMinus()));

    // Night side: city lights and a trace of skylight.
    const night = smoothstep(-0.12, 0.08, facing).oneMinus();
    const cities = s.b.mul(night).mul(land).mul(ice.oneMinus()).mul(cover.mul(0.75).oneMinus());
    color.addAssign(vec3(1.0, 0.62, 0.24).mul(cities).mul(2.6));
    color.addAssign(albedo.mul(vec3(0.008, 0.012, 0.022)));

    // Haze thickens towards the limb.
    const rim = pow(saturateDot(smoothNormal, view).oneMinus(), 2.6);
    const haze = smoothstep(-0.2, 0.35, facing).mul(eclipse);
    color.assign(mix(color, vec3(0.1, 0.34, 0.95), rim.mul(haze).mul(0.85)));

    return vec4(color, 1);
  })();

  const clouds = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const cloudNormal = normalize(positionWorld);
  const cover = surface.sample(normalize(positionLocal)).a;
  clouds.colorNode = Fn(() => {
    const facing = dot(cloudNormal, sunDirection);
    const day = smoothstep(-0.1, 0.3, facing);
    const tint = mix(vec3(1.0, 0.42, 0.18), sunColor, smoothstep(-0.02, 0.24, facing));
    const lit = tint.mul(day).mul(max(facing, 0).mul(0.75).add(0.25)).mul(moonShadowAt(positionWorld));
    return lit.mul(1.05).add(vec3(0.004, 0.006, 0.012));
  })();
  clouds.opacityNode = cover.mul(cover.mul(0.25).add(0.72));

  const atmosphere = new THREE.MeshBasicNodeMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  atmosphere.colorNode = Fn(() => {
    // Closest approach of the view ray to Earth's centre (the world origin).
    const ray = normalize(positionWorld.sub(cameraPosition));
    const closest = cameraPosition.sub(ray.mul(dot(cameraPosition, ray)));
    const height = max(length(closest).sub(1), 0);
    const glow = exp(height.div(-0.022)).mul(smoothstep(0.05, 0.08, height).oneMinus());
    const facing = dot(normalize(closest), sunDirection);
    const lit = smoothstep(-0.3, 0.35, facing).mul(moonShadowAt(closest));
    const hue = mix(vec3(1.0, 0.33, 0.08), vec3(0.16, 0.45, 1.0), smoothstep(-0.12, 0.28, facing));
    const forward = pow(saturateDot(ray, sunDirection), 24).mul(smoothstep(-0.25, 0.0, facing));
    return hue.mul(glow).mul(lit).mul(1.5).add(vec3(1.0, 0.45, 0.15).mul(glow).mul(forward).mul(3));
  })();

  const group = new THREE.Group();
  const globe = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 128), ground);
  const cloudShell = new THREE.Mesh(new THREE.SphereGeometry(1.008, 160, 112), clouds);
  group.add(globe, cloudShell);
  const air = new THREE.Mesh(new THREE.SphereGeometry(1.09, 128, 96), atmosphere);

  return {
    group,
    atmosphere: air,
    update(elapsedDays: number) {
      // The cloud layer creeps eastward relative to the ground.
      const drift = (elapsedDays * 0.35) % (Math.PI * 2);
      cloudDrift.value = drift;
      cloudShell.rotation.y = drift;
    },
    setClouds(on: boolean) {
      cloudShell.visible = on;
      cloudsShown.value = on ? 1 : 0;
    },
    async setDetail(next: EarthDetail) {
      const baked = await bakeCube(renderer, next.size, THREE.UnsignedByteType, surfaceField(next.octaves));
      surface.value = baked.texture;
      fineCoast.value = next.fineCoast ? 1 : 0;
      target.dispose();
      target = baked;
    },
  };
}
