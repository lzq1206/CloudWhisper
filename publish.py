from replay import ARCHIVE, thumbnail

"""Generate a progressive, self-contained first view and a full offline snapshot."""

import base64
import gzip
import io
import json
import shutil
from pathlib import Path
from PIL import Image
import numpy as np

SITE = Path("site")
DIST = Path("dist")
DATA = DIST / "data"


def display_cloud(level, pixels):
    # Only close pinholes in the display copy. Never change verification inputs.
    valid = (level > 0) & (level < 4)
    votes = np.zeros((*level.shape, 3), dtype=np.uint8)
    padded = np.pad(level, 1, constant_values=4)
    for i in range(3):
        for j in range(3):
            neighbour = padded[i : i + level.shape[0], j : j + level.shape[1]]
            for k in range(3):
                votes[:, :, k] += neighbour == k + 1
    count = votes.sum(axis=2)
    fill = (level == 0) & (count >= 6)
    result = level.copy()
    result[fill] = votes[fill].argmax(axis=1) + 1
    rgb = pixels.copy()
    # Average only cloudy neighbours of the chosen class, without black background.
    y, x = np.nonzero(fill)
    if len(y):
        around = np.pad(pixels, ((1, 1), (1, 1), (0, 0)))
        total = np.zeros((len(y), 3), dtype=np.float32)
        for i in range(3):
            for j in range(3):
                same = padded[y + i, x + j] == result[y, x]
                total[same] += around[y[same] + i, x[same] + j]
        rgb[fill] = np.rint(total / votes[fill].max(axis=1)[:, None])
    # Retain a soft edge at WebP block boundaries.
    rgb[~(valid | fill)] = 0
    return result, rgb


def b64(raw):
    return base64.b64encode(raw).decode("ascii")


def packed(file):
    raw = file.read_bytes()
    if file.suffix in (".bin", ".dat", ".json"):
        raw = gzip.compress(raw, compresslevel=5, mtime=0)
    return b64(raw)


def script(src):
    return "<script>" + src.replace("</script", "<\\/script") + "</script>\n"


def assign(files):
    return script(
        "Object.assign(window.files,"
        + json.dumps({p.name: packed(p) for p in files}, separators=(",", ":"))
        + ");"
    )


def prepare(frame):
    key = frame["S"]
    with np.load(Path("cache") / (key + ".npz")) as a:
        level, rgb = display_cloud(a["arr_0"], a["arr_1"])
    (DATA / (key + ".mask")).write_bytes(
        gzip.compress(level.tobytes(), compresslevel=5, mtime=0)
    )
    Image.fromarray(level).save(DATA / (key + ".png"))
    Image.fromarray(rgb).save(DATA / (key + ".webp"), quality=87)
    return level, rgb


def preview(level, rgb):
    bg = Image.new("RGB", (1205, 905), "#0b1e31")
    land = Image.open(SITE / "land.png").resize(bg.size)
    bg.paste(land, mask=land.getchannel("A"))
    bg.paste(
        Image.fromarray(rgb),
        mask=Image.fromarray(((level > 0) & (level < 4)).astype("uint8") * 255),
    )
    stream = io.BytesIO()
    bg.resize((640, 480), Image.Resampling.LANCZOS).save(stream, "JPEG", quality=78)
    return b64(stream.getvalue())


def theme(html):
    build = Path(".ui")
    shutil.copytree(build / "client", DIST, dirs_exist_ok=True)
    shutil.copytree("ui/media", DIST / "media", dirs_exist_ok=True)
    icons = json.loads((build / "icons.json").read_text())
    for name, svg in icons.items():
        html = html.replace("{{" + name + "}}", svg)
    html = html.replace("{{footer}}", (build / "footer.html").read_text())
    css = (build / "footer.css").read_text()
    css += (
        "#cta{--poster:url(data:image/webp;base64,"
        + packed(Path("ui/media/orbit.webp"))
        + ")}"
    )
    fonts = Path("node_modules/@fontsource")
    for slug, name, style, weight in [
        ("barlow", "Barlow", "normal", 300),
        ("barlow", "Barlow", "normal", 500),
        ("barlow", "Barlow", "normal", 400),
        ("barlow", "Barlow", "normal", 600),
        ("instrument-serif", "Instrument Serif", "italic", 400),
    ]:
        path = fonts / slug / "files" / f"{slug}-latin-{weight}-{style}.woff2"
        css += f"@font-face{{font-family:'{name}';font-weight:{weight};font-style:{style};font-display:swap;src:url(data:font/woff2;base64,{packed(path)}) format('woff2')}}"
        shutil.copyfile(fonts / slug / "LICENSE", DIST / (slug + "-LICENSE.txt"))
    return html.replace("<header", "<style>" + css + "</style><header", 1)


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    meta = json.loads((SITE / "data/index.json").read_text())
    used = {"index.json", "regions.json", "nearby.dat"}
    for f in meta["past"] + meta["future"]:
        used.update(f[k] + ".bin" for k in ["S", "EC", "GFS"] if k in f)
        if "S" in f:
            used.update(f["S"] + ext for ext in [".png", ".webp", "-rgb.webp"])
    for filename in used:
        shutil.copyfile(SITE / "data" / filename, DATA / filename)
    for filename in (
        "style.css",
        "land.png",
        "app.js",
        "regions.js",
        "areas.json",
        "loader.js",
    ):
        shutil.copyfile(SITE / filename, DIST / filename)
    for f in meta.get("replay", []):
        for path in (ARCHIVE / f["S"]).glob("S*"):
            shutil.copyfile(path, DATA / path.name)
            if path.suffix in (".mini", ".bin"):
                used.add(path.name)
    for f in meta["past"]:
        if "S" in f:
            level, rgb = prepare(f)
            key = f["S"]
            with Image.open(DATA / (key + "-rgb.webp")) as photo:
                thumbnail(DATA, key, level, rgb, np.asarray(photo))
            used.update([key + ".mini", key + "-rgb.mini"])
            used.add(f["S"] + ".mask")
            last = f
    base = (SITE / "index.html").read_text().split('<script src="loader.js"')[0]
    base = theme(base)
    base = base.replace(
        '<link rel="stylesheet" href="style.css" />',
        "<style>" + (SITE / "style.css").read_text() + "</style>",
    )
    base = base.replace(
        "<canvas",
        '<img id="preview" alt="最新卫星云图预览" src="data:image/jpeg;base64,'
        + preview(level, rgb)
        + '"><canvas',
    )
    from datetime import datetime, timedelta

    stamp = (datetime.fromisoformat(last["time"]) + timedelta(hours=8)).strftime(
        "%m/%d %H:%M"
    )
    base = (
        base.replace("正在读取观测…", stamp + " 北京时间 · 预览")
        .replace("正在加载…", "")
        .replace(
            '<div id="stamp"></div>', '<div id="stamp">卫星预览　' + stamp + "</div>"
        )
    )
    vendor = Path("vendor/fflate.js").read_text()
    base += script(
        "/*! fflate 0.8.2\n"
        + Path("vendor/fflate.LICENSE").read_text()
        + "*/\n"
        + vendor
    )
    base += script("window.files={};")
    # Load the administrative outlines before the larger weather and score data.
    areas = json.loads((SITE / "areas.json").read_text())
    for area in areas:
        area.pop("cells", None)
    geometry = gzip.compress(
        json.dumps(areas, ensure_ascii=False, separators=(",", ":")).encode(), mtime=0
    )
    base += script('window.files["areas.json"]="' + b64(geometry) + '";')
    critical = {"index.json", last["S"] + ".webp", last["S"] + ".mask"}
    paired = next(
        f for f in reversed(meta["past"]) if all(k in f for k in ("S", "EC", "GFS"))
    )
    critical.update(paired["S"] + ext for ext in [".mask", ".webp"])
    for f in [last, paired, meta["future"][0]]:
        critical.update(f[k] + ".bin" for k in ["EC", "GFS", "S"] if k in f)
    # A single background download lets an open tab switch versions atomically.
    refresh = critical | {"regions.json", "nearby.dat", last["S"] + "-rgb.webp"}
    (DATA / "refresh.json").write_text(
        json.dumps({n: packed(DATA / n) for n in sorted(refresh)})
    )
    base += assign([SITE / "land.png"] + [DATA / n for n in sorted(critical)])
    base += script((SITE / "loader.js").read_text()) + script(
        (SITE / "app.js").read_text()
    )
    base += script((SITE / "regions.js").read_text())
    base += assign([DATA / "regions.json", DATA / "nearby.dat"])
    base += script('document.dispatchEvent(new Event("regional-data-ready"));')
    extras = {last["S"] + "-rgb.webp"}
    day = next((f for f in reversed(meta["past"]) if f.get("light") == "day"), None)
    if day:
        extras.update(day["S"] + ext for ext in ["-rgb.webp", ".mask"])
        extras.update(day[k] + ".bin" for k in ["EC", "GFS", "S"] if k in day)
    extras -= critical
    base += assign([DATA / n for n in sorted(extras)])
    end = script("window.snapshotComplete=true;") + "</html>"
    (DIST / "index.html").write_text(base + end)
    with (DIST / "offline.html").open("w") as out:
        out.write(
            base.replace("window.files={};", "window.files={};window.offlineCopy=true;")
        )
        for name in sorted(
            used - critical - extras - {"regions.json", "nearby.dat", "index.json"}
        ):
            if not name.endswith(".png"):
                out.write(assign([DATA / name]))
        out.write(end)
    print("Published bytes:", [(f.name, f.stat().st_size) for f in DIST.glob("*.html")])


if __name__ == "__main__":
    main()
