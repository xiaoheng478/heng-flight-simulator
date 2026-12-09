# ASSETS_AUDIO_LICENSE — 音效资源授权清单

本作 V2.1 的航空音效**全部来自 Freesound 社区的真实录音**，逐条核验授权为
**Creative Commons 0 (CC0 1.0 Public Domain Dedication)**：允许商用、允许修改、
**不要求署名**。以下仍完整记录来源，便于追溯与二次审核。

- 授权协议原文：https://creativecommons.org/publicdomain/zero/1.0/
- 下载时间：2026-12-09
- 处理方式：用 ffmpeg 截取有代表性的稳态/事件片段，转 **mono 44.1 kHz MP3（64–80 kbps）**，
  对循环类素材加 0.25–0.4 s 淡入淡出、按需高通滤波（切除低频嗡嗡）与音量归一，
  使移动端加载体积可控（全部素材合计约 **0.5 MB**）。
- 未使用任何商业模拟器（如微软模拟飞行、X-Plane、Infinite Flight）的音效，
  也未使用 AI 生成音频冒充真实录音。

| 项目内文件 | 原始录音标题 | 作者 | 原始页面 | 授权 | 允许修改 | 署名要求 |
|---|---|---|---|---|---|---|
| `assets/audio/engine_jet_loop.mp3` | jet_engine.wav（jet engine, id 152509） | minian89 | https://freesound.org/people/minian89/sounds/152509/ | CC0 1.0 | 是 | 否 |
| `assets/audio/engine_spool.mp3` | boing 737-800 start egypt（id 850015） | monosfera | https://freesound.org/people/monosfera/sounds/850015/ | CC0 1.0 | 是 | 否 |
| `assets/audio/wind_loop.mp3` | Wind noise in high quality（id 382596） | Jeffreys2 | https://freesound.org/people/Jeffreys2/sounds/382596/ | CC0 1.0 | 是 | 否 |
| `assets/audio/cabin_loop.mp3` | Small Aircraft Katana DV20 - inside（id 369483） | Alcappuccino | https://freesound.org/people/Alcappuccino/sounds/369483/ | CC0 1.0 | 是 | 否 |
| `assets/audio/gear_up.mp3` | landing gear（id 763119，前段） | Ramstar757 | https://freesound.org/people/Ramstar757/sounds/763119/ | CC0 1.0 | 是 | 否 |
| `assets/audio/gear_down.mp3` | landing gear（id 763119，后段） | Ramstar757 | https://freesound.org/people/Ramstar757/sounds/763119/ | CC0 1.0 | 是 | 否 |
| `assets/audio/touchdown_cabin.mp3` | 140802_SXF_PlaneLandingInt.wav（id 249439） | blaukreuz | https://freesound.org/people/blaukreuz/sounds/249439/ | CC0 1.0 | 是 | 否 |
| `assets/audio/gpws_warn.mp3` | Terrain Warn（id 203542） | KIZILSUNGUR | https://freesound.org/people/KIZILSUNGUR/sounds/203542/ | CC0 1.0 | 是 | 否 |

## 逐项用途与已知局限（如实标注）

1. **engine_jet_loop**：喷气发动机稳态录音，用作发动机循环底噪；引擎增益与播放速率
   由统一飞行状态里的 N1（0–100 %）驱动，因此"油门推上去 → 声音更响更尖"是状态联动，
   不是播放独立音轨。
2. **engine_spool**：真实 737-800 启动录音片段，仅用作**启动升转**的一次性音效。
   机型是 737，A320 的启动音色略有差异；因为没有找到 A320 专用 CC0 启动录音，
   这里按"同为双发窄体涡扇"使用，并在代码里只触发一次、音量 0.9，不做长时间循环。
3. **wind_loop**：真实风噪，增益随风速（IAS）从 40 kt 起线性上升，超过 260 kt 饱和。
4. **cabin_loop**：**轻型机（C172）舱内环境音**，仅在活塞机型启用。
   没有找到可用的 A320 客舱 CC0 录音，因此 A320 不播放该轨（宁缺不混用机型）。
5. **gear_up / gear_down**：同一段真实起落架机构录音的前后两段，分别绑定"收上/放下"
   目标位切换的瞬间，与 3D 收放动画使用同一个 `gearTarget` 事件源。
6. **touchdown_cabin**：真实舱内着陆录音片段，绑定物理层的 touchdown 事件，
   音量按下沉率（`sinkMs`）缩放。
7. **gpws_warn**：真实 GPWS "Terrain Warn" 语音，触发条件为低高度（AGL < 320 m）
   且下沉率 > 4.6 m/s，节流 2.6 s 一次。

## 合成音（非录音，不需要授权）

发动机在素材未加载成功时的兜底噪声、失速/起落架/低油量警报 beep、按钮反馈、
接地低频撞击，均由 Web Audio API 实时合成。它们只承担"信号提示"角色，
不冒充真实录音。
