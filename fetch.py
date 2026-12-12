from weather import (
    datetime,
    timezone,
    H,
    model,
    satellite,
    cloud_files,
    daylight,
    illumination,
    cached,
    CACHE,
    ThreadPoolExecutor,
    traceback,
)


def cycle(t):
    return t.replace(hour=t.hour // 12 * 12)


def frame(t, run):
    return dict(time=t, run=run, lead=int((t - run) / H))


def timeline(now):
    end = (now - 35 * H / 60).replace(minute=0, second=0, microsecond=0)
    end = end.replace(hour=end.hour // 3 * 3)
    run = cycle((now - 8 * H).replace(minute=0, second=0, microsecond=0))
    past = [frame(t, cycle(t - 12 * H)) for t in (end - i * H for i in range(0, 49, 3))]
    future = [
        frame(t, run)
        for t in (end + i * H for i in range(3, 175, 3))
        if (t - run) / H <= 144 or t.hour % 6 == 0
    ]
    return past, future


def recent_scans(now, end):
    # Look back over the available 10-minute slots, never duplicate a paired frame.
    t = now.replace(minute=now.minute // 10 * 10, second=0, microsecond=0) - H / 6
    while t > end:
        yield t
        t -= H / 6


from replay import scan_key


def fetch(now):
    past, future = timeline(now)
    active = set()

    def obtain(item, name):
        t, r, l = item["time"], item["run"], item["lead"]
        sat = name == "S"
        key = scan_key(t) if sat else f"{name}{r:%Y%m%d%H}-{l}"
        active.add(key + ".npz")
        try:
            if sat:
                cached(key, satellite, t)
                item[name] = key
                if illumination(t).max() > 0.025:
                    vkey = "V" + key[1:]
                    active.add(vkey + ".npz")
                    cached(vkey, daylight, t)
                    item["V"] = vkey
            else:
                cached(key, model, name, r, l)
            item[name] = key
        except Exception:
            traceback.print_exc()

    def latest_scan():
        for t in recent_scans(now, past[0]["time"]):
            try:
                keys = cloud_files(t)
                if not all(
                    any("/AHI-" + label + "_" in k for k in keys)
                    for label in ("CMSK", "CHGT")
                ):
                    continue
                item = frame(t, t)
                obtain(item, "S")
                if "S" in item:
                    print("Latest observation", t, flush=True)
                    return item
            except Exception:
                traceback.print_exc()
        return None

    with ThreadPoolExecutor(2) as sats, ThreadPoolExecutor(5) as models:
        live = sats.submit(latest_scan)
        tasks = [sats.submit(obtain, f, "S") for f in past]
        tasks.extend(
            models.submit(obtain, f, k) for f in past + future for k in ["EC", "GFS"]
        )
        for task in tasks:
            task.result()
    # Keep recent raw products until their lightweight and HD copies are archived.
    for i in range(24):
        name = scan_key(
            now.replace(minute=now.minute // 10 * 10, second=0, microsecond=0)
            - i * H / 6
        )
        active.update([name + ".npz", "V" + name[1:] + ".npz"])
    for path in CACHE.glob("*.npz"):
        if path.name not in active:
            path.unlink()
    return past[::-1], future, live.result()


if __name__ == "__main__":
    fetch(datetime.now(timezone.utc))
