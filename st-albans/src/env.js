// Sky, sun/moon lighting, fog, clouds, precipitation, shared shader uniforms.
import * as THREE from 'three';
import { clamp, lerp, smooth } from './util.js';
import { sunPosition, moonPosition, moonIllumination, dirFromAzAlt } from './world.js';

// ------------------------------------------------------------------ shared uniforms
export const U = {
  uTime: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunCol: { value: new THREE.Color(1, 1, 1) },
  uNight: { value: 0 },
  uWet: { value: 0 },
  uRain: { value: 0 },
  uFrost: { value: 0 },
  uSnow: { value: 0 },
  uFogBase: { value: 12 },
  uFogFall: { value: 30 },
  uFogSun: { value: new THREE.Color(1, 0.9, 0.7) },
  uLeaf: { value: 0.3 },
  uAutumn: { value: 0.8 },
  uWind: { value: new THREE.Vector2(1, 0.3) },
  uBData: { value: null },
  uBDataW: { value: 256 },
  uSkyAmb: { value: new THREE.Color(0.5, 0.55, 0.6) },
  uXmas: { value: 0 },
  uSimMin: { value: 0 },
};

// global fog chunks: exponential height fog with sun in-scatter (valley mist)
THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
varying vec3 vFogWP;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
{
  vec4 fwp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  fwp = instanceMatrix * fwp;
  #endif
  fwp = modelMatrix * fwp;
  vFogWP = fwp.xyz;
}
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
uniform vec3 fogColor;
uniform float fogDensity;
uniform float uFogBase;
uniform float uFogFall;
uniform vec3 uFogSun;
uniform vec3 uSunDir;
varying vec3 vFogWP;
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
{
  vec3 fv = vFogWP - cameraPosition;
  float fd = length(fv);
  vec3 fdir = fv / max(fd, 1e-3);
  float a = fogDensity * exp(-(cameraPosition.y - uFogBase) / uFogFall);
  float b = fdir.y * fd / uFogFall;
  float amt = abs(b) > 1e-3 ? a * fd * (1.0 - exp(-b)) / b : a * fd;
  amt = 1.0 - exp(-max(amt, 0.0));
  float s = pow(max(dot(fdir, uSunDir), 0.0), 6.0);
  vec3 fc = mix(fogColor, uFogSun, s * 0.8);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, clamp(amt, 0.0, 1.0));
}
#endif`;

// Attach shared uniforms to a material's shader + optional custom patch
let patchId = 0;
export function patch(mat, fn) {
  const prev = mat.onBeforeCompile;
  const key = 'p' + (++patchId) + (fn ? fn.toString().length : 0);
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = (sh, r) => {
    for (const k in U) sh.uniforms[k] = U[k];
    if (prev) prev(sh, r);
    if (fn) fn(sh, r);
  };
  return mat;
}

// GLSL noise library injected into custom shaders
export const GLSL_NOISE = `
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float h31(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); vec2 u=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),u.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x), u.y); }
float fbm2(vec2 p){ float s=0., a=.5; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=p*2.03+17.1; a*=.5; } return s/.9375; }
`;

// ------------------------------------------------------------------ sky dome
const skyVert = `
varying vec3 vDir;
void main(){
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = wp.xyz - cameraPosition;
  gl_Position = projectionMatrix * viewMatrix * wp;
  gl_Position.z = gl_Position.w;
}`;
const skyFrag = `
varying vec3 vDir;
uniform vec3 sunDir;
uniform vec3 moonDir;
uniform float moonPhase;  // 0..1 (0.5 full)
uniform float moonFrac;
uniform float turbidity;
uniform float rayleigh;
uniform float overcast;
uniform float cloudCover;
uniform float cloudDark;
uniform vec2 cloudOff;
uniform float time;
uniform float night;
uniform float glow;      // light pollution
uniform vec3 overcastCol;
uniform float starAmt;
${GLSL_NOISE}
const float pi = 3.141592653589793;
const vec3 totalRayleigh = vec3(5.804542996261093E-6, 1.3562911419845635E-5, 3.0265902468824876E-5);
const vec3 MieConst = vec3(1.8399918514433978E14, 2.7798023919660528E14, 4.0790479543861094E14);
float rayleighPhase(float c){ return 0.05968310365946075*(1.0+c*c); }
float hgPhase(float c, float g){ float g2=g*g; return 0.07957747154594767*((1.0-g2)/pow(1.0-2.0*g*c+g2,1.5)); }
vec3 preetham(vec3 dir, vec3 sd){
  vec3 up = vec3(0,1,0);
  float zc = clamp(dot(sd, up), -1.0, 1.0);
  float sunE = 1000.0 * max(0.0, 1.0 - exp(-((1.6110731556870734 - acos(zc)) / 1.5)));
  float sunfade = 1.0 - clamp(1.0 - exp(sd.y * 400.0 / 450000.0 * 1000.0), 0.0, 1.0);
  float rc = rayleigh - (1.0 - sunfade);
  vec3 betaR = totalRayleigh * rc;
  vec3 betaM = 0.434 * (0.2 * turbidity) * 10E-18 * MieConst * 0.005;
  float za = acos(max(0.0, dot(up, dir)));
  float inv = 1.0 / (cos(za) + 0.15 * pow(93.885 - za * 180.0 / pi, -1.253));
  vec3 Fex = exp(-(betaR * 8.4E3 * inv + betaM * 1.25E3 * inv));
  float ct = dot(dir, sd);
  vec3 bRT = betaR * rayleighPhase(ct * 0.5 + 0.5);
  vec3 bMT = betaM * hgPhase(ct, 0.8);
  vec3 Lin = pow(sunE * ((bRT + bMT) / (betaR + betaM)) * (1.0 - Fex), vec3(1.5));
  Lin *= mix(vec3(1.0), pow(sunE * ((bRT + bMT) / (betaR + betaM)) * Fex, vec3(0.5)), clamp(pow(1.0 - dot(up, sd), 5.0), 0.0, 1.0));
  vec3 L0 = vec3(0.1) * Fex;
  float disk = smoothstep(0.99995, 0.99997, ct);
  L0 += sunE * 19000.0 * Fex * disk * (1.0 - overcast);
  vec3 c = (Lin + L0) * 0.04 + vec3(0.0, 0.0003, 0.00075);
  return pow(c, vec3(1.0 / (1.2 + 1.2 * sunfade)));
}
void main(){
  vec3 dir = normalize(vDir);
  vec3 d2 = dir; d2.y = max(d2.y, 0.0); d2 = normalize(d2 + vec3(0, 0.0001, 0));
  vec3 col = preetham(d2, sunDir) * 0.62;
  // night sky
  float horizon = pow(1.0 - max(dir.y, 0.0), 3.0);
  vec3 nightCol = mix(vec3(0.004, 0.007, 0.018), vec3(0.018, 0.022, 0.035), horizon);
  nightCol += vec3(0.085, 0.062, 0.042) * glow * pow(1.0 - max(dir.y, 0.0), 5.0); // London/town skyglow
  col = mix(col, nightCol, night);
  // stars
  if (dir.y > 0.0 && starAmt > 0.01) {
    vec3 sp = dir * 420.0;
    vec3 cell = floor(sp);
    float h = h31(cell);
    if (h > 0.9965) {
      vec3 f = fract(sp) - 0.5;
      float s = smoothstep(0.18, 0.0, length(f)) * (0.4 + 0.6 * sin(time * (2.0 + h * 9.0) + h * 40.0) * 0.5 + 0.3);
      col += vec3(0.8, 0.85, 1.0) * s * starAmt * smoothstep(0.0, 0.25, dir.y) * (h - 0.9965) * 280.0;
    }
  }
  // moon
  float md = dot(dir, moonDir);
  if (md > 0.99990) {
    vec3 mx = normalize(cross(moonDir, vec3(0,1,0)));
    vec3 my = cross(mx, moonDir);
    vec2 uv = vec2(dot(dir, mx), dot(dir, my)) / 0.0125;
    float r = length(uv);
    if (r < 1.0) {
      float z = sqrt(1.0 - r * r);
      float ph = (moonPhase - 0.5) * 2.0 * pi; // terminator
      vec3 n = vec3(uv, z);
      vec3 l = vec3(sin(ph), 0.0, -cos(ph));
      float lit = smoothstep(-0.05, 0.1, dot(n, -l));
      float maria = 0.75 + 0.25 * fbm2(uv * 3.0 + 4.0);
      vec3 mc = vec3(0.95, 0.93, 0.86) * maria * (0.03 + lit) * mix(1.4, 0.25, 1.0 - night);
      col = mix(col, mc, smoothstep(1.0, 0.96, r) * (1.0 - cloudCover * 0.9));
    }
  }
  col += vec3(0.6, 0.62, 0.7) * pow(max(md, 0.0), 800.0) * 0.08 * night * moonFrac;
  // overcast base
  float lum = mix(0.62, 0.02, night);
  vec3 oc = overcastCol * lum * (0.75 + 0.35 * dir.y);
  oc += vec3(0.12, 0.085, 0.06) * glow * night * (0.6 + 0.4 * (1.0 - dir.y));
  col = mix(col, oc, overcast);
  // cloud layer
  if (dir.y > 0.0) {
    vec2 p = dir.xz / (dir.y + 0.08) * 1.6 + cloudOff;
    float n = fbm2(p * 0.9) * 0.65 + fbm2(p * 3.1 + 7.0) * 0.35;
    float cov = cloudCover;
    float c = smoothstep(1.0 - cov - 0.05, 1.0 - cov + 0.35, n);
    float thick = smoothstep(1.0 - cov, 1.0, n);
    float sunLit = pow(max(dot(dir, sunDir), 0.0), 4.0);
    vec3 sunc = mix(vec3(1.0, 0.55, 0.3), vec3(1.0), smoothstep(0.0, 0.3, sunDir.y));
    sunc = mix(sunc, vec3(0.9, 0.9, 0.92), overcast * 0.8);
    vec3 cl = mix(vec3(0.9, 0.92, 0.96), vec3(0.45, 0.47, 0.52), thick * (0.5 + cloudDark));
    cl *= sunc * max(sunDir.y + 0.1, 0.0) * 1.3 + 0.08;
    cl += sunc * sunLit * (1.0 - thick) * 0.6 * max(sunDir.y + 0.15, 0.0);
    vec3 nightCl = vec3(0.02, 0.022, 0.03) + vec3(0.13, 0.095, 0.065) * glow * (0.5 + thick);
    cl = mix(cl, nightCl, night);
    c *= smoothstep(0.0, 0.12, dir.y);
    col = mix(col, cl, c * 0.95);
  }
  // below horizon: ground haze colour
  if (dir.y < 0.0) col = mix(col, col * 0.6, smoothstep(0.0, -0.2, dir.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Environment {
  constructor(renderer, scene, world) {
    this.renderer = renderer; this.scene = scene; this.world = world;
    this.lat = world.meta.lat0; this.lon = world.meta.lon0;

    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false,
      uniforms: {
        sunDir: { value: new THREE.Vector3(0, 1, 0) }, moonDir: { value: new THREE.Vector3(0, 1, 0) },
        moonPhase: { value: 0.5 }, moonFrac: { value: 1 }, turbidity: { value: 3 }, rayleigh: { value: 1.2 },
        overcast: { value: 0 }, cloudCover: { value: 0.4 }, cloudDark: { value: 0.2 }, cloudOff: { value: new THREE.Vector2() },
        time: { value: 0 }, night: { value: 0 }, glow: { value: 1 }, overcastCol: { value: new THREE.Color(0.72, 0.75, 0.79) },
        starAmt: { value: 1 },
      },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    // sky scene for environment reflections
    this.envScene = new THREE.Scene();
    this.envSky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), this.skyMat);
    this.envScene.add(this.envSky);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = null;
    this.lastEnvKey = '';
    this.lastEnvT = -1e9;

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.6;
    this.sun.shadow.camera.near = 10; this.sun.shadow.camera.far = 3000;
    scene.add(this.sun); scene.add(this.sun.target);
    this.moon = new THREE.DirectionalLight(0x9fb3d9, 0.0);
    scene.add(this.moon); scene.add(this.moon.target);
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x5a5040, 0.8);
    scene.add(this.hemi);

    scene.fog = new THREE.FogExp2(0xb8c4cf, 0.0004);

    this.sunDir = new THREE.Vector3(); this.moonDir = new THREE.Vector3();
    this.state = {};
    this.shadowSize = 300;
  }

  setShadowQuality(q) {
    const s = q === 'high' ? 4096 : q === 'med' ? 2048 : 1024;
    this.renderer.shadowMap.type = q === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.sun.castShadow = q !== 'off';
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.sun.shadow.mapSize.set(s, s);
  }

  // weather: {cloud, overcast, rain, fog, wind, windDir, temp, snow}
  update(simMs, weather, focus, camDist, realT) {
    const sp = sunPosition(simMs, this.lat, this.lon);
    const mp = moonPosition(simMs, this.lat, this.lon);
    const mi = moonIllumination(simMs);
    const sd = dirFromAzAlt(sp.azimuth, sp.altitude, [0, 0, 0]);
    const md = dirFromAzAlt(mp.azimuth, mp.altitude, [0, 0, 0]);
    this.sunDir.set(sd[0], sd[1], sd[2]);
    this.moonDir.set(md[0], md[1], md[2]);
    const alt = sp.altitude * 180 / Math.PI;
    this.sunAlt = alt;
    // night factor: 0 above +4deg, 1 below -12deg
    const night = smooth(4, -12, alt);
    const twilight = smooth(-12, 0, alt) * smooth(10, 0, alt);
    const oc = clamp(weather.overcast, 0, 1);
    const sm = this.skyMat.uniforms;
    sm.sunDir.value.copy(this.sunDir);
    sm.moonDir.value.copy(this.moonDir);
    sm.moonPhase.value = mi.phase; sm.moonFrac.value = mi.fraction;
    sm.turbidity.value = 2.5 + oc * 6 + weather.fog * 4;
    sm.overcast.value = oc;
    sm.cloudCover.value = clamp(weather.cloud, 0, 1);
    sm.cloudDark.value = clamp(weather.rain * 1.5 + oc * 0.4, 0, 1);
    sm.cloudOff.value.set(realT * 0.004 * weather.wind * Math.cos(weather.windDir), realT * 0.004 * weather.wind * Math.sin(weather.windDir));
    sm.time.value = realT;
    sm.night.value = night;
    sm.starAmt.value = (1 - oc) * (1 - weather.cloud * 0.7) * night;
    sm.glow.value = 0.6 + oc * 0.8;
    const ocCol = new THREE.Color().setRGB(0.68, 0.71, 0.75).lerp(new THREE.Color(0.42, 0.44, 0.47), clamp(weather.rain * 1.4, 0, 1));
    sm.overcastCol.value.copy(ocCol);

    // sun light colour by altitude
    const sunCol = new THREE.Color();
    const t = clamp(alt / 25, 0, 1);
    sunCol.setRGB(1.0, lerp(0.52, 0.94, t), lerp(0.28, 0.86, t));
    const sunVis = smooth(-1.5, 3, alt);
    const direct = sunVis * (1 - oc * 0.88) * (1 - weather.fog * 0.6) * (1 - weather.cloud * 0.25);
    this.sun.intensity = 2.7 * direct;
    this.sun.color.copy(sunCol);
    this.sun.castShadow = this.shadowsOn !== false && direct > 0.05;
    U.uSunDir.value.copy(this.sunDir);
    U.uSunCol.value.copy(sunCol).multiplyScalar(direct);

    // moon light
    const moonUp = smooth(-2, 8, mp.altitude * 180 / Math.PI);
    this.moon.intensity = 0.25 * moonUp * mi.fraction * night * (1 - oc * 0.85);
    this.moon.position.copy(focus).addScaledVector(this.moonDir, 1000);
    this.moon.target.position.copy(focus);

    // hemisphere ambient
    const dayAmb = lerp(0.62, 1.05, oc) * smooth(-8, 10, alt);
    const nightAmb = 0.05 + 0.035 * oc; // skyglow lit nights in the home counties
    this.hemi.intensity = Math.max(dayAmb, nightAmb) * (1 - weather.rain * 0.25);
    const skyC = new THREE.Color().setRGB(0.62, 0.72, 0.9).lerp(new THREE.Color(0.75, 0.77, 0.8), oc);
    skyC.lerp(new THREE.Color(0.25, 0.3, 0.5), night);
    if (twilight > 0) skyC.lerp(new THREE.Color(0.85, 0.55, 0.45), twilight * 0.35 * (1 - oc));
    this.hemi.color.copy(skyC);
    this.hemi.groundColor.setRGB(0.36, 0.32, 0.26).lerp(new THREE.Color(0.12, 0.1, 0.09), night);
    U.uSkyAmb.value.copy(skyC).multiplyScalar(this.hemi.intensity);

    // fog
    const fogDay = new THREE.Color().setRGB(0.70, 0.76, 0.83).lerp(new THREE.Color(0.72, 0.74, 0.76), oc);
    if (twilight > 0) fogDay.lerp(new THREE.Color(0.78, 0.6, 0.5), twilight * 0.4 * (1 - oc));
    const fogNight = new THREE.Color(0.022, 0.024, 0.032).lerp(new THREE.Color(0.055, 0.045, 0.036), oc);
    const fogC = fogDay.lerp(fogNight, night);
    fogC.multiplyScalar(1 - weather.rain * 0.25);
    this.scene.fog.color.copy(fogC);
    const baseDens = 0.00028 + oc * 0.0004 + weather.rain * 0.0012 + weather.fog * 0.008 + (weather.snow || 0) * 0.0009;
    this.scene.fog.density = baseDens;
    U.uFogBase.value = 8 + (1 - weather.fog) * 30;      // mist pools in the Ver valley
    U.uFogFall.value = 18 + (1 - weather.fog) * 60;
    U.uFogSun.value.copy(sunCol).multiplyScalar(direct * 0.9 + 0.1).lerp(fogC, 0.4 + night * 0.6);

    U.uNight.value = night;

    // shadow frustum around focus
    const s = clamp(camDist * 0.85, 90, 900);
    this.shadowSize = s;
    const cam = this.sun.shadow.camera;
    cam.left = -s; cam.right = s; cam.top = s; cam.bottom = -s; cam.updateProjectionMatrix();
    // texel snapping to avoid shimmering
    const texel = (2 * s) / this.sun.shadow.mapSize.x;
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, focus.y, fz);
    this.sun.position.set(fx, focus.y, fz).addScaledVector(this.sunDir.y > 0.02 ? this.sunDir : new THREE.Vector3(0, 1, 0), 1500);
    this.sun.shadow.bias = -0.0002 - s * 0.0000006;

    // exposure (eye adaptation)
    this.exposure = lerp(1.0, 1.3, night) * lerp(1, 1.08, oc);

    // env map refresh
    const key = Math.round(alt * 2) + ':' + Math.round(oc * 10) + ':' + Math.round(weather.rain * 10) + ':' + Math.round(night * 10);
    if (key !== this.lastEnvKey && realT - this.lastEnvT > 0.6) {
      this.lastEnvKey = key; this.lastEnvT = realT;
      const prevStars = sm.starAmt.value; sm.starAmt.value = 0;
      const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 200);
      sm.starAmt.value = prevStars;
      if (this.envRT) this.envRT.dispose();
      this.envRT = rt;
      this.scene.environment = rt.texture;
      this.scene.environmentIntensity = lerp(1.0, 0.25, night);
    }
    this.sky.position.copy(focus).setY(0);
    this.state = { alt, night, twilight, direct };
  }
}

// ------------------------------------------------------------------ precipitation (GPU particles around camera)
export class Precip {
  constructor(scene) {
    const N = 16000;
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 2 * 3);
    const seed = new Float32Array(N * 2 * 4);
    for (let i = 0; i < N; i++) {
      const x = Math.random(), y = Math.random(), z = Math.random(), r = Math.random();
      for (let k = 0; k < 2; k++) {
        pos[(i * 2 + k) * 3 + 0] = 0; pos[(i * 2 + k) * 3 + 1] = k; pos[(i * 2 + k) * 3 + 2] = 0;
        seed.set([x, y, z, r], (i * 2 + k) * 4);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: {
        uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uInt: { value: 0 }, uSnow: { value: 0 },
        uWindV: { value: new THREE.Vector2() }, uCol: { value: new THREE.Color(0.7, 0.75, 0.8) },
      },
      vertexShader: `
        attribute vec4 seed; uniform vec3 uCam; uniform float uT; uniform float uInt; uniform float uSnow; uniform vec2 uWindV;
        varying float vA;
        void main(){
          float box = 46.0;
          float fall = mix(9.5, 1.1, uSnow);
          vec3 p;
          p.x = seed.x * box; p.z = seed.z * box;
          p.y = seed.y * box - uT * fall * (0.85 + 0.3 * seed.w);
          vec2 drift = uWindV * uT + (uSnow > 0.5 ? vec2(sin(uT*1.3+seed.w*20.), cos(uT*1.1+seed.w*13.)) * 0.6 : vec2(0));
          p.xz += drift;
          p = mod(p - (uCam - box*0.5), box) + (uCam - box*0.5);
          float len = mix(0.55, 0.035, uSnow);
          vec3 vel = normalize(vec3(uWindV.x, -fall, uWindV.y));
          p += vel * len * position.y;
          vA = step(seed.w, uInt) * (1.0 - smoothstep(box*0.3, box*0.5, length(p - uCam)));
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          gl_PointSize = 2.0;
        }`,
      fragmentShader: `uniform vec3 uCol; uniform float uSnow; varying float vA;
        void main(){ if (vA < 0.01) discard; gl_FragColor = vec4(uCol, vA * mix(0.33, 0.9, uSnow)); }`,
    });
    this.lines = new THREE.LineSegments(g, this.mat);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 5;
    scene.add(this.lines);
  }
  update(cam, realT, weather, night) {
    const u = this.mat.uniforms;
    u.uCam.value.copy(cam.position);
    u.uT.value = realT;
    const intensity = Math.max(weather.rain, weather.snow || 0);
    u.uInt.value = intensity;
    u.uSnow.value = (weather.snow || 0) > weather.rain ? 1 : 0;
    u.uWindV.value.set(Math.cos(weather.windDir) * weather.wind * 0.35, Math.sin(weather.windDir) * weather.wind * 0.35);
    const b = 0.75 - night * 0.55;
    u.uCol.value.setRGB(b, b * 1.03, b * 1.08);
    this.lines.visible = intensity > 0.01;
  }
}
