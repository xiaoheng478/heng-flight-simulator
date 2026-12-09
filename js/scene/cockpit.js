// HENG FLIGHT SIMULATOR — A320 第一人称驾驶舱（V2.1）
// =====================================================================
// 说明（如实标注）：没有可合法使用的 A320 驾驶舱扫描模型，这里按 A320 驾驶舱的
// 公开结构比例用程序化几何搭建：三块前风挡（中央 + 左右）与窗框/立柱、左右侧窗、
// Glareshield 遮光罩、主仪表台（PFD / ND / ECAM 显示屏，内容由 displays.js 用真实
// 飞行数据绘制）、中央操纵台（油门杆 / 襟翼杆 / 减速板杆，随实际输入运动）、
// 机长侧杆、机长与副驾座椅、顶板与内部照明。属「结构性近似」，不是扫描模型。
//
// 坐标与飞机模型一致：机头 -Z，右 +X，上 +Y，轮胎底 y = -gearHeight。
// 所有内部零件都以「机长眼位」为基准偏移摆放，保证不管机型长度如何变化，
// 视线、遮光罩、仪表台三者的遮挡关系始终正确（这是之前"仪表被遮光罩挡住"的根因）。
// =====================================================================
import * as THREE from '../../lib/three.module.min.js';
import { drawPFD, drawND, drawECAM } from '../ui/displays.js';

const D2R = Math.PI / 180;

// 眼位（相对机身坐标）：机长座椅中心，机身中心线上方 0.30 m，机头后 3.35 m
function eyeOf(ac) { return { x: -0.42, y: 0.30, z: -ac.lengthM / 2 + 3.35 }; }

function makeMats() {
  const std = (color, rough, metal, emissive = 0x000000, emiI = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side: THREE.DoubleSide, emissive, emissiveIntensity: emiI });
  return {
    wall: std(0x39424c, 0.9, 0.05, 0x0b0e12, 0.5),
    panel: std(0x2c333b, 0.75, 0.2, 0x0a0d10, 0.6),
    panelFace: std(0x232a31, 0.8, 0.15, 0x080a0d, 0.7),
    dark: std(0x14181d, 0.9, 0.1, 0x05070a, 0.5),
    frame: std(0x1d2228, 0.55, 0.45),
    seat: std(0x2f4560, 0.8, 0.05, 0x070a10, 0.4),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xbfd6e4, transparent: true, opacity: 0.055, roughness: 0.05, metalness: 0,
      clearcoat: 1, clearcoatRoughness: 0.05, side: THREE.DoubleSide, depthWrite: false,
    }),
    glow: new THREE.MeshBasicMaterial({ color: 0x9fb8cc }),
    glowWarm: new THREE.MeshBasicMaterial({ color: 0xd8a24a }),
    display: new THREE.MeshBasicMaterial({ color: 0x243038 }),
  };
}

// 显示屏：canvas → texture；update 内部按 9 Hz 节流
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
    draw(data, st) {
      ctx.save();
      drawFn(ctx, w, h, data, st);
      ctx.restore();
      tex.needsUpdate = true;
    },
  };
}

export function buildCockpit(ac) {
  const eye = eyeOf(ac);
  const E = eye;
  const M = makeMats();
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
  box(3.6, 0.06, 3.6, M.dark, 0, -1.30, 0.5);                       // 地板
  box(0.05, 1.5, 3.6, M.wall, -1.62, -0.55, 0.6);                   // 左壁
  box(0.05, 1.5, 3.6, M.wall, 1.62, -0.55, 0.6);                    // 右壁
  box(3.6, 0.05, 3.4, M.wall, 0, 0.95, 0.5);                        // 顶棚
  box(3.6, 1.6, 0.06, M.dark, 0, -0.4, 1.75);                       // 后隔框

  // ---------- 前风挡：中央 + 左右，后倾 18° ----------
  const wsZ = -1.66, wsY = 0.30, wsTilt = 16;
  plane(0.66, 0.92, M.glass, 0, wsY, wsZ, wsTilt);
  plane(0.92, 0.92, M.glass, -1.02, wsY - 0.02, wsZ + 0.06, wsTilt, 18);
  plane(0.92, 0.92, M.glass, 1.02, wsY - 0.02, wsZ + 0.06, wsTilt, -18);
  // 窗框：中央立柱、两根 A 柱、上沿、下沿
  box(0.055, 1.02, 0.09, M.frame, 0, wsY, wsZ + 0.02);
  box(0.06, 1.02, 0.10, M.frame, -0.64, wsY + 0.02, wsZ + 0.05);
  box(0.06, 1.02, 0.10, M.frame, 0.64, wsY + 0.02, wsZ + 0.05);
  box(3.30, 0.10, 0.16, M.frame, 0, wsY + 0.52, wsZ + 0.24);
  box(3.30, 0.09, 0.18, M.frame, 0, wsY - 0.52, wsZ - 0.10);
  for (const s of [-1, 1]) box(0.5, 0.025, 0.03, M.dark, s * 0.42, wsY - 0.44, wsZ - 0.12, -70);

  // ---------- 左右侧窗 ----------
  for (const s of [-1, 1]) {
    plane(1.05, 0.66, M.glass, s * 1.60, 0.26, -0.45, 0, s * 78);
    box(0.06, 0.70, 1.10, M.frame, s * 1.60, 0.26, -0.45);
    box(0.05, 0.04, 1.15, M.frame, s * 1.55, -0.10, -0.45);
  }

  // ---------- Glareshield 遮光罩 ----------
  box(2.76, 0.09, 0.72, M.panel, 0, -0.40, -0.92, -6);              // 遮光罩顶面
  box(2.76, 0.10, 0.09, M.panelFace, 0, -0.42, -1.28);              // 前缘唇口
  box(2.76, 0.24, 0.07, M.panelFace, 0, -0.50, -0.56);              // 靠飞行员一侧立面
  // FCU 面板（结构：暗底 + 三组小显示窗，不冒充可操作功能）
  box(0.78, 0.14, 0.06, M.panelFace, 0, -0.31, -0.86, -6);
  for (let i = 0; i < 6; i++) box(0.075, 0.035, 0.02, M.display, -0.30 + i * 0.12, -0.31, -0.83, -6);

  // ---------- 主仪表台 MIP + 显示屏 ----------
  box(2.76, 0.74, 0.20, M.panel, 0, -0.40, -1.46, -12);             // 台体
  box(2.76, 0.28, 0.10, M.panelFace, 0, -0.19, -1.56, -12);         // 上沿
  box(2.76, 0.16, 0.12, M.panelFace, 0, -0.80, -1.36, -12);         // 下沿饰条

  const screens = {
    pfd: makeDisplay(288, 288, drawPFD),
    nd: makeDisplay(288, 288, drawND),
    ecam: makeDisplay(288, 288, drawECAM),
    ecam2: makeDisplay(288, 288, drawECAM),
  };
  const specs = [['pfd', -0.80], ['nd', -0.36], ['ecam', 0.62], ['ecam2', 0.98]];
  // 显示屏做成"面板内嵌屏"：关闭深度测试 + 提高 renderOrder，保证任何姿态下都不会被
  // 仪表台/遮光罩的实体几何切成半块（之前"只看到一条屏"就是被台体前脸挡掉）。
  const bezelMat = M.frame.clone();
  bezelMat.depthTest = false; bezelMat.depthWrite = false;
  for (const [k, x] of specs) {
    const s = screens[k];
    s.mesh.scale.set(0.44, 0.44, 1);
    s.mesh.position.set(E.x + x, E.y - 0.24, E.z - 1.26);
    s.mesh.rotation.x = -12 * D2R;
    s.mesh.material.depthTest = false;
    s.mesh.material.depthWrite = false;
    s.mesh.renderOrder = 12;
    g.add(s.mesh);
    const bez = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.52), bezelMat);
    bez.position.set(E.x + x, E.y - 0.24, E.z - 1.285);
    bez.rotation.x = -12 * D2R;
    bez.renderOrder = 11;
    g.add(bez);
  }
  for (let i = 0; i < 3; i++) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.045, 12), new THREE.MeshBasicMaterial({ color: 0x12161b }));
    d.position.set(E.x + 0.10 + i * 0.11, E.y - 0.19, E.z - 1.30);
    d.rotation.x = -12 * D2R;
    g.add(d);
  }

  // ---------- 中央操纵台 Pedestal ----------
  box(0.60, 0.34, 1.55, M.panel, 0.05, -0.92, -0.05, 4);
  box(0.64, 0.05, 1.60, M.panelFace, 0.05, -0.74, -0.05, 4);
  box(0.30, 0.20, 0.55, M.panelFace, 0.02, -0.62, -0.42);
  const throttles = [];
  for (const s of [-1, 1]) {
    const tg = new THREE.Group();
    tg.position.set(E.x + 0.02 + s * 0.07, E.y - 0.56, E.z - 0.42);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.30), M.frame);
    arm.position.z = -0.15;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), M.dark);
    knob.position.set(0, 0.02, -0.32);
    tg.add(arm); tg.add(knob);
    g.add(tg); throttles.push(tg);
  }
  const flapLever = new THREE.Group();
  flapLever.position.set(E.x + 0.30, E.y - 0.70, E.z - 0.30);
  flapLever.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.17, 0.035), M.frame));
  g.add(flapLever);
  const spdLever = new THREE.Group();
  spdLever.position.set(E.x - 0.22, E.y - 0.70, E.z - 0.30);
  spdLever.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.15, 0.035), M.frame));
  g.add(spdLever);

  // ---------- 机长侧杆 ----------
  const stick = new THREE.Group();
  stick.position.set(E.x - 0.66, E.y - 0.88, E.z - 0.30);
  stick.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.05), M.frame));
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.18, 0.12), M.dark);
  grip.position.y = 0.20;
  stick.add(grip);
  g.add(stick);

  // ---------- 座椅（机长 + 副驾） ----------
  for (const s of [-1, 1]) {
    const x = s < 0 ? -0.42 : 0.42;
    box(0.52, 0.12, 0.55, M.seat, x, -1.24, 0.95);
    box(0.52, 0.72, 0.12, M.seat, x, -0.86, 1.24, -8);
    box(0.30, 0.16, 0.11, M.seat, x, -0.50, 1.30, -8);
    box(0.07, 0.30, 0.07, M.frame, x, -1.10, 0.95);
    box(0.06, 0.06, 0.40, M.frame, x, -0.98, 0.78);
  }

  // ---------- 顶板 Overhead ----------
  box(1.70, 0.07, 0.80, M.panelFace, 0.10, 0.62, -0.15, 10);
  for (let i = 0; i < 6; i++) box(0.05, 0.02, 0.30, M.glow, -0.62 + i * 0.28, 0.66, -0.20, 10);

  // 驾驶舱内补光：仅驾驶舱可见时参与光照，外部视角随组隐藏不产生开销
  const fill = new THREE.PointLight(0xbfd4e6, 1.15, 6.5, 1.6);
  fill.position.set(E.x, E.y + 0.2, E.z - 0.4);
  g.add(fill);
  const fill2 = new THREE.PointLight(0xffd9a8, 0.55, 4.5, 1.6);
  fill2.position.set(E.x, E.y - 0.3, E.z - 1.1);
  g.add(fill2);

  // ---------- 内部照明（自发光细条） ----------
  box(1.9, 0.02, 0.05, M.glowWarm, 0, 0.86, -1.30);
  box(0.05, 0.02, 1.1, M.glow, -1.55, 0.10, 0.30);
  box(0.05, 0.02, 1.1, M.glow, 1.55, 0.10, 0.30);

  let lastDraw = 0;
  function update(d, st, now, ctl) {
    if (now - lastDraw > 110) {         // ~9 Hz，避免每帧重绘 4 张 canvas
      lastDraw = now;
      screens.pfd.draw(d, st);
      screens.nd.draw(d, st);
      screens.ecam.draw(d, st);
      screens.ecam2.draw(d, st);
    }
    const thr = ctl ? ctl.throttle : 0;
    throttles.forEach((t, i) => { t.rotation.x = (thr * 0.55 - 0.15) + (i ? 0.008 : 0); });
    // 襟翼杆按实际襟翼位置（归一化）摆动：旧版读 d.flapPos（derived 里没有此字段，
    // 杆子从来不动）；且角度制机型若按度数直乘会转过头（V3.0 修复）
    const fMax = Math.max(...(st.ac.flapSteps || [1]));
    const fNorm = Math.min(1, Math.max(0, (st.flapPos || 0) / (fMax || 1)));
    flapLever.rotation.x = -fNorm * 0.9;
    spdLever.rotation.x = d.speedbrake ? -0.5 : 0;
    stick.rotation.x = -(d.elevPos || 0) * 0.20;
    stick.rotation.z = -(d.ailerPos || 0) * 0.18;
  }
  function setVisible(v) { g.visible = v; }

  return { group: g, screens, update, setVisible, eye };
}
