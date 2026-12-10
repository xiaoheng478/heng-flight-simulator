// HENG FLIGHT SIMULATOR — 3D 飞行场景（程序化生成）
// 场景以「所选跑道坐标系」构建：跑道入口在原点，跑道沿 -Z 延伸，
// 整个机场组按跑道航向旋转到世界系。跑道长度/宽度/编号来自真实机场数据；
// 建筑为简化体块（场景精度标记：简化机场模型）。
import * as THREE from '../../lib/three.module.min.js';
import { HILLS } from '../sim/terrain.js';

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function groundTexture(terrain) {
  return canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = terrain === 'inland' ? '#5d7247' : '#67784e';
    g.fillRect(0, 0, w, h);
    // 田野/地块色斑
    const cols = ['#5d7247', '#6b7f52', '#55663f', '#71855a', '#7a7a55', '#4f633c'];
    for (let i = 0; i < 260; i++) {
      g.fillStyle = cols[Math.floor(Math.random() * cols.length)];
      const s = 30 + Math.random() * 130;
      g.globalAlpha = 0.35 + Math.random() * 0.3;
      g.fillRect(Math.random() * w, Math.random() * h, s, s * (0.5 + Math.random()));
    }
    g.globalAlpha = 1;
  });
}

function runwayTexture(designator) {
  return canvasTex(256, 2048, (g, w, h) => {
    g.fillStyle = '#33363a'; g.fillRect(0, 0, w, h);
    // 沥青噪点
    for (let i = 0; i < 2600; i++) {
      g.fillStyle = Math.random() > 0.5 ? '#3a3d42' : '#2e3136';
      g.fillRect(Math.random() * w, Math.random() * h, 3, 3);
    }
    // 边线
    g.fillStyle = '#e8e8e8';
    g.fillRect(10, 0, 5, h); g.fillRect(w - 15, 0, 5, h);
    // 中线虚线（约 40 m 一段）
    for (let y = 60; y < h - 60; y += 68) g.fillRect(w / 2 - 4, y, 8, 24);
    // 两端入口斑马线 + 编号（斑马线长约 55 m，编号紧随其后；
    // end 0 = 近端入口，在画布底部；end 1 = 远端，在画布顶部）
    for (const end of [0, 1]) {
      const y0 = end === 0 ? h - 8 - 30 : 8;
      for (let i = 0; i < 8; i++) g.fillRect(28 + i * 26, y0, 13, 30);
      g.save();
      g.fillStyle = '#ffffff';
      g.font = 'bold 64px Arial';
      g.textAlign = 'center';
      if (end === 0) { g.translate(w / 2, h - 125); g.fillText(designator, 0, 0); }
      else { g.translate(w / 2, 125); g.rotate(Math.PI); g.fillText(designator, 0, 0); }
      g.restore();
    }
  });
}

// 机场建筑群（跑道/滑行道/灯光/航站楼/塔台）：填入给定组（组坐标 = 跑道本地系）。
// V4.0 抽出为独立函数：出发机场与目的地机场共用同一套构建逻辑。
function buildAirportInto(group, airport, runway, timeId, qp) {
// ---------- 跑道 ----------
const L = runway.lengthM, W = runway.widthM;
const rtex = runwayTexture(runway.id);
// V5.1：跑道必须稳稳压在草地上沿。旧版 y=0.04 与地面 -0.25 只差 0.29 m，
// 在 logarithmicDepthBuffer + 地面 polygonOffset 下掠射角会被地面整块盖住
// （座舱看出去"跑道变成草地"，实测把道面材质改成纯红不设 depthTest 才显形）。
// 现在：抬高到 0.12 m + 材质加负 polygonOffset（往相机方向拉），双保险。
const rwyMat = new THREE.MeshStandardMaterial({
  map: rtex, roughness: 0.95,
  polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -8,
});
const rwy = new THREE.Mesh(new THREE.PlaneGeometry(W, L), rwyMat);
rwy.rotation.x = -Math.PI / 2; // 画布底部 = 近端入口（原点侧），编号不镜像
rwy.position.set(0, 0.12, -L / 2);
rwy.receiveShadow = true;
group.add(rwy);
// 副跑道（装饰，平行左侧）
const rwy2 = new THREE.Mesh(
  new THREE.PlaneGeometry(W * 0.9, L * 0.95),
  new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.95,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 })
);
rwy2.rotation.x = -Math.PI / 2;
rwy2.position.set(-W - 420, 0.10, -L / 2);
group.add(rwy2);
// 滑行道 + 停机坪
const apronMat = new THREE.MeshStandardMaterial({ color: 0x555a60, roughness: 1,
  polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 });
const taxi = new THREE.Mesh(new THREE.PlaneGeometry(26, L * 0.7), apronMat);
taxi.rotation.x = -Math.PI / 2; taxi.position.set(W / 2 + 130, 0.10, -L * 0.35); group.add(taxi);
const apron = new THREE.Mesh(new THREE.PlaneGeometry(520, 340), apronMat);
apron.rotation.x = -Math.PI / 2; apron.position.set(W / 2 + 330, 0.10, -700); group.add(apron);
const link = new THREE.Mesh(new THREE.PlaneGeometry(130, 24), apronMat);
link.rotation.x = -Math.PI / 2; link.position.set(W / 2 + 65, 0.10, -500); group.add(link);

// ---------- 跑道灯光（夜航） ----------
// V5.1：白天灯也从暗黄改成白（1 km 外进近时跑道灯是识别跑道的最强线索，暗黄在草地上看不见）
const lightMat = new THREE.MeshBasicMaterial({ color: timeId === 'night' ? 0xfff6b0 : 0xf2f2e4 });
const lightGeo = new THREE.BoxGeometry(1.2, 0.5, 1.2);
const nLights = Math.floor(L / 90);
const lights = new THREE.InstancedMesh(lightGeo, lightMat, nLights * 2);
const dummy = new THREE.Object3D();
let li = 0;
for (let i = 0; i < nLights; i++) {
  for (const s of [-1, 1]) {
    dummy.position.set(s * (W / 2 + 3), 0.42, -i * 90 - 20);
    dummy.updateMatrix();
    lights.setMatrixAt(li++, dummy.matrix);
  }
}
group.add(lights);
// PAPI 灯（入口左侧 4 个）
for (let i = 0; i < 4; i++) {
  const papi = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.8, 1),
    new THREE.MeshBasicMaterial({ color: i < 2 ? 0xff4444 : 0xffffff }));
  papi.position.set(-W / 2 - 12 - i * 4, 0.55, -180);
  group.add(papi);
}
// ---------- 进近灯光系统（ALSF-1 风格，放在跑道入口之前的 +z 一侧） ----------
// 参考真机照片：进近灯是一排排横向灯杠（barrette）+ 两侧横排，夜里最醒目。
// 全部合成 4 个 InstancedMesh（进近灯杠 / 入口绿灯 / 末端红灯 / 中线灯），
// 4 次 draw call 换掉过去"光秃秃一片草地"的观感。
{
  const night = timeId === 'night';
  const appMat = new THREE.MeshBasicMaterial({ color: night ? 0xfff3c8 : 0xcfcb9a });
  const barGeo = new THREE.BoxGeometry(1, 0.22, 1);
  const d3 = new THREE.Object3D();
  // 1) 进近灯杠：中线每 30 m 一根（3 灯 2.4 m 间距），到 900 m 为止；150 m 起两侧加横排
  const bars = [];
  for (let dpt = 30; dpt <= 900; dpt += 30) {
    for (const s of [-1.6, 0, 1.6]) bars.push([s * 2.4, 0.9, dpt, 2.4, 0.6]);
    if (dpt >= 150 && (dpt - 150) % 60 === 0) {
      for (const s of [-1, 1]) bars.push([s * 27, 0.9, dpt, 9, 0.6]);   // 两侧横排灯
    }
  }
  const appro = new THREE.InstancedMesh(barGeo, appMat, bars.length);
  appro.userData.i = 0;
  bars.forEach(([x, y, z, sx, sz]) => { d3.position.set(x, y, z); d3.scale.set(sx, 1, sz); d3.updateMatrix(); appro.setMatrixAt(appro.userData.i++, d3.matrix); });
  appro.instanceMatrix.needsUpdate = true;
  group.add(appro);

  // 2) 跑道入口灯（一排绿色）+ 末端灯（一排红色）
  const thrGeo = new THREE.BoxGeometry(1.1, 0.45, 1);
  const nThr = Math.floor(W / 9);
  const thr = new THREE.InstancedMesh(thrGeo, new THREE.MeshBasicMaterial({ color: 0x2fe07a }), nThr);
  const end = new THREE.InstancedMesh(thrGeo, new THREE.MeshBasicMaterial({ color: 0xff3b30 }), nThr);
  for (let i = 0; i < nThr; i++) {
    const x = -W / 2 + 4 + i * 9;
    d3.position.set(x, 0.35, 0.6); d3.scale.set(1, 1, 1); d3.rotation.set(0, Math.PI / 2, 0); d3.updateMatrix();
    thr.setMatrixAt(i, d3.matrix);
    d3.position.set(x, 0.35, -L - 0.6); d3.updateMatrix();
    end.setMatrixAt(i, d3.matrix);
  }
  thr.instanceMatrix.needsUpdate = true; end.instanceMatrix.needsUpdate = true;
  group.add(thr); group.add(end);

  // 3) 跑道中线灯（夜间 30 m 一根，白天不着灯）
  if (night) {
    const nCl = Math.floor(L / 30);
    const cl = new THREE.InstancedMesh(new THREE.BoxGeometry(1.0, 0.12, 5), new THREE.MeshBasicMaterial({ color: 0xfff6d5 }), nCl);
    for (let i = 0; i < nCl; i++) {
      d3.position.set(0, 0.3, -15 - i * 30); d3.scale.set(1, 1, 1); d3.rotation.set(0, 0, 0); d3.updateMatrix();
      cl.setMatrixAt(i, d3.matrix);
    }
    cl.instanceMatrix.needsUpdate = true;
    group.add(cl);
  }
}

// 风向袋
const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 7), new THREE.MeshStandardMaterial({ color: 0xcccccc }));
pole.position.set(70, 3.5, -260); group.add(pole);
const sock = new THREE.Mesh(new THREE.ConeGeometry(0.7, 3.2, 8), new THREE.MeshStandardMaterial({ color: 0xff7722 }));
sock.rotation.z = Math.PI / 2 - 0.25; sock.position.set(71.8, 6.6, -260); group.add(sock);

// ---------- 建筑：航站楼/塔台/机库 ----------
const bMat = new THREE.MeshStandardMaterial({ color: 0xb9c0c7, roughness: 0.8 });
const bMat2 = new THREE.MeshStandardMaterial({ color: 0x8e979e, roughness: 0.85 });
const glassMat = new THREE.MeshStandardMaterial({ color: 0x274b63, roughness: 0.2, metalness: 0.3 });
function building(w, h, d, x, z, m = bMat) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, h / 2, z);
  b.castShadow = !!qp.shadows; b.receiveShadow = true;
  group.add(b); return b;
}
const term = building(300, 22, 60, W / 2 + 330, -760);
const termGlass = new THREE.Mesh(new THREE.BoxGeometry(300, 10, 61), glassMat);
termGlass.position.set(W / 2 + 330, 15, -760); group.add(termGlass);
building(180, 14, 45, W / 2 + 300, -560, bMat2);
building(120, 12, 80, W / 2 + 380, -980, bMat2);
for (let i = 0; i < 4; i++) building(70, 10, 40, W / 2 + 200 + i * 8, -1150 - i * 130, bMat2); // 机库排
// 塔台
const towerBase = new THREE.Mesh(new THREE.CylinderGeometry(4, 5.5, 38, 10), bMat2);
towerBase.position.set(W / 2 + 190, 19, -430); towerBase.castShadow = true; group.add(towerBase);
const cab = new THREE.Mesh(new THREE.CylinderGeometry(7.5, 6, 5, 10), glassMat);
cab.position.set(W / 2 + 190, 40.5, -430); group.add(cab);

}

export function createWorld(THREEref, { airport, runway, weather, timeId, quality, dest = null }) {
  const scene = new THREE.Scene();
  const qp = quality;
  const group = new THREE.Group();          // 机场组（跑道坐标系）
  group.rotation.y = -runway.headingDeg * Math.PI / 180;
  scene.add(group);
  // V4.0：目的地机场（真实方位/标高渲染，可实际飞抵并着陆）
  if (dest && dest.airport && dest.runway) {
    const dg = new THREE.Group();
    dg.rotation.y = -dest.runway.headingDeg * Math.PI / 180;
    dg.position.set(dest.worldPos.x, dest.relElevM, dest.worldPos.z);
    buildAirportInto(dg, dest.airport, dest.runway, timeId, qp);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(12000, 24),
      new THREE.MeshLambertMaterial({ color: 0x5d7247 }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -1.6;
    dg.add(disc);
    scene.add(dg);
  }

  // ---------- 天空/光照/雾 ----------
  const skyConf = {
    day:   { sky: 0x87b5d9, fog: 0xa8c4dd, sun: 0xfff2d8, sunI: 2.6, hemi: 0.75, sunPos: [4000, 6500, 2500], amb: 0.5 },
    dusk:  { sky: 0xd9905f, fog: 0xc99a78, sun: 0xffb36b, sunI: 1.9, hemi: 0.45, sunPos: [-6500, 1300, 1800], amb: 0.35 },
    night: { sky: 0x0a1420, fog: 0x0d1622, sun: 0x9db8dd, sunI: 0.5, hemi: 0.16, sunPos: [-3000, 5000, -2000], amb: 0.14 },
  }[timeId] || {};
  scene.background = new THREE.Color(skyConf.sky);
  const visM = weather.visKm * 1000;
  // 远平面必须 ≥ 能见度，否则地面会在半路被裁掉、露出一条"天空缝"，看起来像地面突然消失。
  // 有了 logarithmicDepthBuffer（main.js），远平面拉大也不会导致 z-fighting。
  const farPlane = dest ? Math.min(175000, Math.max(qp.far, visM * 1.2, 150000))
    : Math.min(46000, Math.max(qp.far, visM * 1.2));
  scene.fog = new THREE.Fog(skyConf.fog, visM * 0.22, Math.min(visM, farPlane));
  const sun = new THREE.DirectionalLight(skyConf.sun, skyConf.sunI);
  sun.position.set(...skyConf.sunPos);
  sun.castShadow = !!qp.shadows;
  if (qp.shadows) {
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = -160; sc.right = 160; sc.top = 160; sc.bottom = -160; sc.far = 3000;
    sun.shadow.bias = -0.0005;
  }
  scene.add(sun);
  // V6.0 光照分工：DirectionalLight 主光 + HemisphereLight 天空/地面反射补光
  //（skyConf.hemi 参数此前定义了却从未使用，场景只靠一盏被压低的环境光，
  // 是驾驶舱内外"一片平灰"的原因之一）；环境光只留少量底噪，避免把
  // 材质层次重新抹平。
  const hemi = new THREE.HemisphereLight(skyConf.sky ?? 0x87b5d9, 0x53614d, (skyConf.hemi ?? 0.5) * 0.85);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight(0xffffff, skyConf.amb * 0.25));

  // ---------- 地面与海面（机场组坐标系：海岸机场 +X 侧 700 米外为海） ----------
  const gtex = groundTexture(airport.terrain);
  gtex.wrapS = gtex.wrapT = THREE.RepeatWrapping;
  gtex.repeat.set(24, 24);
  // 地面用 Lambert（顶点光照，零 PBR 开销）：地面是全屏面积最大的物体，
  // 用 Standard 材质在移动 GPU 上会白白吃掉大量片元着色时间，视觉差别却几乎看不出。
  const landMat = new THREE.MeshLambertMaterial({
    map: gtex,
    // 地面在跑道下方，远距离容易出现 z-fighting（"跑道/地面闪烁"），用 polygonOffset 压后
    // V4.0 视觉验收修正：低眼位（驾驶舱约 3.6 m）掠射角下，0.1 m 间隔在对数深度下
    // 仍会翻转（A320 座舱看出去跑道被草地吞掉，B738 同代码却正常）——间隔加大到
    // 约 0.29 m 且 offset 因子加倍，掠射角下跑道稳定胜出。
  });
  let sea = null;
  let landMesh = null; const landBase = { x: 0, z: 0 }; const landTile = { x: 1750, z: 1750 };
  if (airport.terrain !== 'inland') {
    const land = new THREE.Mesh(new THREE.PlaneGeometry(60000, 90000), landMat);
    land.rotation.x = -Math.PI / 2;
    land.position.set(-20000, -1.6, -45000);
    land.receiveShadow = true;
    group.add(land);
    landMesh = land; landBase.x = -20000; landBase.z = -45000; landTile.x = 2500; landTile.z = 3750;
    sea = new THREE.Mesh(
      new THREE.PlaneGeometry(70000, 90000),
      new THREE.MeshLambertMaterial({ color: 0x1d4e6b })
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(700 + 35000, -0.5, -45000);
    group.add(sea);
  } else {
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(42000, 42000), landMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(0, -1.6, -2000);
    ground.receiveShadow = true;
    group.add(ground);
    landMesh = ground; landBase.x = 0; landBase.z = -2000;
  }

  buildAirportInto(group, airport, runway, timeId, qp);

  const dummy = new THREE.Object3D();
  // ---------- 远景：城市与山丘 ----------
  const cityMat = new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 0.9 });
  const nCity = Math.round(120 * qp.groundDetail);
  const city = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), cityMat, nCity);
  for (let i = 0; i < nCity; i++) {
    const ang = Math.random() * Math.PI * 2, rad = 3800 + Math.random() * 5200;
    const hgt = 15 + Math.random() * 70;
    dummy.position.set(Math.cos(ang) * rad, hgt / 2 - 1, Math.sin(ang) * rad - 1500);
    dummy.scale.set(40 + Math.random() * 90, hgt, 40 + Math.random() * 90);
    dummy.rotation.set(0, Math.random() * Math.PI, 0);
    dummy.updateMatrix();
    city.setMatrixAt(i, dummy.matrix);
  }
  scene.add(city);
  const hillMat = new THREE.MeshLambertMaterial({ color: 0x51663f });
  // V3.0：丘陵改用 sim/terrain.js 的确定数据（与物理地形碰撞同一份），
  // 旧版随机生成导致"看到的山"与物理无关、且每次进游戏山都不一样。
  for (const h of HILLS) {
    const hill = new THREE.Mesh(new THREE.ConeGeometry(h.r, h.h, 7), hillMat);
    hill.position.set(h.x, h.h / 2, h.z);
    scene.add(hill);
  }

  // ---------- 云 ----------
  const clouds = new THREE.Group();
  if (weather.id !== 'clear') {
    const ctex = canvasTex(128, 128, (g) => {
      const grad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
      grad.addColorStop(0, 'rgba(255,255,255,0.85)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
    });
    const cmat = new THREE.MeshBasicMaterial({
      map: ctex, transparent: true, depthWrite: false,
      opacity: weather.id === 'overcast' || weather.id === 'rain' ? 0.9 : 0.62,
    });
    // 整层云合成 1 个 InstancedMesh：原来 130 个 Sprite = 130 次 draw call，是旋转视角掉帧的大头
    const n = weather.id === 'cloudy' ? 70 : 150;
    const cloudGeo = new THREE.PlaneGeometry(1, 0.36);
    const cmesh = new THREE.InstancedMesh(cloudGeo, cmat, n);
    // 注意：这里的 m4 必须是 Matrix4 本身（setMatrixAt 要的是 Matrix4，不是 .matrix 属性）；
    // V4.0 曾把外层 Object3D 的 dummy 名称复用成 Matrix4 又传 dummy.matrix，非晴天一进游戏就崩
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc3 = new THREE.Vector3(), p3 = new THREE.Vector3();
    q.setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));       // 平铺成云层，从下方看更像层云
    for (let i = 0; i < n; i++) {
      const s = 700 + Math.random() * 1400;
      sc3.set(s, s, 1);
      p3.set((Math.random() - 0.5) * 18000, 780 + Math.random() * 420, (Math.random() - 0.5) * 18000 - 2000);
      m4.compose(p3, q, sc3);
      cmesh.setMatrixAt(i, m4);
    }
    cmesh.instanceMatrix.needsUpdate = true;
    cmesh.frustumCulled = false;
    clouds.add(cmesh);
  }
  scene.add(clouds);

  // ---------- 雨 ----------
  let rain = null, rainPos = null;
  if (weather.rain) {
    const N = 900;
    rainPos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      rainPos[i * 3] = (Math.random() - 0.5) * 240;
      rainPos[i * 3 + 1] = Math.random() * 130;
      rainPos[i * 3 + 2] = (Math.random() - 0.5) * 240;
    }
    const rgeo = new THREE.BufferGeometry();
    rgeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    rain = new THREE.Points(rgeo, new THREE.PointsMaterial({ color: 0xaac4dd, size: 0.55, transparent: true, opacity: 0.65 }));
    scene.add(rain);
  }

  // 太阳跟随阴影目标在主循环中更新（sun.target 指向飞机附近）
  scene.add(sun.target);

  return {
    scene, sun, farPlane, visM,
    // 飞行中实时切换画质：阴影开关 + 雾距离 + 云密度
    setQuality(q) {
      if (!q) return;
      sun.castShadow = !!q.shadows;
      if (scene.fog) scene.fog.far = Math.min(visM, Math.max(q.far, visM * 1.2));
      const cm = clouds.children[0];
      if (cm && cm.isInstancedMesh) cm.count = Math.round(cm.instanceMatrix.count * (q.groundDetail >= 1 ? 1 : 0.55));
    },
    update(dt, focusPos) {
      // V4.0：地面跟随飞机（按纹理瓦片尺寸吸附，避免纹理游移）——远程飞行全程有地面
      if (landMesh && focusPos) {
        const H = runway.headingDeg * Math.PI / 180;
        const lx = focusPos.x * Math.cos(H) + focusPos.z * Math.sin(H);
        const lz = -focusPos.x * Math.sin(H) + focusPos.z * Math.cos(H);
        landMesh.position.x = landBase.x + Math.round((lx - landBase.x) / landTile.x) * landTile.x;
        landMesh.position.z = landBase.z + Math.round((lz - landBase.z) / landTile.z) * landTile.z;
      }
      if (sun.castShadow && focusPos) {
        sun.position.set(focusPos.x + skyConf.sunPos[0] * 0.12, skyConf.sunPos[1] * 0.12, focusPos.z + skyConf.sunPos[2] * 0.12);
        sun.target.position.copy(focusPos);
      }
      // 云层为静态 InstancedMesh（移动端不为几十个对象每帧改矩阵）
      if (rain && focusPos) {
        rain.position.set(focusPos.x, 0, focusPos.z);
        const arr = rainPos;
        for (let i = 0; i < arr.length; i += 3) {
          arr[i + 1] -= dt * 65;
          if (arr[i + 1] < 0) arr[i + 1] = 130;
        }
        rain.geometry.attributes.position.needsUpdate = true;
      }
    },
    dispose() {
      scene.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach(mm => { if (mm.map) mm.map.dispose(); mm.dispose(); }); }
      });
    },
  };
}
