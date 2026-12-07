# HENG FLIGHT SIMULATOR

独立浏览器飞行模拟器（对标 Real Flight Simulator 的长期项目）。**与 `xiaoheng478.github.io` 主站完全独立**：独立目录、独立数据、独立部署。

当前线上：`https://xiaoheng478.github.io/heng-flight-simulator/`（首页）+ `/sim/`（模拟器）

---

## 现在真的能做什么（v0.1.0，阶段一 + 阶段二）

- **六自由度飞行力学（自有实现，非贴图动画）**：升力 / 阻力 / 侧力 / 推力 / 重力 + 滚转-俯仰-偏航三轴力矩 + 惯量耦合积分（240 Hz 定步长）；迎角、侧滑角、失速、诱导阻力、襟翼/起落架/扰流板阻力、地面效应、燃油消耗与重量变化。
- **可飞完整流程**：ZGOW 揭阳潮汕 04 跑道起飞 → 爬升 → 转弯 → 下降 → 接地，垂直速度 > 7 m/s 或坡度 > 26° 判坠毁。
- **真实地景**：117 km × 117 km DEM（Mapzen Terrarium 瓦片）+ Esri World Imagery 卫星影像（z11 全域 + z14 机场高清层），运行时无外部地图请求。
- **仪表**：IAS / TAS / GS / ALT / AGL / VS / HDG / 姿态梯 / N1 / 燃油 / 总重 / 过载，数值全部来自模拟状态。
- **自动驾驶**：HDG（按航向误差算坡度）、ALT、VS、A/THR（N1 闭环），直接驱动舵面。
- **手机端**：虚拟摇杆、油门条、方向舵、襟翼 / 起落架 / 扰流板 / 刹车 / 视角 / 自动 / 记录 / 重置按钮、三档画质 + 低帧率自适应。
- **航班记录**：着陆评分（垂直速度 / 中线偏差 / 俯仰）写入 localStorage，可查看历史。

## 明确还没做（不伪造）

- **JSBSim WASM**：本沙箱无 `emcc/emsdk`，`npm` 也没有可用的 jsbsim WASM 包，因此 v0.1.0 用自有 FDM（`app.js` 中 `AC` 参数表 + `physics()`），并保留 `AC` 参数与状态接口便于后续接入 JSBSim。**本版不是 JSBSim 驱动，不宣称是。**
- **全球地景**：目前只是潮汕 117 km 一块，Cesium / Google 3D Tiles 未接（3D Tiles 需 API Key，且受政策限制）。
- **3D 驾驶舱内构**：座舱视角是"外部相机视角 + 程序化 2D 座舱前景（遮光罩/侧柱/中央显示器）"，不是可交互 3D 舱体。
- **多机型 / 全球机场 / 航路导航 / 天气粒子 / 昼夜 / 航空公司经营 / 多人联网 / 服务端账户**均未开始。

## 本地运行

```bash
cd heng-sim
python3 -m http.server 8080
# 打开 http://127.0.0.1:8080/      首页
# 打开 http://127.0.0.1:8080/sim/  模拟器
```

必须走 HTTP（`app.js` 会 fetch `sim/terrain.json`），直接 `file://` 打开会被 CORS 拦住。

## 目录

```
heng-sim/
├── index.html            品牌首页（项目状态 / 开源审查 / 路线图）
├── sim/
│   ├── index.html        模拟器外壳（HUD 画布 + 触摸控件 + AP 抽屉 + 记录弹窗）
│   ├── style.css         样式（含窄屏/横屏适配）
│   ├── app.js            全部逻辑：渲染 + 六自由度物理 + 仪表 + 交互 + 主循环
│   └── terrain.json      DEM + 影像（base64，2.7 MB）
└── tools/bake.py         地形烘焙脚本（可改 bbox / 瓦片层级重烘）
```

`app.js` 里的测试出口：`window.SIM.step(sec)`（定步长推进物理，便于自动化测试）、`window.SIM.state()`、`window.SIM.dbg()`。

## 自动化测试（实测记录）

Playwright + Chromium（`--use-angle=swiftshader`）无头实测：

| 用例 | 结果 |
|---|---|
| 冷舱启动 → 推满油门 → 自动松停车刹车 | 通过 |
| 地面加速至 142–153 kt → 抬轮离地 | 通过（约 24 s 滑跑） |
| 离地后 60 s 内爬升至 ~2600 ft，IAS 293 kt | 通过 |
| AP HDG 270 + ALT 10000 接管 | 通过（爬升率 ~2000 fpm，航向收敛） |
| AP VS -900 下高 | 通过（实际 -1262 fpm 收敛中） |
| 165 kt + 襟翼 3 进近接地 | 通过，记录写入 localStorage，评分 40（接地 6.1 m/s 偏硬） |
| 垂直速度 -9 m/s 撞地 | 通过，弹出 CRASH |
| 844×390 手机横屏 | 通过：按钮不越界、仪表可读、触摸控件不重叠 |

## 许可与数据来源

- 本项目自有代码：MIT（见 `LICENSE`）。
- 飞机几何、仪表、座舱前景：本项目程序生成，无第三方授权资产。
- 地形高程：Mapzen Terrarium（基于 SRTM 等开放 DEM）。
- 卫星影像：Esri World Imagery（版权归 Esri 及数据提供方，仅用于本演示，商用需自行取得授权）。
- **未复用任何 AGPL-3.0 代码**（`0SFS/*` 全族 AGPL），详见首页「指定开源仓库审查结果」表与 `DATA-SOURCES.md`。
