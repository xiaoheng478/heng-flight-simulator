import subprocess,time,json
from playwright.sync_api import sync_playwright
PORT=8939
srv=subprocess.Popen(["python3","-m","http.server",str(PORT)],cwd="/home/user/Doubao/chats/917396812219394/heng-sim",stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
time.sleep(1.2); errs=[]
def st(pg): return pg.evaluate("SIM.state()")
def show(t,d): print(t, json.dumps({k:d[k] for k in("ias","altFt","aglFt","vs","pitch","roll","hdg","alpha","ground","crash","phase","logs","score")},ensure_ascii=False))
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/local/bin/chromium",args=["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"])
    pg=b.new_page(viewport={"width":1366,"height":768})
    pg.on("pageerror",lambda e: errs.append("PE "+str(e)[:300]))
    pg.goto(f"http://127.0.0.1:{PORT}/sim/",wait_until="load"); pg.wait_for_function("window.SIM"); time.sleep(1)
    pg.evaluate("SIM.S.paused=false;SIM.S.engine=true;SIM.setThrottle(1)")
    for i in range(60):
      pg.evaluate("SIM.step(0.5)")
      if not st(pg)["ground"]: break
    show("LIFTOFF %.1fs"%((i+1)*0.5),st(pg))
    for k in range(4):
      for _ in range(10): pg.evaluate("SIM.step(1.0)")
      show("climb+%ds"%((k+1)*10),st(pg))
    pg.screenshot(path="/home/user/Doubao/chats/917396812219394/h1_climb.png")
    pg.evaluate("SIM.S.ap.hdg=true;SIM.S.ap.tHdg=270;SIM.S.ap.on=true;SIM.S.ap.alt=true;SIM.S.ap.tAlt=10000")
    for _ in range(200): pg.evaluate("SIM.step(0.5)")
    show("AP HDG270+ALT10000",st(pg))
    pg.screenshot(path="/home/user/Doubao/chats/917396812219394/h2_ap.png")
    pg.evaluate("SIM.S.ap.spd=true;SIM.S.ap.tSpd=220")
    for _ in range(60): pg.evaluate("SIM.step(0.5)")
    show("AP+A/THR 220kt",st(pg))
    pg.evaluate("SIM.S.ap.vs=true;SIM.S.ap.tVs=-900;SIM.S.ap.alt=false")
    for _ in range(30): pg.evaluate("SIM.step(0.5)")
    show("AP VS-900",st(pg))
    # 着陆：跑道口 3km 外，165kt，holdVs -700
    pg.evaluate("""(function(){var R=SIM.RWY,S=SIM.S,al=-2600;
      SIM.reset(); S.paused=false; S.engine=true; SIM.setThrottle(0.35);
      S.onGround=false; S.gear=true; S.flaps=3; S.brakes=false;
      S.pos=[R.mid[0]+R.ux*al,SIM.groundAt(R.mid[0]+R.ux*al,R.mid[2]+R.uz*al)+190,R.mid[2]+R.uz*al];
      S.yaw=R.hdg*Math.PI/180; S.pitch=0.06; S.p=S.q=S.r=0;
      S.vel=[Math.sin(S.yaw)*85,-3.3,Math.cos(S.yaw)*85];
      S.pitchHold=0.06; S.holdVs=-700; S.assist=true;})()""")
    for i in range(80):
      pg.evaluate("SIM.step(0.5)")
      d=st(pg)
      if d["ground"] or d["crash"]:
        show("TOUCH %.1fs"%((i+1)*0.5),d); print("  score",d["score"],"log",json.dumps(pg.evaluate("SIM.S.log.slice(0,1)"),ensure_ascii=False)); break
    else: show("still flying",st(pg))
    pg.screenshot(path="/home/user/Doubao/chats/917396812219394/h3_touch.png")
    print("ERR",errs[:4])
    b.close()
finally: srv.terminate()
