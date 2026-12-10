// HENG FLIGHT SIMULATOR — 飞机数据模块
// 数据来源：制造商公开规格与 POH/FCOM 公开数据（见 ASSETS.md）。数值为公开事实数据。
// 模型精度标记：两架飞机均为「程序化基础 3D 模型」（自研代码生成的低多边形模型），非真实扫描模型。

export const AIRCRAFT = [
  {
    id: 'c172',
    name: 'Cessna 172 Skyhawk',
    short: 'C172',
    type: '活塞式单引擎螺旋桨',
    modelKind: 'procedural-basic',
    modelNote: '程序化基础模型（上单翼/前三点起落架/单螺旋桨）',
    mtowKg: 1157,          // 最大起飞重量（POH）
    mlwKg: 1157,           // 最大着陆重量（172S 与 MTOW 相同）
    emptyKg: 767,          // 空机重量（POH）
    maxPax: 3,             // 驾驶员之外乘员
    cgMacRange: [10, 26],  // 重心范围（%MAC 近似，POH 包线折算）
    cgBaseMac: 18,
    cockpitStyle: 'ga',    // 通用航空圆表驾驶舱
    eyeFromNoseM: 2.55,    // 驾驶员眼位距机头（近似值，未取得厂商精确站位）
    eyeAboveGroundM: 2.03, // 停机时设计眼位离地高度 ≈2.03 m（约 6 ft 8 in，GA 机量级近似值；r20 视角真实化）
    livery: 'cessna',
    fuelCapKg: 144,        // 可用燃油 53 美制加仑 ≈ 144 kg
    fuelCapL: 201,
    engine: 'Lycoming IO-360-L2A 活塞发动机',
    engineKind: 'piston',
    powerHp: 180,          // 180 hp @ 2700 RPM
    maxRpm: 2700,
    wingAreaM2: 16.2,
    wingSpanM: 11.0,
    lengthM: 8.28,
    clMax: 1.62,           // 干净构型估算
    clMaxFlaps: 2.05,      // 全襟翼
    cd0: 0.037,
    oswald: 0.72,
    stallCleanKt: 53,      // MTOW 参考值（POH Vs1≈48-53kt 区间，取 53）
    stallFlapsKt: 48,      // POH Vs0
    rotateKt: 55,
    v1Kt: 0,               // 轻型机无 V1（单发失效处置概念不适用）
    vrKt: 55,              // 抬轮速度（MTOW 参考，游戏内按重量修正）
    v2Kt: 0,
    vfeByStep: [0, 110, 85, 85], // 各襟翼档位最大速度（0 = 不限，用 VNE）
    landingRollM: 200,     // 着陆滑跑距离量级（POH，短跑道刹车）
    cruiseKt: 122,
    planCruiseFt: 9000,    // 计划巡航高度默认（C172 升限约 14000 ft，r23 N8）
    vneKt: 163,
    vrefKt: 61,            // 进近参考速度（短五边 55-65kt）
    maxThrustN: 3400,      // 静推力近似（180hp 螺旋桨）
    fuelBurnKgPerHFull: 36, // 全油门约 10 美制加仑/小时 ≈ 27-36 kg/h，取上限近似
    payloadKg: 170,        // 驾驶员+燃油以外的载荷（近似 2 人）
    qRefKt: 30,            // 操纵效率参考动压对应速度（舵面在低速时效率低）
    pitchRateMax: 26,      // 最大俯仰角速度（deg/s）
    rollRateMax: 60,       // 最大滚转角速度（deg/s）
    loadLimit: 3.8,        // 结构过载限制（utility 类）
    fbw: false,            // 机械传动：无电传包线保护
    gearHeightM: 1.15,     // 轮线到机身参考线的高度（用于地面接触几何与模型对齐）
    gearRadiusM: 0.26,     // 轮胎半径（轮胎滚动角速度）
    elevRatePctPerS: 3.6,  // 升降舵作动速率（满行程/秒）
    ailRatePctPerS: 5.2,
    rudRatePctPerS: 4.0,
    gearFixed: true,       // 固定起落架
    flapSteps: [0, 10, 20, 30],
    prop: true,
    takeoffRollM: 300,     // 海平面、MTOW 起飞滑跑距离量级（POH）
    climbFpm: 700,         // 海平面爬升率量级（POH）
    cruiseNote: '122 kt TAS（真空速，巡航功率 55%）',
    sourceText: '数据来源：Cessna 172S POH 公开数据（最大起飞重量、空重、可用燃油 53 US gal、IO-360-L2A 180 hp、Vs1/Vs0、起飞滑跑距离、爬升率）。速度与推力为公开规格值，游戏内气动系数按公开极曲线估算。',
  },
  {
    id: 'a320',
    name: 'Airbus A320-200',
    short: 'A320',
    type: '双发涡扇窄体客机',
    modelKind: 'procedural-basic',
    modelNote: '程序化基础模型（下单翼/双发翼下吊舱/可收放起落架）',
    mtowKg: 78000,         // 公开规格（A320-200 最大起飞重量 77-78 t）
    mlwKg: 64500,          // 最大着陆重量（公开规格 64.5 t）
    emptyKg: 42600,        // OEW 公开量级
    maxPax: 180,           // 最大载客（高密度布局）
    cgMacRange: [15, 40],  // 重心范围 %MAC（FCOM 包线近似）
    cgBaseMac: 25,
    cockpitStyle: 'airbus',// 空客侧杆电传驾驶舱
    eyeFromNoseM: 4.60,    // 眼位距机头（近似：眼位在前起落架站位 5.07 m 稍前方，Airbus ACAP）
    eyeAboveGroundM: 4.56, // 停机设计眼位离地 4.56 m（Airbus ACAP §4-4-0 座舱静止视野图；r20 视角真实化）
    livery: 'airbus',
    fuelCapKg: 21400,      // 27,200 L 航油 ≈ 21,400 kg（密度 0.785）
    fuelCapL: 27200,
    engine: '2 × CFM56-5B4/P 涡扇发动机',
    engineKind: 'jet',
    maxThrustN: 2 * 120000, // 每台约 120 kN（26,700 lbf）
    wingAreaM2: 122.6,
    wingSpanM: 35.8,
    lengthM: 37.57,
    clMax: 1.93,
    clMaxFlaps: 2.70,
    cd0: 0.0255,
    oswald: 0.78,
    stallCleanKt: 123,     // MTOW 量级（游戏内按实时重量与密度计算）
    stallFlapsKt: 108,
    rotateKt: 145,
    v1Kt: 145, vrKt: 150, v2Kt: 155,          // MTOW/海平面典型值（游戏内按重量修正）
    vfeByStep: [0, 230, 200, 185, 177],       // CONF 1/2/3/FULL 的 VFE
    landingRollM: 1300,                        // 自动刹车中等量级
    cruiseKt: 450,
    planCruiseFt: 35000,   // 计划巡航高度默认（r23 N8）
    cruiseNote: '450 kt TAS（约 M0.78，巡航高度 35,000 ft 的真空速；海平面表速远低于此）',
    vneKt: 350,            // VMO 350 kt（表速）
    vrefKt: 140,           // CONF FULL 参考
    fuelBurnKgPerHFull: 11000,
    payloadKg: 15400,
    qRefKt: 80,
    pitchRateMax: 12,
    rollRateMax: 36,
    loadLimit: 2.5,
    fbw: true,             // 电传飞控：正常/备用/直接法则 + 包线保护
    gearHeightM: 3.4,
    gearRadiusM: 0.55,
    elevRatePctPerS: 2.6,  // 电传侧杆输入经作动器，速率比机械传动更平缓
    ailRatePctPerS: 4.2,
    rudRatePctPerS: 3.2,
    flapMode: 'conf',      // 空客襟翼为 CONF 1/2/3/FULL 档位，不是角度
    gearFixed: false,
    flapSteps: [0, 1, 2, 3, 4],
    prop: false,
    takeoffRollM: 2100,
    climbFpm: 2200,
    sourceText: '数据来源：Airbus A320-200 公开规格（MTOW 78,000 kg、OEW 42,600 kg、燃油 26,730 L、2×CFM56-5B 每台约 120 kN、VMO 350 kt、翼展 35.8 m、翼面积 122.6 m²）。襟翼为 CONF 1/2/3/FULL 档位，气动系数按公开极曲线估算。',
  },
  {
    id: 'b738',
    name: 'Boeing 737-800',
    short: 'B738',
    type: '双发涡扇喷气式',
    modelKind: 'procedural-basic',
    modelNote: '程序化基础模型（下单翼/双发翼下吊舱/可收放起落架）',
    mtowKg: 79015,         // 公开规格
    mlwKg: 66361,          // 最大着陆重量（公开规格 146,300 lb）
    emptyKg: 41413,
    maxPax: 189,           // 最大载客
    cgMacRange: [10, 33],  // 重心范围 %MAC（FCOM 包线近似）
    cgBaseMac: 24,
    cockpitStyle: 'boeing',// 波音驾驶盘驾驶舱
    eyeFromNoseM: 4.20,    // 眼位距机头（近似：眼位在前起落架站位稍前方，未取得厂商精确站位）
    eyeAboveGroundM: 3.66, // 停机设计眼位离地 ≈3.66 m（约 12 ft，737NG 通用公开值近似；Boeing ACAP §4.4 为图形页无文本数字；r20 视角真实化）
    livery: 'ryanair',
    fuelCapKg: 20896,      // 26,020 L ≈ 20,896 kg
    fuelCapL: 26020,
    engine: '2 × CFM56-7B26 涡扇发动机',
    engineKind: 'jet',
    maxThrustN: 2 * 121400, // 每台 27,300 lbf ≈ 121.4 kN
    wingAreaM2: 124.6,
    wingSpanM: 35.8,
    lengthM: 39.5,
    clMax: 1.95,
    clMaxFlaps: 2.75,
    cd0: 0.026,
    oswald: 0.78,
    stallCleanKt: 128,     // MTOW 量级参考（依重量变化，游戏内由物理实时计算）
    stallFlapsKt: 108,
    rotateKt: 150,
    v1Kt: 145, vrKt: 150, v2Kt: 155,
    vfeByStep: [0, 250, 250, 200, 175, 162],  // Flap 1/5/15/30/40（FCOM 公开限制值）
    landingRollM: 1400,
    cruiseKt: 450,
    planCruiseFt: 35000,   // 计划巡航高度默认（r23 N8）
    vneKt: 340,            // VMO 近似（低空）
    vrefKt: 142,           // Flap 30 参考
    fuelBurnKgPerHFull: 11800, // 双发全推力量级；巡航约 2,500-3,200 kg/h 由油门曲线决定
    payloadKg: 15400,      // 典型载客+行李载荷
    qRefKt: 75,
    pitchRateMax: 13,
    rollRateMax: 38,
    loadLimit: 2.5,        // 运输类结构限制 +2.5/-1.0 g
    fbw: false,            // 737 为机械传动 + 速度配平，无电传包线保护
    gearHeightM: 3.6,
    gearRadiusM: 0.55,
    elevRatePctPerS: 2.8,
    ailRatePctPerS: 4.4,
    rudRatePctPerS: 3.4,
    flapMode: 'deg',
    gearFixed: false,
    flapSteps: [0, 1, 5, 15, 30, 40],
    prop: false,
    takeoffRollM: 2200,    // MTOW、海平面、Flap 5 起飞滑跑量级
    climbFpm: 1800,        // 海平面爬升率量级
    cruiseNote: '450 kt TAS（约 M0.78，巡航高度 35,000 ft）',
    sourceText: '数据来源：Boeing 737-800 公开规格（MTOW 79,015 kg、OEW 41,413 kg、燃油 26,020 L、2×CFM56-7B26 每台 27,300 lbf、VMO 340 kt、起飞滑跑与爬升率为公开手册量级）。',
  },
];

export function getAircraft(id) {
  return AIRCRAFT.find(a => a.id === id) || AIRCRAFT[0];
}
