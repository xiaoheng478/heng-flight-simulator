# 数据来源与授权（DATA SOURCES）

本项目自有代码为 MIT。下列第三方数据受各自条款约束，未作为代码资产再许可。

## 1. 地形高程 — Mapzen Terrarium

- 瓦片：`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png`
- 编码：RGB → 高程 `(R * 256 + G + B / 256) - 32768`
- 底层数据来自 SRTM、GMTED、EU-DEM 等开放 DEM（Mapzen 已归档，数据以 CC-BY / 公共领域为主，具体以 Mapzen 归档说明为准）
- 本项目烘焙结果：`sim/terrain.json` 的 `meta`（z11，289 × 289 网格，覆盖约 117 km）

## 2. 卫星影像 — Esri World Imagery

- 瓦片：`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`
- 版权：Esri、Maxar、Earthstar Geographics 等（© Esri）
- 使用限制：仅用于本演示项目，**商用或再分发需自行取得 Esri 授权**；本项目不转售影像
- 本项目烘焙结果：`sim/terrain.json` 的 `img`（z11 2048 × 2048 JPEG）与 `img2` / `meta2`（z14 机场局部 1024 × 1024）

## 3. 机场与跑道

- ZGOW 揭阳潮汕机场跑道 04/22：坐标与真向按公开 AIP / 公开航图量取（23.5616N/116.5120E ↔ 23.5423N/116.4950E，真向约 040°，3200 × 45 m）
- 只用于本演示的跑道几何，不含任何商业航图数据

## 4. 开源项目参考（均未复制代码）

| 仓库 | 许可证 | 结论 |
|---|---|---|
| `0SFS/fly` | AGPL-3.0 | 未完成迁移仓，AGPL 传染 → 不复用 |
| `0SFS/*`（40+ 子仓） | AGPL-3.0 | 仅作架构参考 |
| `JSBSim-Team/jsbsim` | LGPL-2.1 | 动力学首选，沙箱无 emsdk 无法构建 WASM → 后续接入 |
| `vinny-palumbo/FlightSim`（Aeronaut） | MIT（以仓库 LICENSE.md 为准） | Three.js + JSBSim WASM + Google 3D Tiles 可参考架构 |
| `webgl-games/flight-sim` | MIT | Next.js + Three.js + 挑战/排行榜，可参考玩法 |
| `CesiumGS/cesium` | Apache-2.0 | 全球地景基座候选（阶段四） |

## 5. 重申

- 未使用任何第三方飞机模型、贴图、音效；机身、机翼、发动机、跑道、仪表全部由本项目程序生成。
- 不声称实现"全球高清实景"；本版只有潮汕一块真实 DEM + 卫星影像。
