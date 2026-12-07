# 开源技术审查记录（REVIEW）

第一阶段任务书要求：先审查指定开源项目的实际代码与许可证，再定技术路线。
审查时间：2026-12-07。审查方式：GitHub API 与仓库文件实查（非仅看 README）。

## 审查对象

### 1. 0SFS/fly（github.com/0SFS/fly）
- 构成：TypeScript 网页飞行模拟器，含 `src`、`deps`、`validation`、`benchmarks`，体积约 20 MB。
- 许可证：**AGPL-3.0**（强 copyleft）。
- 仓库自述：「Repository migration staging for 0sfs/simulator. Publication
  and admission gates remain pending.」——处于迁移暂存状态，再分发状态不明确。
- 结论：**不复用其代码**（AGPL 传染性 + 发布状态未定）。

### 2. JSBSim（github.com/JSBSim-Team/jsbsim）
- 构成：C++ 飞行动力学库（LGPL），航空工业级 FDM。
- 浏览器可行性：**无官方 JavaScript/WASM 构建**；在静态站点中运行只能依赖
  非官方移植，版本与可靠性不可控。
- 结论：按任务书 §2.2 的备选条款，采用**自研 JavaScript 飞行动力学**替代，
  并以 Node 自动化测试验证（起飞/爬升/转弯/失速/着陆全流程脚本飞行）。
  未出现「只装依赖不接入」的情况——本项目根本不依赖 JSBSim。

### 3. vinny-palumbo/FlightSim（Aeronaut）
- 构成：浏览器模拟器，CesiumJS + Google Photorealistic 3D Tiles，
  物理可选 Arcade 或 JSBSim 模式。
- 限制：README 明示飞行功能**需要使用者自备 Google Maps API Key**，
  且无离线练习模式；依赖 Google 服务与密钥，不符合本项目「零密钥、
  静态部署、个人长期可用」的目标。
- 结论：**不作为基础**。

## 最终技术路线

| 层 | 选型 | 理由 |
|---|---|---|
| 渲染 | Three.js r160（MIT，本地 vendored） | 成熟、零运行时外部依赖 |
| 飞行动力学 | 自研 JS 模型（`js/sim/fdm.js`） | JSBSim 无官方浏览器构建；自研模型经 24 项自动化测试验证 |
| 前端 | 原生 ES Modules + Canvas 仪表 | 无构建步骤，静态托管即可 |
| 模型/场景 | 程序化生成（自研代码） | 无第三方素材授权问题 |
| 数据 | 真实公开数据（POH/ACAP/机场公开资料） | 见 ASSETS.md |
| 部署 | GitHub Pages 静态托管 | 免费、独立仓库 |

## 素材合规

未盗用账号、未破解付费资源、未绕过访问控制；未将第三方素材标注为原创；
无需要 API Key 的服务；个人使用与公开部署的限制已在 ASSETS.md 分别记录
（结论：本项目无受限素材）。
