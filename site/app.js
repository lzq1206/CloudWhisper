"use strict";
const $ = (id) => document.getElementById(id),
  canvas = $("map"),
  ctx = canvas.getContext("2d"),
  names = ["低云", "中云", "高云"],
  colors = [
    [106, 244, 214],
    [112, 170, 255],
    [255, 164, 113],
  ],
  models = ["EC", "GFS"],
  N = 241 * 181,
  land = new Image();
const cities = [
  ["北京", 116.4, 39.9],
  ["上海", 121.5, 31.2],
  ["广州", 113.3, 23.1],
  ["成都", 104.1, 30.7],
  ["武汉", 114.3, 30.6],
  ["哈尔滨", 126.6, 45.8],
  ["台北", 121.5, 25],
  ["东京", 139.7, 35.7],
  ["首尔", 127, 37.6],
  ["马尼拉", 121, 14.6],
  ["河内", 105.8, 21],
  ["西安", 108.9, 34.3],
  ["乌兰巴托", 106.9, 47.9],
  ["拉萨", 91.1, 29.7],
];
let trueColor = false;
let data,
  mode = 0,
  layer = 0,
  model = 0,
  view = 0,
  period = 0,
  index = 0,
  seq = 0,
  timer,
  fields = {},
  point,
  zoom = 1,
  dx = 0,
  dy = 0,
  drag,
  tiles = [];
const series = () => (mode === 2 ? data.future : data.past),
  frame = () => series()[index],
  fmt = (t) =>
    new Date(Date.parse(t) + 28800000)
      .toISOString()
      .slice(5, 16)
      .replace("T", " ")
      .replace("-", "/"),
  avg = (a) => a.reduce((x, y) => x + y, 0) / a.length,
  clamp = (x, l, h) => Math.min(h, Math.max(l, x)),
  key = () => models[model],
  layers = () => (layer ? [layer - 1] : [0, 1, 2]);
function group(id, change) {
  [...$(id).children].forEach(
    (b, i) =>
      (b.onclick = () => {
        if (!data) return;
        for (const c of $(id).children) c.classList.toggle("on", b === c);
        change(i);
      }),
  );
}
$("daylight").onclick = () => {
  stop();
  const i = data.past.findLastIndex((f) => f.light === "day");
  if (i >= 0) go(i);
};
group("color", (i) => {
  trueColor = !!i;
  update();
});
group("mode", (i) => {
  stop();
  if ((mode === 2) !== (i === 2)) index = i === 2 ? 0 : latest();
  mode = i;
  update();
});
group("layer", (i) => {
  layer = i;
  showRegion();
  update();
});
group("models", (i) => {
  model = i;
  update();
});
group("view", (i) => {
  view = i;
  update();
});
group("period", (i) => {
  period = i;
  stats();
});
$("help").onclick = () => $("info").showModal();
$("close").onclick = () => $("info").close();
$("alpha").oninput = () => {
  $("pct").value = $("alpha").value + "%";
  draw();
};
function table(rows) {
  return (
    "<table><tr><th>云层</th>" +
    names.map((n) => "<th>" + n + "</th>").join("") +
    "</tr>" +
    rows
      .map(
        ([n, a]) =>
          "<tr><td>" +
          n +
          "</td>" +
          a.map((x) => "<td>" + x + "</td>").join("") +
          "</tr>",
      )
      .join("") +
    "</table>"
  );
}
function stats() {
  if (mode === 2) return;
  const valid = (period ? data.past : [frame()]).filter((f) =>
    models.every((k) => f[k + "Score"]?.every(Number.isFinite)),
  );
  $("sample").textContent =
    (period
      ? "48 小时内 " + valid.length + " / " + data.past.length + " 个配对时次"
      : fmt(frame().run) + " 起报 · +" + frame().lead + " h") +
    "。误差越小越接近卫星，遮挡区域不参与对应层检验。";
  if (!valid.length) {
    $("result").textContent = "缺少配对数据";
    $("scores").innerHTML = "";
    return;
  }
  const values = models.map((k) =>
      period && data.summary
        ? data.summary[k]
        : names.map((_, i) => avg(valid.map((f) => f[k + "Score"][i]))),
    ),
    scores = values.map((row) => avg(layers().map((i) => row[i]))),
    diff = scores[0] - scores[1];
  $("result").textContent =
    Math.abs(diff) < 0.05
      ? "两模式误差相近"
      : (diff < 0 ? "EC" : "GFS") +
        " 误差低 " +
        Math.abs(diff).toFixed(1) +
        " 个百分点";
  $("scores").innerHTML =
    models
      .map(
        (k, i) =>
          '<div class="score">' +
          k +
          '<span><em style="background:' +
          (i ? "#ffb47e" : "#61dacc") +
          ";width:" +
          (scores[i] / Math.max(...scores, 1)) * 100 +
          '%"></em></span><b>' +
          scores[i].toFixed(2) +
          "</b></div>",
      )
      .join("") +
    table(values.map((r, i) => [models[i], r.map((x) => x.toFixed(1))]));
}
const cache = new Map();
async function asset(file) {
  if (cache.has(file)) return cache.get(file);
  const r = await fetch("data/" + file);
  if (!r.ok) throw Error(file);
  const obj = file.endsWith(".bin")
    ? new Uint8Array(await r.arrayBuffer())
    : await createImageBitmap(await r.blob());
  if (obj.length !== undefined && obj.length !== 3 * N) throw Error(file);
  if (cache.size >= 42) cache.delete(cache.keys().next().value);
  cache.set(file, obj);
  return obj;
}
function raster(w, h, paint) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d", { willReadFrequently: true });
  paint(g, w, h);
  return c;
}
function sat(rgb, mask) {
  return raster(1205, 905, (g, w, h) => {
    g.drawImage(mask, 0, 0);
    const a = g.getImageData(0, 0, w, h).data;
    g.drawImage(rgb, 0, 0);
    const im = g.getImageData(0, 0, w, h);
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] === 4) {
        im.data.set([125, 141, 154, 95], i);
      } else if (!a[i] || (layer && a[i] !== layer)) im.data[i + 3] = 0;
    }
    g.putImageData(im, 0, 0);
  });
}
function forecast(a, obs) {
  const selected = layers();
  return raster(241, 181, (g) => {
    const im = g.createImageData(241, 181);
    for (let i = 0; i < N; i++) {
      let sum = 0,
        rgb = [0, 0, 0],
        n = 0,
        peak = 0;
      for (const k of selected) {
        const j = i + k * N,
          v = a[j];
        if (obs && obs[j] === 255) continue;
        sum += obs ? v - obs[j] : v;
        n++;
        peak = Math.max(peak, v);
        for (let c = 0; c < 3; c++) rgb[c] += colors[k][c] * v;
      }
      if (obs) {
        const d = sum / n;
        im.data.set(
          n
            ? [
                ...(d > 0 ? [255, 118, 79] : [80, 167, 255]),
                Math.min(245, Math.abs(d) * 3.5),
              ]
            : [125, 141, 154, 95],
          4 * i,
        );
      } else if (sum)
        im.data.set([...rgb.map((x) => x / sum), peak * 2.5], 4 * i);
    }
    g.putImageData(im, 0, 0);
  });
}
function draw() {
  const scale = canvas.width / canvas.clientWidth;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, 1200, 900);
  ctx.save();
  ctx.translate(dx, dy);
  ctx.scale(zoom, zoom);
  if (land.naturalWidth) ctx.drawImage(land, 0, 0, 1200, 900);
  ctx.strokeStyle = "#8fb4cf24";
  ctx.lineWidth = 1 / zoom;
  ctx.beginPath();
  for (let i = 0; i <= 1200; i += 200) {
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 900);
    ctx.moveTo(0, i + 100);
    ctx.lineTo(1200, i + 100);
  }
  ctx.stroke();
  for (const [tile, mix] of tiles) {
    ctx.globalAlpha = mix ? +$("alpha").value / 100 : 1;
    ctx.drawImage(tile, -2.5, -2.5, 1205, 905);
  }
  if (typeof borders === "function") borders();
  ctx.restore();
  ctx.font = "500 " + clamp(scale * 12, 15, 32) + "px sans-serif";
  ctx.fillStyle = "white";
  ctx.strokeStyle = "#031221dc";
  ctx.lineWidth = 4;
  ctx.lineJoin = "round";
  for (const [name, x, y] of cities) {
    const u = (x - 90) * 20 * zoom + dx,
      v = (55 - y) * 20 * zoom + dy;
    ctx.strokeText(name, u + 7, v);
    ctx.fillText(name, u + 7, v);
    ctx.beginPath();
    ctx.arc(u, v, 4, 0, 7);
    ctx.stroke();
    ctx.fill();
  }
  if (point) {
    ctx.beginPath();
    ctx.arc(point[0] * zoom + dx, point[1] * zoom + dy, 5 * scale, 0, 7);
    ctx.stroke();
    ctx.strokeStyle = "white";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}
function local() {
  if (!point) return;
  const [x, y] = point.map((v) => Math.round(v / 5));
  $("point").textContent =
    (55 - y / 4).toFixed(2) + "°N　" + (90 + x / 4).toFixed(2) + "°E";
  $("local").innerHTML = table(
    Object.entries(fields).map(([k, a]) => [
      k === "S" ? "卫星" : k,
      names.map((_, i) => {
        const v = a[i * N + 241 * y + x];
        return v === 255 ? "—" : v + "%";
      }),
    ]),
  );
}
async function update() {
  const token = ++seq,
    f = frame(),
    future = mode === 2,
    diff = mode === 1 && view === 2,
    overlay = mode === 1 && view === 0;
  const photo = trueColor && (!mode || overlay) && f.light;
  $("daylight").hidden =
    !trueColor || !data.past.some((t) => t.light === "day");
  $("photo").hidden = !!mode && !overlay;
  $("controls").hidden = !mode;
  $("stats").hidden = future;
  $("days").hidden = !future;
  $("compare").hidden = future;
  $("mix").hidden = !overlay;
  $("run").textContent = fmt(f.run) + " 起报 · +" + f.lead + " h";
  $("date").textContent = fmt(f.time);
  $("step").textContent = index + 1 + " / " + series().length;
  $("slider").max = series().length - 1;
  $("slider").value = index;
  $("ticks").innerHTML = Array.from(
    { length: 5 },
    (_, i) =>
      "<span>" +
      fmt(series()[Math.round((i * (series().length - 1)) / 4)].time).slice(
        0,
        future ? 5 : 8,
      ) +
      "</span>",
  ).join("");
  $("stamp").textContent =
    (mode
      ? key() + (overlay ? " + 卫星" : diff ? " − 卫星" : " 预报")
      : "Himawari-9") +
    "　" +
    fmt(f.time);
  const legend = diff
    ? [
        ["偏少", "#50a7ff"],
        ["偏多", "#ff764f"],
        ["无检验", "#798995"],
      ]
    : layers().map((i) => [names[i], "rgb(" + colors[i] + ")"]);
  if (!diff && (!mode || overlay)) legend.push(["缺测", "#798995"]);
  $("legend").innerHTML = legend
    .map(
      ([n, c]) => '<span><i style="background:' + c + '"></i>' + n + "</span>",
    )
    .join("");
  $("tip").innerHTML = diff
    ? "橙色表示预报偏多，蓝色表示偏少。颜色越深，偏差越大，绝对偏差达到 70 个百分点时颜色最深。"
    : future
      ? "预报云量越多，颜色越实。"
      : "葵花 9 号 · B07 / B13 / B15<br>红外合成可昼夜观测，低层云可能被遮挡。";
  if (photo) {
    const label = {
      night: "夜间红外",
      day: "可见光真彩色",
      mixed: "真彩色 + 夜间红外",
      fallback: "可见光暂缺 · 红外",
    }[photo];
    $("stamp").textContent =
      (overlay ? key() + " + " : "") + label + "　" + fmt(f.time);
    if (!overlay)
      $("legend").textContent = layer
        ? names[layer - 1] + " · 云顶筛选"
        : "综合 · 昼夜合成";
    $("tip").textContent =
      "白天用 B03 / B02 / B01 合成真彩色，夜间显示红外灰度。";
  }
  if (future) {
    $("daylist").innerHTML = "";
    let last = "";
    series().forEach((t, i) => {
      const d = fmt(t.time).slice(0, 5);
      if (d === last) return;
      last = d;
      const b = document.createElement("button");
      b.textContent = d;
      b.onclick = () => go(i);
      b.classList.toggle("on", fmt(f.time).startsWith(d));
      $("daylist").append(b);
    });
  }
  stats();
  fields = {};
  tiles = [];
  draw();
  local();
  $("notice").textContent = "加载中…";
  try {
    const list = ["S", ...models].filter((k) => f[k]),
      need = !mode || overlay;
    if (((need || diff) && !f.S) || (mode && !f[key()])) throw Error("missing");
    const [arrays, rgb, mask] = await Promise.all([
      Promise.all(list.map((k) => asset(f[k] + ".bin"))),
      need && asset(f.S + (photo ? "-rgb.webp" : ".webp")),
      need && (!photo || layer) && asset(f.S + ".png"),
    ]);
    if (seq !== token) return;
    fields = Object.fromEntries(list.map((k, i) => [k, arrays[i]]));
    if (need) tiles.push([mask ? sat(rgb, mask) : rgb, false]);
    if (mode)
      tiles.push([forecast(fields[key()], diff ? fields.S : null), overlay]);
    $("notice").textContent = "";
    draw();
    local();
  } catch (e) {
    if (seq === token) $("notice").textContent = "该时次数据暂缺，请切换时间";
  }
}
function stop() {
  clearTimeout(timer);
  timer = null;
  $("play").textContent = "▶";
}
function go(i) {
  if (!data) return;
  index = (i + series().length) % series().length;
  return update();
}
$("slider").oninput = (e) => {
  stop();
  go(+e.target.value);
};
$("prev").onclick = () => go(index - 1);
$("next").onclick = () => go(index + 1);
$("play").onclick = () => {
  if (!data) return;
  if (timer) return stop();
  $("play").textContent = "Ⅱ";
  async function advance() {
    await go(index + 1);
    if (timer) timer = setTimeout(advance, 900);
  }
  timer = setTimeout(advance, 0);
};
function pos(e) {
  const box = canvas.getBoundingClientRect();
  return [
    ((e.clientX - box.left) * 1200) / box.width,
    ((e.clientY - box.top) * 900) / box.height,
  ];
}
function limit() {
  dx = clamp(dx, 1200 * (1 - zoom), 0);
  dy = clamp(dy, 900 * (1 - zoom), 0);
  draw();
}
function magnify(f, [x, y] = [600, 450]) {
  const z = clamp(zoom * f, 1, 6);
  dx = x - ((x - dx) * z) / zoom;
  dy = y - ((y - dy) * z) / zoom;
  zoom = z;
  limit();
}
$("plus").onclick = () => magnify(1.4);
$("minus").onclick = () => magnify(1 / 1.4);
$("home").onclick = () => magnify(0);
canvas.onwheel = (e) => {
  e.preventDefault();
  magnify(e.deltaY < 0 ? 1.2 : 1 / 1.2, pos(e));
};
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  drag = [...pos(e), dx, dy];
};
canvas.onpointermove = (e) => {
  if (drag) {
    const [x, y] = pos(e);
    dx = drag[2] + x - drag[0];
    dy = drag[3] + y - drag[1];
    limit();
  }
};
canvas.onpointerup = (e) => {
  const [x, y] = pos(e);
  if (drag && Math.hypot(x - drag[0], y - drag[1]) < 10) {
    point = [(x - dx) / zoom, (y - dy) / zoom];
    pickArea();
    local();
    draw();
  }
  drag = null;
};
canvas.onpointercancel = () => (drag = null);
land.onload = draw;
land.src = "land.png";
window.onresize = draw;
function latest() {
  return Math.max(
    0,
    data.past.findLastIndex((f) => f.S),
  );
}
fetch("data/index.json", { cache: "no-store" })
  .then((r) => r.json())
  .then((d) => {
    data = d;
    index = latest();
    const last = frame().time;
    $("status").classList.toggle(
      "delayed",
      Date.now() - Date.parse(last) > 21600000,
    );
    $("status").textContent =
      "最新观测 " +
      fmt(last) +
      " 北京时间" +
      (Date.now() - Date.parse(last) > 21600000 ? " · 更新延迟" : "");
    update();
  })
  .catch(() => {
    $("notice").textContent = "数据读取失败，请稍后刷新";
    $("status").textContent = "暂时离线";
  });
