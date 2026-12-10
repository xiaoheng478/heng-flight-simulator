// HENG FLIGHT SIMULATOR — 第一人称驾驶舱（V6.0 r25：三机型独立几何全量重构）
// =====================================================================
// 说明（如实标注）：没有可合法使用的真实驾驶舱扫描模型，这里按各机型驾驶舱的
// 公开结构比例用程序化几何搭建，属「结构性近似」，不是扫描模型。
// V6.0 重构要点（按 GPT 驾驶舱视觉任务书）：
//   1) 三机型不再共用同一套几何换皮：
//      airbus —— 宽阔连续遮光罩 + FCU 条 + 单排 DU（PFD/ND/备用/双 ECAM）
//      boeing —— 分层遮光罩（中央眉 + 两侧回折）+ 独立 MCP 台 + EICAS 上屏
//                与中央下延面板上的下 DU，轮廓与空客明显不同
//      ga     —— 窄机舱（按 C172 约 1.2 m 舱宽收壳）+ 倾斜面板 + 六联圆表
//                加 3D 仪表壳环，不再是"悬浮黑平板贴圆图标"
//   2) 构图改按机身中线（CX）组织：风挡/遮光罩/主面板以中线为中心，机长
//      眼位在中线左侧——中央立柱不再正挡机长前方（旧版全部零件以眼位为
//      中心对称，等于把中柱摆在机长正前方）。
//   3) 立柱改圆角截面（圆柱压扁）并按机型收细，风挡分割三机型各不相同；
//      侧窗改成真开口（侧壁按窗带分段建），不再是实心板假窗。
//   4) 材质库分工（MeshStandardMaterial）：仪表台深灰哑光、遮光罩防反光、
//      窗框喷漆金属、仪表壳深色金属、内壁浅灰复合；屏幕改为带壳体的嵌入
//      式（壳体盒 + 屏幕微凸于壳面），不再是平面贴片。
// 眼位与 FOV 不动：eyeOf() 沿用 V5.2.0 r20 的真实设计眼位换算
// （eyeAboveGroundM − gearHeightM），本轮只改几何/材质/光照呈现。
// 坐标与飞机模型一致：机头 -Z，右 +X，上 +Y；零件位置以「机长眼位」为原点
// 给出（眼位本身取自各机型数据 eyeFromNoseM / eyeAboveGroundM）。
// =====================================================================
import * as THREE from '../../lib/three.module.min.js';
import { drawPFD, drawND, drawECAM, drawECAM2, drawStandby, drawGauges } from '../ui/displays.js';

const D2R = Math.PI / 180;

function eyeOf(ac) {
  const fromNose = ac.eyeFromNoseM || ac.lengthM * 0.09;
  // 眼高（V5.2.0 r20 视角真实化，取代 V5.1 的统一 0.40）：旧版三机型统一眼高
  // 与真机设计眼位离地高度对不上（A320 旧值折算只有 3.70 m，真值 4.56 m）。
  // 现按各机型停机设计眼位离地高度换算：eye.y = eyeAboveGroundM − gearHeightM
  // （机体原点在机身参考线，停机时原点离地 gearHeightM）。A320 4.56−3.40=1.16；
  // B738 3.66−3.60=0.06；C172 2.03−1.15=0.88。数据来源与近似标注见
  // js/data/aircraft.js 各机型条目。V5.1 的立柱收细、仪表台下移等视线改动不受影响。
  const y = (ac.eyeAboveGroundM && ac.gearHeightM) ? ac.eyeAboveGroundM - ac.gearHeightM : 0.40;
  return { x: ac.cockpitStyle === 'ga' ? -0.35 : -0.42, y, z: -ac.lengthM / 2 + fromNose };
}

// 材质库（V6.0）：按任务书参数分工，机型只差色调——
// 仪表台深灰哑光（rough .88）、遮光罩防反光（.96）、窗框喷漆金属
//（0x737b82 / rough .55 / metal .55）、仪表壳深色金属、内壁浅灰复合。
function makeMats(style) {
  const std = (color, rough, metal) =>
    new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side: THREE.DoubleSide });
  const P = {
    airbus: { dash: 0x323a42, face: 0x272e36, wall: 0x6d777f, seat: 0x2f4560 },
    boeing: { dash: 0x363129, face: 0x2a2620, wall: 0x7a7166, seat: 0x5a4a38 },
    ga: { dash: 0x2e3134, face: 0x222528, wall: 0x5f6468, seat: 0x54443a },
  }[style] || { dash: 0x323a42, face: 0x272e36, wall: 0x6d777f, seat: 0x2f4560 };
  return {
    dash: std(P.dash, 0.88, 0.08),          // 仪表台哑光塑料
    glare: std(0x24272b, 0.96, 0.02),       // 遮光罩防反光
    face: std(P.face, 0.85, 0.10),          // 面板嵌板/FCU/MCP 台面
    frame: std(0x737b82, 0.55, 0.55),       // 窗框喷漆金属
    shell: std(0x22252a, 0.45, 0.70),       // 仪表壳体深色金属
    wall: std(P.wall, 0.92, 0.02),          // 内壁浅灰复合材料
    dark: std(0x17191c, 0.92, 0.05),        // 地板/隔框/阴影缝
    seat: std(P.seat, 0.85, 0.02),
    winDark: std(0x11161c, 0.25, 0.40),     // 未通电 DU 的暗玻璃
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xcfe0ea, transparent: true, opacity: 0.10, roughness: 0.04, metalness: 0,
      clearcoat: 0.6, clearcoatRoughness: 0.08, side: THREE.DoubleSide, depthWrite: false,
    }),
    glow: new THREE.MeshBasicMaterial({ color: 0x9fb8cc }),
    glowWarm: new THREE.MeshBasicMaterial({ color: 0xd8a24a }),
    display: new THREE.MeshBasicMaterial({ color: 0x1a2129 }),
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
  const GA = style === 'ga';
  const eye = eyeOf(ac);
  const E = eye;
  const M = makeMats(style);
  const CX = -E.x;                    // 机身中线相对眼位的 x（机长在中线左侧）
  const g = new THREE.Group();
  g.name = 'cockpit';

  const box = (w, h, d, mat, x, y, z, rx = 0, ry = 0, parent = g) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(E.x + x, E.y + y, E.z + z);
    m.rotation.set(rx * D2R, ry * D2R, 0);
    parent.add(m);
    return m;
  };
  const lbox = (parent, w, h, d, mat, x, y, z, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.set(rx * D2R, ry * D2R, 0);
    parent.add(m);
    return m;
  };
  const plane = (w, h, mat, x, y, z, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(E.x + x, E.y + y, E.z + z);
    m.rotation.set(rx * D2R, ry * D2R, 0);
    g.add(m);
    return m;
  };
  // 圆角立柱：圆柱压扁成椭圆截面（宽向 ×1.3、前后向 ×0.6），比方柱柔和得多
  const post = (r, len, mat, x, y, z, rx = 0, ry = 0) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 12), mat);
    m.scale.set(1.3, 1, 0.6);
    m.position.set(E.x + x, E.y + y, E.z + z);
    m.rotation.set(rx * D2R, ry * D2R, 0);
    g.add(m);
    return m;
  };

  // ================= 机舱壳体（侧壁按侧窗带分段，侧窗是真开口） =================
  const half = GA ? 0.60 : 1.62;          // 舱半宽（C172 约 1.2 m 舱宽）
  const ceilY = GA ? 0.62 : 0.98;
  const floorY = GA ? -0.98 : -1.30;
  const band = GA
    ? { y0: -0.10, y1: 0.44, z: -0.28, d: 0.88, t: 0.04 }
    : { y0: -0.14, y1: 0.50, z: -0.42, d: 1.04, t: 0.05 };
  const bandH = band.y1 - band.y0, bandCy = (band.y0 + band.y1) / 2;
  box(2 * half + 0.1, 0.06, 3.8, M.dark, CX, floorY - 0.03, 0.45);                 // 地板
  box(2 * half + 0.1, 0.05, 3.8, M.wall, CX, ceilY + 0.02, 0.45);                  // 顶棚
  box(2 * half + 0.1, ceilY - floorY, 0.06, M.dark, CX, (ceilY + floorY) / 2, 1.82); // 后隔框
  for (const s of [-1, 1]) {
    const wx = CX + s * half;
    box(band.t, band.y0 - floorY, 3.8, M.wall, wx, (floorY + band.y0) / 2, 0.45);  // 窗下墙
    box(band.t, ceilY - band.y1, 3.8, M.wall, wx, (band.y1 + ceilY) / 2, 0.45);    // 窗上墙
    const zF = band.z - band.d / 2, zA = band.z + band.d / 2;
    box(band.t, bandH, zF + 1.45, M.wall, wx, bandCy, (zF - 1.45) / 2);            // 窗前墙段
    box(band.t, bandH, 2.35 - zA, M.wall, wx, bandCy, (zA + 2.35) / 2);            // 窗后墙段
    // 侧窗玻璃 + 窗框（细条 + 圆角立柱，不再是实心板）
    plane(band.d, bandH, M.glass, CX + s * (half - 0.035), bandCy, band.z, 0, s * 80);
    box(0.04, 0.045, band.d + 0.08, M.frame, CX + s * (half - 0.02), band.y1 - 0.01, band.z);
    box(0.04, 0.045, band.d + 0.08, M.frame, CX + s * (half - 0.02), band.y0 + 0.01, band.z);
    post(GA ? 0.016 : 0.020, bandH + 0.02, M.frame, CX + s * (half - 0.02), bandCy, zF);
    post(GA ? 0.016 : 0.020, bandH + 0.02, M.frame, CX + s * (half - 0.02), bandCy, zA);
  }

  // ================= 前风挡（三机型三种分割，立柱随玻璃倾角） =================
  function windshield(o) {
    for (const p of o.panes) plane(p.w, o.h, M.glass, CX + p.dx, o.y, o.z + (p.dz || 0), o.tilt, p.ry || 0);
    for (const p of o.posts) post(p.r, o.h + 0.04, M.frame, CX + p.dx, o.y, o.z + 0.02 + (p.dz || 0), o.tilt, p.ry || 0);
    const ct = Math.cos(o.tilt * D2R), st = Math.sin(o.tilt * D2R);
    box(o.totalW, 0.050, 0.10, M.frame, CX, o.y + ct * o.h / 2, o.z + st * o.h / 2, o.tilt);   // 上框
    box(o.totalW, 0.045, 0.12, M.frame, CX, o.y - ct * o.h / 2, o.z - st * o.h / 2, o.tilt);   // 下框
  }
  if (style === 'airbus') {
    // 空客：左右各一整块前风挡 + 外张侧片，中柱在中线（机长视线右侧）
    windshield({
      tilt: 16, z: -1.66, y: 0.16, h: 0.98, totalW: 3.30,
      panes: [
        { dx: -0.50, w: 0.92 }, { dx: 0.50, w: 0.92 },
        { dx: -1.17, w: 0.52, ry: 27, dz: 0.15 }, { dx: 1.17, w: 0.52, ry: -27, dz: 0.15 },
        { dx: -1.50, w: 0.40, ry: 52, dz: 0.38 }, { dx: 1.50, w: 0.40, ry: -52, dz: 0.38 },
      ],
      posts: [
        { dx: 0, r: 0.017 },
        { dx: -0.98, r: 0.019, ry: 24, dz: 0.06 }, { dx: 0.98, r: 0.019, ry: -24, dz: 0.06 },
        { dx: -1.38, r: 0.018, ry: 40, dz: 0.26 }, { dx: 1.38, r: 0.018, ry: -40, dz: 0.26 },
      ],
    });
  } else if (style === 'boeing') {
    // 波音：更直立、四片式（L1/L2 分界柱是 737 的招牌），立柱略粗于空客
    windshield({
      tilt: 11, z: -1.70, y: 0.17, h: 0.96, totalW: 3.30,
      panes: [
        { dx: -0.30, w: 0.56 }, { dx: 0.30, w: 0.56 },
        { dx: -0.83, w: 0.44, ry: 20, dz: 0.09 }, { dx: 0.83, w: 0.44, ry: -20, dz: 0.09 },
        { dx: -1.30, w: 0.52, ry: 48, dz: 0.32 }, { dx: 1.30, w: 0.52, ry: -48, dz: 0.32 },
      ],
      posts: [
        { dx: 0, r: 0.020 },
        { dx: -0.60, r: 0.018, ry: 10, dz: 0.03 }, { dx: 0.60, r: 0.018, ry: -10, dz: 0.03 },
        { dx: -1.06, r: 0.020, ry: 30, dz: 0.16 }, { dx: 1.06, r: 0.020, ry: -30, dz: 0.16 },
      ],
    });
  } else {
    // C172：双片式、近直立、中分细柱，视野开阔
    windshield({
      tilt: 7, z: -1.18, y: 0.20, h: 0.82, totalW: 1.30,
      panes: [{ dx: -0.30, w: 0.57 }, { dx: 0.30, w: 0.57 }],
      posts: [
        { dx: 0, r: 0.013 },
        { dx: -0.60, r: 0.015, ry: 16, dz: 0.03 }, { dx: 0.60, r: 0.015, ry: -16, dz: 0.03 },
      ],
    });
  }
  // 机头甲板（面板顶到风挡下框之间的斜面盖板，避免露出空洞）
  if (GA) box(1.24, 0.03, 0.40, M.dash, CX, -0.36, -1.28, 16);
  else box(2.90, 0.03, 0.52, M.dash, CX, -0.375, -1.60, 18);

  // ================= 遮光罩 + FCU/MCP（三机型三种轮廓） =================
  const glareG = new THREE.Group();
  glareG.position.set(E.x + CX, E.y + (GA ? -0.44 : -0.465), E.z + (GA ? -1.00 : -1.06));
  glareG.rotation.x = -6 * D2R;
  g.add(glareG);
  const knob = (parent, x, y, z, r = 0.016) => {
    const k = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.02, 12), M.shell);
    k.position.set(x, y, z); k.rotation.x = Math.PI / 2 - 0.35;
    parent.add(k); return k;
  };
  if (style === 'airbus') {
    lbox(glareG, 3.00, 0.055, 0.54, M.glare, 0, 0, 0);                       // 宽阔连续眉
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 3.00, 12), M.glare);
    lip.rotation.z = Math.PI / 2; lip.position.set(0, -0.008, -0.27); glareG.add(lip);  // 前缘圆弧
    lbox(glareG, 3.00, 0.016, 0.016, M.dark, 0, -0.034, -0.18);              // 接缝阴影线
    // FCU 条（结构 + 显示窗 + 旋钮；数值由 HUD/AP 面板承担）
    box(0.80, 0.125, 0.055, M.face, CX, -0.378, -0.955, -6);
    for (let i = 0; i < 6; i++) box(0.075, 0.034, 0.018, M.display, CX + (i - 2.5) * 0.12, -0.378, -0.928, -6);
    for (let i = 0; i < 4; i++) {
      const k = knob(g, 0, 0, 0);
      k.position.set(E.x + CX + (i - 1.5) * 0.19, E.y - 0.452, E.z - 0.945);
    }
  } else if (style === 'boeing') {
    lbox(glareG, 1.60, 0.055, 0.50, M.glare, 0, 0, 0);                       // 中央眉
    lbox(glareG, 0.85, 0.050, 0.44, M.glare, -1.13, -0.004, 0.03, 0, 10);    // 两侧回折
    lbox(glareG, 0.85, 0.050, 0.44, M.glare, 1.13, -0.004, 0.03, 0, -10);
    const lip = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 1.60, 12), M.glare);
    lip.rotation.z = Math.PI / 2; lip.position.set(0, -0.008, -0.25); glareG.add(lip);
    lbox(glareG, 2.90, 0.016, 0.016, M.dark, 0, -0.034, -0.16);
    // 独立 MCP 台：抬起的独立盒体 + 8 显示窗 + 一排旋钮（波音招牌层次）
    const mcpG = new THREE.Group();
    mcpG.position.set(E.x + CX, E.y - 0.375, E.z - 0.99);
    mcpG.rotation.x = -26 * D2R;
    g.add(mcpG);
    lbox(mcpG, 1.34, 0.115, 0.05, M.face, 0, 0, 0);
    for (let i = 0; i < 8; i++) lbox(mcpG, 0.070, 0.032, 0.015, M.display, (i - 3.5) * 0.115, 0.018, 0.030);
    for (let i = 0; i < 5; i++) knob(mcpG, (i - 2) * 0.22, -0.034, 0.030, 0.015);
  } else {
    // C172：只有仪表台上方一条窄眉
    lbox(glareG, 1.36, 0.040, 0.30, M.glare, -0.45, 0, 0);
    lbox(glareG, 1.36, 0.014, 0.014, M.dark, -0.45, -0.026, -0.10);
  }

  // ================= 主仪表台 + 嵌入式屏幕 =================
  const screens = {};
  const panelG = new THREE.Group();
  const PC = GA
    ? { x: 0.10, y: -0.72, z: -1.16, tilt: -14 }
    : { x: CX, y: style === 'boeing' ? -0.78 : -0.80, z: -1.46, tilt: style === 'boeing' ? -10 : -12 };
  panelG.position.set(E.x + PC.x, E.y + PC.y, E.z + PC.z);
  panelG.rotation.x = PC.tilt * D2R;
  g.add(panelG);
  const pbox = (w, h, d, mat, x, y, z) => lbox(panelG, w, h, d, mat, x, y, z);
  // 嵌入式显示单元：金属壳体盒 + 屏幕微凸于壳面（保留原 CanvasTexture 动态绘制）
  const addScreen = (key, disp, x, y, w, h, zoff = 0) => {
    screens[key] = disp;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(w + 0.055, h + 0.055, 0.034), M.shell);
    housing.position.set(x, y, zoff + 0.018);
    panelG.add(housing);
    disp.mesh.scale.set(w, h, 1);
    disp.mesh.position.set(x, y, zoff + 0.037);
    disp.mesh.material.depthTest = false;
    disp.mesh.material.depthWrite = false;
    disp.mesh.renderOrder = 12;
    panelG.add(disp.mesh);
  };
  const addBlank = (x, y, w, h) => {          // 未通电 DU（副驾驶侧占位暗屏）
    const b = new THREE.Mesh(new THREE.BoxGeometry(w + 0.055, h + 0.055, 0.034), M.shell);
    b.position.set(x, y, 0.018); panelG.add(b);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.winDark);
    gl.position.set(x, y, 0.036); panelG.add(gl);
  };

  if (style === 'ga') {
    pbox(1.72, 0.58, 0.13, M.dash, 0, 0, -0.065);
    pbox(1.72, 0.04, 0.025, M.glare, 0, 0.27, 0.004);
    addScreen('gauges', makeDisplay(768, 300, drawGauges), -0.20, 0.08, 1.30, 0.508);
    // 六联圆表 3D 壳环：与 drawGauges 的画布布局逐个对位（6 等分、cy 在 46% 高处）
    const ringGeo = new THREE.TorusGeometry(0.094, 0.011, 8, 28);
    for (let i = 0; i < 6; i++) {
      const ring = new THREE.Mesh(ringGeo, M.shell);
      ring.position.set(-0.20 + ((i + 0.5) / 6 - 0.5) * 1.30, 0.08 + 0.020, 0.041);
      panelG.add(ring);
    }
    // 右侧收音机堆栈（结构盒 + 频率窗 + 小旋钮）
    pbox(0.34, 0.48, 0.09, M.face, 0.68, 0.0, 0.01);
    for (let i = 0; i < 3; i++) pbox(0.27, 0.075, 0.015, M.display, 0.68, 0.155 - i * 0.155, 0.062);
    knob(panelG, 0.575, -0.20, 0.045, 0.012);
    knob(panelG, 0.785, -0.20, 0.045, 0.012);
  } else if (style === 'airbus') {
    pbox(3.00, 0.74, 0.18, M.dash, 0, 0, -0.09);
    pbox(3.00, 0.05, 0.03, M.glare, 0, 0.345, 0.005);
    pbox(3.00, 0.16, 0.10, M.face, 0, -0.44, -0.05);
    addScreen('pfd', makeDisplay(288, 288, drawPFD), -1.24, 0.14, 0.44, 0.44);
    addScreen('nd', makeDisplay(288, 288, drawND), -0.79, 0.14, 0.44, 0.44);
    addScreen('standby', makeDisplay(144, 144, drawStandby), -0.40, 0.17, 0.16, 0.16);
    addScreen('ecam', makeDisplay(288, 400, drawECAM), 0.02, 0.09, 0.42, 0.56);
    addScreen('ecam2', makeDisplay(288, 400, drawECAM2), 0.46, 0.09, 0.42, 0.56);
    addBlank(1.06, 0.14, 0.44, 0.44);
  } else {
    pbox(2.95, 0.70, 0.18, M.dash, 0, 0, -0.09);
    pbox(2.95, 0.05, 0.03, M.glare, 0, 0.325, 0.005);
    pbox(2.95, 0.15, 0.10, M.face, 0, -0.415, -0.05);
    pbox(0.58, 0.52, 0.15, M.dash, 0, -0.40, -0.03);          // 中央下延面板（下 DU 座）
    addScreen('pfd', makeDisplay(288, 288, drawPFD), -1.24, 0.11, 0.44, 0.44);
    addScreen('nd', makeDisplay(288, 288, drawND), -0.79, 0.11, 0.44, 0.44);
    addScreen('standby', makeDisplay(144, 144, drawStandby), -0.40, 0.14, 0.16, 0.16);
    addScreen('ecam', makeDisplay(288, 400, drawECAM), 0, 0.09, 0.40, 0.52);
    addScreen('ecam2', makeDisplay(288, 400, drawECAM2), 0, -0.40, 0.36, 0.46, 0.045);
    addBlank(0.86, 0.11, 0.42, 0.44);
    addBlank(1.27, 0.11, 0.32, 0.44);
  }

  // ================= 中央操纵台 + 油门/手柄 =================
  const throttles = [];
  if (GA) {
    box(0.44, 0.26, 1.05, M.dash, CX, -0.82, 0.02, 4);
    box(0.48, 0.04, 1.10, M.face, CX, -0.685, 0.02, 4);
  } else {
    box(0.60, 0.34, 1.55, M.dash, CX, -0.92, -0.05, 4);
    box(0.64, 0.05, 1.60, M.face, CX, -0.745, -0.05, 4);
    box(0.30, 0.20, 0.55, M.face, CX - 0.03, -0.62, -0.42);
  }
  const nThr = GA ? 1 : 2;
  const thrBase = GA ? { x: CX - 0.04, y: -0.60, z: -0.28 } : { x: CX - 0.03, y: -0.56, z: -0.42 };
  for (let i = 0; i < nThr; i++) {
    const s = nThr === 1 ? 0 : (i === 0 ? -1 : 1);
    const tg = new THREE.Group();
    tg.position.set(E.x + thrBase.x + s * 0.07, E.y + thrBase.y, E.z + thrBase.z);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.30), M.frame);
    arm.position.z = -0.15;
    const knobM = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), M.dark);
    knobM.position.set(0, 0.02, -0.32);
    tg.add(arm); tg.add(knobM);
    g.add(tg); throttles.push(tg);
  }
  if (GA) {
    const mix = new THREE.Mesh(new THREE.SphereGeometry(0.033, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xa02318, roughness: 0.6 }));
    mix.position.set(E.x + CX + 0.12, E.y - 0.63, E.z - 0.36);
    g.add(mix);
  }
  const flapLever = new THREE.Group();
  flapLever.position.set(E.x + CX + (GA ? 0.26 : 0.32), E.y + (GA ? -0.64 : -0.70), E.z + (GA ? -0.22 : -0.30));
  flapLever.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.17, 0.035), M.frame));
  g.add(flapLever);
  const spdLever = new THREE.Group();
  spdLever.position.set(E.x + CX - (GA ? 0.26 : 0.32), E.y + (GA ? -0.64 : -0.70), E.z + (GA ? -0.22 : -0.30));
  if (GA) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.014, 8, 20), M.dark);
    wheel.rotation.y = Math.PI / 2;
    spdLever.add(wheel);                       // C172 无减速板：此处是配平轮（结构占位）
  } else {
    spdLever.add(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.15, 0.035), M.frame));
  }
  g.add(spdLever);

  // ================= 操纵设备：空客侧杆 / 波音与 GA 驾驶盘 =================
  let stick = null;
  const yokes = [];
  if (style === 'airbus') {
    stick = new THREE.Group();
    stick.position.set(E.x - 0.40, E.y - 0.86, E.z - 0.28);
    stick.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.05), M.frame));
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.18, 0.12), M.dark);
    grip.position.y = 0.20;
    stick.add(grip);
    g.add(stick);
  } else {
    const yokeXs = GA ? [0, 0.62] : [0, 0.84];
    for (const sx of yokeXs) {
      const yk = new THREE.Group();
      yk.position.set(E.x + sx, E.y + (GA ? -0.74 : -0.80), E.z + (GA ? -0.86 : -1.06));
      if (GA) yk.scale.setScalar(0.85);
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

  // ================= 座椅 / 脚蹬 =================
  const seatXs = GA ? [0, 0.62] : [0, 0.84];
  for (const sx of seatXs) {
    if (GA) {
      box(0.46, 0.10, 0.48, M.seat, sx, -0.82, 0.78);
      box(0.46, 0.58, 0.10, M.seat, sx, -0.50, 1.00, -8);
      box(0.24, 0.13, 0.09, M.seat, sx, -0.22, 1.06, -8);
    } else {
      box(0.52, 0.12, 0.55, M.seat, sx, -1.24, 0.95);
      box(0.52, 0.72, 0.12, M.seat, sx, -0.86, 1.24, -8);
      box(0.30, 0.16, 0.11, M.seat, sx, -0.50, 1.30, -8);
      box(0.07, 0.30, 0.07, M.frame, sx, -1.10, 0.95);
      box(0.06, 0.06, 0.40, M.frame, sx, -0.98, 0.78);
    }
  }
  for (const sx of seatXs) for (const p of [-1, 1]) {
    if (GA) box(0.08, 0.12, 0.03, M.dark, sx + p * 0.08, -0.88, -0.95, -20);
    else box(0.09, 0.14, 0.03, M.dark, sx + p * 0.09, -1.13, -1.30, -20);
  }

  // ================= 顶板 / 灯光 / 灯带 =================
  if (!GA) {
    box(1.70, 0.07, 0.80, M.face, CX, 0.62, -0.15, 10);
    for (let i = 0; i < 6; i++) box(0.05, 0.02, 0.30, M.glow, CX - 0.70 + i * 0.28, 0.66, -0.20, 10);
  }
  const fill = new THREE.PointLight(0xc6dcee, 1.6, 7.5, 1.5);
  fill.position.set(E.x + CX, E.y + 0.2, E.z - 0.4);
  g.add(fill);
  const fill2 = new THREE.PointLight(0xffd9a8, 0.7, 5.2, 1.5);
  fill2.position.set(E.x + CX, E.y - 0.3, E.z - 0.7);
  g.add(fill2);

  box(GA ? 1.0 : 1.9, 0.02, 0.05, M.glowWarm, CX, GA ? 0.55 : 0.86, GA ? -1.10 : -1.30);
  box(0.05, 0.02, 1.1, M.glow, CX - (half - 0.06), 0.10, 0.30);
  box(0.05, 0.02, 1.1, M.glow, CX + (half - 0.06), 0.10, 0.30);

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
