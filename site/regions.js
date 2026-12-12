// Paths and forecast cells share the map's fixed equirectangular projection.
let areas = [],
  regionalScores,
  nearby,
  scope = 0,
  chosen,
  choices = [];
const adminLines = [[], []];
const outlines = [$("cityLines"), $("provinceLines")];
for (const toggle of outlines) toggle.onchange = draw;
group("scope", (i) => {
  scope = i;
  showRegion();
  draw();
});
$("clearArea").onclick = () => {
  point = null;
  chosen = null;
  $("region").hidden = true;
  $("local").innerHTML = "";
  $("point").textContent = "点选地图查看云量和区域误差";
  draw();
};
function showRegion() {
  if (!point) return;
  $("region").hidden = false;
  if (!regionalScores) {
    $("areaTitle").textContent = "正在读取区域数据…";
    return;
  }
  const [x, y] = point.map((v, i) =>
    clamp(Math.round(v / 5), 0, i ? 180 : 240),
  );
  const offset = (y * 241 + x) * 9;
  const btns = [...$("scope").children];
  if (!choices[scope]) scope = choices.findIndex(Boolean);
  btns.forEach((b, i) => {
    b.disabled = !choices[i];
    b.classList.toggle("on", i === scope);
    b.setAttribute("aria-pressed", String(i === scope));
  });
  chosen = choices[scope];
  const row =
    scope === 2 ? nearby.slice(offset, offset + 9) : regionalScores[chosen.id];
  $("areaTitle").textContent = chosen.name + " · 近 48 小时";
  const counts = Array.from(row.slice(6)),
    values = models.map((_, m) =>
      names.map((_, i) => (counts[i] ? row[3 * m + i] / 10 : null)),
    );
  const focus = layers();
  const enough = focus.every((i) => counts[i] >= 3);
  const scores = values.map((a) => avg(focus.map((i) => a[i]))),
    delta = scores[0] - scores[1];
  $("areaResult").textContent = !enough
    ? "可比较时次不足"
    : Math.abs(delta) < 0.05
      ? "两模式误差相近"
      : (delta < 0 ? "EC" : "GFS") +
        " 更接近卫星 · 误差低 " +
        Math.abs(delta).toFixed(1) +
        " 个百分点";
  $("areaScores").innerHTML = table([
    ...models.map((k, m) => [
      k,
      values[m].map((v) => (v === null ? "—" : v.toFixed(1))),
    ]),
    ["时次", counts],
  ]);
  $("areaNote").textContent =
    (layer ? names[layer - 1] : "综合") +
    "平均绝对误差（百分点）" +
    (enough
      ? " · EC " + scores[0].toFixed(1) + " / GFS " + scores[1].toFixed(1)
      : " · 每层至少需 3 个时次") +
    "。仅统计图内有效格点。";
}
function pickArea() {
  if (!point || !regionalScores) return;
  const [x, y] = point;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  choices = [false, true].map((p) =>
    areas.find(
      (a) =>
        a.province === p &&
        regionalScores[a.id] &&
        ctx.isPointInPath(a.path, x, y, "evenodd"),
    ),
  );
  ctx.restore();
  const box = new Path2D();
  box.rect(Math.round(x / 5) * 5 - 12.5, Math.round(y / 5) * 5 - 12.5, 25, 25);
  choices.push({ name: "附近 5×5 格点", path: box });
  scope = choices.findIndex(Boolean);
  showRegion();
}
let outlineCache;
function borders() {
  const key = [dx, dy, zoom, ...outlines.map((t) => t.checked)].join();
  if (!outlineCache || outlineCache.key !== key) {
    const overlay = raster(1200, 900, (g) => {
      g.translate(dx, dy);
      g.scale(zoom, zoom);
      renderLines(g);
    });
    outlineCache = { key, overlay };
  }
  ctx.save();
  ctx.setTransform(canvas.width / 1200, 0, 0, canvas.height / 900, 0, 0);
  ctx.globalAlpha = 1;
  ctx.drawImage(outlineCache.overlay, 0, 0);
  ctx.restore();
  if (chosen) {
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#ffd85c26";
    ctx.fill(chosen.path, "evenodd");
    ctx.lineWidth = 5 / zoom;
    ctx.strokeStyle = "#142028cc";
    ctx.stroke(chosen.path);
    ctx.lineWidth = 2.8 / zoom;
    ctx.strokeStyle = "#ffdb6e";
    ctx.stroke(chosen.path);
  }
}
function renderLines(ctx) {
  ctx.globalAlpha = 1;
  ctx.lineJoin = "round";
  function stroke(path, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width / zoom;
    ctx.stroke(path);
  }
  for (let i = 0; i < 2; i++) {
    if (!outlines[i].checked) continue;
    const w = i ? 1.35 : zoom < 1.8 ? 0.65 : 1;
    for (const path of adminLines[i]) {
      stroke(path, w + 1, i ? "#04111cc0" : "#04111c58");
      stroke(path, w, i ? "#e5fbffdc" : "#e1edfa80");
    }
  }
}
let geometryReady = false;
readJSON("areas.json")
  .then((list) => {
    for (const { rings, id, name, province } of list) {
      const path = new Path2D();
      for (const ring of rings) {
        path.moveTo(...ring[0]);
        for (let i = 1; i < ring.length; i++) path.lineTo(...ring[i]);
        path.closePath();
      }
      areas.push({ path, id, name, province });
      adminLines[Number(province)].push(path);
    }
    geometryReady = true;
    outlineCache = undefined;
    pickArea();
    draw();
  })
  .catch(() => {
    $("areaTitle").textContent = "行政边界加载失败，请刷新页面";
    $("region").hidden = false;
  });

async function loadRegionalScores() {
  try {
    const [scores, bytes] = await Promise.all([
      readJSON("data/regions.json"),
      requestBytes("data/nearby.dat"),
    ]);
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    nearby = new Uint16Array(buf);
    if (nearby.length !== 9 * N) throw Error("Invalid neighbourhood data");
    regionalScores = scores;
    if (geometryReady) pickArea();
    draw();
  } catch (error) {
    $("areaTitle").textContent = "区域评分加载失败，请刷新页面";
    $("region").hidden = false;
  }
}

if (window.files && !window.files["nearby.dat"]) {
  document.addEventListener("regional-data-ready", loadRegionalScores, { once: true });
} else {
  loadRegionalScores();
}
