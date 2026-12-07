import math, io, base64, json, subprocess, struct, os
import numpy as np
from PIL import Image
Z=11; TILES=6; N=289
LAT0, LON0 = 23.55, 116.50
def deg2tile(lat, lon, z):
    n=2**z; x=int((lon+180)/360*n); lat_r=math.radians(lat)
    y=int((1 - math.log(math.tan(lat_r)+1/math.cos(lat_r))/math.pi)/2*n); return x,y
cx,cy=deg2tile(LAT0,LON0,Z)
xs=range(cx-TILES//2, cx+TILES//2); ys=range(cy-TILES//2, cy+TILES//2)
def get(url, out):
    for k in range(4):
        r=subprocess.run(["curl","-sL","--max-time","40","-A","Mozilla/5.0","-o",out,"-w","%{http_code}",url],capture_output=True,text=True)
        if r.stdout.strip()=="200" and os.path.getsize(out)>1000: return open(out,"rb").read()
    raise SystemExit("fetch fail "+url)
def tile2deg(x,y,z):
    n=2**z
    return (x/n*360-180,(x+1)/n*360-180,
            math.degrees(math.atan(math.sinh(math.pi*(1-2*y/n)))),
            math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+1)/n)))) )
lon_l,_,lat_t,_=tile2deg(min(xs),min(ys),Z); _,lon_r,_,lat_b=tile2deg(max(xs),max(ys),Z)
print("bbox", lon_l,lon_r, lat_b,lat_t)
big=np.zeros((TILES*256,TILES*256),dtype=np.float32)
mos=Image.new("RGB",(TILES*256,TILES*256))
for i,x in enumerate(xs):
    for j,y in enumerate(ys):
        png=np.asarray(Image.open(io.BytesIO(get(f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png","/tmp/e.png"))).convert("RGB")).astype(np.float32)
        big[j*256:(j+1)*256, i*256:(i+1)*256] = (png[:,:,0]*256 + png[:,:,1] + png[:,:,2]/256) - 32768
        jpg=Image.open(io.BytesIO(get(f"https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{Z}/{y}/{x}","/tmp/s.jpg"))).convert("RGB")
        mos.paste(jpg,(i*256,j*256))
print("elev ok", big.min(), big.max())
step=(TILES*256)/(N-1)
idx=(np.arange(N)*step).round().astype(int).clip(0,TILES*256-1)
grid=big[np.ix_(idx,idx)].clip(-100,4000).round().astype(np.int16)
hb=base64.b64encode(grid.tobytes()).decode()
mos.save("/tmp/mosaic.jpg",quality=62,optimize=True,progressive=False)
imgb=base64.b64encode(open("/tmp/mosaic.jpg","rb").read()).decode()
meta={"lat0":LAT0,"lon0":LON0,"latTop":lat_t,"latBot":lat_b,"lonLeft":lon_l,"lonRight":lon_r,
      "lonPerM":1/(111320*math.cos(math.radians(LAT0))),"latPerM":1/110540.0,"N":N,"z":Z}
json.dump({"meta":meta,"h":hb,"img":imgb},open("terrain.json","w"))
print("h b64 kb",len(hb)//1024,"img b64 kb",len(imgb)//1024)
# 机场标高采样
def sample(lat,lon):
    fx=(lon-lon_l)/(lon_r-lon_l)*(N-1); fy=(lat_t-lat)/(lat_t-lat_b)*(N-1)
    return int(grid[int(round(fy)),int(round(fx))])
print("ZGOW 04 threshold elev", sample(23.5616,116.5120), "center", sample(23.552,116.5033))
