// HENG FLIGHT SIMULATOR — 程序化几何与材质工具（V2.1）
// =====================================================================
// 用于按真实比例"放样"出机身/机翼/尾翼、生成机务级细节纹理（蒙皮接缝、
// 轮胎纹、玻璃反射）以及实例化重复零件。所有几何都是运行时生成的，
// 不依赖任何外部模型文件（无授权模型可用时的工程替代方案）。
// =====================================================================
import * as THREE from '../../lib/three.module.min.js';

// 椭圆截面放样：sections = [{ z, w, h, y? }]，沿 Z 轴由 -Z 向 +Z 放样。
// 生成带平滑法线的管状体（机头尖端/尾部收敛由 w,h 变化实现）。
export function loftAlongZ(sections, radial = 20, opts = {}) {
  const rings = sections.length;
  const pos = [], idx = [];
  for (let i = 0; i < rings; i++) {
    const s = sections[i];
    const w = Math.max(1e-4, s.w), h = Math.max(1e-4, s.h);
    const yc = s.y || 0;
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      pos.push(Math.cos(a) * w, yc + Math.sin(a) * h, s.z);
    }
  }
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + (j + 1) % radial;
      const c = (i + 1) * radial + j, d = (i + 1) * radial + (j + 1) % radial;
      idx.push(a, c, b, b, c, d);
    }
  }
  // 端面封口（收敛到 0 的截面前端自然闭合，这里只补尾部端面）
  if (opts.capEnd !== false) {
    const last = (rings - 1) * radial;
    const center = pos.length / 3;
    const s = sections[rings - 1];
    pos.push(0, s.y || 0, s.z);
    for (let j = 0; j < radial; j++) {
      idx.push(last + j, center, last + (j + 1) % radial);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// 机翼/尾翼放样：sections = [{ x, le, te, y, t }]
// le/te 为前后缘 Z 坐标（机翼弦长），t 为厚度（米）。上下表面各一层，边缘闭合。
export function loftWing(sections, chordSeg = 6) {
  const n = sections.length, pos = [], idx = [];
  const chordPoint = (s, u) => s.le + (s.te - s.le) * u;
  const thick = (s, u) => s.t * Math.sin(Math.PI * Math.pow(u, 0.65)) * 0.5; // 接近翼型的厚度分布
  for (let i = 0; i < n; i++) {
    const s = sections[i];
    for (let k = 0; k <= chordSeg; k++) {
      const u = k / chordSeg;
      pos.push(s.x, s.y + thick(s, u), chordPoint(s, u));       // 上表面
    }
    for (let k = chordSeg; k >= 0; k--) {
      const u = k / chordSeg;
      pos.push(s.x, s.y - thick(s, u), chordPoint(s, u));       // 下表面
    }
  }
  const stride = (chordSeg + 1) * 2;
  for (let i = 0; i < n - 1; i++) {
    for (let k = 0; k < stride - 1; k++) {
      // 跳过上下表面之间的接缝（在 u=0 与 u=1 处）
      if (k === chordSeg) continue;
      const a = i * stride + k, b = a + 1;
      const c = (i + 1) * stride + k, d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// 画布纹理工具
export function canvasTex(w, h, draw, { repeat, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

// 蒙皮面板接缝 + 轻微污渍（降低"塑料感"）：返回 { map, roughnessMap }
export function skinTextures(base = '#f2f4f6', line = '#dfe4e8') {
  const map = canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.strokeStyle = line; g.lineWidth = 2;
    for (let x = 0; x < w; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
    for (let y = 0; y < h; y += 96) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    // 细微污渍
    for (let i = 0; i < 60; i++) {
      g.globalAlpha = 0.05 + Math.random() * 0.06;
      g.fillStyle = '#8d949c';
      g.beginPath(); g.arc(Math.random() * w, Math.random() * h, 6 + Math.random() * 30, 0, 6.3); g.fill();
    }
    g.globalAlpha = 1;
  }, { repeat: [2, 1] });
  const roughnessMap = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 240; i++) {
      g.fillStyle = `rgba(${150 + Math.random() * 70},${150 + Math.random() * 70},${150 + Math.random() * 70},0.5)`;
      g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 40, 2 + Math.random() * 8);
    }
  }, { repeat: [2, 1], srgb: false });
  return { map, roughnessMap };
}

// 轮胎胎面纹理（花纹 + 磨损）
export function tireTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#1b1d20'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#2c3034'; g.lineWidth = 6;
    for (let y = 0; y < h; y += 18) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = '#111'; g.lineWidth = 2;
    for (let x = 0; x < w; x += 26) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  }, { repeat: [4, 1] });
}

// 金属/玻璃材质缓存：同一机型共享材质实例，减少 GPU 状态切换
export function makeMaterials(kind) {
  const skin = skinTextures(kind === 'a320' || kind === 'b738' ? '#eef1f4' : '#f4f6f8');
  const M = {
    fuselage: new THREE.MeshStandardMaterial({
      map: skin.map, roughnessMap: skin.roughnessMap, color: 0xffffff,
      metalness: 0.35, roughness: 0.55, envMapIntensity: 0.9,
    }),
    wing: new THREE.MeshStandardMaterial({
      map: skin.map, color: 0xffffff, metalness: 0.32, roughness: 0.5, envMapIntensity: 0.9,
    }),
    accent: new THREE.MeshStandardMaterial({
      color: kind === 'b738' ? 0x073590 : kind === 'c172' ? 0xa02318 : 0x1b3a6b,
      metalness: 0.35, roughness: 0.45,
    }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0x101820, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.65,
      clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.4, side: THREE.DoubleSide,
    }),
    metal: new THREE.MeshStandardMaterial({ color: 0xb9bfc6, metalness: 0.85, roughness: 0.32 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x4c5258, metalness: 0.8, roughness: 0.4 }),
    tire: new THREE.MeshStandardMaterial({ map: tireTexture(), color: 0xffffff, metalness: 0.05, roughness: 0.85 }),
    hub: new THREE.MeshStandardMaterial({ color: 0x9aa1a8, metalness: 0.9, roughness: 0.28 }),
    fan: new THREE.MeshStandardMaterial({ color: 0x2a2f35, metalness: 0.9, roughness: 0.35 }),
    exhaust: new THREE.MeshStandardMaterial({ color: 0x555049, metalness: 0.9, roughness: 0.45, emissive: 0x000000 }),
    cabin: new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.9, metalness: 0.05 }),
    navRed: new THREE.MeshBasicMaterial({ color: 0xff2b2b }),
    navGreen: new THREE.MeshBasicMaterial({ color: 0x2bff6a }),
    navWhite: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  };
  return M;
}

// 便于复用：把一组几何体合成 InstancedMesh（舷窗、铆钉、风扇叶片等）
export function instanceOf(geo, mat, transforms) {
  const m = new THREE.InstancedMesh(geo, mat, transforms.length);
  const d = new THREE.Object3D();
  transforms.forEach((t, i) => {
    d.position.set(t.x || 0, t.y || 0, t.z || 0);
    d.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
    d.scale.set(t.sx || 1, t.sy || 1, t.sz || 1);
    d.updateMatrix();
    m.setMatrixAt(i, d.matrix);
  });
  m.instanceMatrix.needsUpdate = true;
  m.castShadow = true;
  return m;
}
