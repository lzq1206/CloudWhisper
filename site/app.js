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
const pairedHistory = () => data.past.filter((f) => !f.live);
let hours = 3,
  satelliteFrames = [];
function rebuildFrames() {
  const list = [...data.past.filter((f) => f.S), ...(data.replay || [])].sort(
    (a, b) => a.time.localeCompare(b.time),
  );
  const start = Date.parse(list[list.length - 1].time) - hours * 3600000;
  satelliteFrames = list.filter((f) => Date.parse(f.time) >= start);
}
group("spanHours", (i) => {
  stop();
  const at = frame().time;
  hours = [3, 6, 12, 24, 48][i];
  rebuildFrames();
  const pos = satelliteFrames.findIndex((f) => f.time === at);
  go(pos < 0 ? latest() : pos);
});
const series = () =>
    mode === 2 ? data.future : mode === 1 ? pairedHistory() : satelliteFrames,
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
  [...$(id).children].forEach((b, i) => {
    b.setAttribute("aria-pressed", String(b.classList.contains("on")));
    b.onclick = () => {
      if (!data) return;
      for (const c of $(id).children) {
        c.classList.toggle("on", b === c);
        c.setAttribute("aria-pressed", String(b === c));
      }
      change(i);
    };
  });
}
$("daylight").onclick = () => {
  stop();
  if (!mode && !series().some((f) => f.light === "day"))
    $("spanHours").lastElementChild.click();
  const i = lastMatch(series(), (f) => f.light === "day");
  if (i >= 0) go(i);
};
group("color", (i) => {
  trueColor = !!i;
  update();
});
group("mode", (i) => {
  stop();
  const at = frame().time,
    wasLatest = index === latest(),
    old = mode;
  mode = i;
  index = series().findIndex((f) => f.time === at);
  if (index < 0 || (old !== i && wasLatest)) index = i === 2 ? 0 : latest();
  update();
});
group("layer", (i) => {
  layer = i;
  if (typeof showRegion === "function") showRegion();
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
function nearestPair() {
  const t = Date.parse(frame().time);
  return pairedHistory()
    .filter((f) => f.ECScore && f.GFSScore)
    .reduce((best, f) =>
      Math.abs(Date.parse(f.time) - t) < Math.abs(Date.parse(best.time) - t)
        ? f
        : best,
    );
}
function stats() {
  if (mode === 2) return;
  const selected = frame().live ? nearestPair() : frame();
  const valid = (period ? pairedHistory() : [selected]).filter((f) =>
    models.every(
      (k) => f[k + "Score"] && f[k + "Score"].every(Number.isFinite),
    ),
  );
  $("sample").textContent =
    (period
      ? "48 小时内 " +
        valid.length +
        " / " +
        pairedHistory().length +
        " 个配对时次"
      : (frame().live ? "最近可检验时次 " + fmt(selected.time) + " · " : "") +
        fmt(selected.run) +
        " 起报 · +" +
        selected.lead +
        " h") + "。误差越小越接近卫星，遮挡区域不参与对应层检验。";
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
  const raw = await requestBytes("data/" + file);
  const obj = /\.(bin|mask)$/.test(file)
    ? raw
    : await imageFromBytes(raw, file);
  if (
    obj.length !== undefined &&
    obj.length !== (file.endsWith(".mask") ? 1205 * 905 : 3 * N)
  )
    throw Error(file);
  if (cache.size >= 12) cache.delete(cache.keys().next().value);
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
  return raster(rgb.naturalWidth, rgb.naturalHeight, (g, w, h) => {
    // Keep raw class IDs out of the browser colour pipeline in production.
    let labels = mask;
    if (!(mask instanceof Uint8Array)) {
      g.drawImage(mask, 0, 0);
      const a = g.getImageData(0, 0, w, h).data;
      labels = new Uint8Array(w * h);
      for (let j = 0; j < labels.length; j++) labels[j] = a[4 * j];
    }
    // Composite with an explicit alpha mask. No RGB readback or colour-space
    // conversion participates in the layer decision.
    const alpha = g.createImageData(w, h);
    const invalid = g.createImageData(w, h);
    for (let j = 0; j < labels.length; j++) {
      const k = labels[j];
      if (k === 4) invalid.data.set([125, 141, 154, 95], j * 4);
      else if (k && (!layer || k === layer)) alpha.data[j * 4 + 3] = 255;
    }
    g.putImageData(alpha, 0, 0);
    g.globalCompositeOperation = "source-in";
    g.drawImage(rgb, 0, 0);
    g.globalCompositeOperation = "source-over";
    g.drawImage(
      raster(w, h, (c) => c.putImageData(invalid, 0, 0)),
      0,
      0,
    );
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
  // Match the canvas backing store to the physical display. Avoid subsampling
  // a large CSS-scaled canvas with the mobile compositor.
  const width = Math.min(
    1200,
    Math.max(
      240,
      Math.round((canvas.clientWidth * (window.devicePixelRatio || 1)) / 4) * 4,
    ),
  );
  if (canvas.width !== width) {
    canvas.width = width;
    canvas.height = (width * 3) / 4;
  }
  const ratio = width / 1200;
  const scale = 1200 / canvas.clientWidth;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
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
    const labelWidth = ctx.measureText(name).width;
    const tx =
      u + labelWidth + 7 > 1200 - 48 * scale ? u - labelWidth - 7 : u + 7;
    const ty = scale > 2 && name === "乌兰巴托" ? v + 35 : v;
    ctx.strokeText(name, tx, ty);
    ctx.fillText(name, tx, ty);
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
  if (timer && !mode) {
    $("local").textContent = "暂停回放可查看格点云量";
    return;
  }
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
const previews = new Map();
function mini(f) {
  const name = f.S + (trueColor ? "-rgb" : "") + ".mini";
  if (!previews.has(name)) {
    const controller = new AbortController();
    const entry = { controller };
    entry.ready = requestBytes("data/" + name, controller.signal)
      .then(async (bytes) => {
        const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(
          0,
          true,
        );
        const mask = fflate.gunzipSync(bytes.subarray(4, 4 + size));
        const img = await imageFromBytes(bytes.subarray(4 + size), name);
        if (mask.length !== img.naturalWidth * img.naturalHeight)
          throw Error("preview");
        return { img, mask };
      })
      .catch(() => {
        if (previews.get(name) === entry) previews.delete(name);
        return null;
      });
    previews.set(name, entry);
    if (previews.size > 5) {
      const oldest = previews.keys().next().value;
      previews.get(oldest).controller.abort();
      previews.delete(oldest);
    }
  }
  return previews.get(name).ready;
}
async function update(scrub = false) {
  const token = ++seq,
    f = frame(),
    future = mode === 2,
    diff = mode === 1 && view === 2,
    overlay = mode === 1 && view === 0;
  const small =
    !future &&
    (!mode || overlay) &&
    (timer || scrub || (f.dense && window.offlineCopy));
  let quick;
  if (small) {
    const pending = mini(f);
    if (timer) {
      for (let j = 1; j <= 2; j++) {
        const ahead = series()[(index + j) % series().length];
        if (ahead.S) mini(ahead);
      }
    }
    quick = await pending;
    if (seq !== token) return;
    if (!quick) {
      if (timer) {
        $("quality").textContent = "跳过缺失帧";
        return;
      }
      failure("回放帧暂不可用，请重试。");
      return;
    }
  }
  $("replayBar").hidden = !!mode;
  $("quality").textContent =
    (small ? "轻量回放" : "高清实况") + " · " + series().length + " 帧";
  const photo = trueColor && (!mode || overlay) && f.light;
  $("daylight").hidden =
    !trueColor || !(mode ? series() : data.past).some((t) => t.light === "day");
  $("photo").hidden = !!mode && !overlay;
  $("controls").hidden = !mode;
  $("stats").hidden = future;
  $("days").hidden = !future;
  $("compare").hidden = future;
  $("mix").hidden = !overlay;
  $("run").textContent = f.live ? "" : fmt(f.run) + " 起报 · +" + f.lead + " h";
  $("date").textContent = fmt(f.time);
  $("step").textContent = index + 1 + " / " + series().length;
  $("slider").max = series().length - 1;
  $("slider").value = index;
  $("slider").style.setProperty(
    "--progress",
    (100 * index) / Math.max(1, series().length - 1) + "%",
  );
  $("ticks").innerHTML = Array.from(
    { length: 5 },
    (_, i) =>
      "<span>" +
      fmt(series()[Math.round((i * (series().length - 1)) / 4)].time).slice(
        !mode && hours <= 12 ? 6 : 0,
        future ? 5 : !mode && hours <= 12 ? 11 : 8,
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
  $("period").children[0].textContent = f.live
    ? "最近配对 " + fmt(nearestPair().time).slice(6)
    : "所选时次";
  stats();
  if ($("preview") && (mode || index !== latest() || trueColor || layer))
    $("preview").hidden = true;
  $("failure").hidden = true;
  fields = {};
  tiles = [];
  if (!small) draw();
  local();
  $("notice").textContent = "加载中…";
  try {
    const need = !mode || overlay;
    if (((need || diff) && !f.S) || (mode && !f[key()])) throw Error("missing");
    const list = (
      timer || scrub
        ? mode === 0
          ? []
          : diff
            ? ["S", key()]
            : [key()]
        : ["S", ...models]
    ).filter((k) => f[k]);
    const missing = [];
    const arrays = list.map(async (k) => {
      try {
        const a = await asset(f[k] + ".bin");
        if (seq === token) {
          fields[k] = a;
          local();
        }
      } catch (e) {
        missing.push(k);
      }
    });
    if (need) {
      const [rgb, mask] = quick
        ? [quick.img, (!photo || layer) && quick.mask]
        : await Promise.all([
            asset(f.S + (photo ? "-rgb.webp" : ".webp")),
            (!photo || layer) && asset(f.S + (window.files ? ".mask" : ".png")),
          ]);
      if (seq !== token) return;
      tiles.push([mask ? sat(rgb, mask) : rgb, false]);
      $("notice").textContent = "";
      if ($("preview")) $("preview").hidden = true;
      draw();
    }
    if (mode) {
      await Promise.all(
        arrays.filter((_, i) => list[i] === key() || (diff && list[i] === "S")),
      );
      if (seq !== token) return;
      if (!fields[key()] || (diff && !fields.S)) throw Error("model");
      tiles.push([forecast(fields[key()], diff ? fields.S : null), overlay]);
      $("notice").textContent = "";
      if ($("preview")) $("preview").hidden = true;
      draw();
    }
    await Promise.all(arrays);
    if (seq === token && missing.length)
      failure(
        missing.map((k) => (k === "S" ? "卫星" : k)).join("、") +
          " 格点数据加载失败，已保留可用图层。",
      );
  } catch (e) {
    if (seq !== token) return;
    $("notice").textContent = "";
    stop();
    failure(
      e.message === "missing"
        ? "该时次源数据暂缺。"
        : tiles.length
          ? "预报加载失败，当前仅显示卫星。"
          : "此帧加载失败，请重试或回到最新实况。",
    );
  }
}
function failure(message) {
  $("reason").textContent = message;
  $("failure").hidden = false;
}
$("retry").onclick = () => (data ? update() : location.reload());
$("backNow").onclick = () => {
  if (!data) return location.reload();
  stop();
  $("mode").children[0].click();
  $("color").children[0].click();
  go(latest());
};
if (window.offlineCopy) {
  $("download").hidden = true;
  $("accessNote").textContent = "离线快照 · 数据固定在下载时次，不自动更新";
}

let generation = 0;
function stop() {
  generation++;
  seq++;
  for (const e of previews.values()) e.controller.abort();
  previews.clear();
  clearTimeout(timer);
  timer = null;
  $("play").setAttribute("aria-pressed", "false");
}
function go(i) {
  if (!data) return;
  index = (i + series().length) % series().length;
  return update();
}
let scrubDelay;
$("slider").oninput = (e) => {
  stop();
  clearTimeout(scrubDelay);
  index = +e.target.value;
  const target = frame();
  $("date").textContent = fmt(target.time);
  scrubDelay = setTimeout(() => update(true), 60);
};
$("slider").onchange = () => {
  clearTimeout(scrubDelay);
  update();
};
$("prev").onclick = () => {
  stop();
  go(index - 1);
};
$("next").onclick = () => {
  stop();
  go(index + 1);
};
$("play").onclick = () => {
  if (!data) return;
  if (timer) {
    stop();
    return update();
  }
  const id = ++generation;
  $("play").setAttribute("aria-pressed", "true");
  async function advance() {
    if (generation !== id) return;
    const start = performance.now();
    await go(index + 1);
    if (generation === id)
      timer = setTimeout(
        advance,
        Math.max(25, (mode ? 750 : 400) - (performance.now() - start)),
      );
  }
  timer = setTimeout(advance, 0);
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && timer) stop();
});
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
    if (typeof pickArea === "function") pickArea();
    local();
    draw();
  }
  drag = null;
};
canvas.onpointercancel = () => (drag = null);
land.onload = draw;
land.src = embedded["land.png"]
  ? "data:image/png;base64," + embedded["land.png"]
  : "land.png";
window.onresize = draw;
function latest() {
  return Math.max(
    0,
    lastMatch(series(), (f) => f.S),
  );
}
readJSON("data/index.json")
  .then((d) => {
    data = d;
    rebuildFrames();
    index = latest();
    statusTime();
    if (!window.offlineCopy) {
      setTimeout(checkWeather, 30000);
      setInterval(checkWeather, 300000);
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) checkWeather();
      });
      window.addEventListener("online", checkWeather);
    }
    update();
  })
  .catch(() => {
    failure("读取失败，请重新加载页面。");
    $("status").textContent = "暂时离线";
  });

$("sources").onclick = () => $("credits").showModal();
$("closeCredits").onclick = () => $("credits").close();
$("method").onclick = () => $("info").showModal();
$("returnLive").onclick = () => {
  if (!data) return;
  stop();
  $("mode").children[0].click();
  $("layer").children[0].click();
  $("color").children[0].click();
  $("home").click();
  $("clearArea").click();
  go(latest());
};
function expandMap(on) {
  document.body.classList.toggle("expanded", on);
  $("expand").setAttribute("aria-pressed", String(on));
  $("expand").title = on ? "退出大图" : "展开云图";
  $("expand").setAttribute("aria-label", $("expand").title);
  draw();
}
$("expand").onclick = () =>
  expandMap(!document.body.classList.contains("expanded"));
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && document.body.classList.contains("expanded"))
    expandMap(false);
});
if (
  !window.offlineCopy &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches &&
  !(navigator.connection && navigator.connection.saveData) &&
  "IntersectionObserver" in window
) {
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      import("./footer.js").catch(() => {
        /* Keep the inline poster on slow connections. */
      });
    },
    { threshold: 0.15 },
  );
  observer.observe($("cta"));
}

let checking = false;
function statusTime() {
  const last = data.past[lastMatch(data.past, (f) => f.S)].time;
  const delayed =
    !window.offlineCopy && Date.now() - Date.parse(last) > 90 * 60000;
  $("status").classList.toggle("delayed", delayed);
  $("status").textContent =
    (window.offlineCopy ? "离线观测 " : "最新观测 ") +
    fmt(last) +
    " 北京时间" +
    (delayed ? " · 更新延迟" : "");
  $("status").title =
    "后台检查 " +
    fmt(data.updated) +
    " · 预报起报 " +
    fmt(data.future[0].run) +
    " 北京时间";
}
async function freshJSON(path) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch("data/" + path + "?t=" + Date.now(), {
      cache: "no-store",
      signal: controller.signal,
    });
    if (!res.ok) throw Error(res.status);
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}
async function checkWeather() {
  if (
    !data ||
    window.offlineCopy ||
    checking ||
    timer ||
    document.hidden ||
    !window.snapshotComplete
  )
    return;
  checking = true;
  statusTime();
  try {
    const info = await freshJSON("index.json");
    if (Date.parse(info.updated) <= Date.parse(data.updated)) return;
    const files = await freshJSON("refresh.json");
    const unpack = (name) => fflate.gunzipSync(bytes64(files[name]));
    const json = (name) => JSON.parse(new TextDecoder().decode(unpack(name)));
    const next = json("index.json");
    if (Date.parse(next.updated) <= Date.parse(data.updated)) return;
    const scores = json("regions.json"),
      bytes = unpack("nearby.dat");
    if (bytes.length !== 18 * N) throw Error("grid size");
    const at = frame().time,
      follow = mode !== 2 && index === latest();
    const previousScope = scope;
    Object.assign(embedded, files);
    cache.clear();
    regionalScores = scores;
    nearby = new Uint16Array(bytes.slice().buffer);
    data = next;
    rebuildFrames();
    index = series().findIndex((f) => f.time === at);
    if (follow || index < 0) index = mode === 2 ? 0 : latest();
    if (point && geometryReady) {
      pickArea();
      if (choices[previousScope]) {
        scope = previousScope;
        showRegion();
      }
    }
    statusTime();
    await update();
  } catch (error) {
    $("status").title = "暂时无法同步，已保留上次数据，5 分钟后重试";
  } finally {
    checking = false;
  }
}
