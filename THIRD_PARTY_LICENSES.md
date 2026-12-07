# 第三方许可（THIRD_PARTY_LICENSES）

本项目运行时仅使用以下第三方代码，已随仓库本地存放（vendored），无外部 CDN 依赖。

## Three.js r160

- 用途：3D 渲染引擎（`lib/three.module.min.js`）
- 来源：https://github.com/mrdoob/three.js （经 jsDelivr 取得官方发布文件）
- 许可证：MIT License
- 版权：Copyright © 2010-2023 Three.js Authors

> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in
> all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## 其余内容

- 飞机性能参数、机场跑道数据：公开事实数据（制造商规格、公开飞行手册与
  公开机场资料），来源逐项记录于 `ASSETS.md`，不主张版权。
- 飞机 3D 模型、机场场景、界面与游戏代码：本项目自研代码生成。
- 未使用任何受限制的第三方模型、纹理、音效素材；未使用需要 API Key 的
  地图/云服务。
