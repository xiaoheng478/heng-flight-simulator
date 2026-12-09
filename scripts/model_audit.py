#!/usr/bin/env python3
"""机体尺寸自动审计（浏览器内真实构建模型 → 量外形包络 → 与真机规格对账）。

用法：
    python3 -m http.server 8089 &          # 在仓库根目录起服务
    python3 scripts/model_audit.py         # 逐机型量尺寸，超差返回码 1

口径（血泪教训，别改）：
  1. 必须把 group.rotation 临时归零再 updateMatrixWorld，否则量到的是
     “spawn 后带跑道航向的世界坐标”，会得出翼展不对称、垂尾跑到一侧之类的假结论。
  2. 必须跳过 name == 'cockpit' 子组（舱内几何，不在机体外廓上）。
  3. InstancedMesh（风扇叶片/舷窗）的 bbox 只有一片几何、不含 instance 矩阵，
     量外廓时跳过，否则尺寸被单片小几何污染。
  4. 机体最低点应 ≈ 0（轮胎贴地）；AGL 由 gearHeight 给出，不看模型 y。
"""
import sys, time, json
from playwright.sync_api import sync_playwright

URL = "http://127.0.0.1:8089/index.html"
AIRCRAFT = [
    {"pick": "A320",     "name": "a320", "span": 35.8, "length": 37.57, "height": 11.76},
    {"pick": "737-800",  "name": "b738", "span": 35.8, "length": 39.50, "height": 12.55},
    {"pick": "Cessna",   "name": "c172", "span": 11.0, "length":  8.28, "height":  2.72},
]
TOL = 0.35

MEASURE = """(() => {
  const f = window.__HFS.flight, g = f.built.group;
  const r0 = [g.rotation.x, g.rotation.y, g.rotation.z];
  g.rotation.set(0, 0, 0); g.updateMatrixWorld(true);
  const gp = g.position.clone();
  const b = { mnx: 1e9, mxx: -1e9, mny: 1e9, mxy: -1e9, mnz: 1e9, mxz: -1e9 };
  g.children.forEach((c) => {
    if (c.name === 'cockpit') return;
    c.traverse((x) => {
      const geo = x.geometry;
      if (!geo || !geo.attributes || !geo.attributes.position) return;
      if (x.isInstancedMesh) return;
      const p = geo.attributes.position, m = x.matrixWorld.elements;
      for (let k = 0; k < p.count; k += 4) {
        const ax = p.getX(k), ay = p.getY(k), az = p.getZ(k);
        const wx = m[0]*ax + m[4]*ay + m[8]*az + m[12] - gp.x;
        const wy = m[1]*ax + m[5]*ay + m[9]*az + m[13] - gp.y;
        const wz = m[2]*ax + m[6]*ay + m[10]*az + m[14] - gp.z;
        if (wx < b.mnx) b.mnx = wx; if (wx > b.mxx) b.mxx = wx;
        if (wy < b.mny) b.mny = wy; if (wy > b.mxy) b.mxy = wy;
        if (wz < b.mnz) b.mnz = wz; if (wz > b.mxz) b.mxz = wz;
      }
    });
  });
  g.rotation.set(r0[0], r0[1], r0[2]); g.updateMatrixWorld(true);
  const rd = (v) => +v.toFixed(2);
  return { span: rd(b.mxx - b.mnx), length: rd(b.mxz - b.mnz), height: rd(b.mxy - b.mny),
           xAsym: rd(b.mxx + b.mnx), bottom: rd(-b.mny) };
})()"""


def main():
    fails = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/local/bin/chromium",
            args=["--no-sandbox", "--enable-unsafe-swiftshader"],
        )
        for ac in AIRCRAFT:
            pg = browser.new_context(viewport={"width": 700, "height": 360},
                                     is_mobile=True, has_touch=True).new_page()
            pg.goto(URL + "?audit=%d" % int(time.time()), wait_until="load")
            time.sleep(2.5)
            pg.evaluate("document.querySelector('#btnCustom').click()")
            time.sleep(0.6)
            pg.evaluate("""(kw)=>{document.querySelectorAll('#selAircraft .card')
                .forEach(c=>{if(c.innerText.includes(kw))c.click()})}""", ac["pick"])
            time.sleep(0.4)
            pg.evaluate("document.querySelector('#btnStartCustom').click()")
            for _ in range(40):
                time.sleep(0.5)
                try:
                    if pg.evaluate("!!(window.__HFS && window.__HFS.flight)"):
                        break
                except Exception:
                    pass
            m = pg.evaluate(MEASURE)
            parts, ok_all = [], True
            for k, want in (("翼展", ac["span"]), ("机长", ac["length"]), ("总高", ac["height"])):
                got = m[{"翼展": "span", "机长": "length", "总高": "height"}[k]]
                ok = abs(got - want) <= TOL
                ok_all &= ok
                if not ok:
                    fails += 1
                parts.append("%s %s (真机 %s) %s" % (k, got, want, "OK" if ok else "FAIL"))
            asym_ok = abs(m["xAsym"]) <= 0.05
            if not asym_ok:
                fails += 1
            print("[%s] %s | 左右对称 %s %s | 轮胎最低点 %s m"
                  % (ac["name"], " | ".join(parts), m["xAsym"],
                     "OK" if asym_ok else "FAIL", m["bottom"]))
            pg.close()
        browser.close()
    print("\nALL DIMENSIONS PASS" if fails == 0 else "\n%d 项超差" % fails)
    return 0 if fails == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
