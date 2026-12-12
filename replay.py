"""Cache rendered scans between verification times. Retain only a rolling window."""

from datetime import timedelta
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import gzip
import io
import json
import shutil
import tempfile
import traceback

import numpy as np
from PIL import Image

from weather import CACHE, cloud_files, satellite, daylight, illumination, natural

ARCHIVE = CACHE / "replay"
STEP = timedelta(minutes=10)
SIZE = (482, 362)


def thumbnail(path, key, level, rgb, photo):
    # The first four bytes give the gzip label length; the rest is a WebP.
    small = Image.fromarray(level).resize(SIZE, Image.Resampling.NEAREST)
    labels = gzip.compress(small.tobytes(), compresslevel=4, mtime=0)
    header = len(labels).to_bytes(4, "little") + labels
    for suffix, pixels in [("", rgb), ("-rgb", photo)]:
        stream = io.BytesIO()
        Image.fromarray(pixels).resize(SIZE, Image.Resampling.BOX).save(
            stream, "WEBP", quality=63, method=2
        )
        (path / (key + suffix + ".mini")).write_bytes(header + stream.getvalue())


def scan_key(t):
    return t.strftime("S%Y%m%d%H%M" if t.minute else "S%Y%m%d%H")


def slots(end, existing):
    for i in range(1, 289):
        t = end - i * STEP
        if t not in existing:
            yield t


def render(t):
    from build import observations
    from publish import display_cloud

    key = scan_key(t)
    try:
        raw = CACHE / (key + ".npz")
        if raw.exists():
            with np.load(raw) as z:
                level, rgb = z["arr_0"], z["arr_1"]
        else:
            keys = cloud_files(t)
            if not all(
                any("/AHI-" + k + "_" in name for name in keys)
                for k in ("CHGT", "CMSK")
            ):
                return
            level, rgb = satellite(t)
        vis = None
        if illumination(t).max() > 0.025:
            visible = CACHE / ("V" + key[1:] + ".npz")
            if visible.exists():
                with np.load(visible) as z:
                    vis = (z["arr_0"], z["arr_1"])
            else:
                vis = daylight(t)
        photo, light = natural(t, level, rgb, vis)
        obs = observations(level)
        level, rgb = display_cloud(level, rgb)
        with tempfile.TemporaryDirectory(dir=CACHE) as work:
            path = Path(work)
            np.nan_to_num(np.rint(obs), nan=255).astype("uint8").tofile(
                path / (key + ".bin")
            )
            Image.fromarray(rgb).save(path / (key + ".webp"), quality=84)
            Image.fromarray(photo).save(path / (key + "-rgb.webp"), quality=84)
            (path / (key + ".mask")).write_bytes(
                gzip.compress(level.tobytes(), mtime=0)
            )
            thumbnail(path, key, level, rgb, photo)
            (path / "meta.json").write_text(
                json.dumps(
                    dict(time=t.isoformat(), S=key, light=light, live=True, dense=True)
                )
            )
            path.rename(ARCHIVE / key)
        print("Added scan", key, flush=True)
    except Exception:
        traceback.print_exc()


def backfill(end, existing, limit=8):
    ARCHIVE.mkdir(exist_ok=True)
    times = list(slots(end, existing))
    wanted = {scan_key(t) for t in times}
    for path in ARCHIVE.glob("S*"):
        if path.is_dir() and path.name not in wanted:
            shutil.rmtree(path)
    missing = [t for t in times if not (ARCHIVE / scan_key(t) / "meta.json").exists()]
    # Rotate through permanent gaps after the newest slots have been checked.
    retry = ARCHIVE / "retry.json"
    attempts = json.loads(retry.read_text()) if retry.exists() else {}
    if not attempts:
        limit = 18
    missing.sort(key=lambda t: attempts.get(scan_key(t), 0))
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(render, missing[:limit]))
    for t in missing[:limit]:
        k = scan_key(t)
        attempts[k] = attempts.get(k, 0) + 1
    retry.write_text(json.dumps({k: n for k, n in attempts.items() if k in wanted}))
    return [json.loads(p.read_text()) for p in sorted(ARCHIVE.glob("S*/meta.json"))]
