/* HENG FLIGHT SIMULATOR · app.js — 自有代码（飞行力学/渲染/仪表/交互），地形影像数据见 DATA-SOURCES */
function initSim(RAW){
/* RAW 由 initSim 参数注入 */
var META = RAW.meta;
var META2 = RAW.meta2 || META;
var N = META.N;
var HEIGHTS = (function () {
  var bin = atob(RAW.h), len = bin.length, ab = new ArrayBuffer(len), u8 = new Uint8Array(ab);
  for (var i = 0; i < len; i++) u8[i] = bin.charCodeAt(i);
  var i16 = new Int16Array(ab);
  var a = new Float32Array(N * N);
  for (var k = 0; k < N * N; k++) a[k] = i16[k];
  return a;
})();

/* ---------- 经纬 <-> 本地米（东 X / 北 Z） ---------- */
var LONL = META.lonLeft, LONT = META.latTop;
var DLO = META.lonRight - META.lonLeft, DLA = META.latTop - META.latBot;
/* 直接按米算：整幅网格的实际边长 */
var SPAN_X = DLO * 111320 * Math.cos(META.lat0 * Math.PI / 180); // 东西向米
var SPAN_Z = DLA * 110540;                                        // 南北向米
function ll2xz(lat, lon) {
  var x = (lon - LONL) / DLO * SPAN_X;
  var z = (lat - (LONT - DLA)) / DLA * SPAN_Z;     // 世界坐标：X 东 / Z 北
  return [x, z];
}
function xz2ll(x, z) {
  return [LONT - DLA + z / SPAN_Z * DLA, LONL + x / SPAN_X * DLO];
}
/* 地形高度（双线性） */
function groundAt(x, z) {
  var fx = x / SPAN_X * (N - 1), fz = z / SPAN_Z * (N - 1);
  if (fx < 0 || fz < 0 || fx > N - 1.001 || fz > N - 1.001) return 0;
  var i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
  var h00 = HEIGHTS[j * N + i], h10 = HEIGHTS[j * N + i + 1];
  var h01 = HEIGHTS[(j + 1) * N + i], h11 = HEIGHTS[(j + 1) * N + i + 1];
  var h = (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  return Math.max(0, h);
}

/* ---------- 矩阵 ---------- */
function m4() { return new Float32Array(16); }
function ident(o) { o.fill(0); o[0]=o[5]=o[10]=o[15]=1; return o; }
function mul(a, b, o) {
  for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) {
    var s = 0;
    for (var k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
    o[i * 4 + j] = s;
  }
  return o;
}
function persp(fovy, asp, near, far, o) {
  var f = 1 / Math.tan(fovy / 2);
  o.fill(0);
  o[0] = f / asp; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = 2 * far * near / (near - far);
  return o;
}
function lookAt(eye, ctr, up, o) {
  var zx = eye[0]-ctr[0], zy = eye[1]-ctr[1], zz = eye[2]-ctr[2];
  var zl = Math.hypot(zx, zy, zz); zx/=zl; zy/=zl; zz/=zl;
  var xx = up[1]*zz - up[2]*zy, xy = up[2]*zx - up[0]*zz, xz = up[0]*zy - up[1]*zx;
  var xl = Math.hypot(xx, xy, xz); xx/=xl; xy/=xl; xz/=xl;
  var yx = zy*xz - zz*xy, yy = zz*xx - zx*xz, yz = zx*xy - zy*xx;
  o[0]=xx; o[1]=yx; o[2]=zx; o[3]=0;
  o[4]=xy; o[5]=yy; o[6]=zy; o[7]=0;
  o[8]=xz; o[9]=yz; o[10]=zz; o[11]=0;
  o[12]=-(xx*eye[0]+xy*eye[1]+xz*eye[2]);
  o[13]=-(yx*eye[0]+yy*eye[1]+yz*eye[2]);
  o[14]=-(zx*eye[0]+zy*eye[1]+zz*eye[2]);
  o[15]=1;
  return o;
}

/* ---------- WebGL 初始化 ---------- */
var cv = document.getElementById("gl");
var gl = cv.getContext("webgl", { antialias: true, alpha: false, powerPreference: "high-performance" });
if (!gl) { document.body.innerHTML = "<div style='padding:24px;font-size:14px'>本设备不支持 WebGL，无法运行。</div>"; throw new Error("no webgl"); }
var UINT = gl.getExtension("OES_element_index_uint");
gl.getExtension("OES_standard_derivatives");

var SKY_VS = "attribute vec2 p; void main(){ gl_Position=vec4(p,0.999,1.0); }";
var SKY_FS = [
"precision highp float;",
"uniform vec3 camPos, fwd, right, up; uniform float tanH, asp, sunY;",
"void main(){",
"  float sx = gl_FragCoord.x, sy = gl_FragCoord.y;",
"  vec2 ndc = vec2(sx/ (0.5* $W) -1.0, sy/(0.5*$H) -1.0);",
"  vec3 dir = normalize(fwd + right*(ndc.x*asp*tanH) + up*(ndc.y*tanH));",
"  float h = dir.y;",
"  vec3 zenith = vec3(0.055,0.13,0.32);",
"  vec3 horiz  = vec3(0.72,0.82,0.92);",
"  vec3 col = mix(horiz, zenith, clamp(pow(max(h,0.0),0.42),0.0,1.0));",
"  if(h < 0.0) col = mix(horiz, vec3(0.34,0.42,0.50), clamp(-h*3.0,0.0,1.0));",
"  vec3 sunDir = normalize(vec3(0.42, 0.42, -0.80));",
"  float sd = max(dot(dir, sunDir), 0.0);",
"  col += vec3(1.0,0.93,0.78) * pow(sd, 900.0) * 1.6;",
"  col += vec3(1.0,0.86,0.62) * pow(sd, 24.0) * 0.16;",
"  float band = exp(-abs(h)*8.0);",
"  col += vec3(0.9,0.86,0.78)*band*0.16;",
"  gl_FragColor = vec4(col,1.0);",
"}"
].join("\n");

var TER_VS = [
"attribute vec3 aPos; attribute vec3 aNrm; attribute vec2 aUV; attribute vec2 aUV2;",
"uniform mat4 uVP;",
"varying vec3 vUVW; varying vec3 vN; varying vec3 vWorld; varying vec2 vUV2;",
"void main(){ vUVW=vec3(aUV,0.0); vUV2=aUV2; vN=aNrm; vWorld=aPos;",
" gl_Position = uVP*vec4(aPos,1.0); }"
].join("\n");
var TER_FS = [
"#extension GL_OES_standard_derivatives : enable",
"precision highp float;",
"varying vec3 vUVW; varying vec3 vN; varying vec3 vWorld; varying vec2 vUV2;",
"uniform sampler2D uImg; uniform sampler2D uImg2; uniform vec3 uCam, uFog;",
"void main(){",
"  vec3 base = texture2D(uImg, vUVW.xy).rgb;",
"  vec2 uv2 = vUV2;",
"  float inBox = (uv2.x > 0.0 && uv2.x < 1.0 && uv2.y > 0.0 && uv2.y < 1.0) ? 1.0 : 0.0;",
"  float edge = min(min(uv2.x, 1.0 - uv2.x), min(uv2.y, 1.0 - uv2.y));",
"  float blend = inBox * smoothstep(0.0, 0.09, edge);",
"  vec3 detail = texture2D(uImg2, uv2).rgb;",
"  base = mix(base, detail, blend);",
"  float lb = dot(base, vec3(0.299,0.587,0.114));",
"  base = mix(vec3(lb), base, 1.24);",
"  base = (base - 0.42) * 1.06 + 0.42;",
"  vec3 n = normalize(vN);",
"  vec3 sun = normalize(vec3(0.42,0.42,-0.80));",
"  float flat_ = smoothstep(0.55,0.95,n.y);",
"  float diff = max(dot(n, sun), 0.0);",
"  float shade = mix(0.62 + 0.55*diff, 1.0, flat_*0.75);",
"  vec3 col = base * shade;",
"  col = mix(col, base*vec3(0.82,0.86,0.92), flat_*0.12);",
"  float d = length(vWorld - uCam);",
"  float haze = 1.0 - exp(-d/26000.0);",
"  col = mix(col, uFog, clamp(haze,0.0,0.92));",
"  float hi = smoothstep(6000.0, 13000.0, vWorld.y);",
"  col = mix(col, base*0.92 + vec3(0.06,0.08,0.12), hi*0.35);",
"  gl_FragColor = vec4(col,1.0);",
"}"
].join("\n");

var MOD_VS = [
"attribute vec3 aPos; attribute vec3 aNrm; attribute vec3 aCol;",
"uniform mat4 uVP; uniform vec3 uO, uF, uR, uU, uCam;",
"varying vec3 vN; varying vec3 vCol; varying vec3 vW;",
"void main(){ vec3 w = uO + uR*aPos.x + uU*aPos.y + uF*aPos.z;",
" vN = normalize(uR*aNrm.x + uU*aNrm.y + uF*aNrm.z); vCol=aCol; vW=w;",
" gl_Position = uVP*vec4(w,1.0); }"
].join("\n");
var MOD_FS = [
"precision highp float; varying vec3 vN; varying vec3 vCol; varying vec3 vW;",
"uniform vec3 uCam, uFog;",
"void main(){ vec3 n=normalize(vN); vec3 sun=normalize(vec3(0.42,0.42,-0.80));",
" float d=max(dot(n,sun),0.0); float sh=0.45+0.62*d;",
" vec3 col=vCol*sh; float dist=length(vW-uCam);",
" col=mix(col,uFog, clamp(1.0-exp(-dist/30000.0),0.0,0.9));",
" gl_FragColor=vec4(col,1.0); }"
].join("\n");

var CLD_VS = "attribute vec3 aPos; attribute vec2 aUV; uniform mat4 uVP; varying vec2 vUV; varying vec3 vW; void main(){ vUV=aUV; vW=aPos; gl_Position=uVP*vec4(aPos,1.0);}";
var CLD_FS = ["precision highp float; varying vec2 vUV; varying vec3 vW; uniform sampler2D uTex; uniform vec3 uCam,uFog;",
"void main(){ float a=texture2D(uTex,vUV).a; if(a<0.02) discard;",
" float dist=length(vW-uCam); float f=clamp(1.0-exp(-dist/24000.0),0.0,0.9);",
" vec3 col=mix(vec3(0.96,0.97,1.0), uFog, f); gl_FragColor=vec4(col, a*0.85);}"] .join("\n");

function sh(type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s), src); return s; }
function prog(vs, fs) { var p = gl.createProgram(); gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(p)); return p; }
var P_SKY = prog(SKY_VS, SKY_FS.replace("$W", "uRes.x").replace("$H", "uRes.y").replace("uniform vec3 camPos", "uniform vec2 uRes; uniform vec3 camPos"));
var P_TER = prog(TER_VS, TER_FS);
var P_MOD = prog(MOD_VS, MOD_FS);
var P_CLD = prog(CLD_VS, CLD_FS);

/* ---------- 地形网格 ---------- */
var terr = (function () {
  var grid = N * N;
  var pos = new Float32Array(grid * 3), nrm = new Float32Array(grid * 3), uv = new Float32Array(grid * 2), uv2 = new Float32Array(grid * 2);
  var M2 = META2;
  for (var j = 0; j < N; j++) for (var i = 0; i < N; i++) {
    var k = j * N + i;
    var x = i / (N - 1) * SPAN_X, z = SPAN_Z - j / (N - 1) * SPAN_Z;
    var h = Math.max(0, HEIGHTS[k]);
    pos[k*3] = x; pos[k*3+1] = h; pos[k*3+2] = z;
    uv[k*2] = i / (N - 1); uv[k*2+1] = 1 - j / (N - 1);
    var lat = M2.latBot + (SPAN_Z - z) / SPAN_Z * (M2.latTop - M2.latBot);
    var lon = M2.lonLeft + x / SPAN_X * (M2.lonRight - M2.lonLeft);
    uv2[k*2] = (lon - M2.lonLeft) / (M2.lonRight - M2.lonLeft);
    uv2[k*2+1] = (M2.latTop - lat) / (M2.latTop - M2.latBot);
    var hx1 = HEIGHTS[j*N + Math.min(i+1,N-1)], hx0 = HEIGHTS[j*N + Math.max(i-1,0)];
    var hz1 = HEIGHTS[Math.min(j+1,N-1)*N + i], hz0 = HEIGHTS[Math.max(j-1,0)*N + i];
    var dx = 2 * SPAN_X / (N - 1), dz = 2 * SPAN_Z / (N - 1);
    var nx = -(hx1 - hx0) / dx, nz = -(hz1 - hz0) / dz, nl = Math.sqrt(nx*nx + 1 + nz*nz);
    nrm[k*3] = nx/nl; nrm[k*3+1] = 1/nl; nrm[k*3+2] = nz/nl;
  }
  /* 索引：顶点可能超 65535，切成多块 */
  var chunkRows = UINT ? N - 1 : 128;
  var idxAll = [];
  for (var r0 = 0; r0 < N - 1; r0 += chunkRows) {
    var idx = [];
    for (var j2 = r0; j2 < Math.min(r0 + chunkRows, N - 1); j2++) for (var i2 = 0; i2 < N - 1; i2++) {
      var a = j2*N+i2, b = a+1, c = a+N, d = c+1;
      idx.push(a, c, b, b, c, d);
    }
    var arr = UINT ? new Uint32Array(idx) : new Uint16Array(idx);
    var buf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    idxAll.push({ buf: buf, n: idx.length });
  }
  var pBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, pBuf); gl.bufferData(gl.ARRAY_BUFFER, pos, gl.STATIC_DRAW);
  var nBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, nBuf); gl.bufferData(gl.ARRAY_BUFFER, nrm, gl.STATIC_DRAW);
  var uBuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, uBuf); gl.bufferData(gl.ARRAY_BUFFER, uv, gl.STATIC_DRAW);
  var u2Buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, u2Buf); gl.bufferData(gl.ARRAY_BUFFER, uv2, gl.STATIC_DRAW);
  return { p: pBuf, n: nBuf, u: uBuf, u2: u2Buf, chunks: idxAll };
})();

/* 卫星影像纹理 */
var texImg = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, texImg);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([20,28,40,255]));
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
var imgOK = false;
(function () {
  var im = new Image();
  im.onload = function () {
    gl.bindTexture(gl.TEXTURE_2D, texImg);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    imgOK = true;
  };
  im.src = "data:image/jpeg;base64," + RAW.img;
})();

/* 局部高清影像（机场周围 16km） */
var texDetail = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, texDetail);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([60,80,40,255]));
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
if (RAW.img2) {
  (function () {
    var im = new Image();
    im.onload = function () {
      gl.bindTexture(gl.TEXTURE_2D, texDetail);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    };
    im.src = "data:image/jpeg;base64," + RAW.img2;
  })();
}

/* ---------- 云层纹理 ---------- */
function cloudTex() {
  var S = 256, c = document.createElement("canvas"); c.width = c.height = S;
  var ctx = c.getContext("2d"), id = ctx.createImageData(S, S);
  function rnd(x, y) { var n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return n - Math.floor(n); }
  function noise(x, y) {
    var i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
    var a = rnd(i, j), b = rnd(i + 1, j), cc = rnd(i, j + 1), d = rnd(i + 1, j + 1);
    var u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (a * (1 - u) + b * u) * (1 - v) + (cc * (1 - u) + d * u) * v;
  }
  for (var y = 0; y < S; y++) for (var x = 0; x < S; x++) {
    var f = 0, amp = 0.5, fr = 4 / S;
    for (var o = 0; o < 5; o++) { f += noise(x * fr, y * fr) * amp; amp *= 0.5; fr *= 2.1; }
    var a = Math.max(0, Math.min(1, (f - 0.34) * 2.6));
    var k = (y * S + x) * 4;
    id.data[k] = 255; id.data[k+1] = 255; id.data[k+2] = 255; id.data[k+3] = a * 255;
  }
  ctx.putImageData(id, 0, 0);
  return c;
}
var texCld = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, texCld);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cloudTex());
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
gl.generateMipmap(gl.TEXTURE_2D);

/* ---------- 飞机模型（低模） ---------- */
var jet = (function () {
  var pos = [], nrm = [], col = [], idx = [], vi = 0;
  function push(v) { pos.push(v[0], v[1], v[2]); }
  function box(cx, cy, cz, sx, sy, sz, color, yaw) {
    var hx = sx/2, hy = sy/2, hz = sz/2, cosY = Math.cos(yaw || 0), sinY = Math.sin(yaw || 0);
    var faces = [
      [[1,0,0], [hx,-hy,-hz],[hx,-hy,hz],[hx,hy,hz],[hx,hy,-hz]],
      [[-1,0,0],[-hx,-hy,hz],[-hx,-hy,-hz],[-hx,hy,-hz],[-hx,hy,hz]],
      [[0,1,0],[-hx,hy,-hz],[hx,hy,-hz],[hx,hy,hz],[-hx,hy,hz]],
      [[0,-1,0],[-hx,-hy,-hz],[-hx,-hy,hz],[hx,-hy,hz],[hx,-hy,-hz]],
      [[0,0,1],[-hx,-hy,hz],[hx,-hy,hz],[hx,hy,hz],[-hx,hy,hz]],
      [[0,0,-1],[hx,-hy,-hz],[-hx,-hy,-hz],[-hx,hy,-hz],[hx,hy,-hz]]
    ];
    for (var f = 0; f < 6; f++) {
      var n = faces[f][0], quad = faces[f].slice(1);
      for (var q = 0; q < 4; q++) {
        var p = quad[q], x = p[0], z = p[2];
        push([cx + x * cosY + z * sinY, cy + p[1], cz - x * sinY + z * cosY]);
        var nx = n[0] * cosY + n[2] * sinY, nz = -n[0] * sinY + n[2] * cosY;
        nrm.push(nx, n[1], nz); col.push(color[0], color[1], color[2]);
      }
      var base = vi;
      idx.push(base, base+1, base+2, base, base+2, base+3);
      vi += 4;
    }
  }
  var W = [0.92,0.93,0.95], GY = [0.78,0.80,0.84], DK = [0.20,0.24,0.30],
      BL = [0.10,0.28,0.60], RD = [0.72,0.14,0.16], WN = [0.10,0.13,0.18];
  /* 机身：中段 + 机头 + 尾锥 */
  box(0, 0.45, 0.8, 3.95, 4.15, 32, W);
  box(0, 0.10, 17.2, 3.30, 3.30, 6.4, W);          // 机头
  box(0, 1.05, 19.9, 2.10, 2.00, 2.4, W);          // 雷达罩
  box(0, 0.95, -15.4, 3.10, 2.75, 5.8, GY);        // 尾锥
  /* 舷窗带（略宽于机身，两侧可见） */
  box(0, 1.55, 1.0, 3.99, 0.42, 25, WN);
  box(0, 2.30, 15.2, 3.35, 0.55, 3.0, WN);         // 驾驶舱风挡
  /* 涂装：蓝色尾段 + 红色腰线 */
  box(0, 0.95, -11.4, 3.99, 1.10, 9.0, BL);
  box(0, 0.30, 2.0, 4.00, 0.55, 24, RD);
  /* 主翼：内段 + 外段 + 翼梢小翼 */
  for (var s2 = -1; s2 <= 1; s2 += 2) {
    box(s2 * 5.6, -1.35, 2.6, 8.6, 0.42, 9.6, GY, s2 * 0.30);
    box(s2 * 13.0, -1.55, -0.4, 7.4, 0.34, 6.2, GY, s2 * 0.42);
    box(s2 * 16.6, -0.55, -2.2, 0.55, 1.9, 2.2, BL, s2 * 0.42);
    /* 发动机：短舱 + 进气口 + 尾喷 */
    box(s2 * 6.3, -2.75, 3.4, 2.65, 2.65, 7.0, GY);
    box(s2 * 6.3, -2.75, 7.2, 2.35, 2.35, 0.5, [0.06,0.07,0.09]);
    box(s2 * 6.3, -2.75, -0.2, 1.85, 1.85, 1.0, DK);
    /* 平尾 */
    box(s2 * 5.0, -0.6, -14.6, 5.6, 0.32, 4.4, GY, s2 * 0.26);
  }
  /* 垂尾（分层伪造后掠） */
  box(0, 2.4, -13.9, 0.42, 4.4, 4.6, BL);
  box(0, 5.2, -15.6, 0.36, 3.4, 3.0, BL);
  box(0, 6.9, -16.6, 0.30, 1.2, 1.3, [0.86,0.88,0.92]);
  /* 起落架 */
  var gearIdx = [];
  function gearLeg(x, z, len) {
    var i0 = vi;
    box(x, -0.9 - len/2, z, 0.24, len, 0.24, DK);
    box(x, -1.0 - len, z, 1.05, 0.95, 1.05, [0.07,0.07,0.08]);
    gearIdx.push([i0, vi]);
  }
  gearLeg(0, 14.2, 1.7); gearLeg(-5.5, -1.2, 1.9); gearLeg(5.5, -1.2, 1.9);
  return {
    pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col),
    idx: new Uint16Array(idx), gearFrom: gearIdx[0][0] * 1.5, gearTo: vi * 1.5,
    nAll: idx.length
  };
})();
var jetBuf = {};
["pos","nrm","col"].forEach(function (k) {
  var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, jet[k], gl.STATIC_DRAW); jetBuf[k] = b;
});
var jetIdxBuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, jetIdxBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, jet.idx, gl.STATIC_DRAW);

/* ---------- 跑道（分段贴地 + 中线/边线/入口标线） ---------- */
var RWY = (function () {
  var a = ll2xz(23.5616, 116.5120), b = ll2xz(23.5423, 116.4950);   // ZGOW 04 / 22 两端
  var mx = (a[0]+b[0])/2, mz = (a[1]+b[1])/2;
  var dx = a[0]-b[0], dz = a[1]-b[1], L = Math.hypot(dx, dz);
  var ux = dx/L, uz = dz/L, px = -uz, pz = ux;
  var hw = 22.5, hmax = -1e9;
  for (var s0 = -L / 2; s0 <= L / 2; s0 += 40) hmax = Math.max(hmax, groundAt(mx + ux * s0, mz + uz * s0));
  var elev0 = hmax + 2.4;
  var pos = [], nrm = [], col = [], idx = [], vn = 0, minY = 1e9;

  function quad(cs, w, len, color, dy) {
    var c0x = mx + ux*cs, c0z = mz + uz*cs;
    var ax = c0x - ux*len/2, az = c0z - uz*len/2;
    var bx = c0x + ux*len/2, bz = c0z + uz*len/2;
    var y = elev0 + (dy || 0);
    var pts = [
      [ax - px*w, y, az - pz*w], [ax + px*w, y, az + pz*w],
      [bx + px*w, y, bz + pz*w], [bx - px*w, y, bz - pz*w]
    ];
    for (var i = 0; i < 4; i++) { pos.push(pts[i][0], pts[i][1], pts[i][2]); nrm.push(0,1,0); col.push(color[0], color[1], color[2]); }
    idx.push(vn, vn+1, vn+2, vn, vn+2, vn+3); vn += 4;
  }
  var AS = [0.40, 0.41, 0.43];
  quad(0, hw, L, AS, 0);
  for (var i = -L/2 + 40; i < L/2 - 60; i += 100) quad(i + 30, 0.8, 60, [0.80,0.81,0.83], 0.07);   // 中线虚线
  /* 两侧边线 */
  quad(0, 0.4, L, [0.74,0.75,0.78], 0.07);
  /* 入口标线：两端各 4 组竖条 */
  [-1, 1].forEach(function (sg) {
    for (var k2 = 0; k2 < 4; k2++) {
      var off = sg * (L/2 - 60 - k2 * 26);
      quad(off, 1.7, 26, [0.8,0.81,0.84], 0.07);
    }
    quad(sg * (L/2 - 140), 1.2, 18, [0.8,0.81,0.84], 0.07);
  });
  minY = elev0;
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col),
    idx: new Uint32Array(idx), n: idx.length, L: L,
    hdg: Math.atan2(ux, uz) * 180 / Math.PI, mid: [mx, elev0, mz], ux: ux, uz: uz };
})();
var rwyBuf = ["pos","nrm","col"].map(function (k) {
  var bf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bf); gl.bufferData(gl.ARRAY_BUFFER, RWY[k], gl.STATIC_DRAW); return bf;
});
var rwyIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rwyIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, RWY.idx, gl.STATIC_DRAW);
var UINT_RWY = UINT ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;

/* 地表（跑道面视为实体，避免落地陷进跑道） */
function surfaceAt(x, z) {
  var g = groundAt(x, z);
  var dx = x - RWY.mid[0], dz = z - RWY.mid[2];
  var along = dx * RWY.ux + dz * RWY.uz, off = dx * (-RWY.uz) + dz * RWY.ux;
  if (Math.abs(along) < RWY.L / 2 && Math.abs(off) < 24) g = Math.max(g, RWY.mid[1]);
  return g;
}


/* ======================================================================
   HENG FLIGHT SIMULATOR · 飞行力学核心（自有实现，非第三方资产）
   状态：位置/世界速度/欧拉姿态/机体角速度 p,q,r；力与力矩积分
   ====================================================================== */
var IN = { pitch: 0, roll: 0, rudder: 0 };
var AC = {
  type: "HFL-320", empty: 42000, maxTOW: 78000,
  S: 122.6, span: 35.8, cbar: 4.29,
  CL0: 0.075, CLa: 5.2, aStall: 0.26,
  CD0: 0.022, k: 0.042, CYb: -0.55,
  T0: 232000, g: 9.81,
  Ix: 1.3e6, Iy: 2.0e6, Iz: 2.6e6,
  Cm0: 0.00, Cma: -1.30, Cme: 1.20, Cmq: -30.0,
  Clb: -0.10, Clp: -0.45, Clr: 0.10, Cla: 0.10,
  Cnb: 0.16, Cnr: -0.60, CnR: 0.10,
  fuelCap: 15000, flowK: 1.55
};
var GEARH = 3.2;
var LOG_KEY = "heng_sim_log_v1";

var S = {
  pos: [0, 0, 0], vel: [0, 0, 0],
  yaw: 0, pitch: 0, roll: 0, p: 0, q: 0, r: 0,
  alpha: 0, beta: 0, ias: 0, tas: 0, gs: 0, vs: 0, gLoad: 1,
  elev: 0, ail: 0, rud: 0, trim: 0, elevTrim: 0.10,
  throttle: 0, n1: 0.04, engine: false, fuel: 12000, mass: 54000,
  flaps: 2, gear: true, spoilers: false, brakes: true,
  onGround: true, agl: 0, crash: false, paused: true, t: 0, camMode: 0,
  assist: true, pitchHold: 0, holdVs: 0, quality: 1,
  wind: { from: 0, spd: 0 },
  ap: { on: false, hdg: false, alt: false, vs: false, spd: false,
        tHdg: 0, tAlt: 0, tVs: 0, tSpd: 0 },
  distKm: 0, airSec: 0, fuelStart: 12000, takeoffVs: 0,
  log: [], lastScore: null, phase: "停场"
};

function loadLog() {
  try { var raw = localStorage.getItem(LOG_KEY); if (raw) S.log = JSON.parse(raw) || []; } catch (e) { S.log = []; }
}
function saveLog() { try { localStorage.setItem(LOG_KEY, JSON.stringify(S.log.slice(0, 40))); } catch (e) {} }
loadLog();

function reset() {
  var along = RWY.L / 2 - 320;
  var px = RWY.mid[0] + RWY.ux * along, pz = RWY.mid[2] + RWY.uz * along;
  S.pos = [px, RWY.mid[1] + GEARH, pz];
  S.vel = [0, 0, 0];
  S.yaw = RWY.hdg * Math.PI / 180;
  S.pitch = 0; S.roll = 0; S.p = 0; S.q = 0; S.r = 0;
  S.alpha = 0; S.beta = 0;
  S.elev = 0; S.ail = 0; S.rud = 0; S.trim = 0; S.elevTrim = 0.10;
  S.throttle = 0; S.n1 = 0.04; S.engine = false; S.fuel = 12000; S.mass = AC.empty + S.fuel;
  S.flaps = 2; S.gear = true; S.spoilers = false; S.brakes = true;
  S.onGround = true; S.agl = 0; S.crash = false; S.t = 0;
  S.ap.on = false; S.ap.hdg = S.ap.alt = S.ap.vs = S.ap.spd = false;
  S.assist = true; S.pitchHold = 0; S.holdVs = 0;
  S.distKm = 0; S.airSec = 0; S.fuelStart = S.fuel; S.takeoffVs = 0; S.liftT = 0;
  S.phase = "停场"; S.lastScore = null;
  document.getElementById("crash").style.display = "none";
  syncButtons(); syncAP();
}

function toast(msg, ms) {
  var el = document.getElementById("toast");
  el.textContent = msg; el.style.display = "block";
  clearTimeout(el.__t); el.__t = setTimeout(function () { el.style.display = "none"; }, ms || 1900);
}

function isa(h) {
  h = Math.max(-500, Math.min(h, 20000));
  var T = 288.15 - 0.0065 * h;
  var p = 101325 * Math.pow(1 - 0.0065 * h / 288.15, 5.2561);
  return { T: T, rho: p / (287.05 * T), p: p };
}
function clBase(f) { return AC.CL0 + f * 0.22; }
function clOf(a, f) {
  var b0 = clBase(f), stall = AC.aStall + f * 0.05;
  var clmax = b0 + AC.CLa * stall + f * 0.08;
  if (a <= stall) return b0 + AC.CLa * a;
  if (a <= stall + 0.16) return b0 + AC.CLa * stall - (a - stall) / 0.16 * (clmax * 0.42);
  return b0 + AC.CLa * stall - clmax * 0.42 - (a - stall - 0.16) / 0.2 * 0.55;
}
function cdOf(a, cl, f, gear, spoiler) {
  var cd = AC.CD0 + AC.k * cl * cl + 0.9 * Math.pow(Math.max(0, Math.abs(a) - 0.1), 2);
  cd += f * 0.016;
  if (gear) cd += 0.026;
  if (spoiler) cd += 0.045;
  return cd;
}
function bodyAxes() {
  var cy = Math.cos(S.yaw), sy = Math.sin(S.yaw), cp = Math.cos(S.pitch), sp = Math.sin(S.pitch);
  var f = [sy * cp, sp, cy * cp];
  var r0 = [cy, 0, -sy];
  var u0 = [f[1] * r0[2] - f[2] * r0[1], f[2] * r0[0] - f[0] * r0[2], f[0] * r0[1] - f[1] * r0[0]];
  var cr = Math.cos(S.roll), sr = Math.sin(S.roll);
  return {
    f: f,
    r: [r0[0] * cr - u0[0] * sr, r0[1] * cr - u0[1] * sr, r0[2] * cr - u0[2] * sr],
    u: [u0[0] * cr + r0[0] * sr, u0[1] * cr + r0[1] * sr, u0[2] * cr + r0[2] * sr]
  };
}
function wrapPi(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

/* ---------------- 操纵面指令：手动 / 稳定增强 / 自动驾驶 ---------------- */
function controlStep(dt) {
  var ap = S.ap;

  /* 自动驾驶的高度/升降率模式：用姿态指令做外环（积分），内环是俯仰保持 */
  if (!S.onGround && ap.on && (ap.alt || ap.vs) && Math.abs(IN.pitch) < 0.04) {
    var vsCmd = ap.alt ? clamp((ap.tAlt - S.pos[1] * 3.28084) * 1.4, -1800, 1800) : ap.tVs;
    S.pitchHold = clamp(S.pitchHold + clamp(vsCmd - S.vs, -1200, 1200) * 0.000045 * dt, -0.20, 0.30);
  }

  var elevCmd = IN.pitch * 0.34;
  if (!S.onGround && Math.abs(IN.pitch) < 0.04 && (S.assist || ap.on)) {
    var pe = S.pitchHold - S.pitch;
    S.elevTrim = clamp(S.elevTrim + pe * 1.1 * dt, -0.30, 0.30);
    elevCmd = S.elevTrim + clamp(2.4 * pe - 1.1 * S.q, -0.12, 0.12);
  } else {
    elevCmd += S.elevTrim;
  }
  if (S.onGround) elevCmd = clamp(elevCmd, -0.05, 0.16);

  var ailCmd = IN.roll * 0.55;
  if (ap.on && ap.hdg) {
    var errH = wrapPi(ap.tHdg - S.yaw);
    var rollCmd = clamp(errH * 1.15, -0.42, 0.42);
    ailCmd = clamp(2.4 * (rollCmd - S.roll) - 1.1 * S.p, -0.6, 0.6);
  }
  var rudCmd = IN.rudder * 0.6;

  var rate = 2.8 * dt;
  S.elev += clamp(elevCmd - S.elev, -rate, rate);
  S.ail += clamp(ailCmd - S.ail, -rate, rate);
  S.rud += clamp(rudCmd - S.rud, -rate, rate);

  if (ap.on && ap.spd) {
    S.throttle = clamp(S.throttle + clamp((ap.tSpd - S.ias) * 0.02, -0.6, 0.6) * dt, 0.1, 1);
    syncThrottle();
  }
}

/* ---------------- 物理积分 ---------------- */
function physics(dt) {
  if (S.crash || S.paused) return;
  var h = surfaceAt(S.pos[0], S.pos[2]);
  var at = isa(S.pos[1]);
  var ax = bodyAxes();

  /* 推油门自动松刹车（停车刹车默认合上） */
  if (S.brakes && S.onGround && S.throttle > 0.25 && S.engine) {
    S.brakes = false; syncButtons(); toast("油门已推 · 自动松开停车刹车", 1500);
  }
  /* 发动机 */
  if (S.engine && S.fuel > 0) {
    var n1Target = clamp(S.throttle, 0.04, 1);
    S.n1 += (n1Target - S.n1) * Math.min(1, dt / 1.2);
    S.fuel = Math.max(0, S.fuel - AC.flowK * S.n1 * dt);
  } else {
    S.n1 += (0 - S.n1) * Math.min(1, dt / 0.8);
    if (S.fuel <= 0) S.engine = false;
  }
  if (S.fuel <= 0) S.engine = false;
  S.mass = AC.empty + S.fuel;

  /* 相对空气速度（含风） */
  var wdir = S.wind.from * Math.PI / 180;
  var wx = -Math.sin(wdir) * S.wind.spd, wz = -Math.cos(wdir) * S.wind.spd;
  var air = [S.vel[0] - wx, S.vel[1], S.vel[2] - wz];
  var Va = Math.max(1, Math.hypot(air[0], air[1], air[2]));
  var u = air[0] * ax.f[0] + air[1] * ax.f[1] + air[2] * ax.f[2];
  var side = air[0] * ax.r[0] + air[1] * ax.r[1] + air[2] * ax.r[2];
  var upc = air[0] * ax.u[0] + air[1] * ax.u[1] + air[2] * ax.u[2];
  S.alpha = Math.atan2(-upc, Math.max(u, 2));
  S.beta = Math.atan2(side, Math.max(u, 2));
  if (S.onGround) S.alpha = S.pitch;

  var rho = at.rho, qdyn = 0.5 * rho * Va * Va;
  var ge = S.onGround ? 0 : (S.agl < 40 ? (40 - S.agl) / 40 * 0.16 : 0);
  var CL = clOf(S.alpha, S.flaps) * (1 + ge);
  var CD = cdOf(S.alpha, CL, S.flaps, S.gear, S.spoilers);
  var CY = AC.CYb * S.beta;
  var L = qdyn * AC.S * CL;
  var D = qdyn * AC.S * CD;
  var Yf = qdyn * AC.S * CY;
  var T = S.engine ? AC.T0 * S.n1 * Math.pow(rho / 1.225, 0.85) : 0;
  var m = S.mass;

  S.ias = Va * Math.sqrt(rho / 1.225) * 1.9438;
  S.tas = Va * 1.9438;
  S.gs = Math.hypot(S.vel[0], S.vel[2]) * 1.9438;
  S.vs = S.vel[1] * 1.9438 * 60;

  controlStep(dt);

  /* ---- 地面段 ---- */
  if (S.onGround) {
    S.pos[1] = h + GEARH;
    var dirx = Math.sin(S.yaw), dirz = Math.cos(S.yaw);
    var sp = Math.max(0, S.vel[0] * dirx + S.vel[2] * dirz);
    var rOff = Math.abs((S.pos[0] - RWY.mid[0]) * (-RWY.uz) - (S.pos[2] - RWY.mid[2]) * (-RWY.ux));
    var alongR = (S.pos[0] - RWY.mid[0]) * RWY.ux + (S.pos[2] - RWY.mid[2]) * RWY.uz;
    var onRwy = rOff < 60 && Math.abs(alongR) < RWY.L / 2;
    var mu = onRwy ? 0.028 : 0.085;
    var fric = mu * m * AC.g + (S.brakes ? 0.34 * m * AC.g : 0);
    var acc = (T - D - fric) / m;
    sp = Math.max(0, sp + acc * dt);
    S.vel[0] = dirx * sp; S.vel[1] = 0; S.vel[2] = dirz * sp;
    S.pos[0] += S.vel[0] * dt; S.pos[2] += S.vel[2] * dt;
    /* 抬头：拉杆 + 速度足够才转得动 */
    var tgtPitch = (S.elev > 0.02 && sp * 1.9438 > 55) ? 0.15 : 0;
    if (S.assist && S.elev <= 0.02 && sp * 1.9438 > 138 && S.fuel > 0 && S.engine) tgtPitch = 0.11;
    S.pitch += (tgtPitch - S.pitch) * Math.min(1, dt * 3.4);
    S.roll += (0 - S.roll) * Math.min(1, dt * 3);
    S.p = 0; S.q = 0; S.r = 0;
    if (sp < 50) S.yaw += S.rud * 0.55 * dt * (0.35 + S.n1);
    S.agl = 0; S.gLoad = Math.max(0, L / (m * AC.g));
    if (L > 0.93 * m * AC.g && S.pitch > 0.02 && sp > 55) {
      S.onGround = false; S.liftT = 0; S.maxAgl = 0; S.pos[1] = h + GEARH + 0.6; S.vel[1] = Math.max(1.4, sp * 0.032);
      S.phase = "爬升"; S.takeoffVs = sp * 1.9438; S.pitchHold = 0.06; S.holdVs = 300;
      toast("离地 · " + Math.round(sp * 1.9438) + " kt");
    }
    if (S.pos[0] < 0 || S.pos[2] < 0 || S.pos[0] > SPAN_X || S.pos[2] > SPAN_Z) {
      S.pos[0] = clamp(S.pos[0], 1, SPAN_X - 1); S.pos[2] = clamp(S.pos[2], 1, SPAN_Z - 1);
      S.vel[0] = S.vel[2] = 0;
    }
    return;
  }

  /* ---- 空中段：力与力矩 ---- */
  var fx = (L * ax.u[0] - D * air[0] / Va + Yf * ax.r[0] + T * ax.f[0]) / m;
  var fy = (L * ax.u[1] - D * air[1] / Va + Yf * ax.r[1] + T * ax.f[1]) / m - AC.g;
  var fz = (L * ax.u[2] - D * air[2] / Va + Yf * ax.r[2] + T * ax.f[2]) / m;
  S.vel[0] += fx * dt; S.vel[1] += fy * dt; S.vel[2] += fz * dt;
  S.pos[0] += S.vel[0] * dt; S.pos[1] += S.vel[1] * dt; S.pos[2] += S.vel[2] * dt;

  var pn = S.p * AC.span / (2 * Math.max(Va, 25));
  var qn = S.q * AC.cbar / (2 * Math.max(Va, 25));
  var rn = S.r * AC.span / (2 * Math.max(Va, 25));
  var Cl = AC.Clb * S.beta + AC.Clp * pn + AC.Clr * rn + AC.Cla * S.ail;
  var Cm = AC.Cm0 + AC.Cma * S.alpha + AC.Cmq * qn + AC.Cme * S.elev + S.trim;
  var Cn = AC.Cnb * S.beta + AC.Cnr * rn + AC.CnR * S.rud;
  var Lt = qdyn * AC.S * AC.span * Cl;
  var Mt = qdyn * AC.S * AC.cbar * Cm;
  var Nt = qdyn * AC.S * AC.span * Cn;
  S.p += ((Lt + (AC.Iy - AC.Iz) * S.q * S.r) / AC.Ix) * dt;
  S.q += ((Mt + (AC.Iz - AC.Ix) * S.r * S.p) / AC.Iy) * dt;
  S.r += ((Nt + (AC.Ix - AC.Iy) * S.p * S.q) / AC.Iz) * dt;
  S.p = clamp(S.p, -3, 3); S.q = clamp(S.q, -1.2, 1.2); S.r = clamp(S.r, -1.2, 1.2);

  var cphi = Math.cos(S.roll), sphi = Math.sin(S.roll), tth = Math.tan(S.pitch);
  S.roll += (S.p + (S.q * sphi + S.r * cphi) * tth) * dt;
  S.pitch += (S.q * cphi - S.r * sphi) * dt;
  var cth = Math.max(0.35, Math.cos(S.pitch));
  S.yaw = (S.yaw + (S.q * sphi + S.r * cphi) / cth * dt) % (Math.PI * 2);
  S.pitch = clamp(S.pitch, -1.25, 1.25);
  S.roll = clamp(S.roll, -1.5, 1.5);

  S.liftT = (S.liftT || 0) + dt;
  if (S.liftT < 1.2) S.pos[1] = Math.max(S.pos[1], h + GEARH + 0.5);
  S.agl = Math.max(0, S.pos[1] - h - GEARH);
  S.maxAgl = Math.max(S.maxAgl || 0, S.agl);
  S.gLoad = L / (m * AC.g);
  S.distKm += Math.hypot(S.vel[0], S.vel[2]) * dt / 1000;
  S.airSec += dt;

  /* 接地 / 撞地 */
  if (S.pos[1] - h < GEARH && (S.maxAgl || 0) > 12) {
    var tvs = Math.abs(S.vel[1]);
    if (S.vel[1] > 0.2) {                 /* 还在爬升时贴地：抬起来，不算落地 */
      S.pos[1] = h + GEARH; S.vel[1] = Math.max(S.vel[1], 1.2);
    } else if (S.vel[1] < -7.0 || Math.abs(S.roll) > 0.45) {
      crash(S.vel[1] < -7 ? "撞地：垂直速度 " + tvs.toFixed(1) + " m/s，超过 7 m/s 结构限制"
        : "带 " + Math.round(S.roll * 57.3) + "° 坡度触地，翼尖擦地");
    } else touchdown(tvs);
  }
  if (S.pos[0] < 0 || S.pos[2] < 0 || S.pos[0] > SPAN_X || S.pos[2] > SPAN_Z) {
    S.pos[0] = clamp(S.pos[0], 1, SPAN_X - 1); S.pos[2] = clamp(S.pos[2], 1, SPAN_Z - 1);
    toast("已到地景边界（约 117 km）");
  }
}

function touchdown(tvs) {
  var rOff = Math.abs((S.pos[0] - RWY.mid[0]) * (-RWY.uz) - (S.pos[2] - RWY.mid[2]) * (-RWY.ux));
  var alongR = (S.pos[0] - RWY.mid[0]) * RWY.ux + (S.pos[2] - RWY.mid[2]) * RWY.uz;
  var onRwy = rOff < 60 && Math.abs(alongR) < RWY.L / 2;
  var score = Math.round(clamp(100 - tvs * 9 - (onRwy ? rOff * 0.35 : 40) - Math.max(0, S.pitch - 0.1) * 90, 0, 100));
  S.lastScore = score;
  var rec = {
    t: Date.now(), ac: AC.type, from: "ZGOW", to: "ZGOW",
    dur: Math.round(S.airSec), km: Math.round(S.distKm * 10) / 10,
    fuel: Math.round(S.fuelStart - S.fuel), vs: Math.round(tvs * 10) / 10,
    score: score, rwy: RWY.hdg > 180 ? "22" : "04", onRwy: onRwy
  };
  S.log.unshift(rec); saveLog();
  S.onGround = true; S.pos[1] = surfaceAt(S.pos[0], S.pos[2]) + GEARH;
  S.vel[1] = 0; S.pitch = 0; S.roll = 0; S.p = S.q = S.r = 0;
  S.airSec = 0; S.distKm = 0;
  S.phase = "接地";
  toast((onRwy ? (tvs > 3.5 ? "重着陆" : "接地") : "场外接地") + " · " + tvs.toFixed(1) + " m/s · 评分 " + score, 2600);
}

function crash(msg) {
  if (S.crash) return;
  S.crash = true; S.vel = [0, 0, 0];
  S.phase = "坠毁";
  document.getElementById("crashMsg").textContent = msg;
  document.getElementById("crash").style.display = "flex";
}


/* ---------- 渲染 ---------- */
var hud = document.getElementById("hud"), hctx = hud.getContext("2d");
var skyBg = gl.createBuffer();
gl.bindBuffer(gl.ARRAY_BUFFER, skyBg);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1, 3,-1, -1,3]), gl.STATIC_DRAW);

function resize() {
  var dpr = Math.min(devicePixelRatio || 1, 2) * (typeof dprScale === "number" ? dprScale : 1);
  cv.width = Math.floor(innerWidth * dpr); cv.height = Math.floor(innerHeight * dpr);
  hud.width = Math.floor(innerWidth * dpr); hud.height = Math.floor(innerHeight * dpr);
  hud.style.width = innerWidth + "px"; hud.style.height = innerHeight + "px";
  hctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener("resize", resize); resize();

var fog = [0.64, 0.73, 0.83];
var camPos = [0, 0, 0], camFwd = [0, 0, 1], camUp = [0, 1, 0], camR = [1, 0, 0];
var camAim = [0, 0, 0];

function drawFrame() {
  var asp = cv.width / cv.height;
  var vp = m4(), proj = m4(), view = m4();
  var ax = bodyAxes();
  /* 摄像机 */
  var f = ax.f;
  if (S.camMode === 0) {
    var back = 58, up = 18;
    camPos = [S.pos[0] - f[0]*back + ax.u[0]*up, S.pos[1] - f[1]*back + ax.u[1]*up, S.pos[2] - f[2]*back + ax.u[2]*up];
    camAim = [S.pos[0] + f[0]*26, S.pos[1] + f[1]*26 - 2, S.pos[2] + f[2]*26];
    camUp = ax.u;
  } else if (S.camMode === 1) {
    camPos = [S.pos[0] + f[0]*17.5 + ax.u[0]*3.1, S.pos[1] + f[1]*17.5 + ax.u[1]*3.1, S.pos[2] + f[2]*17.5 + ax.u[2]*3.1];
    camAim = [camPos[0] + f[0]*300 + ax.u[0]*2, camPos[1] + f[1]*300 + ax.u[1]*2, camPos[2] + f[2]*300 + ax.u[2]*2];
    camUp = ax.u;
  } else {
    camPos = [S.pos[0] - f[0]*120, S.pos[1] + 95, S.pos[2] - f[2]*120];
    camAim = [S.pos[0], S.pos[1] + 6, S.pos[2]];
    camUp = [0,1,0];
  }
  /* 地面防穿 */
  var g = groundAt(camPos[0], camPos[2]) + 4;
  if (camPos[1] < g) camPos[1] = g;
  camFwd = [camAim[0]-camPos[0], camAim[1]-camPos[1], camAim[2]-camPos[2]];
  var cl2 = Math.hypot(camFwd[0], camFwd[1], camFwd[2]) || 1;
  camFwd = [camFwd[0]/cl2, camFwd[1]/cl2, camFwd[2]/cl2];
  camR = [camFwd[1]*camUp[2]-camFwd[2]*camUp[1], camFwd[2]*camUp[0]-camFwd[0]*camUp[2], camFwd[0]*camUp[1]-camFwd[1]*camUp[0]];
  var rl = Math.hypot(camR[0], camR[1], camR[2]) || 1; camR = [camR[0]/rl, camR[1]/rl, camR[2]/rl];
  var cu = [camR[1]*camFwd[2]-camR[2]*camFwd[1], camR[2]*camFwd[0]-camR[0]*camFwd[2], camR[0]*camFwd[1]-camR[1]*camFwd[0]];

  var tanH = Math.tan(0.62);
  persp(0.62*2, asp, 2, 120000, proj);
  lookAt(camPos, [camPos[0]+camFwd[0], camPos[1]+camFwd[1], camPos[2]+camFwd[2],], cu, view);
  mul(proj, view, vp);

  gl.viewport(0, 0, cv.width, cv.height);
  gl.disable(gl.DEPTH_TEST); gl.depthMask(false);
  gl.useProgram(P_SKY);
  gl.bindBuffer(gl.ARRAY_BUFFER, skyBg);
  var ap = gl.getAttribLocation(P_SKY, "p"); gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
  gl.uniform2f(gl.getUniformLocation(P_SKY, "uRes"), cv.width, cv.height);
  gl.uniform3fv(gl.getUniformLocation(P_SKY, "fwd"), camFwd);
  gl.uniform3fv(gl.getUniformLocation(P_SKY, "right"), camR);
  gl.uniform3fv(gl.getUniformLocation(P_SKY, "up"), cu);
  gl.uniform1f(gl.getUniformLocation(P_SKY, "tanH"), tanH);
  gl.uniform1f(gl.getUniformLocation(P_SKY, "asp"), asp);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);

  /* 地形 */
  gl.useProgram(P_TER);
  gl.uniformMatrix4fv(gl.getUniformLocation(P_TER, "uVP"), false, vp);
  gl.uniform3fv(gl.getUniformLocation(P_TER, "uCam"), camPos);
  gl.uniform3fv(gl.getUniformLocation(P_TER, "uFog"), fog);
  gl.uniform1i(gl.getUniformLocation(P_TER, "uImg"), 0);
  gl.uniform1i(gl.getUniformLocation(P_TER, "uImg2"), 2);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texImg);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, texDetail);
  var aP = gl.getAttribLocation(P_TER, "aPos"), aN = gl.getAttribLocation(P_TER, "aNrm"), aU = gl.getAttribLocation(P_TER, "aUV");
  gl.bindBuffer(gl.ARRAY_BUFFER, terr.p); gl.enableVertexAttribArray(aP); gl.vertexAttribPointer(aP, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, terr.n); gl.enableVertexAttribArray(aN); gl.vertexAttribPointer(aN, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, terr.u); gl.enableVertexAttribArray(aU); gl.vertexAttribPointer(aU, 2, gl.FLOAT, false, 0, 0);
  var aU2 = gl.getAttribLocation(P_TER, "aUV2");
  gl.bindBuffer(gl.ARRAY_BUFFER, terr.u2); gl.enableVertexAttribArray(aU2); gl.vertexAttribPointer(aU2, 2, gl.FLOAT, false, 0, 0);
  terr.chunks.forEach(function (ch) {
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ch.buf);
    gl.drawElements(gl.TRIANGLES, ch.n, UINT ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
  });

  /* 跑道 */
  gl.useProgram(P_MOD);
  gl.uniformMatrix4fv(gl.getUniformLocation(P_MOD, "uVP"), false, vp);
  gl.uniform3f(gl.getUniformLocation(P_MOD, "uO"), 0, 0, 0);
  gl.uniform3f(gl.getUniformLocation(P_MOD, "uF"), 0, 0, 1);
  gl.uniform3f(gl.getUniformLocation(P_MOD, "uR"), 1, 0, 0);
  gl.uniform3f(gl.getUniformLocation(P_MOD, "uU"), 0, 1, 0);
  gl.uniform3fv(gl.getUniformLocation(P_MOD, "uCam"), camPos);
  gl.uniform3fv(gl.getUniformLocation(P_MOD, "uFog"), fog);
  var mP = gl.getAttribLocation(P_MOD, "aPos"), mN = gl.getAttribLocation(P_MOD, "aNrm"), mC = gl.getAttribLocation(P_MOD, "aCol");
  function bindModel(pb, nb, cb) {
    gl.bindBuffer(gl.ARRAY_BUFFER, pb); gl.enableVertexAttribArray(mP); gl.vertexAttribPointer(mP, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, nb); gl.enableVertexAttribArray(mN); gl.vertexAttribPointer(mN, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, cb); gl.enableVertexAttribArray(mC); gl.vertexAttribPointer(mC, 3, gl.FLOAT, false, 0, 0);
  }
  bindModel(rwyBuf[0], rwyBuf[1], rwyBuf[2]);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, rwyIdx);
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-1.2, -2.5);
  gl.drawElements(gl.TRIANGLES, RWY.n, UINT_RWY, 0);
  gl.disable(gl.POLYGON_OFFSET_FILL);

  /* 飞机（座舱视角不画自身，避免遮挡视野） */
  if (S.camMode !== 1) {
  bindModel(jetBuf.pos, jetBuf.nrm, jetBuf.col);
  gl.uniform3fv(gl.getUniformLocation(P_MOD, "uO"), S.pos);
  gl.uniform3fv(gl.getUniformLocation(P_MOD, "uF"), ax.f);
  gl.uniform3fv(gl.getUniformLocation(P_MOD, "uR"), ax.r);
  gl.uniform3fv(gl.getUniformLocation(P_MOD, "uU"), ax.u);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, jetIdxBuf);
  if (S.gear) gl.drawElements(gl.TRIANGLES, jet.nAll, gl.UNSIGNED_SHORT, 0);
  else {
    gl.drawElements(gl.TRIANGLES, jet.gearFrom, gl.UNSIGNED_SHORT, 0);
    gl.drawElements(gl.TRIANGLES, jet.nAll - jet.gearTo, gl.UNSIGNED_SHORT, jet.gearTo * 2);
  }
  }

  drawClouds(vp, camPos);

  drawHUD();
}

/* 云层：用独立简单管线（世界坐标直通） */
var P_CLD2 = prog(
  "attribute vec3 aPos; attribute vec2 aUV; uniform mat4 uVP; varying vec2 vUV; varying vec3 vW; void main(){ vUV=aUV; vW=aPos; gl_Position=uVP*vec4(aPos,1.0);}",
  CLD_FS);
var cloudBuf = gl.createBuffer();
var CLOUDS = (function () {
  var list = [];
  for (var i = 0; i < 30; i++) {
    list.push({ x: Math.random() * SPAN_X, z: Math.random() * SPAN_Z, y: 1500 + Math.random() * 1400, s: 2200 + Math.random() * 4200 });
  }
  return list;
})();
function drawClouds(vp, camPos2) {
  gl.useProgram(P_CLD2);
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  gl.uniformMatrix4fv(gl.getUniformLocation(P_CLD2, "uVP"), false, vp);
  gl.uniform3fv(gl.getUniformLocation(P_CLD2, "uCam"), camPos2);
  gl.uniform3fv(gl.getUniformLocation(P_CLD2, "uFog"), fog);
  gl.uniform1i(gl.getUniformLocation(P_CLD2, "uTex"), 1);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, texCld);
  var aA = gl.getAttribLocation(P_CLD2, "aPos"), aU = gl.getAttribLocation(P_CLD2, "aUV");
  gl.enableVertexAttribArray(aA); gl.enableVertexAttribArray(aU);
  gl.bindBuffer(gl.ARRAY_BUFFER, cloudBuf);
  for (var i = 0; i < CLOUDS.length; i++) {
    var c = CLOUDS[i];
    if (Math.abs(c.x - camPos2[0]) > 40000 || Math.abs(c.z - camPos2[2]) > 40000) continue;
    var s = c.s, y = c.y;
    var q = new Float32Array([
      c.x-s, y, c.z-s, 0,0,  c.x+s, y, c.z-s, 1,0,
      c.x-s, y, c.z+s, 0,1,  c.x+s, y, c.z+s, 1,1
    ]);
    gl.bufferData(gl.ARRAY_BUFFER, q, gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(aA, 3, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(aU, 2, gl.FLOAT, false, 20, 12);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  gl.disable(gl.BLEND); gl.depthMask(true);
}


/* ======================================================================
   程序化仪表面板（PFD 风格，数据全部来自模拟状态）
   ====================================================================== */
function drawHUD() {
  var w = innerWidth, h = innerHeight, g = hctx;
  g.clearRect(0, 0, w, h);
  var altFt = S.pos[1] * 3.28084, aglFt = S.agl * 3.28084;
  var hdg = ((S.yaw * 180 / Math.PI) % 360 + 360) % 360;
  var cx = w / 2, cy = h / 2;

  /* 姿态仪 */
  g.save(); g.translate(cx, cy); g.rotate(-S.roll);
  var ph = S.pitch * 57.3 * 7.2;
  g.strokeStyle = "rgba(125,211,252,.55)"; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(-Math.min(190, w * 0.16), ph); g.lineTo(-26, ph); g.moveTo(26, ph); g.lineTo(Math.min(190, w * 0.16), ph); g.stroke();
  g.strokeStyle = "rgba(148,163,184,.45)"; g.lineWidth = 1; g.font = "600 10px system-ui"; g.textAlign = "center";
  for (var p2 = -20; p2 <= 20; p2 += 5) {
    if (p2 === 0) continue;
    var y2 = ph - p2 * 7.2;
    if (Math.abs(y2) > h * 0.3) continue;
    var wd = 38 + Math.abs(p2) * 1.3;
    g.beginPath(); g.moveTo(-wd / 2, y2); g.lineTo(wd / 2, y2); g.stroke();
    g.fillStyle = "rgba(148,163,184,.7)";
    g.fillText(Math.abs(p2), -wd / 2 - 14, y2 + 3.5);
    g.fillText(Math.abs(p2), wd / 2 + 14, y2 + 3.5);
  }
  g.restore();
  g.strokeStyle = "#fbbf24"; g.lineWidth = 2.2;
  g.beginPath(); g.moveTo(cx - 30, cy); g.lineTo(cx - 11, cy); g.moveTo(cx + 11, cy); g.lineTo(cx + 30, cy);
  g.moveTo(cx, cy - 7); g.lineTo(cx, cy + 7); g.stroke();
  g.strokeStyle = "rgba(148,163,184,.3)"; g.lineWidth = 1;
  g.beginPath(); g.arc(cx, cy, 88, -Math.PI / 2 - 0.6, -Math.PI / 2 + 0.6); g.stroke();
  g.save(); g.translate(cx, cy); g.rotate(S.roll); g.fillStyle = "#7dd3fc";
  g.beginPath(); g.moveTo(0, -88); g.lineTo(-4.5, -95); g.lineTo(4.5, -95); g.closePath(); g.fill(); g.restore();

  function box(x, y, ww, hh, label, val, sub, accent) {
    g.fillStyle = "rgba(2,6,23,.7)"; g.fillRect(x, y, ww, hh);
    g.strokeStyle = "rgba(148,163,184,.3)"; g.lineWidth = 1; g.strokeRect(x, y, ww, hh);
    g.textAlign = "center";
    g.fillStyle = accent || "#e2e8f0"; g.font = "900 19px system-ui";
    g.fillText(val, x + ww / 2, y + hh / 2 + 5);
    g.fillStyle = "#94a3b8"; g.font = "700 9px system-ui";
    g.fillText(label, x + ww / 2, y + 12);
    if (sub) { g.font = "700 8px system-ui"; g.fillText(sub, x + ww / 2, y + hh - 7); }
  }
  var narrow = w < 900;
  var bx1 = 10, bx2 = w - 92, byy = narrow ? 32 : cy - 30;
  box(bx1, byy, 82, 58, "IAS KT", Math.round(S.ias), "TAS " + Math.round(S.tas) + " · GS " + Math.round(S.gs), "#7dd3fc");
  box(bx2, byy, 82, 58, "ALT FT", Math.round(altFt / 10) * 10, "AGL " + Math.round(aglFt), "#fbbf24");
  g.textAlign = "right"; g.font = "800 10px system-ui";
  g.fillStyle = S.vs > 60 ? "#34d399" : (S.vs < -60 ? "#fb7185" : "#94a3b8");
  if (narrow) g.fillText((S.vs > 0 ? "+" : "") + Math.round(S.vs / 50) * 50 + " fpm", bx1 + 82, byy + 72);
  else g.fillText((S.vs > 0 ? "+" : "") + Math.round(S.vs / 50) * 50 + " fpm", w - 12, cy + 46);

  /* 航向带 */
  var top = narrow ? 98 : 34, hw = Math.min(150, w - 200);
  g.fillStyle = "rgba(2,6,23,.6)"; g.fillRect(cx - hw / 2, top - 13, hw, 24);
  g.strokeStyle = "rgba(148,163,184,.25)"; g.strokeRect(cx - hw / 2, top - 13, hw, 24);
  var ppd = hw / 100;
  g.textAlign = "center"; g.fillStyle = "#94a3b8"; g.font = "700 10px system-ui";
  for (var d2 = -40; d2 <= 40; d2 += 20) {
    var hh2 = (Math.round(hdg / 20) * 20 + d2 + 360) % 360;
    var xx = cx + d2 * ppd;
    if (Math.abs(xx - cx) > hw / 2 - 13) continue;
    g.fillText(("00" + Math.round(hh2)).slice(-3), xx, top + 2);
  }
  g.fillStyle = "#fbbf24"; g.font = "900 12px system-ui";
  g.fillText(("00" + Math.round(hdg / 10) * 10).slice(-3) + "°", cx, top + 21);

  /* 左：机型/阶段；右：N1/燃油/总重 */
  g.textAlign = "left"; g.font = "800 10.5px system-ui"; g.fillStyle = "#cbd5e1";
  var ly = narrow ? 104 : 46;
  g.fillText(AC.type + " · HENG SIM v0.1", 10, ly);
  g.font = "700 9.5px system-ui"; g.fillStyle = "#94a3b8";
  g.fillText("阶段 " + S.phase + " · 襟翼 " + S.flaps + " · 起落架 " + (S.gear ? "放" : "收") +
    (S.spoilers ? " · 扰流板" : "") + (S.brakes ? " · 刹车" : ""), 10, ly + 15);
  if (narrow) {
    g.fillText("N1 " + (S.n1 * 100).toFixed(0) + "% · 燃油 " + Math.round(S.fuel) + " kg · " + (S.mass / 1000).toFixed(1) + " t", 10, ly + 30);
    g.fillText("风 " + Math.round(S.wind.from) + "°/" + Math.round(S.wind.spd * 1.9438) + " kt · 过载 " + S.gLoad.toFixed(2) + " g", 10, ly + 45);
  } else {
    g.fillText("风 " + Math.round(S.wind.from) + "° / " + Math.round(S.wind.spd * 1.9438) + " kt", 10, 77);
    var rx = w - 10;
    g.textAlign = "right"; g.font = "800 10.5px system-ui"; g.fillStyle = "#cbd5e1";
    g.fillText("N1 " + (S.n1 * 100).toFixed(1) + "%" + (S.engine ? "" : " · 停车"), rx, 46);
    g.fillStyle = "#94a3b8"; g.font = "700 9.5px system-ui";
    g.fillText("燃油 " + Math.round(S.fuel) + " kg · 总重 " + (S.mass / 1000).toFixed(1) + " t", rx, 62);
    g.fillText("过载 " + S.gLoad.toFixed(2) + " g", rx, 77);
  }

  /* 小地图（宽屏才显示，窄屏会被油门条遮挡） */
  if (!narrow) {
    var mw = 78, mx2 = w - mw - 10, my2 = 92;
    g.fillStyle = "rgba(2,6,23,.7)"; g.fillRect(mx2 - 2, my2 - 2, mw + 4, mw + 4);
    if (miniImg) g.drawImage(miniImg, mx2, my2, mw, mw);
    var px2 = mx2 + S.pos[0] / SPAN_X * mw, py2 = my2 + (1 - S.pos[2] / SPAN_Z) * mw;
    g.save(); g.translate(px2, py2); g.rotate(S.yaw); g.fillStyle = "#fbbf24";
    g.beginPath(); g.moveTo(0, -6); g.lineTo(-3, 4); g.lineTo(3, 4); g.closePath(); g.fill(); g.restore();
    var ax2 = mx2 + RWY.mid[0] / SPAN_X * mw, ay2 = my2 + (1 - RWY.mid[2] / SPAN_Z) * mw;
    g.fillStyle = "#7dd3fc"; g.fillRect(ax2 - 1.5, ay2 - 1.5, 3, 3);
    g.strokeStyle = "rgba(125,211,252,.25)"; g.strokeRect(mx2, my2, mw, mw);
  }

  /* 座舱覆盖层（程序化 3D 座舱的 2D 前景：遮光罩 / 侧柱 / 中央面板） */
  if (S.camMode === 1) {
    var ph2 = Math.max(0.18, Math.min(0.34, h * 0.00028 + 0.2));
    g.fillStyle = "rgba(10,14,22,.97)";
    g.beginPath(); g.moveTo(0, 0); g.lineTo(w * 0.118, 0); g.lineTo(0, h * 0.34); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(w, 0); g.lineTo(w * 0.882, 0); g.lineTo(w, h * 0.34); g.closePath(); g.fill();
    var gy0 = h - h * 0.30;
    var grd = g.createLinearGradient(0, gy0 - 24, 0, gy0 + 24);
    grd.addColorStop(0, "#1b2434"); grd.addColorStop(0.55, "#101826"); grd.addColorStop(1, "#070c15");
    g.fillStyle = grd; g.fillRect(w * 0.06, gy0 - 22, w * 0.88, 46);
    g.strokeStyle = "rgba(125,211,252,.16)"; g.lineWidth = 1; g.strokeRect(w * 0.06, gy0 - 22, w * 0.88, 46);
    g.fillStyle = "#0a101b"; g.fillRect(0, gy0 + 22, w, h - gy0 - 22);
    /* 中央面板两台显示器 */
    var pw = Math.min(150, w * 0.12), phh = Math.min(70, (h - gy0) * 0.5);
    var pcx = cx - pw - 10, pcy = gy0 + 34;
    for (var bi = 0; bi < 2; bi++) {
      var bxA = pcx + bi * (pw + 20);
      g.fillStyle = "#04080f"; g.fillRect(bxA, pcy, pw, phh);
      g.strokeStyle = "rgba(125,211,252,.35)"; g.strokeRect(bxA, pcy, pw, phh);
      g.fillStyle = "rgba(125,211,252,.9)"; g.font = "700 8px system-ui"; g.textAlign = "left";
      g.fillText(bi ? "ECAM · ENG" : "ND · HDG " + Math.round(hdg), bxA + 6, pcy + 12);
      g.fillStyle = "#34d399"; g.font = "800 11px system-ui";
      g.fillText(bi ? ("N1 " + (S.n1 * 100).toFixed(0) + "%") : (Math.round(altFt) + " FT"), bxA + 6, pcy + 30);
      g.fillStyle = "#7dd3fc"; g.font = "700 9px system-ui";
      g.fillText(bi ? ("FUEL " + Math.round(S.fuel) + " KG") : (Math.round(S.ias) + " KT / " + Math.round(S.vs) + " FPM"), bxA + 6, pcy + 46);
    }
    HUDDRAWN_COCKPIT = 1;
  }

  /* 告警 */
  var warn = [];
  if (!S.onGround && S.alpha > AC.aStall + S.flaps * 0.045 - 0.03 && S.ias > 40) warn.push("失速 STALL");
  if (!S.onGround && aglFt < 800 && S.vs < -800) warn.push("近地 PULL UP");
  if (!S.gear && !S.onGround && aglFt < 500 && S.vs < -150) warn.push("起落架未放");
  if (S.onGround && S.n1 > 0.5 && S.ias > 100 && S.elev <= 0.02) warn.push("抬轮 ROTATE");
  if (S.fuel < 1200 && S.engine) warn.push("燃油低 LOW FUEL");
  if (warn.length) {
    g.textAlign = "center"; g.font = "900 19px system-ui";
    g.fillStyle = (Date.now() % 700 < 350) ? "#fb7185" : "rgba(251,113,133,.32)";
    g.fillText(warn[0], cx, cy - 108);
    if (warn.length > 1) { g.font = "800 11px system-ui"; g.fillStyle = "#fda4af"; g.fillText(warn.slice(1).join("   "), cx, cy - 88); }
  }
}

/* ======================================================================
   小地图底图 / 输入 / 主循环 / 对外测试接口
   ====================================================================== */
var miniImg = null;
var HUDDRAWN_COCKPIT = 0;
(function () {
  var im = new Image();
  im.onload = function () {
    var c = document.createElement("canvas"); c.width = 512; c.height = 512;
    c.getContext("2d").drawImage(im, 0, 0, 512, 512);
    miniImg = c;
  };
  im.src = "data:image/jpeg;base64," + RAW.img;
})();

var stickEl = document.getElementById("stick"), knob = document.getElementById("knob");
var stickId = null, stickR = 52;
function stickPos(e) {
  var r = stickEl.getBoundingClientRect(), t = e;
  var dx = (t.clientX - (r.left + r.width / 2)) / (r.width / 2);
  var dy = (t.clientY - (r.top + r.height / 2)) / (r.height / 2);
  var d = Math.hypot(dx, dy); if (d > 1) { dx /= d; dy /= d; }
  IN.roll = clamp(dx, -1, 1); IN.pitch = clamp(-dy, -1, 1);
  knob.style.transform = "translate(" + (dx * stickR / 1.35) + "px," + (dy * stickR / 1.35) + "px)";
}
stickEl.addEventListener("pointerdown", function (e) { stickId = e.pointerId; stickEl.setPointerCapture(e.pointerId); stickPos(e); e.preventDefault(); });
stickEl.addEventListener("pointermove", function (e) { if (stickId === e.pointerId) { stickPos(e); e.preventDefault(); } });
function endStick(e) {
  if (stickId === e.pointerId) { stickId = null; IN.roll = 0; IN.pitch = 0; knob.style.transform = ""; S.pitchHold = S.pitch; S.holdVs = Math.round(S.vs / 50) * 50; }
}
stickEl.addEventListener("pointerup", endStick);
stickEl.addEventListener("pointercancel", endStick);

var thrEl = document.getElementById("thr"), thrFill = document.getElementById("thrFill"), thrBox = document.getElementById("thrBox");
var thrDrag = false;
function thrSet(e) {
  var r = thrEl.getBoundingClientRect();
  var v = 1 - (e.clientY - r.top) / r.height;
  S.throttle = clamp(v, 0, 1);
  syncThrottle();
}
function syncThrottle() {
  thrFill.style.height = (S.throttle * 100) + "%";
  thrBox.textContent = Math.round(S.throttle * 100) + "%";
}
thrEl.addEventListener("pointerdown", function (e) { thrDrag = true; thrSet(e); e.preventDefault(); });
thrEl.addEventListener("pointermove", function (e) { if (thrDrag) { thrSet(e); e.preventDefault(); } });
thrEl.addEventListener("pointerup", function () { thrDrag = false; });

document.querySelectorAll("#rud .rb").forEach(function (b) {
  var v = +b.getAttribute("data-r");
  b.addEventListener("pointerdown", function (e) { IN.rudder = v; e.preventDefault(); });
  b.addEventListener("pointerup", function () { IN.rudder = 0; });
  b.addEventListener("pointercancel", function () { IN.rudder = 0; });
});

function syncButtons() {
  function set(k, txt, on) {
    var el = document.querySelector('#btns .b[data-k="' + k + '"]');
    if (!el) return; el.textContent = txt; el.classList.toggle("on", !!on);
  }
  set("engine", S.engine ? "发动机 开" : "发动机 关", S.engine);
  set("gear", S.gear ? "起落架 放" : "起落架 收", S.gear);
  set("flap", "襟翼 " + S.flaps, S.flaps > 0);
  set("spoiler", "扰流板", S.spoilers);
  set("brake", "刹车", S.brakes);
  set("ap", "自动 " + (S.ap.on ? "ON" : "OFF"), S.ap.on);
}
function syncAP() {
  document.getElementById("apState").textContent = S.ap.on ? "ON" : "OFF";
  document.getElementById("apHdg").textContent = S.ap.hdg ? Math.round(S.ap.tHdg) + "°" : "---";
  document.getElementById("apAlt").textContent = S.ap.alt ? Math.round(S.ap.tAlt) : "---";
  document.getElementById("apVs").textContent = S.ap.vs ? Math.round(S.ap.tVs) : "---";
  document.getElementById("apSpd").textContent = S.ap.spd ? Math.round(S.ap.tSpd) : "---";
  document.querySelectorAll("#apPanel .apbtn[data-ap]").forEach(function (b) {
    var k = b.getAttribute("data-ap");
    var on = (k === "hdg" && S.ap.hdg) || (k === "alt" && S.ap.alt) || (k === "vs" && S.ap.vs) || (k === "spd" && S.ap.spd) || (k === "off" && !S.ap.on);
    b.classList.toggle("on", !!on);
  });
  syncButtons();
}
var apOpen = false;
function toggleAPPanel() {
  apOpen = !apOpen;
  document.getElementById("apPanel").style.display = apOpen ? "block" : "none";
}

document.querySelectorAll("#apPanel .apbtn").forEach(function (b) {
  b.addEventListener("click", function () {
    var k = b.getAttribute("data-ap");
    if (k === "off") { S.ap.on = false; S.ap.hdg = S.ap.alt = S.ap.vs = S.ap.spd = false; }
    else if (k === "q") { cycleQuality(); return; }
    else {
      var flag = { hdg: "hdg", alt: "alt", vs: "vs", spd: "spd" }[k];
      S.ap[flag] = !S.ap[flag];
      if (k === "hdg" && S.ap.hdg) S.ap.tHdg = ((S.yaw * 180 / Math.PI) % 360 + 360) % 360;
      if (k === "alt" && S.ap.alt) S.ap.tAlt = Math.round(S.pos[1] * 3.28084 / 100) * 100;
      if (k === "vs" && S.ap.vs) S.ap.tVs = Math.round(S.vs / 100) * 100;
      if (k === "spd" && S.ap.spd) S.ap.tSpd = Math.round(S.ias);
      S.ap.on = S.ap.hdg || S.ap.alt || S.ap.vs || S.ap.spd;
      if (S.ap.on && !S.ap.alt && !S.ap.vs) S.ap.tAlt = 0;
    }
    syncAP();
  });
});
document.querySelectorAll("#apPanel .ad").forEach(function (b) {
  b.addEventListener("click", function () {
    var d = +b.getAttribute("data-d");
    if (Math.abs(d) === 1) { S.ap.tAlt = Math.max(0, (S.ap.tAlt || S.pos[1] * 3.28084) + d * 1000); S.ap.alt = true; }
    if (Math.abs(d) === 2) { S.ap.tVs = clamp((S.ap.tVs || 0) + d * 250, -3000, 3000); S.ap.vs = true; }
    if (Math.abs(d) === 3) { S.ap.tSpd = clamp((S.ap.tSpd || S.ias) + d * 5, 100, 320); S.ap.spd = true; }
    S.ap.on = S.ap.hdg || S.ap.alt || S.ap.vs || S.ap.spd;
    syncAP();
  });
});

document.querySelectorAll("#btns .b").forEach(function (btn) {
  btn.addEventListener("click", function () {
    var k = btn.getAttribute("data-k");
    if (k === "engine") {
      if (S.fuel <= 0) { toast("没有燃油，重置后才能再启动"); return; }
      S.engine = !S.engine;
      toast(S.engine ? "发动机启动 · N1 上推中" : "发动机关车", 1500);
    }
    if (k === "gear") {
      if (S.ias > 250) toast("空速过高，起落架收放限速 250 kt");
      else { S.gear = !S.gear; toast(S.gear ? "起落架放下" : "起落架收起", 1200); }
      setTimeout(function () {}, 0);
    }
    if (k === "flap") { S.flaps = (S.flaps + 1) % 4; toast("襟翼 " + S.flaps, 900); }
    if (k === "spoiler") { S.spoilers = !S.spoilers; toast(S.spoilers ? "扰流板展开" : "扰流板收起", 900); }
    if (k === "brake") { S.brakes = !S.brakes; toast(S.brakes ? "刹车" : "松刹车", 900); }
    if (k === "cam") { S.camMode = (S.camMode + 1) % 3; toast(["追尾视角", "座舱视角", "俯视视角"][S.camMode], 1100); }
    if (k === "ap") toggleAPPanel();
    if (k === "log") openLog();
    if (k === "reset") { reset(); syncThrottle(); toast("已重置到 ZGOW 04 跑道", 1500); }
    syncButtons();
  });
});

/* 画质档位 */
var dprScale = 1;
var QS = [{ scale: 0.7, label: "低" }, { scale: 1.0, label: "中" }, { scale: 1.35, label: "高" }];
var qIdx = 1, autoQ = true;
function applyQuality() {
  var q = QS[qIdx];
  dprScale = q.scale;
  resize();
}
function cycleQuality() {
  qIdx = (qIdx + 1) % 3; autoQ = false; applyQuality();
  toast("画质：" + QS[qIdx].label, 1400);
}

/* 航班记录 */
function openLog() {
  var box = document.getElementById("logBox"); box.style.display = "flex";
  var el = document.getElementById("logList");
  if (!S.log.length) { el.innerHTML = "暂无记录，先飞一班吧。"; return; }
  el.innerHTML = S.log.map(function (r) {
    var d = new Date(r.t);
    return '<div class="rec"><b>' + r.ac + '</b> ' + r.from + "→" + r.to +
      '<br>时长 ' + Math.floor(r.dur / 60) + "分" + (r.dur % 60) + '秒 · 距离 ' + r.km + ' km · 耗油 ' + r.fuel + ' kg' +
      '<br>跑道 ' + r.rwy + ' · 接地 ' + r.vs + ' m/s · 评分 <b>' + r.score + '</b> · ' + d.toLocaleString() + '</div>';
  }).join("");
}
document.getElementById("logClose").addEventListener("click", function () { document.getElementById("logBox").style.display = "none"; });

addEventListener("keydown", function (e) {
  var k = e.key.toLowerCase();
  if (k === "arrowup" || k === "w") IN.pitch = clamp(IN.pitch + 0.35, -1, 1);
  if (k === "arrowdown" || k === "s") IN.pitch = clamp(IN.pitch - 0.35, -1, 1);
  if (k === "arrowleft" || k === "a") IN.roll = clamp(IN.roll - 0.35, -1, 1);
  if (k === "arrowright" || k === "d") IN.roll = clamp(IN.roll + 0.35, -1, 1);
  if (k === "q") IN.rudder = -1;
  if (k === "e") IN.rudder = 1;
  if (k === "g") { S.gear = !S.gear; syncButtons(); }
  if (k === "f") { S.flaps = (S.flaps + 1) % 4; syncButtons(); }
  if (k === "b") { S.brakes = !S.brakes; syncButtons(); }
  if (k === "c") S.camMode = (S.camMode + 1) % 3;
  if (k === "r") { reset(); syncThrottle(); }
  if (k === "p") { S.paused = !S.paused; toast(S.paused ? "暂停" : "继续", 900); }
  if (k === " ") S.throttle = 1, syncThrottle();
  if (k === "backspace") S.throttle = 0, syncThrottle();
  if (["arrowup","arrowdown","arrowleft","arrowright"," "].indexOf(k) >= 0) e.preventDefault();
});
addEventListener("keyup", function (e) {
  var k = e.key.toLowerCase();
  if (["arrowup","w","arrowdown","s"].indexOf(k) >= 0) { IN.pitch = 0; S.pitchHold = S.pitch; S.holdVs = Math.round(S.vs / 50) * 50; }
  if (["arrowleft","a","arrowright","d"].indexOf(k) >= 0) { IN.roll = 0; }
  if (k === "q" || k === "e") IN.rudder = 0;
});

document.getElementById("crashBtn").addEventListener("click", function () { reset(); syncThrottle(); });
document.getElementById("goBtn").addEventListener("click", function () {
  document.getElementById("intro").style.display = "none";
  S.paused = false;
});

/* 主循环：固定步长物理，渲染独立 */
var last = performance.now(), accPhysics = 0, STEP = 1 / 240;
var fpsAcc = 0, fpsN = 0, fpsShow = 60, lowStreak = 0;
function loop(now) {
  var dt = Math.min(0.12, (now - last) / 1000); last = now;
  accPhysics += dt;
  var it = 0;
  while (accPhysics >= STEP && it < 90) { physics(STEP); accPhysics -= STEP; it++; }
  if (it >= 90) accPhysics = 0;
  drawFrame();
  fpsAcc += dt; fpsN++;
  if (fpsAcc >= 1) {
    fpsShow = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0;
    if (autoQ && fpsShow < 34) { lowStreak++; if (lowStreak >= 3 && qIdx > 0) { qIdx--; applyQuality(); toast("帧率偏低，画质降到 " + QS[qIdx].label, 1600); lowStreak = 0; } }
    else lowStreak = 0;
  }
  requestAnimationFrame(loop);
}

reset(); syncThrottle(); syncAP();
requestAnimationFrame(loop);

/* 测试与调试接口 */
window.SIM = {
  S: S, AC: AC, IN: IN, RWY: RWY, SPAN: [SPAN_X, SPAN_Z],
  groundAt: groundAt, surfaceAt: surfaceAt,
  reset: reset, physics: physics,
  step: function (sec) { var n = Math.round(sec * 240); for (var i = 0; i < n; i++) physics(1 / 240); },
  setThrottle: function (v) { S.throttle = clamp(v, 0, 1); syncThrottle(); },
  dbg: function () {
    return {
      t: +S.t.toFixed(1), ias: Math.round(S.ias), pitch: +(S.pitch * 57.3).toFixed(1),
      alpha: +(S.alpha * 57.3).toFixed(1), beta: +(S.beta * 57.3).toFixed(1),
      elev: +S.elev.toFixed(3), ail: +S.ail.toFixed(3), q: +S.q.toFixed(3), p: +S.p.toFixed(3),
      roll: +(S.roll * 57.3).toFixed(1), vs: Math.round(S.vs), agl: Math.round(S.agl),
      hold: +(S.pitchHold * 57.3).toFixed(1), holdVs: S.holdVs, thr: +S.throttle.toFixed(2), n1: +S.n1.toFixed(2),
      ground: S.onGround, crash: S.crash, ap: S.ap.on
    };
  },
  state: function () {
    return {
      pos: S.pos.map(function (v) { return +v.toFixed(1); }),
      vel: S.vel.map(function (v) { return +v.toFixed(2); }),
      ias: Math.round(S.ias), tas: Math.round(S.tas), gs: Math.round(S.gs),
      altFt: Math.round(S.pos[1] * 3.28084), aglFt: Math.round(S.agl * 3.28084), vs: Math.round(S.vs),
      pitch: +(S.pitch * 57.3).toFixed(1), roll: +(S.roll * 57.3).toFixed(1),
      alpha: +(S.alpha * 57.3).toFixed(1), beta: +(S.beta * 57.3).toFixed(1),
      hdg: Math.round(((S.yaw * 57.3) % 360 + 360) % 360),
      n1: +(S.n1 * 100).toFixed(1), fuel: Math.round(S.fuel), mass: Math.round(S.mass),
      engine: S.engine, ground: S.onGround, crash: S.crash, phase: S.phase,
      ap: S.ap.on, score: S.lastScore, logs: S.log.length, fps: Math.round(fpsShow)
    };
  }
};

}
fetch('terrain.json').then(function(r){return r.json()}).then(function(d){initSim(d)}).catch(function(e){document.body.innerHTML='<pre style="color:#f88;padding:16px">地形数据加载失败: '+e+'</pre>'});
