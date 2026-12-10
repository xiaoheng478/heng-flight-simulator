// HENG FLIGHT SIMULATOR — 飞机 3D 模型（V2.1 程序化重构）
// =====================================================================
// 说明（如实标注）：项目没有可合法使用的第三方 A320/B737 GLB 模型，因此这里用
// 代码按公开三视图比例放样出机体（机身椭圆截面 + 机翼弦长/厚度分布 + 尾翼），
// 并逐件建模：驾驶舱风挡分割、客舱舷窗、发动机进气口/风扇叶片/尾喷口、
// 襟翼/副翼/升降舵/方向舵/扰流板、独立的前起落架与左右主起落架（含支柱、
// 轮胎、轮毂、舱门）。它不是扫描级模型，但比例、结构与可动部件是按真机组织
// 的，且全部可被飞行物理驱动。
// 局部坐标：机头 -Z，右翼 +X，上 +Y，原点在机身中心线；轮胎底在 y=-gearHeight。
// =====================================================================
import * as THREE from '../../lib/three.module.min.js';
import { loftAlongZ, loftWing, makeMaterials, instanceOf, canvasTex } from './geo.js';

const D2R = Math.PI / 180;

function mesh(geo, mat, { shadow = true } = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = shadow; m.receiveShadow = false;
  return m;
}
function cylY(rt, rb, h, mat, seg = 16) {
  return mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
}
function wheelMesh(r, width, M) {
  const g = new THREE.Group();
  // 轮胎/轮毂/刹车盘放进独立的 spin 组：轮轴沿 X，滚动只转 spin.rotation.x。
  // （V3.0 修复：旧版把自转角写在带静态 rotation.y/z 的外层组上，欧拉角合成后
  // 轮胎是"翻滚"而不是"滚动"。）
  const spin = new THREE.Group();
  const tire = cylY(r, r, width, M.tire, 18); tire.rotation.z = Math.PI / 2; spin.add(tire);
  const hub = cylY(r * 0.55, r * 0.55, width * 1.02, M.hub, 14); hub.rotation.z = Math.PI / 2; spin.add(hub);
  // 轮毂螺栓/刹车盘细节
  const disc = cylY(r * 0.42, r * 0.42, width * 0.6, M.darkMetal, 12);
  disc.rotation.z = Math.PI / 2; spin.add(disc);
  g.add(spin);
  g.userData.spin = spin;
  g.userData.radius = r;
  return g;
}

// ---------------------------------------------------------------- 机身
function buildFuselage(ac, M, dims) {
  const g = new THREE.Group();
  const L = ac.lengthM;
  const r = dims.radius;                      // 机身半径（A320 约 2.0 m）
  const noseLen = dims.nose, tailLen = dims.tail;
  const zNose = -L / 2, zTail = L / 2;
  // 截面：机头尖端 → 驾驶舱 → 等直径客舱 → 尾部收敛
  const secs = [
    { z: zNose, w: r * 0.10, h: r * 0.10 },
    { z: zNose + noseLen * 0.18, w: r * 0.42, h: r * 0.40 },
    { z: zNose + noseLen * 0.45, w: r * 0.74, h: r * 0.70 },
    { z: zNose + noseLen * 0.78, w: r * 0.94, h: r * 0.92 },
    { z: zNose + noseLen * 1.02, w: r, h: r * 0.98 },
    { z: zNose + noseLen * 2.2, w: r, h: r },
    { z: 0, w: r, h: r },
    { z: zTail - tailLen * 1.6, w: r, h: r },
    { z: zTail - tailLen * 0.75, w: r * 0.82, h: r * 0.86 },
    { z: zTail - tailLen * 0.4, w: r * 0.55, h: r * 0.62 },
    { z: zTail - tailLen * 0.15, w: r * 0.30, h: r * 0.38 },
    { z: zTail, w: r * 0.08, h: r * 0.12 },
  ];
  const body = mesh(loftAlongZ(secs, 24), M.fuselage);
  g.add(body);

  // 客舱舷窗（实例化，每侧按舱段间隔排列）
  const winR = r * 0.078;   // V4.0：真实舷窗约 0.25×0.36 m、间距约 0.53 m（旧版大近一倍）
  const winGeo = new THREE.CircleGeometry(winR, 10);
  const tx = [];
  const winY = r * 0.28, winFrom = zNose + noseLen * 2.4 + 1.2, winTo = zTail - tailLen * 1.4;
  for (let z = winFrom; z < winTo; z += winR * 3.6) {
    for (const s of [-1, 1]) {
      // 贴合机身表面（略高于半径处），法线朝外
      const rr = r * 0.995;
      tx.push({ x: s * rr, y: winY, z, ry: s * 90 * D2R, sx: 1, sy: 1.25, sz: 1 });
    }
  }
  const winMat = new THREE.MeshStandardMaterial({ color: 0x11161d, metalness: 0.2, roughness: 0.15 });
  const windows = instanceOf(winGeo, winMat, tx);
  windows.castShadow = false;
  g.add(windows);

  // 驾驶舱风挡（分割结构：左右前风挡 + 侧窗 + 中央立柱），驾驶舱视角隐藏
  const cg = new THREE.Group();
  const wsGeo = new THREE.PlaneGeometry(r * 0.62, r * 0.5);
  for (const s of [-1, 1]) {
    const p = mesh(wsGeo, M.glass, { shadow: false });
    p.position.set(s * r * 0.34, r * 0.34, zNose + noseLen * 0.86);
    p.rotation.set(-18 * D2R, s * 26 * D2R, 0);
    cg.add(p);
    // 侧窗
    const side = mesh(new THREE.PlaneGeometry(r * 0.42, r * 0.38), M.glass, { shadow: false });
    side.position.set(s * r * 0.86, r * 0.30, zNose + noseLen * 1.5);
    side.rotation.set(0, s * 78 * D2R, 0);
    cg.add(side);
  }
  // 中央立柱 + 风挡框
  const post = mesh(new THREE.BoxGeometry(r * 0.05, r * 0.5, r * 0.06), M.darkMetal);
  post.position.set(0, r * 0.34, zNose + noseLen * 0.9); cg.add(post);
  const brow = mesh(new THREE.BoxGeometry(r * 1.5, r * 0.06, r * 0.09), M.darkMetal);
  brow.position.set(0, r * 0.6, zNose + noseLen * 0.9); cg.add(brow);
  g.add(cg);

  // 机身涂装色带与登机门（V4.0 修正：改为两侧薄条——旧版整宽实心色带会从
  // 驾驶舱视角越过机头形成一大块红色/蓝色板面，属建模伪影）
  for (const s of [-1, 1]) {
    const band = mesh(new THREE.BoxGeometry(0.03, r * 0.16, L * 0.62), M.accent);
    band.position.set(s * r * 1.0, -r * 0.55, 0); g.add(band);
  }
  for (const z of [zNose + noseLen * 2.6, zTail - tailLen * 2.2]) {
    for (const s of [-1, 1]) {
      const door = mesh(new THREE.BoxGeometry(0.06, r * 0.85, 1.0), M.darkMetal);
      door.position.set(s * r * 0.99, r * 0.05, z); g.add(door);
    }
  }
  return { group: g, windows, cockpitGlass: cg, body };
}

// ---------------------------------------------------------------- 机翼
function buildWing(ac, M, side, dims) {
  const g = new THREE.Group();
  const S = ac.wingSpanM, half = S / 2;
  const root = dims.rootChord, tip = dims.tipChord;
  const sweep = dims.sweep;
  const dihedral = dims.dihedral;
  const yRoot = dims.wingY;
  const secs = [];
  const N = 5;
  for (let i = 0; i <= N; i++) {
    const f = i / N;
    const x = side * (dims.wingRootX + (half - dims.wingRootX) * f);
    secs.push({
      x,
      le: dims.wingLE - sweep * f,                       // 后掠：越靠翼尖前缘越靠后
      te: dims.wingLE - sweep * f + (root + (tip - root) * f),
      y: yRoot + dihedral * f,
      t: dims.thickness * (1 - 0.35 * f),
    });
  }
  const wing = mesh(loftWing(secs, 8), M.wing);
  g.add(wing);

  // 翼梢小翼（A320 鲨鳍 / 737 融合式）
  // 尺寸纪律：翼尖就是翼展最外侧（x = half）。旧版把翼尖再多伸出 wingletX，
  // 导致实测翼展比 wingSpanM 多 1.0 m（A320 36.8 vs 35.8、B738 36.7 vs 35.8）。
  // 鲨鳍是"向上翘"而不是"向外伸"，所以只抬 y、不增 x。
  const winglet = mesh(loftWing([
    { x: side * (half - 0.1), le: secs[N].le, te: secs[N].le + tip, y: secs[N].y, t: 0.16 },
    { x: side * half, le: secs[N].le + 0.5, te: secs[N].le + tip * 0.55, y: secs[N].y + dims.wingletY, t: 0.12 },
  ], 3), M.accent);
  g.add(winglet);

  // 可动翼面：襟翼（内段后缘）+ 副翼（外段后缘）+ 扰流板（上表面）
  const teRoot = secs[2];
  const flapGeo = new THREE.BoxGeometry(Math.abs(teRoot.x - secs[0].x) * 1.0, dims.thickness * 0.4, dims.flapChord);
  const flap = mesh(flapGeo, M.wing);
  const flapX = side * (Math.abs(teRoot.x) + dims.wingRootX) / 2;
  flap.position.set(flapX, teRoot.y - 0.02, teRoot.te + dims.flapChord / 2);
  const flapPivot = new THREE.Group();
  flapPivot.position.copy(flap.position);
  flap.position.set(0, 0, 0);
  flapPivot.add(flap);
  g.add(flapPivot);

  const ailGeo = new THREE.BoxGeometry(Math.abs(secs[N].x - secs[3].x) * 0.95, dims.thickness * 0.35, dims.flapChord * 0.8);
  const ail = mesh(ailGeo, M.wing);
  const ailPivot = new THREE.Group();
  ailPivot.position.set(side * ((Math.abs(secs[N].x) + Math.abs(secs[3].x)) / 2),
    secs[4].y - 0.02, secs[4].te + dims.flapChord * 0.4);
  ail.position.set(0, 0, 0);
  ailPivot.add(ail);
  g.add(ailPivot);

  // 扰流板（每侧 3 块）
  const spGeo = new THREE.BoxGeometry(1.4, 0.06, dims.flapChord * 0.9);
  const spoilers = [];
  for (let i = 0; i < 3; i++) {
    const f = 0.28 + i * 0.18;
    const x = side * (dims.wingRootX + (half - dims.wingRootX) * f);
    const sec = { le: dims.wingLE - sweep * f, te: dims.wingLE - sweep * f + (root + (tip - root) * f), y: yRoot + dihedral * f };
    const sp = mesh(spGeo, M.wing);
    const piv = new THREE.Group();
    piv.position.set(x, sec.y + dims.thickness * 0.35, sec.le + (sec.te - sec.le) * 0.48);
    sp.position.set(0, 0, 0);
    piv.add(sp); g.add(piv);
    spoilers.push(piv);
  }
  // 前缘缝翼（仅喷气客机）：随襟翼位置向前下方伸出（animateAircraft 驱动）
  let slatPivot = null;
  if (ac.engineKind === 'jet') {
    const slatLen = (half - dims.wingRootX) * 0.78;
    const slat = mesh(new THREE.BoxGeometry(slatLen, dims.thickness * 0.42, 0.38), M.wing);
    slatPivot = new THREE.Group();
    const midX = side * (dims.wingRootX + slatLen / 2 + (half - dims.wingRootX) * 0.08);
    slatPivot.position.set(midX, secs[3].y + 0.03, secs[3].le - 0.10);
    slat.position.set(0, 0, 0);
    slatPivot.add(slat);
    slatPivot.userData.baseY = slatPivot.position.y;
    slatPivot.userData.baseZ = slatPivot.position.z;
    g.add(slatPivot);
  }
  return { group: g, flap: flapPivot, aileron: ailPivot, spoilers, slat: slatPivot };
}

// ---------------------------------------------------------------- 发动机
function buildEngine(ac, M, side, dims) {
  const g = new THREE.Group();
  const x = side * dims.engX, y = dims.engY, z = dims.engZ;
  // 短舱：外涵道外壳 + 进气道唇口
  const nac = mesh(loftAlongZ([
    { z: z - dims.engLen * 0.5, w: dims.engR * 0.98, h: dims.engR * 0.98 },
    { z: z - dims.engLen * 0.18, w: dims.engR, h: dims.engR * 0.95 },
    { z: z + dims.engLen * 0.25, w: dims.engR * 0.92, h: dims.engR * 0.9 },
    { z: z + dims.engLen * 0.5, w: dims.engR * 0.72, h: dims.engR * 0.7 },
  ], 18), M.fuselage);
  nac.position.set(x, y, 0);
  g.add(nac);
  // 进气口内壁（暗色）与风扇叶片
  const intake = mesh(new THREE.CircleGeometry(dims.engR * 0.92, 18), new THREE.MeshStandardMaterial({ color: 0x0d1115, roughness: 0.9, metalness: 0.2, side: THREE.DoubleSide }));
  intake.position.set(x, y, z - dims.engLen * 0.52);
  intake.rotation.y = Math.PI;
  g.add(intake);
  const fan = new THREE.Group();
  // 18 片风扇叶片合成 1 个 InstancedMesh：每台发动机从 18 次 draw call 降到 1 次
  const bladeGeo = new THREE.BoxGeometry(dims.engR * 0.16, dims.engR * 0.85, 0.03);
  const blades = new THREE.InstancedMesh(bladeGeo, M.fan, 18);
  const bm = new THREE.Matrix4(), bq = new THREE.Quaternion(), be = new THREE.Euler(), bp = new THREE.Vector3(), bs = new THREE.Vector3(1, 1, 1);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    be.set(0.28, 0, a, 'ZYX');
    bq.setFromEuler(be);
    bp.set(Math.cos(a) * dims.engR * 0.46, Math.sin(a) * dims.engR * 0.46, 0);
    bm.compose(bp, bq, bs);
    blades.setMatrixAt(i, bm);
  }
  blades.instanceMatrix.needsUpdate = true;
  blades.frustumCulled = false;
  fan.add(blades);
  fan.position.set(x, y, z - dims.engLen * 0.46);
  g.add(fan);
  const spinner = mesh(new THREE.ConeGeometry(dims.engR * 0.2, dims.engR * 0.4, 12), M.hub);
  spinner.rotation.x = -Math.PI / 2;
  spinner.position.set(x, y, z - dims.engLen * 0.4);
  g.add(spinner);
  // 尾喷口（收敛锥 + 内涵喷口）
  const nozzle = mesh(new THREE.CylinderGeometry(dims.engR * 0.55, dims.engR * 0.42, dims.engLen * 0.38, 14, 1, true), M.exhaust);
  nozzle.rotation.x = Math.PI / 2;
  nozzle.position.set(x, y, z + dims.engLen * 0.6);
  g.add(nozzle);
  // 吊挂
  const pylon = mesh(new THREE.BoxGeometry(0.5, dims.engR * 0.9, dims.engLen * 0.7), M.wing);
  pylon.position.set(x, y + dims.engR * 0.8, z);
  g.add(pylon);
  return { group: g, fan, spinner };
}

// ---------------------------------------------------------------- 起落架
// 每组：支柱（可绕铰点旋转）+ 轮胎（可滚动）+ 舱门（可开合）
function buildGearRig(ac, M, kind, side, dims) {
  const root = new THREE.Group();            // 铰点位置（机身/机翼内部）
  const pivot = new THREE.Group();           // 绕铰点旋转的部分（支柱 + 轮）
  root.add(pivot);
  const gh = ac.gearHeightM || 3.4;
  const wheelR = ac.gearRadiusM || 0.55;
  const legLen = kind === 'nose' ? gh * 0.72 : gh * 0.78;
  const strut = cylY(kind === 'nose' ? 0.09 : 0.13, kind === 'nose' ? 0.09 : 0.13, legLen, M.metal, 12);
  strut.position.y = -legLen / 2;
  pivot.add(strut);
  // 扭力臂（可见机械细节）
  const link = mesh(new THREE.BoxGeometry(0.08, legLen * 0.42, 0.08), M.darkMetal);
  link.position.set(0.12, -legLen * 0.45, 0.06);
  link.rotation.z = 0.18; pivot.add(link);
  // 轮组
  const wheels = [];
  if (kind === 'nose') {
    // 前轮：左右各一（轮轴沿 X，与 wheelMesh 内部朝向一致，不再加静态旋转）
    for (const s of [-1, 1]) {
      const w = wheelMesh(wheelR, wheelR * 0.9, M);
      w.position.set(s * wheelR * 0.95, -legLen - wheelR * 0.05, 0);
      pivot.add(w); wheels.push(w);
    }
  } else {
    // 主轮：每侧两轮（A320/737 为双轮小车式）
    for (const dz of [-wheelR * 1.05, wheelR * 1.05]) {
      const w = wheelMesh(wheelR, wheelR * 0.9, M);
      w.position.set(0, -legLen - wheelR * 0.05, dz);
      pivot.add(w); wheels.push(w);
    }
  }
  // 舱门（外侧铰链）
  // V5.1 尺寸纪律：旧版主舱门 1.5×1.1 太大，贴在机腹下缘像一块永远开着的货舱门
  // （用户反馈"选完飞机舱门一直开着"就是这个）。真机 A320/737 主起落架舱门是
  // 窄长薄板，宽度约 0.55 m，所以这里按 1.4×0.5（主）/ 0.62×0.5（前）收薄，
  // 并贴到机身腹部内缘 y = 0.02。
  const doorW = kind === 'nose' ? 0.62 : 1.4;
  const doorH = 0.5;
  const doorX = kind === 'nose' ? 0.4 : (side > 0 ? 0.78 : -0.78);
  const door = mesh(new THREE.BoxGeometry(doorW, doorH, 0.045), M.wing);
  door.position.set(doorX, 0.02, 0);
  const doorPivot = new THREE.Group();
  doorPivot.position.set(doorX, 0.02, 0);
  door.position.set(0, 0, 0);
  doorPivot.add(door);
  root.add(doorPivot);

  if (kind === 'nose') {
    root.position.set(0, -gh + legLen + 0.15, dims.noseGearZ);
  } else {
    root.position.set(side * dims.mainGearX, -gh + legLen + 0.15, dims.mainGearZ);
  }
  return { root, pivot, doorPivot, wheels, kind, side, legLen };
}

// ---------------------------------------------------------------- 主构建
export function buildAircraftModel(ac) {
  const M = makeMaterials(ac.id);
  const group = new THREE.Group();
  const parts = { gear: new THREE.Group(), prop: null, gearRigs: {}, surfaces: {}, engines: [], cockpitHide: [] };
  const L = ac.lengthM;

  if (ac.id === 'c172') {
    const r = 0.62, gh = ac.gearHeightM || 1.15;
    const fus = mesh(loftAlongZ([
      { z: -L / 2, w: 0.12, h: 0.12 }, { z: -L / 2 + 0.6, w: 0.34, h: 0.3 },
      { z: -L / 2 + 1.4, w: 0.5, h: 0.46 }, { z: -1.4, w: r, h: r * 0.9 },
      { z: 1.2, w: r, h: r * 0.85 }, { z: L / 2 - 1.8, w: 0.42, h: 0.4 },
      { z: L / 2 - 0.6, w: 0.26, h: 0.24 }, { z: L / 2, w: 0.1, h: 0.1 },
    ].map(s => ({ ...s, y: s.z < 0 ? 0.15 : -s.z * 0.06 })), 16), M.fuselage);
    group.add(fus);
    // 上单翼
    const wingSecs = [];
    for (let i = 0; i <= 4; i++) {
      const f = i / 4, half = ac.wingSpanM / 2;
      wingSecs.push({ x: (half) * f, le: -0.4 - 0.9 * f, te: -0.4 - 0.9 * f + (1.6 - 0.5 * f), y: 0.62 + 0.12 * f, t: 0.2 - 0.05 * f });
    }
    for (const s of [-1, 1]) {
      const wl = mesh(loftWing(wingSecs.map(v => ({ ...v, x: s * v.x })), 6), M.wing);
      group.add(wl);
      // 机翼支柱
      const st = mesh(new THREE.BoxGeometry(0.08, 1.0, 0.12), M.metal);
      st.position.set(s * 1.5, 0.1, -0.1); st.rotation.z = s * 0.42; group.add(st);
    }
    // 尾翼
    const hStab = mesh(loftWing([
      { x: 0, le: L / 2 - 1.9, te: L / 2 - 0.5, y: 0.1, t: 0.14 },
      { x: 1.7, le: L / 2 - 2.0, te: L / 2 - 0.8, y: 0.14, t: 0.08 },
      { x: ac.wingSpanM * 0.32, le: L / 2 - 2.05, te: L / 2 - 1.0, y: 0.16, t: 0.05 },
    ], 4), M.wing);
    group.add(hStab);
    const fin = mesh(loftWing([
      { x: 0, le: L / 2 - 1.9, te: L / 2 - 0.3, y: 0, t: 0.18 },
      { x: 1.3, le: L / 2 - 1.9, te: L / 2 - 0.7, y: 0, t: 0.09 },
    ], 3), M.accent);
    fin.rotation.z = Math.PI / 2; fin.position.y = 0.2; group.add(fin);
    // 螺旋桨 + 发动机整流罩
    const cowl = mesh(loftAlongZ([
      { z: -L / 2 - 0.1, w: 0.42, h: 0.42 }, { z: -L / 2 + 0.45, w: 0.5, h: 0.46 }, { z: -L / 2 + 1.1, w: 0.44, h: 0.4 },
    ], 14), M.metal);
    cowl.position.y = 0.15; group.add(cowl);
    const prop = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const b = mesh(new THREE.BoxGeometry(0.09, 0.85, 0.03), M.darkMetal);
      b.position.y = 0.42; b.rotation.z = (i / 3) * Math.PI * 2;
      const holder = new THREE.Group(); holder.rotation.z = (i / 3) * Math.PI * 2; holder.add(b);
      b.position.set(0, 0.42, 0); b.rotation.z = 0.12;
      prop.add(holder);
    }
    prop.position.set(0, 0.18, -L / 2 - 0.12);
    group.add(prop); parts.prop = prop;
    // 固定起落架（前三点）
    const rigs = {};
    rigs.nose = buildGearRig(ac, M, 'nose', 1, { noseGearZ: -L / 2 + 1.4 });
    rigs.mainL = buildGearRig(ac, M, 'main', -1, { mainGearX: 1.05, mainGearZ: 0.6 });
    rigs.mainR = buildGearRig(ac, M, 'main', 1, { mainGearX: 1.05, mainGearZ: 0.6 });
    for (const k of Object.keys(rigs)) { parts.gear.add(rigs[k].root); parts.gearRigs[k] = rigs[k]; }
    group.add(parts.gear);
    // C172 侧面条纹涂装（V4.0）
    for (const s of [-1, 1]) {
      const stripe = mesh(new THREE.BoxGeometry(0.02, 0.10, L * 0.62), M.accent);
      stripe.position.set(s * 0.52, 0.02, 0.4);
      group.add(stripe);
    }
    parts.cockpitHide = [fus];
    // 备用眼位与 cockpit.js eyeOf() 同一换算（r20）：eyeAboveGroundM − gearHeightM
    group.userData.eye = { x: -0.35, y: (ac.eyeAboveGroundM && ac.gearHeightM) ? ac.eyeAboveGroundM - ac.gearHeightM : 0.55, z: -L / 2 + (ac.eyeFromNoseM || 2.55) };
    group.userData.gearHeight = gh;
    group.userData.length = L;
    return finish(group, parts, ac);
  }

  // ---------------- A320 / B738 运输类 ----------------
  const isA = ac.id === 'a320';
  const dims = isA ? {
    radius: 1.95, nose: 10.5, tail: 12.0,
    rootChord: 6.6, tipChord: 2.3, sweep: 4.2, dihedral: 0.9, thickness: 0.55,
    wingRootX: 2.0, wingY: -1.35, wingLE: -2.6, flapChord: 1.5, wingletX: 0.5, wingletY: 1.6,
    engX: 5.4, engY: -2.05, engZ: -1.2, engLen: 4.4, engR: 1.05,
    noseGearZ: -12.2, mainGearX: 2.6, mainGearZ: 1.4,
  } : {
    radius: 1.98, nose: 11.0, tail: 12.5,
    rootChord: 6.9, tipChord: 2.4, sweep: 4.6, dihedral: 1.0, thickness: 0.58,
    wingRootX: 2.1, wingY: -1.3, wingLE: -2.4, flapChord: 1.55, wingletX: 0.45, wingletY: 1.5,
    engX: 5.6, engY: -1.95, engZ: -1.0, engLen: 4.6, engR: 1.08,
    noseGearZ: -13.2, mainGearX: 2.7, mainGearZ: 1.6,
  };

  const fus = buildFuselage(ac, M, dims);
  group.add(fus.group);

  // ---------- 客舱门（L1 左前 + R1 右前） ----------
  // V5.1：这是任务书第五条的正面回答——选飞机后门必须是关的。
  // 门板贴机身侧面、pivot 在门前缘，绕 Y 轴向外开 78°，开度由 door.pos(0..1) 驱动。
  // 默认 rotation.y = 0 即完全关闭并贴合蒙皮，不再"选完就开着"。
  const doorPivots = [];
  {
    const doorZ = -(L / 2) + dims.nose * 0.62;   // 机头后方第一扇门
    const doorH = 1.52, doorW = 0.82;
    for (const sgn of [-1, 1]) {
      const piv = new THREE.Group();
      piv.position.set(sgn * (dims.radius - 0.02), -0.05, doorZ);
      const leaf = mesh(new THREE.BoxGeometry(0.045, doorH, doorW), M.wing);
      leaf.position.set(0, 0, doorW / 2);        // 门前缘在 pivot 上
      piv.add(leaf);
      // 门框（细边，开门后能看到轮廓，闭合时不凸出）
      const frame = mesh(new THREE.BoxGeometry(0.02, doorH + 0.12, doorW + 0.1), M.darkMetal);
      frame.position.set(sgn * 0.012, 0, doorW / 2);
      piv.add(frame);
      group.add(piv);
      doorPivots.push({ pivot: piv, sign: sgn });
    }
  }
  parts.doorPivots = doorPivots;

  // 垂直尾翼：按高度放样后绕 Z 轴立起来（X 轴 = 高度）
  // 尺寸纪律：垂尾尖到地面 = 真机总高（A320 11.76 m / B738 12.5 m）。
  // 旧版固定 7.2 m，实测整机高只有 10.9 / 11.1 m，明显偏矮。
  const tailZ = L / 2;
  const finTopY = isA ? 8.05 : 8.65;     // 垂尾尖相对机身中线（配合起落架高度≈3.7/3.9 → 总高 11.8 / 12.6）
  const finScale = finTopY / 7.2;
  const finSecs = [
    { x: 0.0, le: tailZ - 6.6, te: tailZ - 1.2, y: 0, t: 0.55 },
    { x: 2.2 * finScale, le: tailZ - 5.9, te: tailZ - 1.35, y: 0, t: 0.42 },
    { x: 4.4 * finScale, le: tailZ - 5.1, te: tailZ - 1.5, y: 0, t: 0.30 },
    { x: 7.2 * finScale, le: tailZ - 4.5, te: tailZ - 1.75, y: 0, t: 0.16 },
  ];
  const fin = mesh(loftWing(finSecs, 4), M.accent);
  fin.rotation.z = Math.PI / 2;
  const finGroup = new THREE.Group(); finGroup.add(fin); group.add(finGroup);
  // 方向舵：垂直尾翼后缘，绕垂直轴（Y）偏转
  const rudPivot = new THREE.Group();
  rudPivot.position.set(0, 3.6, tailZ - 1.4);
  const rud = mesh(new THREE.BoxGeometry(0.14, 5.2, 1.4), M.accent);
  rud.position.set(0, 0, 0.55);
  rudPivot.add(rud); group.add(rudPivot);

  // 平尾（左右各一）+ 升降舵
  // 尺寸纪律：平尾后缘不得越过机身尾端（旧版 te = tailZ+0.5，实测整机长 38.57 / 40.5
  // 比真机 37.57 / 39.5 各多 1.0 m）。真机平尾后缘略前于尾锥末端。
  const hSecs = [
    { x: 0, le: tailZ - 4.1, te: tailZ - 0.15, y: 0, t: 0.42 },
    { x: 2.6, le: tailZ - 4.35, te: tailZ - 0.35, y: 0, t: 0.30 },
    { x: 5.6, le: tailZ - 4.8, te: tailZ - 0.85, y: 0, t: 0.18 },
  ];
  for (const sgn of [-1, 1]) {
    const hs = mesh(loftWing(hSecs.map(v => ({ ...v, x: sgn * v.x })), 4), M.wing);
    hs.position.set(0, 0.0, 0);
    group.add(hs);
  }
  const elevs = [];
  for (const sgn of [-1, 1]) {
    const piv = new THREE.Group();
    piv.position.set(sgn * 3.6, 0.0, tailZ - 1.0);
    const e = mesh(new THREE.BoxGeometry(2.4, 0.1, 1.0), M.wing);
    e.position.set(sgn * 1.2, 0, 0.45);
    piv.add(e); group.add(piv); elevs.push(piv);
  }

  // 机翼
  const wings = {};
  for (const s of [-1, 1]) {
    const w = buildWing(ac, M, s, dims);
    group.add(w.group);
    wings[s > 0 ? 'R' : 'L'] = w;
  }

  // 发动机
  for (const s of [-1, 1]) {
    const e = buildEngine(ac, M, s, dims);
    group.add(e.group); parts.engines.push(e);
  }

  // 起落架
  const rigs = {};
  rigs.nose = buildGearRig(ac, M, 'nose', 1, { noseGearZ: dims.noseGearZ });
  rigs.mainL = buildGearRig(ac, M, 'main', -1, { mainGearX: dims.mainGearX, mainGearZ: dims.mainGearZ });
  rigs.mainR = buildGearRig(ac, M, 'main', 1, { mainGearX: dims.mainGearX, mainGearZ: dims.mainGearZ });
  for (const k of Object.keys(rigs)) { parts.gear.add(rigs[k].root); parts.gearRigs[k] = rigs[k]; }
  group.add(parts.gear);

  // 航行灯 / 防撞灯
  const navL = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), M.navRed);
  navL.position.set(-ac.wingSpanM / 2 + 0.6, dims.wingY + 2.1, dims.wingLE - 1.5); group.add(navL);
  const navR = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), M.navGreen);
  navR.position.set(ac.wingSpanM / 2 - 0.6, dims.wingY + 2.1, dims.wingLE - 1.5); group.add(navR);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), M.navRed);
  beacon.position.set(0, dims.radius * 0.98, 1.5); group.add(beacon);
  parts.beacon = beacon;

  parts.surfaces = {
    flapL: wings.L.flap, flapR: wings.R.flap,
    ailL: wings.L.aileron, ailR: wings.R.aileron,
    spoilers: [...wings.L.spoilers, ...wings.R.spoilers],
    eleL: elevs[0], eleR: elevs[1],
    rudder: rudPivot,
    slatL: wings.L.slat, slatR: wings.R.slat,
  };

  // 涂装标题（V4.0）：机身两侧标题板（画布文字纹理，透明底）
  {
    const title = ac.livery === 'ryanair' ? 'RYANAIR' : ac.livery === 'airbus' ? 'AIRBUS A320' : '';
    if (title) {
      const tex = canvasTex(1024, 128, (gc, w, h) => {
        gc.clearRect(0, 0, w, h);
        gc.fillStyle = ac.livery === 'ryanair' ? '#073590' : '#1b3a6b';
        gc.font = 'italic 700 84px system-ui, sans-serif';
        gc.textAlign = 'center'; gc.textBaseline = 'middle';
        gc.fillText(title, w / 2, h / 2);
      });
      tex.premultiplyAlpha = false;
      const tMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
      for (const s of [-1, 1]) {
        const tp = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.02), tMat);
        tp.position.set(s * (dims.radius * 1.005), dims.radius * 0.30, -L / 2 + dims.nose * 1.30);
        tp.rotation.y = s * Math.PI / 2;
        group.add(tp);
      }
    }
  }
  parts.cockpitHide = [fus.cockpitGlass, fus.body];

  // 备用眼位（无 3D 驾驶舱时用）：机长座位、风挡正后方（距机头取机型数据）
  // 眼高与 cockpit.js eyeOf() 同一换算（r20）：eyeAboveGroundM − gearHeightM
  group.userData.eye = { x: -0.42, y: (ac.eyeAboveGroundM && ac.gearHeightM) ? ac.eyeAboveGroundM - ac.gearHeightM : dims.radius * 0.34 + 0.30, z: -L / 2 + (ac.eyeFromNoseM || dims.nose * 0.98) };
  group.userData.gearHeight = ac.gearHeightM || 3.4;
  group.userData.length = L;
  group.userData.dims = dims;
  return finish(group, parts, ac);
}

function finish(group, parts, ac) {
  group.traverse(o => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; }
  });
  // 统一包围球，避免相机靠近时被错误视锥剔除（"飞机突然消失"）
  group.traverse(o => { if (o.isMesh && o.geometry) o.geometry.computeBoundingSphere(); });
  parts.fuselageWindows = null;
  return { group, parts };
}

// 每帧驱动可动部件：襟翼/副翼/升降舵/方向舵/扰流板/轮胎/螺旋桨/风扇/舱门
export function animateAircraft(parts, st, d, dtReal) {
  const gr = parts.gearRigs || {};
  const mech = d.gearMech || { door: 0, strut: 1, wheelTuck: 0 };
  const ang = (1 - mech.strut);          // 0=放下，1=完全收起
  const mechN = d.gearMechNose || mech;
  const angN = 1 - mechN.strut;
  // 悬架压缩的视觉分工（V3.0 修复）：整机在 main.js 按 comp 下沉（机身向轮胎
  // 靠近），这里把轮组相对机身抬高同样的量——轮胎保持贴地、支柱看起来被压短。
  // 旧版两处都往下减，轮胎会陷进地面约 0.22 m。
  const compLift = Math.min(1, Math.max(0, d.gearComp || 0)) * 0.22 * (d.onGround ? 1 : 0);
  if (gr.nose) {
    gr.nose.pivot.rotation.x = -angN * 78 * D2R;      // 前起落架向前收起
    gr.nose.doorPivot.rotation.z = mechN.door * 82 * D2R;
    for (const w of gr.nose.wheels) { if (w.userData.spin) w.userData.spin.rotation.x = d.wheelAngle || 0; }
    gr.nose.pivot.position.z = mechN.wheelTuck * 1.1;
    gr.nose.pivot.position.y = compLift;
  }
  for (const [k, s] of [['mainL', -1], ['mainR', 1]]) {
    const r = gr[k];
    if (!r) continue;
    r.pivot.rotation.z = -s * ang * 88 * D2R;          // 主起落架向内侧收起
    r.pivot.position.y = mech.wheelTuck * 0.9 + compLift;
    r.doorPivot.rotation.x = mech.door * 78 * D2R;
    for (const w of r.wheels) { if (w.userData.spin) w.userData.spin.rotation.x = d.wheelAngle || 0; }
  }
  // 客舱门开度（0=关 1=全开；pivot 绕 Y 轴向外 78°）
  if (parts.doorPivots && parts.doorPivots.length) {
    const dp = Math.min(1, Math.max(0, d.doorPos || 0));
    for (const dpp of parts.doorPivots) dpp.pivot.rotation.y = dpp.sign * dp * 78 * D2R;
  }
  // 襟翼（角度随襟翼档位；CONF 档位映射到 0..35°）
  const flapDeg = d.flapDegree != null ? d.flapDegree : 0;
  if (parts.surfaces) {
    const s = parts.surfaces;
    const fl = flapDeg * D2R;
    if (s.flapL) s.flapL.rotation.x = -fl;
    if (s.flapR) s.flapR.rotation.x = -fl;
    const ail = (d.ailerPos || 0) * 18 * D2R;
    if (s.ailL) s.ailL.rotation.x = ail;
    if (s.ailR) s.ailR.rotation.x = -ail;
    const elev = -(d.elevPos || 0) * 22 * D2R;
    if (s.eleL) s.eleL.rotation.x = elev;
    if (s.eleR) s.eleR.rotation.x = elev;
    if (s.rudder) s.rudder.rotation.y = -(d.rudPos || 0) * 25 * D2R;
    // 扰流板：地面刹车或接地后展开，空中只有减速板（此处按刹车与起飞前滑跑状态使用）
    const spTarget = (d.speedbrake ? 1 : 0);
    for (const sp of (s.spoilers || [])) sp.rotation.x = -spTarget * 42 * D2R;
    // 缝翼：随襟翼实际位置伸出（前下方）
    const fMaxS = Math.max(...(st.ac.flapSteps || [1]));
    const fNormS = Math.min(1, Math.max(0, (st.flapPos || 0) / (fMaxS || 1)));
    for (const sl of [s.slatL, s.slatR]) {
      if (!sl) continue;
      sl.position.z = sl.userData.baseZ - fNormS * 0.22;
      sl.position.y = sl.userData.baseY - fNormS * 0.07;
    }
  }
  // 发动机风扇：N1 越高转得越快（视觉上限制到 ~40 Hz 避免频闪）
  for (const e of parts.engines || []) {
    if (e.fan) e.fan.rotation.z += dtReal * Math.min(250, 6 + (d.n1 || 0) * 6);
    if (e.spinner) e.spinner.rotation.z = e.fan ? e.fan.rotation.z : 0;
  }
  if (parts.prop) parts.prop.rotation.z -= dtReal * (2 + (d.rpm || 0) * 0.03);
}
