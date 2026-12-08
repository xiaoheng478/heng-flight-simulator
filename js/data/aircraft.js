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
    emptyKg: 767,          // 空机重量（POH）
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
    cruiseKt: 122,
    vneKt: 163,
    vrefKt: 61,            // 进近参考速度（短五边 55-65kt）
    maxThrustN: 3400,      // 静推力近似（180hp 螺旋桨）
    fuelBurnKgPerHFull: 36, // 全油门约 10 美制加仑/小时 ≈ 27-36 kg/h，取上限近似
    gearFixed: true,       // 固定起落架
    flapSteps: [0, 10, 20, 30],
    prop: true,
    takeoffRollM: 300,     // 海平面、MTOW 起飞滑跑距离量级（POH）
    climbFpm: 700,         // 海平面爬升率量级（POH）
    cruiseNote: '122 kt TAS（真空速，巡航功率 55%）',
    sourceText: '数据来源：Cessna 172S POH 公开数据（最大起飞重量、空重、可用燃油 53 US gal、IO-360-L2A 180 hp、Vs1/Vs0、起飞滑跑距离、爬升率）。速度与推力为公开规格值，游戏内气动系数按公开极曲线估算。',
  },
  {
    id: 'b738',
    name: 'Boeing 737-800',
    short: 'B738',
    type: '双发涡扇喷气式',
    modelKind: 'procedural-basic',
    modelNote: '程序化基础模型（下单翼/双发翼下吊舱/可收放起落架）',
    mtowKg: 79015,         // 公开规格
    emptyKg: 41413,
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
    cruiseKt: 450,
    vneKt: 340,            // VMO 近似（低空）
    vrefKt: 142,           // Flap 30 参考
    fuelBurnKgPerHFull: 11800, // 双发全推力量级；巡航约 2,500-3,200 kg/h 由油门曲线决定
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
