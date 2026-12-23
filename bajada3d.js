// BAJADA.EXE's 3D world, rendered by three.js into a texture that the room's
// CRT shows. Dusk on a high coast road in Asturias: the sun just touching the
// sea, cliffs dropping to the water on the right, eucalyptus and pines inland,
// a guardrail, oncoming cars, Pelayo ahead, the town's lights at the bottom.
// The race itself lives in bajada.js; this file only draws it.
import * as THREE from 'three';

const M = 1 / 400;             // bajada.js world units -> metres (a segment is half a metre; top speed ~130 km/h)
const HALF = 4;                // half the road's width, metres
const TURN = 0.0032;           // heading change per segment per unit of curve, radians

function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function makeView(api) {
  const { course, SEG } = api;
  const segs = course.segs, N = segs.length;
  const r = rng(1979);

  // ---- the centreline: position, heading and height of every segment start ----
  const P = new Array(N + 1);
  {
    let x = 0, z = 0, h = 0;
    for (let i = 0; i <= N; i++) {
      const s = segs[Math.min(i, N - 1)];
      const y = (i < N ? s.p1.y : segs[N - 1].p2.y) * M;
      P[i] = { x, z, y, h };
      h += s.curve * TURN;
      x += Math.sin(h) * SEG * M; z -= Math.cos(h) * SEG * M;
    }
  }
  const seaY = Math.min(...P.map(p => p.y)) - 3;
  const at = (s) => {                        // a point on the road at distance s (bajada units)
    const f = Math.max(0, Math.min(N - 1e-3, s / SEG)), i = Math.floor(f), k = f - i;
    const a = P[i], b = P[i + 1];
    const h = a.h + (b.h - a.h) * k;
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, h, fx: Math.sin(h), fz: -Math.cos(h), rx: Math.cos(h), rz: Math.sin(h) };
  };
  const place = (o, s, lat, up = 0) => { const p = at(s); o.position.set(p.x + p.rx * lat, p.y + up, p.z + p.rz * lat); o.rotation.set(0, -p.h, 0); return p; };

  const scene = new THREE.Scene();
  const sunDir = new THREE.Vector3(0.75, 0.035, -0.66).normalize();
  const HORIZON = new THREE.Color(0xd8885a), ZENITH = new THREE.Color(0x0e1230);

  // ---- sky: a dusk gradient with the low sun; also lights the scene through an env map ----
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: sunDir }, hor: { value: HORIZON }, zen: { value: ZENITH } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }',
    fragmentShader: `
      uniform vec3 sun; uniform vec3 hor; uniform vec3 zen; varying vec3 vD;
      void main(){
        float y = max(vD.y, -0.02);
        vec3 mid = vec3(0.32, 0.15, 0.28);
        vec3 c = mix(hor, mid, smoothstep(0.0, 0.18, y));
        c = mix(c, zen, smoothstep(0.12, 0.6, y));
        float d = max(dot(normalize(vD), sun), 0.0);
        c += vec3(1.0, 0.55, 0.25) * pow(d, 8.0) * 0.6 + vec3(1.0, 0.7, 0.4) * pow(d, 90.0) * 1.2;
        c += vec3(1.0, 0.85, 0.6) * smoothstep(0.9993, 0.9996, d) * 6.0;   // the sun's disc
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(2000, 32, 16), skyMat);
  sky.frustumCulled = false;
  scene.add(sky);
  scene.fog = new THREE.Fog(new THREE.Color(0x6a4a5a).multiplyScalar(0.55), 90, 900);

  // ---- road ribbon: asphalt with lines, curbs, verges, inland hills and the cliff to the sea ----
  const asphalt = canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#4a464c'; g.fillRect(0, 0, w, h);
    const R = rng(7);
    for (let i = 0; i < 9000; i++) { const v = 50 + R() * 60; g.fillStyle = `rgba(${v},${v},${v + 6},.35)`; g.fillRect(R() * w, R() * h, 1.5, 1.5); }
    g.fillStyle = 'rgba(30,28,32,.35)'; for (let i = 0; i < 8; i++) g.fillRect(w * (0.2 + R() * 0.6), R() * h, 3, 60 + R() * 120);  // crack seal
    g.fillStyle = '#e8e2d2'; g.fillRect(8, 0, 6, h); g.fillRect(w - 14, 0, 6, h);      // edge lines
    g.fillRect(w / 2 - 3, 0, 6, h * 0.45);                                             // dashed centre
  });
  asphalt.repeat.set(1, 1);
  const roadGeo = new THREE.BufferGeometry();
  const terrGeo = new THREE.BufferGeometry();
  const curbGeo = new THREE.BufferGeometry();
  {
    // the road: a strip with u across and v along
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const p = P[i], rx = Math.cos(p.h), rz = Math.sin(p.h), v = i * SEG * M / 14;
      pos.push(p.x - rx * HALF, p.y, p.z - rz * HALF, p.x + rx * HALF, p.y, p.z + rz * HALF);
      uv.push(0, v, 1, v);
      if (i < N) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    roadGeo.setIndex(idx); roadGeo.computeVertexNormals();

    // the land on both sides: a cross-section swept along the road, low-poly with vertex colours
    const prof = (i) => {
      const p = P[i], d = i * SEG * M, drop = seaY - p.y, n1 = Math.sin(d * 0.05) * 3 + Math.sin(d * 0.013) * 6, n2 = Math.sin(d * 0.09 + 1) * 2;
      return [
        [-90, 28 + n1 * 2, 0x3a4a34], [-48, 18 + n1, 0x44583a], [-24, 7 + n2, 0x4f6a3e], [-11, 1.6, 0x5d7442], [-5.6, -0.25, 0x6b6a4a], [-4.8, 0, 0x707070],
        [4.8, 0, 0x707070], [6.4, 0.05, 0x5f7a44], [7.4, -0.4, 0x5c6b45],
        [12, Math.max(drop, -9 + n2), 0x6e6457], [22, Math.max(drop, drop * 0.55 + n1), 0x5d544b], [34, drop + 1, 0x4b4744], [60, drop - 2, 0x3c3a3a],
      ];
    };
    const tp = [], tc = [], ti = [], col = new THREE.Color();
    const K = prof(0).length;
    for (let i = 0; i <= N; i++) {
      const p = P[i], rx = Math.cos(p.h), rz = Math.sin(p.h);
      prof(i).forEach(([off, up, c]) => {
        tp.push(p.x + rx * off, p.y + up, p.z + rz * off);
        col.setHex(c).multiplyScalar(0.92 + r() * 0.16); tc.push(col.r, col.g, col.b);
      });
      if (i < N) for (let j = 0; j < K - 1; j++) {
        if (j === 5) continue;                               // the road's own strip
        const a = i * K + j, b = a + K;
        ti.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    terrGeo.setAttribute('position', new THREE.Float32BufferAttribute(tp, 3));
    terrGeo.setAttribute('color', new THREE.Float32BufferAttribute(tc, 3));
    terrGeo.setIndex(ti); terrGeo.computeVertexNormals();

    // red and white curbs, in blocks of three segments
    const cp = [], cc = [], red = new THREE.Color(0xb8382f), white = new THREE.Color(0xe2ddd0);
    for (let i = 0; i < N; i++) {
      const c = Math.floor(i / 4) % 2 ? red : white;
      for (const side of [-1, 1]) {
        const a = P[i], b = P[i + 1];
        const q = (p, off, up) => [p.x + Math.cos(p.h) * off * side, p.y + up, p.z + Math.sin(p.h) * off * side];
        const v = [q(a, HALF, 0.02), q(a, HALF + 0.8, 0.08), q(b, HALF, 0.02), q(b, HALF + 0.8, 0.08)];
        const tri = side > 0 ? [0, 1, 2, 1, 3, 2] : [0, 2, 1, 1, 2, 3];
        for (const t of tri) { cp.push(...v[t]); cc.push(c.r, c.g, c.b); }
      }
    }
    curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
    curbGeo.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
    curbGeo.computeVertexNormals();
  }
  const road = new THREE.Mesh(roadGeo, new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.82, metalness: 0 }));
  const terrain = new THREE.Mesh(terrGeo, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1 }));
  const curbs = new THREE.Mesh(curbGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
  road.receiveShadow = terrain.receiveShadow = curbs.receiveShadow = true;
  scene.add(road, terrain, curbs);

  // ---- the sea, far below at first, close by in town ----
  const waves = canvasTex(256, 256, (g, w, h) => {
    const img = g.createImageData(w, h), R = rng(3);
    const hgt = new Float32Array(w * h);
    for (let k = 0; k < 40; k++) {
      const fx = (1 + (R() * 6) | 0) * 2 * Math.PI / w, fy = (1 + (R() * 6) | 0) * 2 * Math.PI / h, ph = R() * 6.28, a = 1 / (1 + k * 0.3);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) hgt[y * w + x] += a * Math.sin(x * fx * (k % 5 + 1) + y * fy * ((k * 3) % 4 + 1) + ph);
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = hgt[y * w + (x + 1) % w] - hgt[y * w + x], dy = hgt[((y + 1) % h) * w + x] - hgt[y * w + x], i = (y * w + x) * 4;
      img.data[i] = 128 + dx * 40; img.data[i + 1] = 128 + dy * 40; img.data[i + 2] = 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  }, false);
  waves.repeat.set(60, 60);
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000), new THREE.MeshStandardMaterial({ color: 0x1a2740, roughness: 0.18, metalness: 0.9, normalMap: waves, normalScale: new THREE.Vector2(0.35, 0.35) }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = seaY;
  scene.add(sea);

  // ---- light: the low sun, the dusk sky, and the sky as an environment ----
  const sun = new THREE.DirectionalLight(0xffa560, 1.7);
  sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 120 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(0x5a5590, 0x3a2e26, 0.45));

  // ---- guardrail on the sea side, trees inland, lamp posts and houses in town, the finish ----
  const railGeo = new THREE.BufferGeometry();
  {
    const p3 = [];
    for (let i = 0; i < N; i++) {
      const a = P[i], b = P[i + 1], off = HALF + 1.3;
      const q = (p, up) => [p.x + Math.cos(p.h) * off, p.y + up, p.z + Math.sin(p.h) * off];
      const v = [q(a, 0.45), q(a, 0.8), q(b, 0.45), q(b, 0.8)];
      for (const t of [0, 2, 1, 1, 2, 3, 0, 1, 2, 1, 3, 2]) p3.push(...v[t]);
    }
    railGeo.setAttribute('position', new THREE.Float32BufferAttribute(p3, 3)); railGeo.computeVertexNormals();
  }
  scene.add(new THREE.Mesh(railGeo, new THREE.MeshStandardMaterial({ color: 0xaab0b6, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide })));
  const dummy = new THREE.Object3D();
  function instances(geo, mat, list, cast = true) {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach(([s, lat, up, sc, ry], i) => {
      place(dummy, s, lat, up); dummy.scale.setScalar(sc || 1); dummy.rotation.y += ry || 0; dummy.updateMatrix(); m.setMatrixAt(i, dummy.matrix);
    });
    m.castShadow = cast; m.receiveShadow = true; scene.add(m); return m;
  }
  const posts = [];
  for (let i = 0; i < N; i += 8) posts.push([i * SEG, HALF + 1.3, 0.4]);
  instances(new THREE.BoxGeometry(0.12, 0.8, 0.12), new THREE.MeshStandardMaterial({ color: 0x8e949a, metalness: 0.6, roughness: 0.5 }), posts);
  const pines = [], eucs = [];
  for (let i = 4; i < course.finish - 60; i += 5) {
    if (r() < 0.6) {
      const lat = -(7 + r() * 34), up = lat > -11 ? 1 : lat > -24 ? 4 : 10;
      (r() < 0.5 ? pines : eucs).push([i * SEG + r() * SEG, lat, up - 0.3, 0.8 + r() * 0.7, r() * 6]);
    }
  }
  const pineGeo = new THREE.ConeGeometry(1.8, 7, 7); pineGeo.translate(0, 5.5, 0);
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 3, 6); trunkGeo.translate(0, 1.5, 0);
  instances(pineGeo, new THREE.MeshStandardMaterial({ color: 0x24402e, roughness: 0.9, flatShading: true }), pines);
  instances(trunkGeo, new THREE.MeshStandardMaterial({ color: 0x4a3426, roughness: 1 }), pines.concat(eucs.map(([s, l, u, c, ry]) => [s, l, u, c * 2.6, ry])));
  const eucGeo = new THREE.IcosahedronGeometry(2.6, 0); eucGeo.scale(1, 1.5, 1); eucGeo.translate(0, 9.5, 0);
  instances(eucGeo, new THREE.MeshStandardMaterial({ color: 0x5f7552, roughness: 0.9, flatShading: true }), eucs);
  // town: houses on the inland side, lamps along the road, lit windows
  const win = canvasTex(64, 64, (g) => {
    g.fillStyle = '#cfc3ae'; g.fillRect(0, 0, 64, 64);
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) { g.fillStyle = Math.random() < 0.6 ? '#ffc070' : '#2a2a30'; g.fillRect(8 + x * 30, 8 + y * 30, 18, 20); }
  });
  const houses = [], lamps = [];
  for (let i = course.finish - 200; i < N - 10; i += 18) {
    if (r() < 0.85) houses.push([i * SEG, -(10 + r() * 16), 0, 0.8 + r() * 0.5, 0]);
    if (i > course.finish - 120 && r() < 0.5) houses.push([i * SEG, 14 + r() * 8, -0.5, 1, 0]);
    if (i % 36 === 0) lamps.push([i * SEG, -HALF - 1.2, 0]);
  }
  const houseGeo = new THREE.BoxGeometry(7, 9, 7); houseGeo.translate(0, 4.5, 0);
  instances(houseGeo, new THREE.MeshStandardMaterial({ map: win, emissive: 0xffffff, emissiveMap: win, emissiveIntensity: 0.25, roughness: 0.9 }), houses);
  const lampGeo = new THREE.CylinderGeometry(0.07, 0.09, 6, 6); lampGeo.translate(0, 3, 0);
  instances(lampGeo, new THREE.MeshStandardMaterial({ color: 0x3a3a3e }), lamps, false);
  const glowGeo = new THREE.SphereGeometry(0.28, 10, 8); glowGeo.translate(0.5, 6, 0);
  instances(glowGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.7, 0.35).multiplyScalar(6) }), lamps, false);
  {
    const banner = canvasTex(1024, 128, (g, w, h) => {
      g.fillStyle = '#efe9dc'; g.fillRect(0, 0, w, h);
      for (let x = 0; x < w; x += 64) for (let y = 0; y < 2; y++) { g.fillStyle = (x / 64 + y) % 2 ? '#111' : '#efe9dc'; g.fillRect(x, y * 20, 64, 20); }
      g.fillStyle = '#111'; g.font = 'bold 64px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('META  ·  FINISH', w / 2, 84);
    });
    banner.wrapS = banner.wrapT = THREE.ClampToEdgeWrapping;
    const f = new THREE.Group();
    const pm = new THREE.MeshStandardMaterial({ color: 0xd8d2c4 });
    for (const sx of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6, 0.3), pm); post.position.set(sx * (HALF + 1), 3, 0); f.add(post); }
    const b = new THREE.Mesh(new THREE.PlaneGeometry(2 * HALF + 2, 1.4), new THREE.MeshStandardMaterial({ map: banner, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: banner, emissiveIntensity: 0.25 }));
    b.position.y = 5.6; f.add(b);
    place(f, course.finish * SEG, 0); scene.add(f);
  }

  // ---- people and cars ----
  function skater(shirt, skin) {
    const g = new THREE.Group(), mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o });
    const board = new THREE.Group(); g.add(board);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.98), mat(0x1c1c20)); deck.position.y = 0.11; board.add(deck);
    for (const z of [-0.33, 0.33]) for (const x of [-0.11, 0.11]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.045, 12), mat(0xff8a3c)); w.rotation.z = Math.PI / 2; w.position.set(x, 0.035, z); board.add(w);
    }
    const hips = new THREE.Group(); hips.position.y = 0.95; g.add(hips);
    const legM = mat(0x2d3346);
    const legs = [-0.12, 0.12].map((x) => { const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.68, 4, 8), legM); l.position.set(x, -0.45, 0); hips.add(l); return l; });
    const torso = new THREE.Group(); hips.add(torso);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.42, 4, 10), mat(shirt)); body.position.y = 0.33; torso.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), mat(skin)); head.position.y = 0.78; torso.add(head);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat(0x202226, { roughness: 0.3 })); helmet.position.y = 0.8; torso.add(helmet);
    const arms = [-1, 1].map((sx) => { const a = new THREE.Group(); a.position.set(sx * 0.24, 0.58, 0); const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.5, 4, 8), mat(shirt)); m.position.y = -0.3; a.add(m); torso.add(a); return a; });
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    return { g, board, hips, torso, legs, arms };
  }
  function pose(k, { lean = 0, tuck = 0, slide = 0, fall = 0, slideDir = 1 }) {
    k.g.rotation.z = -lean * 0.32 + fall * 1.3;
    k.board.rotation.y = slide * 1.1 * slideDir;
    k.hips.position.y = 0.95 - tuck * 0.3 - slide * 0.22;
    k.hips.rotation.y = slide * 0.9 * slideDir;
    k.torso.rotation.x = -(tuck * 0.95 + slide * 0.4);
    k.legs.forEach((l, i) => { l.rotation.x = tuck * (i ? 0.5 : -0.3); });
    k.arms[0].rotation.z = slide * slideDir > 0 ? 0.2 : -0.2 - slide * 1.1;
    k.arms[1].rotation.z = slide * slideDir > 0 ? 0.2 + slide * 1.1 : -0.2;
    k.arms.forEach(a => { a.rotation.x = tuck * 0.9; });
  }
  const me = skater(0xe9e6de, 0xd8a77f), pel = skater(0xd8483a, 0xc48c66);
  scene.add(me.g, pel.g);
  const carCols = [0x8a2b2b, 0x2b4a7a, 0xd9d3c2, 0x2f2f33, 0x556b3b];
  const cars = api.state.cars.map((c, i) => {
    const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: carCols[i % carCols.length], metalness: 0.5, roughness: 0.35 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.7, 4.1), m); b.position.y = 0.6; g.add(b);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 2.1), new THREE.MeshStandardMaterial({ color: 0x15181e, metalness: 0.6, roughness: 0.15 })); cab.position.set(0, 1.2, -0.2); g.add(cab);
    const lm = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.8).multiplyScalar(8) });
    for (const sx of [-0.62, 0.62]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.14, 0.05), lm); l.position.set(sx, 0.62, -2.06); g.add(l); }
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    scene.add(g); return g;
  });

  // ---- camera, render targets, and the pass that puts the overlay and the tube's look on top ----
  const cam = new THREE.PerspectiveCamera(58, 4 / 3, 0.1, 3000);
  const small = Math.min(screen.width, screen.height) < 700;
  const RW = small ? 640 : 1024, RH = small ? 480 : 768;
  const rt3 = new THREE.WebGLRenderTarget(RW, RH, { type: THREE.HalfFloatType, samples: small ? 0 : 4 });
  const rtOut = new THREE.WebGLRenderTarget(RW, RH, { type: THREE.HalfFloatType });
  const comp = new THREE.ShaderMaterial({
    uniforms: { world: { value: rt3.texture }, glass: { value: null }, t: { value: 0 } },
    vertexShader: 'varying vec2 q; void main(){ q = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D world; uniform sampler2D glass; uniform float t; varying vec2 q;
      void main(){
        // the world texture is upside down relative to the tube's UVs; the overlay canvas is not
        vec3 c = texture2D(world, vec2(q.x, 1.0 - q.y)).rgb;
        vec4 o = texture2D(glass, q);
        c = mix(c, o.rgb, o.a);
        gl_FragColor = vec4(c, 1.0);
      }`,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), comp);
  const compScene = new THREE.Scene(); compScene.add(quad);
  const compCam = new THREE.Camera();

  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3();
  let first = true;
  const env = { done: false };

  function update(dt, t) {
    const st = api.state, keys = api.keys, MAX = api.MAX;
    const s = st.pos + api.PLAYER_Z, pct = st.speed / MAX;
    const p = place(me.g, s, st.x * HALF);
    const crash = st.crash > 0 ? Math.min(1, (1.4 - st.crash) * 3) : 0;
    pose(me, { lean: st.lean, tuck: keys.tuck && st.mode === 'ride' ? 1 : 0, slide: st.slideAmt, fall: crash, slideDir: st.lean >= 0 ? 1 : -1 });
    // Pelayo
    place(pel.g, st.rival.z, st.rival.x * HALF);
    pose(pel, { tuck: Math.abs(segs[Math.min(N - 1, Math.floor(st.rival.z / SEG))].curve) < 2 ? 1 : 0.3 });
    pel.g.visible = st.rival.z < N * SEG;
    // cars face uphill, towards you
    st.cars.forEach((c, i) => { const g = cars[i]; place(g, c.z, c.x * HALF); g.rotation.y += Math.PI; g.visible = c.z > 0 && c.z < N * SEG; });
    // the chase camera: behind and above, swinging a little wide in bends, wider lens with speed
    const back = 5.2 - pct * 0.8, high = 1.9 - pct * 0.25;
    tmp.set(p.x + p.rx * st.x * HALF * 0.85 - p.fx * back, p.y + high, p.z + p.rz * st.x * HALF * 0.85 - p.fz * back);
    const ahead = at(s + 9 / M);
    const look = new THREE.Vector3(ahead.x + ahead.rx * st.x * HALF * 0.5, ahead.y + 0.6, ahead.z + ahead.rz * st.x * HALF * 0.5);
    if (first) { camPos.copy(tmp); camLook.copy(look); first = false; }
    camPos.lerp(tmp, Math.min(1, dt * 7)); camLook.lerp(look, Math.min(1, dt * 9));
    cam.position.copy(camPos); cam.lookAt(camLook);
    cam.fov = 56 + pct * 16; cam.updateProjectionMatrix();
    if (st.crash > 0) cam.position.y += Math.sin(t * 40) * 0.05 * st.crash;
    sky.position.copy(cam.position);
    sea.position.x = cam.position.x; sea.position.z = cam.position.z;
    waves.offset.set(t * 0.004, t * 0.006);
    sun.position.copy(me.g.position).addScaledVector(sunDir, 60); sun.target.position.copy(me.g.position);
  }

  return {
    ready: true,
    texture: rtOut.texture,
    render(renderer, glassTex, dt, t) {
      if (!env.done) {
        // light the scene with its own sky
        const pm = new THREE.PMREMGenerator(renderer), e = new THREE.Scene();
        e.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMat));
        scene.environment = pm.fromScene(e, 0).texture; scene.environmentIntensity = 0.25;
        pm.dispose(); env.done = true;
      }
      update(dt, t);
      const prevSM = renderer.shadowMap.enabled;
      renderer.shadowMap.enabled = true;
      renderer.setRenderTarget(rt3); renderer.render(scene, cam);
      comp.uniforms.glass.value = glassTex; comp.uniforms.t.value = t;
      renderer.setRenderTarget(rtOut); renderer.render(compScene, compCam);
      renderer.setRenderTarget(null);
      renderer.shadowMap.enabled = prevSM;
    },
    dispose() {
      rt3.dispose(); rtOut.dispose();
      scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { for (const k of ['map', 'normalMap', 'emissiveMap']) if (o.material[k]) o.material[k].dispose(); o.material.dispose(); } });
      if (scene.environment) scene.environment.dispose();
    },
  };
}
