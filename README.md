# HENG FLIGHT SIMULATOR · 珩の全球飞行模拟器

一款移动端优先的 3D 飞行模拟器：真实参与计算的飞行动力学、可完整飞完的
「启动—滑行—起飞—爬升—转弯—下降—进近—着陆—结算」闭环，纯静态部署。

**在线体验**：https://xiaoheng478.github.io/heng-flight-simulator/

## 当前版本：V5.1 · build 2026-12-09 r18

本轮（V5.1）用 RFS 的操作逻辑重构了移动端界面与自动驾驶，并修掉一条长期存在的老 bug：
座舱看出去**跑道被草地整块盖住**（地面与跑道只差 0.29 m，地面的 polygonOffset 在对数深度缓冲下
反而把地面往相机拉）。现在停机位、最终进近、落地滑跑都能稳定看到道面。

- **主界面**：右侧 2×3 主按钮（系统 / 自动 / 发动机 / 视角 / 导航）+ ⏸，功能收进抽屉，一次只开一组。
- **自动驾驶**：离地即可接；SPD / HDG / ALT / VS / NAV / APP / LOC / G-S，展开式面板 + 8 个微调键。
- **舱门**：四态状态机（CLOSED / OPENING / OPEN / CLOSING），出生关闭，空中禁止开。
- **阶段**：暂停菜单可直接跳到 9 个飞行阶段，含「直接进近 / 直接降落」（3° 下滑道几何自洽）。
- **故障**：开始页可选类型与难度；发动机 / 单发 / 液压 / 起落架 / 襟翼真实生效，其余只到警告层。
- **驾驶舱**：立柱收细到真机尺寸、仪表台下移、玻璃与补光重做、六档视角 + 手指拖动转头。

## 功能

- 两架飞机（数据各自独立、来源公开）：Cessna 172 Skyhawk（活塞）、Boeing 737-800（喷气）
- 三个机场（真实跑道数据）：广州白云 ZGGG、香港 VHHH、洛杉矶 KLAX，各 2 条可选跑道
- 自研飞行动力学：气动极曲线（升力/阻力/失速/地面效应）、推力与密度模型、
  发动机转速惯性与燃油消耗、地面滑行/刹车/转向、接地判定与损伤/坠毁判定
- 天气真实影响飞行：风进入地速计算、阵风扰动、雨天增阻与低能见度；晴天/多云/阴天/雨天 × 白天/黄昏/夜晚
- 仪表全部由模拟状态驱动：空速、姿态、高度、航向、垂直速度、转速/N1、燃油、襟翼/起落架指示
- 三种视角：驾驶舱 / 外部追踪 / 自由观察（拖动旋转、双指缩放）
- 安卓触控：虚拟摇杆、方向舵键、油门滑块、襟翼/起落架/刹车按钮；桌面键盘全映射
- 飞行记录保存在浏览器本地（localStorage），可查看详情与删除
- 三档画质真实生效：渲染分辨率、阴影、场景细节密度
- V2.0 起：竖屏旋转引导 + 全屏横屏、输入系统按 pointerId 隔离并支持失焦/切后台/旋转自动清零、
  飞行辅助三级、调试数据面板（F3）、带版本的设置存档（V1 存档自动迁移）

## V5.0（当前 build 2026-12-09 r17）：机体尺寸对账 + 进近灯光

- 新增 `scripts/model_audit.py`：浏览器内真实构建机模 → 归零 rotation、跳过 cockpit 子组与
  InstancedMesh → 逐顶点求外形包络 → 与真机规格对账（容差 ±0.35 m）。
  当前结果：A320 35.80×37.57×11.75、B738 35.80×39.50×12.55、C172 11.00×8.41×2.65，左右对称均为 0。
- 修三处真实尺寸偏差：翼梢小翼不再向外伸（翼展=wingSpanM）、平尾后缘收回尾锥内（机长=lengthM）、
  垂尾高度按机型参数化（总高≈真机 11.76 / 12.55）。
- `js/scene/world.js` 新增 ALSF-1 风格进近灯（中线三灯短杠 + 两侧横排 + 入口绿灯 + 末端红灯 +
  夜间跑道中线灯），4 个 InstancedMesh。

## V4.1 热修（build 2026-12-09 r16）

- 修掉「多云/阴天/雨天/雾 一进飞行就崩」：`scenery/world.js` 云层 InstancedMesh 把 Matrix4 当 Object3D 用，
  传了 `matrix.matrix`（undefined），three.js 内部 `toArray` 直接 TypeError。晴天不进云层分支，所以只在非晴天复现。
- 新增静态回归测试 `tests/scene-lint.test.mjs`（扫全仓 `setMatrixAt` 参数类型），已进 `ci.sh` / `npm test`。

## V2.1 进度（build 2026-12-09 r13）

**已完成**（代码已改并实测，数据见 `TEST_REPORT.md`）

| 条目 | 状态 | 落在哪 |
| --- | --- | --- |
| 机头不再无限下压 / 飞行包线 | 完成：舵面作动速率、A320 正常·备用·直接三法则、迎角·载荷·坡度保护、失速抖振与机头下沉 | `js/sim/envelope.js` |
| 真实起落架机械收放 | 完成：舱门分段开合、支柱旋转、轮胎入舱、悬架压缩回弹、轮胎按地速滚动、地面 WOW 锁 | `js/sim/gear.js` + `js/sim/ground.js` |
| 3D 机体 | 完成：放样机身/机翼/尾翼、实例化舷窗与风扇叶片、三组起落架与舱门 | `js/scene/model.js`、`js/scene/geo.js` |
| A320 第一人称驾驶舱 | 完成：三块风挡 + 立柱 + 遮光罩 + MIP 台体 + 4 块画布屏（PFD/ND/ECAM）+ 油门台/侧杆/座椅/顶板 | `js/scene/cockpit.js`、`js/ui/displays.js` |
| 五档视角 | 完成：驾驶舱 / 追踪 / 侧面 / 尾部 / 自由，逐档 FOV 与阻尼 | `js/main.js` |
| 地面突然消失 | 完成：远裁面跟能见度、雾远端同步、地面扩容 + polygonOffset、`logarithmicDepthBuffer` | `js/scene/world.js` |
| 移动端性能分级 | 完成：云改单 InstancedMesh、风扇叶片实例化、Lambert 地面、自适应 DPR（<42 fps 降、>57 fps 回升） | `js/scene/world.js`、`js/main.js` |
| 低帧率时间膨胀 | 完成：物理按真实帧间隔补步（≤30 步/帧），慢设备不再变慢动作 | `js/main.js` |
| 真实授权音效 | 完成：8 个 CC0 素材 + 采样管理器 + 主音量 + 空间音频 + GPWS 触发 | `js/audio.js`、`assets/audio/`、`ASSETS_AUDIO_LICENSE.md` |

**V2.1 新增文件**：`js/sim/envelope.js`、`js/sim/ground.js`、`js/sim/gear.js`、`js/scene/geo.js`、
`js/ui/displays.js`、`js/scene/cockpit.js`、`tests/physics.test.mjs`、`assets/audio/*.mp3`（8 个）、
`ASSETS_AUDIO_LICENSE.md`

**音效授权**：全部 CC0（可商用、可修改、免署名），逐条记录来源与用途、以及如实标注的局限，见 `ASSETS_AUDIO_LICENSE.md`。

> 说明：3D 机体是**程序化放样**生成（没有引入第三方 GLB 模型），外形按 A320-200 / B738-800 的三视图比例手工定尺寸；
> A320 驾驶舱是**结构性近似**（面板布局、屏幕位置、操作杆件按真机布置，屏幕内容是 2D 画布按真实飞行数据绘制），
> 不是厂商 CAD 级复刻。移动端真机（安卓 Chrome / 微信 WebView）的帧率与发热尚未实测。

## V2.0 进度（build 2026-12-09 r12）

**已完成**（均在 `v2.0` 分支，已合并 master 上线）

| 任务书条目 | 状态 |
| --- | --- |
| 21 章 手机端异常偏移根因定位与修复 | 完成：输入残留四路复位、死区、滚转/偏航阻尼与恢复力矩、可关闭辅助 |
| 21.5 60 秒直线飞行专项 | 完成：`tests/straight.test.mjs`，航向漂移 0.00°（数据见 TEST_REPORT） |
| 21.7 飞行数据调试面板 | 完成：F3 或设置项开关，默认关闭 |
| 3.1 横屏启动/竖屏引导/全屏/方向锁定 | 完成（锁定失败时降级为竖屏排版而非报错） |
| 3.2 安全区、无溢出、输入与页面手势隔离 | 完成（`viewport-fit=cover`、`touch-action:none`） |
| 1–2 输入系统 + 飞行稳定性 | 完成 |
| 16 工程化第一步 | 部分：`settings`/`input`/`fdm` 独立模块，`main.js` 仍偏大 |
| 第二阶段 飞行核心·机型 | 完成：C172 / B738-800 / A320-200 三机型，数据驱动操纵系数、CONF 档位襟翼、法向过载与迎角告警 |
| 第二阶段 飞行核心·物理 | 完成：襟翼档位效应、起落架阻力、地面效应、重量与密度影响、失速后升力衰减、滚转恢复力矩、襟翼结构速度 VFE |
| 第二阶段 飞行核心·状态 | 完成：13 阶段状态机（`js/sim/phase.js`），HUD 实时显示阶段，报告输出阶段用时与阶段日志，迟滞防抖 |
| 第二阶段 飞行核心·起降 | 完成：`js/sim/perf.js` 实时失速速度/VR/起飞滑跑/着陆滑跑/跑道余量判定，自定义页列出估算，跑道不够会开局告警 |
| 第二阶段 飞行核心·仪表 | 完成：空速表色弧（襟翼带/正常带/VNE 红线/VR 标记）、发动机四行面板（N1/RPM、油门、EGT/油流、燃油）、GEAR/FLAP 独立行 |
| 全量 Bug 巡检与修复 | 完成 12 项（见 CHANGELOG r11，含驻车刹车陷阱、仪表数值裁切、换机型音源、机库泄漏等） |

**未完成**（不打包票，后续阶段推进）

- 世界地形（山脉/平原/城市/河流/植被）、有限区域地图、世界地图页与航线/目的地标记
- 导航系统（航点/距离/ETA）、自动驾驶（HDG/ALT/VS/SPD 接通与失效提示）
- 任务模式（≥5）与训练模式（≥8）、飞行报告扩充（起飞质量/巡航稳定性/操纵平稳度）
- 音效扩展（风噪/襟翼/环境）、摇杆位置自定义、键位映射、帧率模式、飞机解锁与任务进度存档
- `main.js` 模块拆分（FlightPhysics / AirportSystem / MissionSystem …）
- **GitHub Actions**：本机 `./ci.sh` 等价实现（语法检查 + 静态引用自检 + 三套单测（fdm 34 / straight 19 / phase 24），
  可复现），但推送令牌缺少 `workflow` 权限，`.github/workflows/*.yml` 无法经 token 推送；
  需在 GitHub 网页端新建 workflow（内容即 `./ci.sh` 的三步），或改用带 `workflow` scope 的 token
- Pages 部署仍为“分支直出”（Settings → Pages → master 根目录），没改成 Actions 发布

**测试边界（如实说明）**：无真实安卓手机可用，移动端结论来自 Chromium 的
Android 视口模拟（`is_mobile` + `has_touch`，844×390 / 390×844）与触摸事件注入，
不是真机验收。

## 操作

- 触控：左摇杆俯仰/横滚（下拉=抬头），方向舵键按住，右侧油门滑块，
  「刹车」点按切换驻车刹车、按住为轮刹。
- 键盘：W/S 俯仰、A/D 横滚、Q/E 方向舵、Shift/Ctrl 油门、F 襟翼、G 起落架、
  B 刹车、V 视角、Enter 发动机、P 暂停。
- 流程：启动发动机 → 松开驻车刹车 → 推油门 → 抬轮速度拉杆起飞 →
  进近时放襟翼与起落架 → 拉平收油门接地 → 刹车停稳 → 结算。

## 评分规则（公开）

满分 100，按真实飞行记录扣分：接地下降率 ≤1.0 m/s 不扣、>3.2 m/s 扣 40；
中心线偏差 ≤5 m 不扣、偏出跑道扣 25；接地速度偏离 Vref >10 kt 起扣；
每次失速扣 5；超速扣 10；机腹着陆扣 30；重着陆损伤另扣 15；
着陆滑跑超过该机型参考值 1.8 倍扣 5；襟翼超速（超过当前档位 VFE）扣 6；坠毁 0 分。
细则见 `js/sim/scoring.js` 文件头注释。

## 本地运行

无需构建。用任意静态服务器打开根目录即可，例如：

```bash
npx serve .        # 或 python3 -m http.server
```

然后访问 http://localhost:3000 （或 8000）。

## 测试

```bash
npm test               # 全部：飞行动力学 25 项 + 直线飞行专项 19 项
npm run test:fdm       # 仅分项物理测试与脚本自动驾驶完整飞行
npm run test:straight  # 仅 60 秒无输入漂移专项（打印逐 10 s 采样）
node scripts/check-assets.mjs  # 静态引用自检
```
测试结论见 `TEST_REPORT.md`。

## 部署

GitHub Pages：仓库 Settings → Pages → Source 选 `master` 分支根目录即可，
本站即以此方式部署。全部文件为静态资源，无构建步骤、无运行时外部依赖
（Three.js 已 vendored 在 `lib/`）。

## 项目结构

```
index.html            页面与界面结构
css/style.css         样式（航空风；飞行界面固定 960×540 设计空间，JS 缩放/竖屏自动旋转）
lib/                  Three.js r160（MIT，本地 vendored）
js/main.js            界面流程、飞行会话、渲染循环、视角
js/data/              飞机与机场数据（真实公开数据，含来源说明）
js/sim/fdm.js         飞行动力学（纯计算，可独立测试）
js/sim/engine.js      发动机与燃油
js/sim/weather.js     天气与风
js/sim/scoring.js     飞行评分（规则公开）
js/scene/world.js     3D 场景（程序化机场/地形/天气视觉）
js/scene/model.js     程序化飞机模型
js/ui/instruments.js  Canvas 仪表组
js/input.js           键盘 + 触控输入
js/records.js         飞行记录（localStorage，结构版本化）
js/settings.js        设置与画质参数
tests/fdm.test.mjs    动力学自动化测试
```

## 技术说明

- 飞行动力学为自研 JavaScript 模型：JSBSim 无官方浏览器构建，
  强行移植 WASM 不可靠，故按任务书要求选用经自动化测试验证的自研模型
  （审查记录见 `REVIEW.md`）。
- 飞机 3D 模型与机场建筑为程序化生成的简化模型（精度已在飞机库中标注）；
  飞机性能参数与机场跑道数据为真实公开数据（来源见 `ASSETS.md`）。
- 第三方许可见 `THIRD_PARTY_LICENSES.md`；版本记录见 `CHANGELOG.md`。
