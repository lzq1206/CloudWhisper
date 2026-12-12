"""Build time-aligned East Asia cloud products for static hosting."""

import bz2, json, struct, tempfile, time, traceback
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
from xml.etree import ElementTree
import requests, h5py, pyproj, eccodes as gr
import numpy as np
from PIL import Image

CACHE = Path("cache")
OUT = Path("site/data")
for d in CACHE, OUT:
    d.mkdir(exist_ok=True)
AHI = "https://noaa-himawari9.s3.amazonaws.com/"
EC = [
    "https://data.ecmwf.int/forecasts/",
    "https://ecmwf-forecasts.s3.eu-central-1.amazonaws.com/",
    "https://storage.googleapis.com/ecmwf-open-data/",
]
GFS = [
    "https://noaa-gfs-bdp-pds.s3.amazonaws.com/",
    "https://storage.googleapis.com/global-forecast-system/",
]
H = timedelta(hours=1)
# 0.05 degree samples, 5 x 5 per model cell
lat = np.arange(55.1, 10 - 0.11, -0.05)
lon = np.arange(89.9, 150.11, 0.05)
X, Y = np.meshgrid(lon, lat)
proj = pyproj.Proj(
    proj="geos", lon_0=140.7, h=35785863, a=6378137, b=6356752.3, sweep="y"
)
x, y = proj(X, Y)
step = np.deg2rad(65536 / 20466275) * 35785863
col = np.rint(2749.5 + x / step).astype(int)
row = np.rint(2749.5 - y / step).astype(int)
weights = np.cos(np.deg2rad(lat[2::5, None]))
colors = np.array([[106, 244, 214], [112, 170, 255], [255, 164, 113]])


def download(url, span=None, file=None):
    for attempt in range(3):
        try:
            headers = {"Range": "bytes=%d-%d" % span} if span else {}
            with requests.get(url, headers=headers, timeout=(10, 65), stream=True) as r:
                r.raise_for_status()
                if span and (
                    r.status_code != 206
                    or not r.headers["Content-Range"].startswith("bytes %d-%d/" % span)
                ):
                    raise ValueError("Invalid GRIB range")
                if file is None:
                    return r.content
                with open(file, "wb") as out:
                    for chunk in r.iter_content(2**20):
                        out.write(chunk)
                return
        except Exception as exc:
            if (
                attempt == 2
                or getattr(getattr(exc, "response", None), "status_code", None) == 404
            ):
                raise
            time.sleep(2**attempt)


def decode(raw):
    g = gr.codes_new_from_message(raw)
    try:
        get = lambda key: gr.codes_get(g, key)
        assert (get("Ni"), get("Nj"), get("latitudeOfFirstGridPointInDegrees")) == (
            1440,
            721,
            90,
        )
        first = get("longitudeOfFirstGridPointInDegrees")
        a = gr.codes_get_values(g).reshape(721, 1440)
        return a[140:321, (np.arange(360, 601) - round(first * 4)) % 1440]
    finally:
        gr.codes_release(g)


def model(name, run, lead):
    ec = name == "EC"
    path = (
        f"{run:%Y%m%d/%H}z/ifs/0p25/oper/{run:%Y%m%d%H}0000-{lead}h-oper-fc"
        if ec
        else f"gfs.{run:%Y%m%d/%H}/atmos/gfs.t{run:%H}z.pgrb2.0p25.f{lead:03}"
    )
    for base in EC if ec else GFS:
        try:
            url = base + path
            lines = download(url + (".index" if ec else ".idx")).decode().splitlines()
            if ec:
                spans = {
                    r["param"]: (r["_offset"], r["_offset"] + r["_length"] - 1)
                    for r in map(json.loads, lines)
                    if r["levtype"] == "sfc"
                }
                keys = ["lcc", "mcc", "hcc"]
                url += ".grib2"
            else:
                fields = [line.split(":") for line in lines]
                spans = {
                    r[3]: (int(r[1]), int(n[1]) - 1)
                    for r, n in zip(fields, fields[1:])
                    if r[5] == f"{lead} hour fcst"
                }
                keys = ["LCDC", "MCDC", "HCDC"]
            layers = np.stack([decode(download(url, spans[k])) for k in keys])
            if ec:
                layers *= 100
            assert (
                np.isfinite(layers).all() and layers.max() <= 101 and layers.min() >= -1
            )
            return np.round(layers).clip(0, 100).astype("uint8")
        except Exception as e:
            print("Mirror:", url, e, flush=True)
    raise RuntimeError(path)


def infrared(args):
    t, b, s = args
    url = (
        AHI
        + f"AHI-L1b-FLDK/{t:%Y/%m/%d/%H%M}/HS_H09_{t:%Y%m%d_%H%M}_B{b:02}_FLDK_R20_S{s+1:02}10.DAT.bz2"
    )
    buf = bz2.decompress(download(url))
    i = 0
    for block in range(1, 12):
        assert buf[i] == block
        if block == 5:
            band, w, _, _, _, gain, offset, c0, c1, c2 = struct.unpack_from(
                "<HdH2H5d", buf, i + 3
            )
            assert band == b
        i += struct.unpack_from("<H", buf, i + 1)[0]
    mask = row // 550 == s
    counts = np.frombuffer(buf, "<u2", offset=i).reshape(550, 5500)[
        row[mask] % 550, col[mask]
    ]
    radiance = np.maximum(counts * gain + offset, 1e-6)
    temp = 14387.77 / w / np.log1p(1.191042e8 / (w**5 * radiance))
    return b, mask, c0 + c1 * temp + c2 * temp**2


def cloud_files(t):
    prefix = f"AHI-L2-FLDK-Clouds/{t:%Y/%m/%d/%H%M}/"
    keys = [
        v.text
        for v in ElementTree.fromstring(
            download(AHI + "?list-type=2&prefix=" + prefix)
        ).findall(".//{*}Key")
    ]
    return keys


def satellite(t):
    keys = cloud_files(t)
    window = np.s_[row.min() : row.max() + 1, col.min() : col.max() + 1]

    def read(prod, *variables):
        key = next(k for k in keys if "/AHI-" + prod + "_" in k)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "obs.nc"
            download(AHI + key, file=path)
            with h5py.File(path) as f:
                return [
                    f[k][window][row - row.min(), col - col.min()] for k in variables
                ]

    p, q = read("CHGT", "CldTopPres", "CloudHgtQF")
    (m,) = read("CMSK", "CloudMask")
    clear = (m == 0) | (m == 1)
    good = ((m == 2) | (m == 3)) & (q >= 0) & (q <= 1) & (p > 0) & (p < 1100)
    level = np.where(good, 1 + (p < 680).astype(int) + (p < 440), np.where(clear, 0, 4))
    bands = {b: np.zeros(row.shape, "f") for b in (7, 13, 15)}
    with ThreadPoolExecutor(5) as pool:
        for b, mask, temp in pool.map(
            infrared, [(t, b, s) for b in bands for s in np.unique(row // 550)]
        ):
            bands[b][mask] = temp
    ir = bands[13]
    # Split window, shortwave contrast and thermal brightness retain night texture.
    rgb = np.array(
        [
            np.clip((ir - bands[15] + 1) / 6, 0, 1),
            np.clip((ir - bands[7] + 8) / 14, 0, 1),
            np.clip((305 - ir) / 95, 0, 1),
        ]
    ).transpose(1, 2, 0)
    tint = colors[np.clip(level - 1, 0, 2)]
    pixels = tint * (0.53 + 0.33 * rgb[:, :, 2:3]) + rgb * 53
    pixels[~good] = 0
    return level.astype("uint8"), pixels.clip(0, 255).astype("uint8")


def cached(key, func, *args):
    path = CACHE / (key + ".npz")
    if not path.exists():
        print("Fetching", key, flush=True)
        values = func(*args)
        np.savez_compressed(path, *(values if isinstance(values, tuple) else [values]))
    with np.load(path) as f:
        return list(f.values())


def illumination(t):
    # NOAA fractional-year approximation, near the scan midpoint.
    hour = t.hour + t.minute / 60 + 5 / 60
    a = 2 * np.pi / 365 * (t.timetuple().tm_yday - 1 + (hour - 12) / 24)
    e = 229.18 * (
        0.000075
        + 0.001868 * np.cos(a)
        - 0.032077 * np.sin(a)
        - 0.014615 * np.cos(2 * a)
        - 0.040849 * np.sin(2 * a)
    )
    dec = (
        0.006918
        - 0.399912 * np.cos(a)
        + 0.070257 * np.sin(a)
        - 0.006758 * np.cos(2 * a)
        + 0.000907 * np.sin(2 * a)
        - 0.002697 * np.cos(3 * a)
        + 0.00148 * np.sin(3 * a)
    )
    phi = np.deg2rad(lat[:, None])
    return np.sin(phi) * np.sin(dec) + np.cos(phi) * np.cos(dec) * np.cos(
        np.deg2rad(lon + 15 * hour + e / 4 - 180)
    )


def visible(args):
    t, b, s = args
    factor = 4 if b == 3 else 2
    url = (
        AHI
        + f"AHI-L1b-FLDK/{t:%Y/%m/%d/%H%M}/HS_H09_{t:%Y%m%d_%H%M}_B{b:02}_FLDK_R{20//factor:02}_S{s+1:02}10.DAT.bz2"
    )
    buf = bz2.decompress(download(url))
    i = 0
    for block in range(1, 12):
        assert buf[i] == block
        if block == 5:
            band, w, _, _, _, gain, offset, coef = struct.unpack_from(
                "<HdH2H3d", buf, i + 3
            )
            assert band == b and 0 < coef < 1
        i += struct.unpack_from("<H", buf, i + 1)[0]
    counts = np.frombuffer(buf, "<u2", offset=i).reshape(550 * factor, 5500 * factor)
    mask = row // 550 == s
    r, c = row[mask] % 550 * factor, col[mask] * factor
    # Average the native 0.5/1 km pixels inside the 2 km infrared footprint.
    accum = np.zeros(r.size, "f")
    for j in range(factor):
        for k in range(factor):
            sample = counts[r + j, c + k]
            accum += np.where(sample >= 65534, np.nan, sample)
    return b, mask, (accum / factor**2 * gain + offset) * coef


def daylight(t):
    mu = illumination(t)
    bands = np.zeros((*row.shape, 3), "f")
    jobs = [(t, b, s) for s in np.unique(row[mu > 0.025] // 550) for b in (1, 2, 3)]
    with ThreadPoolExecutor(3) as pool:
        for b, mask, refl in pool.map(visible, jobs):
            bands[:, :, 3 - b][mask] = refl
    # Red, green, blue apparent reflectance. Reduce blue path radiance.
    linear = (bands - [0.012, 0.029, 0.032]) / np.maximum(0.17, mu[:, :, None])
    return np.rint(np.clip(np.nan_to_num(linear), 0, 1) ** (1 / 2.2) * 255).astype(
        "uint8"
    ), np.isfinite(bands).all(axis=2)


def natural(t, level, rgb, day=None):
    mu = illumination(t)
    gray = rgb @ np.array([0.299, 0.587, 0.114])
    night = np.where(
        (level == 0)[:, :, None], [12, 25, 40], gray[:, :, None] * [0.91, 0.99, 1.06]
    )
    if day is None:
        return night.clip(0, 255).astype("uint8"), "night"
    vis, ok = day
    alpha = (np.clip((mu - 0.025) / 0.15, 0, 1) * ok)[:, :, None]
    return (vis * alpha + night * (1 - alpha)).clip(0, 255).astype("uint8"), (
        "day" if alpha.min() > 0 else "mixed"
    )
