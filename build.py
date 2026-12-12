from replay import backfill
from regional import regional
from weather import natural, illumination
from weather import CACHE, OUT, Image, np, weights, json, datetime, timezone
from fetch import fetch


def grid(a):
    return a.reshape(181, 5, 241, 5).mean(axis=(1, 3))


def observations(level):
    # Only compare cells with enough unobscured samples for this layer.
    fields = []
    for i in (1, 2, 3):
        visible = grid(level <= i)
        cover = 100 * grid(level == i) / np.maximum(visible, 1e-6)
        fields.append(np.where(visible >= 0.6, cover, np.nan))
    return np.stack(fields)


def score(obs, model):
    err = np.abs(obs - model)
    valid = np.isfinite(err)
    return [
        (
            round(float(np.nansum(a * weights) / np.sum(v * weights)), 2)
            if v.any()
            else None
        )
        for a, v in zip(err, valid)
    ]


def load(key):
    with np.load(CACHE / (key + ".npz")) as z:
        return list(z.values())


def product(f, pairs=None):
    out = dict(time=f["time"].isoformat(), run=f["run"].isoformat(), lead=f["lead"])
    if "S" in f:
        key = f["S"]
        level, rgb = load(key)
        Image.fromarray(rgb).save(OUT / (key + ".webp"), quality=92)
        Image.fromarray(level).save(OUT / (key + ".png"))
        day = load(f["V"]) if "V" in f else None
        photo, light = natural(f["time"], level, rgb, day)
        Image.fromarray(photo).save(OUT / (key + "-rgb.webp"), quality=91)
        out["light"] = (
            light if day or illumination(f["time"]).max() <= 0.025 else "fallback"
        )
        obs = observations(level)
        np.nan_to_num(np.rint(obs), nan=255).astype("uint8").tofile(
            OUT / (key + ".bin")
        )
        out["S"] = key
    for k in ("EC", "GFS"):
        if k in f:
            key = f[k]
            (data,) = load(key)
            data.tofile(OUT / (key + ".bin"))
            out[k] = key
            if "S" in f:
                out[k + "Score"] = score(obs, data)
    if pairs is not None and all(k in f for k in ("S", "EC", "GFS")):
        pairs.append((obs, load(f["EC"])[0], load(f["GFS"])[0]))
    return out


def main():
    now = datetime.now(timezone.utc)
    past, future, live = fetch(now)
    pairs = []
    history = [product(f, pairs) for f in past]
    if live:
        extra = product(live)
        extra.pop("run")
        extra.pop("lead")
        extra["live"] = True
        history.append(extra)
    observed = {datetime.fromisoformat(f["time"]) for f in history if "S" in f}
    dense = backfill(max(observed), observed)
    print("Additional 10-minute scans:", len(dense), flush=True)
    forecast = [product(f) for f in future]
    paired = [f for f in history if "ECScore" in f and "GFSScore" in f]
    print(
        "Paired:",
        len(paired),
        "Forecast:",
        sum("EC" in f and "GFS" in f for f in forecast),
    )
    if not paired or not any("EC" in f and "GFS" in f for f in forecast):
        raise RuntimeError("Insufficient data, keeping previous deployment")
    regional(pairs)
    valid = [
        f for f in paired if all(None not in f[k + "Score"] for k in ("EC", "GFS"))
    ]
    summary = (
        {
            k: np.mean([f[k + "Score"] for f in valid], axis=0).tolist()
            for k in ("EC", "GFS")
        }
        if valid
        else None
    )
    (OUT / "index.json").write_text(
        json.dumps(
            dict(
                updated=now.isoformat(),
                replay=dense,
                past=history,
                future=forecast,
                summary=summary,
            ),
            allow_nan=False,
        )
    )


if __name__ == "__main__":
    main()
