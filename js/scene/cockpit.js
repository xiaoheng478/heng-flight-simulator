// HENG FLIGHT SIMULATOR — 第一人称驾驶舱（V4.0：按机型家族分型）
// =====================================================================
// 说明（如实标注）：没有可合法使用的真实驾驶舱扫描模型，这里按各机型驾驶舱的
// 公开结构比例用程序化几何搭建，属「结构性近似」，不是扫描模型。
// 三种布局（禁止混用）：
//   airbus —— 侧杆 + FCU 遮光罩面板 + PFD/ND/双 ECAM（上=发动机/警告，下=系统页）
//   boeing —— 双驾驶盘（操纵柱+盘）+ MCP + PFD/ND/EICAS 风格双屏 + 备用仪表
//   ga     —— C172 六联模拟圆表 + 单驾驶盘 + 简单收音机堆栈，无 ECAM/大屏
// 坐标与飞机模型一致：机头 -Z，右 +X，上 +Y。内部零件以「机长眼位」为基准
// 摆放（眼位距机头距离取自各机型数据 eyeFromNoseM），保证视线/遮光罩/仪表台
// 的遮挡关系正确；V4.0 降低遮光罩并下移风挡下沿，使停在跑道上能看到前方道面。
// =====================================================================
import * as THREE from '../../lib/three.module.min.js';
import { drawPFD, drawND, drawECAM, drawECAM2, drawStandby, drawGauges } from '../ui/displays.js';

const D2R = Math.PI / 180;

function eyeOf(ac) {
  const fromNose = ac.eyeFromNoseM || ac.lengthM * 0.09;
  return { x: ac.cockpitStyle === 'ga' ? -0.35 : -0.42, y: 0.30, z: -ac.lengthM / 2 + fromNose };
}

function makeMats(style) {
  const std = (color, rough, metal, emissive = 0x000000, emiI = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side: THREE.DoubleSide, emissive, emissiveIntensity: emiI });
  const panelCol = style === 'boeing' ? 0x3b3833 : style === 'ga' ? 0x232527 : 0x2c333b;
  const faceCol = style === 'boeing' ? 0x2e2b27 : style === 'ga' ? 0x191b1d : 0x232a31;
  return {
    wall: std(0x39424c, 0.9, 0.05, 0x0b0e12, 0.5),
    panel: std(panelCol, 0.75, 0.2, 0x0a0d10, 0.6),
    panelFace: std(faceCol, 0.8, 0.15, 0x080a0d, 0.7),
    dark: std(0x14181d, 0.9, 0.1, 0x05070a, 0.5),
    frame: std(0x1d2228, 0.55, 0.45),
    seat: std(style === 'boeing' ? 0x4c4438 : 0x2f4560, 0.8, 0.05, 0x070a10, 0.4),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xbfd6e4, transparent: true, opacity: 0.055, roughness: 0.05, metalness: 0,
      clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide, depthWrite: false,
    }),
    glow: new THREE.MeshBasicMaterial({ color: 0x9fb8cc }),
    glowWarm: new THREE.MeshBasicMaterial({ color: 0xd8a24a }),
    display: new THREE.MeshBasicMaterial({ color: 0x243038 }),
  };
}

function makeDisplay(w, h, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 2;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex }));
  return {
    mesh, canvas, tex,
    draw(data, st) { ctx.save(); drawFn(ctx, w, h, data, st); ctx.restore(); tex.needsUpdate = true; },
  };
}

export function buildCockpit(ac) {
  const style = ac.cockpitStyle || 'airbus';
  const eye = eyeOf(ac);
  const E = eye;
  const M = makeMats(style);
  const g = new THREE.Group();
  g.name = 'cockpit';

  const box = (w, h, d, mat, x, y, z, rx = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(E.x + x, E.y + y, E.z + z);
    m.rotation.x = rx * D2R;
    g.add(m);
    return m;
  };
  const plane = (w, h, mat, x, y, z, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(E.x + x, E.y + y, E.z + z);
    m.rotation.set(rx * D2R, ry * D2R, 0);
    g.add(m);
    return m;
  };

  // ---------- 地板 / 侧壁 / 顶棚 / 后隔框 ----------
  box(3.6, 0.06, 3.6, M.dark, 0, -1.30, 0.5);
  box(0.05, 1.5, 3.6, M.wall, -1.62, -0.55, 0.6);
  box(0.05, 1.5, 3.6, M.wall, 1.62, -0.55, 0.6);
  box(3.6, 0.05, 3.4, M.wall, 0, 0.95, 0.5);
  box(3.6, 1.6, 0.06, M.dark, 0, -0.4, 1.75);

  // ---------- 前风挡（V4.0：整体下移，扩大下视） ----------
  const wsZ = -1.66, wsY = 0.16, wsTilt = 16;
  plane(0.66, 0.98, M.glass, 0, wsY, wsZ, wsTilt);
  plane(0.92, 0.98, M.glass, -1.02, wsY - 0.02, wsZ + 0.06, wsTilt, 18);
  plane(0.92, 0.98, M.glass, 1.02, wsY - 0.02, wsZ + 0.06, wsTilt, -18);
  box(0.055, 1.06, 0.09, M.frame, 0, wsY, wsZ + 0.02);
  box(0.06, 1.06, 0.10, M.frame, -0.64, wsY + 0.02, wsZ + 0.05);
  box(0.06, 1.06, 0.10, M.frame, 0.64, wsY + 0.02, wsZ + 0.05);
  box(3.30, 0.10, 0.16, M.frame, 0, wsY + 0.55, wsZ + 0.24);
  box(3.30, 0.09, 0.18, M.frame, 0, wsY - 0.55, wsZ - 0.10);
  for (const s of [-1, 1]) box(0.5, 0.025, 0.03, M.dark, s * 0.42, wsY - 0.47, wsZ - 0.12, -70);

  // ---------- 左右侧窗 ----------
  for (const s of [-1, 1]) {
    plane(1.05, 0.66, M.glass, s * 1.60, 0.16, -0.45, 0, s * 78);
    box(0.06, 0.70, 1.10, M.frame, s * 1.60, 0.16, -0.45);
    box(0.05, 0.04, 1.15, M.frame, s * 1.55, -0.20, -0.45);
  }

  // ---------- Glareshield 遮光罩（V4.0：降低 + 变薄，跑道可见） ----------
  box(2.76, 0.07, 0.55, M.panel, 0, -0.47, -1.02, -6);
  box(2.76, 0.09, 0.09, M.panelFace, 0, -0.49, -1.30);
  box(2.76, 0.20, 0.07, M.panelFace, 0, -0.55, -0.62);
  // FCU（空客）/ MCP（波音）条：结构 + 小显示窗，数值由 HUD/AP 面板承担
  box(style === 'boeing' ? 1.10 : 0.78, 0.13, 0.06, M.panelFace, 0, -0.385, -0.94, -6);
  const nWin = style === 'boeing' ? 8 : 6;
  for (let i = 0; i < nWin; i++) box(0.075, 0.035, 0.02, M.display, (i - (nWin - 1) / 2) * 0.12, -0.385, -0.915, -6);

  // ---------- 主仪表台（V4.0 视觉修正：整体下移 0.37——旧版台顶与显示屏顶
  // 几乎与眼位齐平，遮挡了前方跑道；真机 DU 顶边约在眼位下 0.35 m） ----------
  box(2.76, 0.74, 0.20, M.panel, 0, -0.77, -1.46, -12);
  box(2.76, 0.28, 0.10, M.panelFace, 0, -0.56, -1.56, -12);
  box(2.76, 0.16, 0.12, M.panelFace, 0, -1.17, -1.36, -12);

  const screens = {};
  const bezelMat = M.frame.clone();
  bezelMat.depthTest = false; bezelMat.depthWrite = false;
  const addScreen = (key, disp, x, y, w, h) => {
    screens[key] = disp;
    disp.mesh.scale.set(w, h, 1);
    disp.mesh.position.set(E.x + x, E.y + y, E.z - 1.26);
    disp.mesh.rotation.x = -12 * D2R;
    disp.mesh.material.depthTest = false;
    disp.mesh.material.depthWrite = false;
    disp.mesh.renderOrder = 12;
    g.add(disp.mesh);
    const bez = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.08, h + 0.08), bezelMat);
    bez.position.set(E.x + x, E.y + y, E.z - 1.285);
    bez.rotation.x = -12 * D2R;
    bez.renderOrder = 11;
    g.add(bez);
  };

  if (style === 'ga') {
    // C172：六联圆表宽屏 + 右侧收音机堆栈（结构盒 + 频率窗）
    addScreen('gauges', makeDisplay(768, 300, drawGauges), -0.15, -0.64, 1.55, 0.60);
    box(0.42, 0.52, 0.10, M.panelFace, 0.98, -0.66, -1.44, -12);
    for (let i = 0; i < 3; i++) box(0.34, 0.09, 0.02, M.display, 0.98, -0.52 - i * 0.15, -1.385, -12);
  } else {
    addScreen('pfd', makeDisplay(288, 288, drawPFD), -0.80, -0.58, 0.44, 0.44);
    addScreen('nd', makeDisplay(288, 288, drawND), -0.36, -0.58, 0.44, 0.44);
    addScreen('ecam', makeDisplay(288, 400, drawECAM), 0.42, -0.62, 0.42, 0.58);
    addScreen('ecam2', makeDisplay(288, 400, drawECAM2), 0.86, -0.62, 0.42, 0.58);
    // 备用仪表：真实绘制的小屏（姿态球 + 速度/高度），替换旧版三个黑圆盘
    addScreen('standby', makeDisplay(144, 144, drawStandby), 0.06, -0.56, 0.17, 0.17);
  }

  // ---------- 中央操纵台 ----------
  box(0.60, 0.34, 1.55, M.panel, 0.05, -0.92, -0.05, 4);
  box(0.64, 0.05, 1.60, M.panelFace, 0.05, -0.74, -0.05, 4);
  box(0.30, 0.20, 0.55, M.panelFace, 0.02, -0.62, -0.42);
  const throttles = [];
  const nThr = style === 'ga' ? 1 : 2;
  for (let i = 0; i < nThr; i++) {
    const s = nThr === 1 ? 0 : (i === 0 ? -1 : 1);
    const tg = new THREE.Group();
    tg.position.set(E.x + 0.02 + s * 0.07, E.y - 0.56, E.z - 0.42);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.30), M.frame);
    arm.position.z = -0.15;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), M.dark);
    knob.position.set(0, 0.02, -0.32);
    tg.add(arm); tg.add(knob);
    g.add(tg); throttles.push(tg);
  }
  if (style === 'ga') {
    const mix = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xa02318, roughness: 0.6 }));
    mix.position.set(E.x + 0.16, E.y - 0.60, E.z - 0.55);
    g.add(mix);
  }
  const flapLever = new THREE.Group();
  flapLever.position.set(E.x + (style === 'boeing' ? 0.34 : 0.30), E.y - 0.70, E.z - 0.30);
  flapLever.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.17, 0.035), M.frame));
  g.add(flapLever);
  const spdLever = new THREE.Group();
  spdLever.position.set(E.x - 0.22, E.y - 0.70, E.z - 0.30);
  spdLever.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.15, 0.035), M.frame));
  g.add(spdLever);

  // ---------- 操纵设备：空客侧杆 / 波音与 GA 驾驶盘 ----------
  let stick = null;
  const yokes = [];
  if (style === 'airbus') {
    stick = new THREE.Group();
    stick.position.set(E.x - 0.66, E.y - 0.88, E.z - 0.30);
    stick.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.05), M.frame));
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.18, 0.12), M.dark);
    grip.position.y = 0.20;
    stick.add(grip);
    g.add(stick);
  } else {
    for (const s of [-1, 1]) {
      const yk = new THREE.Group();
      yk.position.set(E.x + s * 0.44, E.y - 0.78, E.z - 1.02);
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.42, 0.07), M.frame);
      col.position.set(0, -0.18, 0.10); col.rotation.x = 0.5;
      yk.add(col);
      const wheel = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.020, 8, 20, Math.PI * 1.5), M.dark);
      rim.rotation.z = Math.PI * 0.75;
      wheel.add(rim);
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.035, 0.03), M.dark);
      wheel.add(spoke);
      yk.add(wheel);
      g.add(yk);
      yokes.push({ group: yk, wheel });
    }
  }

  // ---------- 座椅 ----------
  for (const s of [-1, 1]) {
    const x = s < 0 ? -0.42 : 0.42;
    box(0.52, 0.12, 0.55, M.seat, x, -1.24, 0.95);
    box(0.52, 0.72, 0.12, M.seat, x, -0.86, 1.24, -8);
    box(0.30, 0.16, 0.11, M.seat, x, -0.50, 1.30, -8);
    box(0.07, 0.30, 0.07, M.frame, x, -1.10, 0.95);
    box(0.06, 0.06, 0.40, M.frame, x, -0.98, 0.78);
  }
  // 脚蹬（结构）
  for (const s of [-1, 1]) for (const p of [-1, 1]) {
    box(0.09, 0.14, 0.03, M.dark, s * 0.42 + p * 0.09, -1.13, -1.30, -20);
  }

  // ---------- 顶板 ----------
  if (style !== 'ga') {
    box(1.70, 0.07, 0.80, M.panelFace, 0.10, 0.62, -0.15, 10);
    for (let i = 0; i < 6; i++) box(0.05, 0.02, 0.30, M.glow, -0.62 + i * 0.28, 0.66, -0.20, 10);
  }

  const fill = new THREE.PointLight(0xbfd4e6, 1.15, 6.5, 1.6);
  fill.position.set(E.x, E.y + 0.2, E.z - 0.4);
  g.add(fill);
  const fill2 = new THREE.PointLight(0xffd9a8, 0.55, 4.5, 1.6);
  fill2.position.set(E.x, E.y - 0.3, E.z - 1.1);
  g.add(fill2);

  box(1.9, 0.02, 0.05, M.glowWarm, 0, 0.86, -1.30);
  box(0.05, 0.02, 1.1, M.glow, -1.55, 0.10, 0.30);
  box(0.05, 0.02, 1.1, M.glow, 1.55, 0.10, 0.30);

  let lastDraw = 0;
  function update(d, st, now, ctl) {
    if (now - lastDraw > 110) {
      lastDraw = now;
      for (const k of Object.keys(screens)) screens[k].draw(d, st);
    }
    const thr = ctl ? ctl.throttle : 0;
    throttles.forEach((t, i) => { t.rotation.x = (thr * 0.55 - 0.15) + (i ? 0.008 : 0); });
    const fMax = Math.max(...(st.ac.flapSteps || [1]));
    const fNorm = Math.min(1, Math.max(0, (st.flapPos || 0) / (fMax || 1)));
    flapLever.rotation.x = -fNorm * 0.9;
    spdLever.rotation.x = d.speedbrake ? -0.5 : 0;
    if (stick) {
      stick.rotation.x = -(d.elevPos || 0) * 0.20;
      stick.rotation.z = -(d.ailerPos || 0) * 0.18;
    }
    for (const yk of yokes) {
      yk.group.rotation.x = -(d.elevPos || 0) * 0.10;
      yk.wheel.rotation.z = -(d.ailerPos || 0) * 0.9;
    }
  }
  function setVisible(v) { g.visible = v; }

  return { group: g, screens, update, setVisible, eye };
}
