// Particles (smoke, poofs, sparks, confetti) and skid marks.
import * as THREE from 'three';

const N = 900;
export class FX {
  constructor(scene) {
    this.scene = scene;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 4); this.size = new Float32Array(N); this.shape = new Float32Array(N);
    this.vel = new Float32Array(N * 3); this.life = new Float32Array(N); this.max = new Float32Array(N); this.grow = new Float32Array(N); this.grav = new Float32Array(N);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('shape', new THREE.BufferAttribute(this.shape, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uScale: { value: 1 } },
      vertexShader: `attribute float size; attribute vec4 color; attribute float shape; varying vec4 vC; varying float vS;
        uniform float uScale;
        void main(){ vC=color; vS=shape; vec4 mv=modelViewMatrix*vec4(position,1.); gl_PointSize=size*uScale/-mv.z; gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `varying vec4 vC; varying float vS;
        void main(){ vec2 p=gl_PointCoord-.5; float a;
          if(vS>.5){ a=step(abs(p.x),.5)*step(abs(p.y),.32); } else { a=smoothstep(.5,.05,length(p)); }
          if(a*vC.a<.01) discard; gl_FragColor=vec4(vC.rgb,a*vC.a); }`,
    });
    this.mat = m;
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false; this.points.renderOrder = 3;
    scene.add(this.points);
    this.i = 0;
    // skid marks
    const sg = new THREE.PlaneGeometry(.32, .7); sg.rotateX(-Math.PI / 2);
    this.skids = new THREE.InstancedMesh(sg, new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: .35, depthWrite: false }), 500);
    this.skids.count = 0; this.skidI = 0; this.skids.renderOrder = 1; scene.add(this.skids);
    this._o = new THREE.Object3D(); this._c = new THREE.Color();
  }
  emit(x, y, h, vx, vy, vh, col, a, size, life, opts = {}) {
    const i = this.i = (this.i + 1) % N, k = i * 3, q = i * 4; // no allocations: this runs every frame for sparks
    this.pos[k] = x; this.pos[k + 1] = h; this.pos[k + 2] = -y; this.vel[k] = vx; this.vel[k + 1] = vh; this.vel[k + 2] = -vy;
    this._c.set(col); this.col[q] = this._c.r; this.col[q + 1] = this._c.g; this.col[q + 2] = this._c.b; this.col[q + 3] = a;
    this.size[i] = size; this.life[i] = life; this.max[i] = life; this.grow[i] = opts.grow ?? 1.5; this.grav[i] = opts.grav ?? 0;
    const sh = opts.square ? 1 : 0; if (this.shape[i] !== sh) { this.shape[i] = sh; this.points.geometry.attributes.shape.needsUpdate = true; }
  }
  poof(x, y, r, col, n) { for (let k = 0; k < n; k++) { const a = Math.random() * 6.28, s = 1 + Math.random() * 3; this.emit(x + Math.cos(a) * r * .5, y + Math.sin(a) * r * .5, .5 + Math.random(), Math.cos(a) * s, Math.sin(a) * s, 1 + Math.random() * 2, col, .9, 2 + Math.random() * 2, .7 + Math.random() * .4, { grow: 2.5 }); } }
  puff(x, y, h, col, n) { for (let k = 0; k < n; k++) this.emit(x, y, h + .3, (Math.random() - .5), (Math.random() - .5), .8, col, .5, 1.6, 1.1, { grow: 3 }); }
  sparks(x, y, n) { for (let k = 0; k < n; k++) { const a = Math.random() * 6.28, s = 4 + Math.random() * 6; this.emit(x, y, .7, Math.cos(a) * s, Math.sin(a) * s, 2 + Math.random() * 4, Math.random() < .5 ? 0xffd23f : 0xffffff, 1, .45, .45, { grow: -.6, grav: 14 }); } }
  // drift sparks under a rear wheel (col: white -> blue -> orange as the drift charges)
  driftSpark(x, y, col) { const a = Math.random() * 6.28; this.emit(x, y, .25, Math.cos(a) * 2.5, Math.sin(a) * 2.5, 1.5 + Math.random() * 2, col, 1, .5, .28, { grow: -.8, grav: 9 }); }
  // small confetti burst + dust ring for a snap park
  snap(x, y, big) {
    const cols = [0xffd23f, 0xff4d4d, 0x2fd27a, 0x1f4fd8, 0xffffff];
    for (let k = 0; k < (big ? 60 : 14); k++) { const a = Math.random() * 6.28, s = 2 + Math.random() * 4; this.emit(x, y, 1.2, Math.cos(a) * s, Math.sin(a) * s, 5 + Math.random() * 5, cols[k % cols.length], 1, .55, 1.6 + Math.random(), { grow: 0, grav: 9, square: true }); }
    for (let k = 0; k < 14; k++) { const a = k / 14 * 6.28; this.emit(x + Math.cos(a) * 2, y + Math.sin(a) * 2, .3, Math.cos(a) * 4, Math.sin(a) * 4, .5, 0xcfc6b0, .7, 1.4, .6, { grow: 3 }); }
  }
  // tiny gold sparkle for a coin pickup
  sparkle(x, y) { for (let k = 0; k < 6; k++) { const a = Math.random() * 6.28; this.emit(x, y, 1.1, Math.cos(a) * 2.5, Math.sin(a) * 2.5, 2 + Math.random() * 2, k % 2 ? 0xffe14d : 0xffffff, 1, .5, .4, { grow: -.6, grav: 4 }); } }
  confetti(x, y) {
    const cols = [0xffd23f, 0xff4d4d, 0x2fd27a, 0x1f4fd8, 0xff7fbf, 0xffffff];
    for (let k = 0; k < 260; k++) { const a = Math.random() * 6.28, s = 2 + Math.random() * 7; this.emit(x, y, 2, Math.cos(a) * s, Math.sin(a) * s, 8 + Math.random() * 10, cols[k % cols.length], 1, .8, 3.5 + Math.random() * 2, { grow: 0, grav: 7, square: true }); }
  }
  skid(c) {
    const o = this._o, fx = Math.cos(c.h), fy = Math.sin(c.h), back = c.L * .32, side = c.W * .38;
    for (const s of [-1, 1]) {
      const x = c.x - fx * back - fy * side * s, y = c.y - fy * back + fx * side * s;
      o.position.set(x, .045, -y); o.rotation.set(0, c.h + Math.PI / 2, 0); o.updateMatrix();
      this.skids.setMatrixAt(this.skidI, o.matrix); this.skidI = (this.skidI + 1) % 500; this.skids.count = Math.max(this.skids.count, this.skidI);
    }
    this.skids.instanceMatrix.needsUpdate = true;
  }
  update(dt) {
    this.mat.uniforms.uScale.value = innerHeight * 1.2 * Math.min(2, devicePixelRatio || 1) / 2;
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) { if (this.col[i * 4 + 3]) this.col[i * 4 + 3] = 0; continue; }
      this.life[i] -= dt; const k = i * 3;
      this.vel[k + 1] -= this.grav[i] * dt;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      if (this.pos[k + 1] < .05) { this.pos[k + 1] = .05; this.vel[k + 1] *= -.3; this.vel[k] *= .7; this.vel[k + 2] *= .7; }
      const drag = this.grav[i] ? .995 : .94; this.vel[k] *= drag; this.vel[k + 2] *= drag;
      this.size[i] = Math.max(.05, this.size[i] + this.grow[i] * dt);
      const f = this.life[i] / this.max[i]; this.col[i * 4 + 3] = Math.min(this.col[i * 4 + 3], f < .3 ? f / .3 : 1);
      if (this.life[i] <= 0) this.col[i * 4 + 3] = 0;
    }
    const g = this.points.geometry; g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = g.attributes.size.needsUpdate = true;
  }
}
