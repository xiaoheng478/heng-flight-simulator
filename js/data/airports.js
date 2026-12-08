// HENG FLIGHT SIMULATOR — 机场数据模块
// 数据来源：公开航空资料（机场官方/AIP 公开数据），经纬度、海拔、跑道长度/方向为公开事实。
// 场景精度标记：「简化机场模型」——跑道位置/方向/长度按真实数据，建筑为程序化简化体块。

export const AIRPORTS = [
  {
    id: 'zggg',
    name: '广州白云国际机场',
    icao: 'ZGGG',
    lat: 23.3924, lon: 113.2988,
    elevM: 15,
    sceneKind: 'simplified',
    terrain: 'inland', // 内陆平原
    runways: [
      { id: '02L', headingDeg: 23, lengthM: 3800, widthM: 60, surface: '混凝土', startOffsetM: 70 },
      { id: '01', headingDeg: 12, lengthM: 3600, widthM: 45, surface: '混凝土', startOffsetM: 70 },
    ],
  },
  {
    id: 'vhhh',
    name: '香港国际机场',
    icao: 'VHHH',
    lat: 22.3080, lon: 113.9185,
    elevM: 6,
    sceneKind: 'simplified',
    terrain: 'coastal', // 海岸：跑道南侧为海面
    runways: [
      { id: '07L', headingDeg: 73, lengthM: 3800, widthM: 60, surface: '沥青', startOffsetM: 70 },
      { id: '07R', headingDeg: 73, lengthM: 3800, widthM: 60, surface: '沥青', startOffsetM: 70 },
    ],
  },
  {
    id: 'klax',
    name: '洛杉矶国际机场',
    icao: 'KLAX',
    lat: 33.9416, lon: -118.4085,
    elevM: 38,
    sceneKind: 'simplified',
    terrain: 'coastal-west', // 海岸：跑道西侧为海面
    runways: [
      { id: '24L', headingDeg: 236, lengthM: 3135, widthM: 46, surface: '混凝土', startOffsetM: 70 },
      { id: '25R', headingDeg: 251, lengthM: 3382, widthM: 61, surface: '混凝土', startOffsetM: 70 },
    ],
  },
];

export function getAirport(id) {
  return AIRPORTS.find(a => a.id === id) || AIRPORTS[0];
}
