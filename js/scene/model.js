// HENG FLIGHT SIMULATOR — 程序化飞机 3D 模型（自研代码生成，无第三方模型素材）
// 模型精度：基础低多边形，机型特征齐全（机身/机翼/尾翼/发动机/起落架/螺旋桨）。
// 模型局部坐标：机头朝 -Z，右翼 +X，上 +Y（与物理基向量对齐：z 轴 = -f）。
import * as THREE from '../../lib/three.module.min.js';

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.15, ...opts });
}
function box(w, h, d, color, x = 0, y = 0, z = 0, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts));
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}
function cyl(rt, rb, h, color, x = 0, y = 0, z = 0, axis = 'y', seg = 14) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(color));
  m.position.set(x, y, z);
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  m.castShadow = true;
  return m;
}

export function buildAircraftModel(ac) {
  const g = new THREE.Group();
  const parts = { gear: new THREE.Group(), prop: null, gearDoors: [] };
  const white = 0xf2f4f6, accent = ac.id === 'c172' ? 0xc0392b : 0x2471a3, dark = 0x22262b;

  if (ac.id === 'c172') {
    // 机身：主舱段 + 收尾段 + 机头
    g.add(box(1.1, 1.15, 3.4, white, 0, 0.1, 0.6));
    const tail = box(0.55, 0.6, 3.4, white, 0, 0.32, 2.9); tail.rotation.x = 0.1; g.add(tail);
    g.add(box(1.05, 0.85, 1.3, white, 0, -0.02, -1.65));
    // 座舱玻璃（驾驶舱视角隐藏，避免遮挡）
    const glass = box(1.0, 0.5, 1.5, 0x1a2a3a, 0, 0.52, -0.55, { roughness: 0.15, metalness: 0.4 });
    g.add(glass);
    // 主翼（上单翼，驾驶舱视角隐藏）
    const wingMain = box(11.0, 0.13, 1.65, white, 0, 0.78, -0.35); g.add(wingMain);
    const wingStrip = box(11.0, 0.06, 0.3, accent, 0, 0.72, 0.55); g.add(wingStrip);
    // 翼下支撑
    for (const s of [-1, 1]) {
      const strut = box(0.06, 1.0, 0.06, 0x888888, s * 1.5, 0.25, -0.3);
      strut.rotation.z = s * 0.5; g.add(strut);
    }
    // 尾翼
    g.add(box(3.3, 0.09, 0.95, white, 0, 0.55, 4.35));
    const fin = box(0.09, 1.15, 1.15, accent, 0, 1.0, 4.3); fin.rotation.x = -0.15; g.add(fin);
    // 螺旋桨（可旋转）
    const prop = new THREE.Group();
    prop.position.set(0, 0.02, -2.38);
    const blade = box(0.14, 1.9, 0.05, dark); prop.add(blade);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.4, 12), mat(accent));
    spinner.rotation.x = -Math.PI / 2; spinner.position.z = -0.1; prop.add(spinner);
    g.add(prop); parts.prop = prop;
    parts.cockpitHide = [glass, wingMain, wingStrip, prop];
    // 固定起落架
    const gear = parts.gear;
    gear.add(cyl(0.05, 0.05, 0.75, 0x666666, 0, -0.75, -1.5));
    gear.add(cyl(0.26, 0.26, 0.16, dark, 0, -1.12, -1.5, 'x'));
    for (const s of [-1, 1]) {
      const leg = cyl(0.05, 0.05, 0.8, 0x666666, s * 0.75, -0.7, 0.5);
      leg.rotation.z = s * 0.25; gear.add(leg);
      gear.add(cyl(0.3, 0.3, 0.18, dark, s * 0.85, -1.1, 0.5, 'x'));
    }
    g.add(gear);
    g.userData.eye = { x: 0.28, y: 0.6, z: -0.75 };  // 驾驶舱视角（飞行员头部位置）
    g.userData.gearHeight = 1.25;                     // 停机时重心离地（用于渲染对齐）
  } else {
    // B737-800：机身圆柱 + 机头/尾锥
    const fus = cyl(1.88, 1.88, 30, white, 0, 0, 2, 'z', 20); g.add(fus);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.88, 18, 12), mat(white));
    nose.scale.set(1, 0.92, 1.6); nose.position.set(0, -0.08, -12.8); nose.castShadow = true; g.add(nose);
    const tailC = cyl(0.5, 1.85, 7.5, white, 0, 0.55, 16.5, 'z', 16); tailC.rotation.x = Math.PI / 2 + 0.1; g.add(tailC);
    // 驾驶舱窗 + 客窗带（驾驶舱视角隐藏，避免遮挡）
    const glassJ = box(2.6, 0.55, 0.9, 0x10161f, 0, 0.75, -14.6, { roughness: 0.15, metalness: 0.4 });
    g.add(glassJ);
    const bandJ = box(3.82, 0.5, 24, 0x2c3e50, 0, 0.45, 1.5, { roughness: 0.3 });
    g.add(bandJ);
    parts.cockpitHide = [glassJ, bandJ];
    // 涂装色带
    g.add(box(3.84, 0.35, 30, accent, 0, -0.55, 2));
    // 主翼（下单翼，后掠）
    for (const s of [-1, 1]) {
      const wing = box(16.5, 0.28, 3.4, white, s * 9.2, -0.95, 1.8);
      wing.rotation.y = s * -0.42; wing.rotation.z = s * 0.055; g.add(wing);
      const winglet = box(0.12, 1.5, 1.1, accent, s * 17.2, -0.25, 5.1);
      winglet.rotation.y = s * -0.42; g.add(winglet);
      // 发动机吊舱
      const eng = cyl(1.05, 0.95, 3.6, 0xd7dbdd, s * 5.6, -1.75, -0.9, 'z', 16); g.add(eng);
      const intake = cyl(0.92, 0.92, 0.25, 0x111111, s * 5.6, -1.75, -2.75, 'z', 16); g.add(intake);
    }
    // 尾翼
    const fin = box(0.28, 5.6, 3.4, accent, 0, 3.6, 17.6); fin.rotation.x = 0.35; g.add(fin);
    g.add(box(11.5, 0.22, 2.2, white, 0, 1.55, 18.6));
    // 可收放起落架
    const gear = parts.gear;
    gear.add(cyl(0.07, 0.07, 2.0, 0x777777, 0, -2.2, -11.5));
    gear.add(cyl(0.42, 0.42, 0.3, dark, -0.3, -3.25, -11.5, 'x'));
    gear.add(cyl(0.42, 0.42, 0.3, dark, 0.3, -3.25, -11.5, 'x'));
    for (const s of [-1, 1]) {
      gear.add(cyl(0.09, 0.09, 2.2, 0x777777, s * 2.1, -2.3, 3.2));
      gear.add(cyl(0.55, 0.55, 0.35, dark, s * 2.1, -3.5, 2.8, 'x'));
      gear.add(cyl(0.55, 0.55, 0.35, dark, s * 2.1, -3.5, 3.9, 'x'));
    }
    g.add(gear);
    g.userData.eye = { x: 0.85, y: 1.25, z: -13.9 };
    g.userData.gearHeight = 3.6;
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return { group: g, parts };
}
