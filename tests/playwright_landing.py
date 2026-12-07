import subprocess,time,json
from playwright.sync_api import sync_playwright
PORT=8940
srv=subprocess.Popen(["python3","-m","http.server",str(PORT)],cwd="/home/user/Doubao/chats/917396812219394/heng-sim",stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
time.sleep(1.2)
try:
  with sync_playwright() as p:
    b=p.chromium.launch(executable_path="/usr/local/bin/chromium",args=["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"])
    pg=b.new_page(viewport={"width":1200,"height":720})
    pg.goto(f"http://127.0.0.1:{PORT}/sim/",wait_until="load"); pg.wait_for_function("window.SIM"); time.sleep(0.6)
    pg.evaluate("""(function(){var R=SIM.RWY,S=SIM.S,al=-1500;
      SIM.reset(); S.paused=false; S.engine=true; SIM.setThrottle(0.22);
      S.onGround=false; S.gear=true; S.flaps=3; S.brakes=false;
      S.pos=[R.mid[0]+R.ux*al,SIM.groundAt(R.mid[0]+R.ux*al,R.mid[2]+R.uz*al)+95,R.mid[2]+R.uz*al];
      S.yaw=R.hdg*Math.PI/180; S.pitch=0.14; S.p=S.q=S.r=0;
      S.vel=[Math.sin(S.yaw)*67,-3.0,Math.cos(S.yaw)*67];
      S.pitchHold=0.14; S.holdVs=-600; S.assist=true;})()""")
    hist=[]
    for i in range(90):
      pg.evaluate("SIM.step(0.4)")
      d=pg.evaluate("SIM.dbg()")
      hist.append(d)
      if hist[-1]["ground"] or hist[-1]["crash"]:
        print("EVENT t=%.1fs"%((i+1)*0.4))
        for h in hist[-6:]: print("  ",json.dumps(h))
        print("state",json.dumps(pg.evaluate("SIM.state()"),ensure_ascii=False))
        print("log",json.dumps(pg.evaluate("SIM.S.log.slice(0,1)"),ensure_ascii=False))
        break
    else:
      print("no touchdown after 36s"); print("  last",json.dumps(hist[-1]))
    pg.screenshot(path="/home/user/Doubao/chats/917396812219394/h3_touch.png")
    b.close()
finally: srv.terminate()
