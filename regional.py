"""48 h verification for administrative areas and every 5x5 neighbourhood."""

from pathlib import Path
import json
import numpy as np
from weather import OUT, weights


def boxsum(a):
    # Pad with zero weight beyond the viewport.
    p = np.pad(a, ((0, 0), (3, 2), (3, 2))).cumsum(1).cumsum(2)
    return p[:, 5:, 5:] - p[:, 5:, :-5] - p[:, :-5, 5:] + p[:, :-5, :-5]


def aggregate(obs, ec, gfs, indices, starts):
    valid = np.isfinite(obs)

    def sums(field):
        a = np.where(valid, field, 0) * weights
        regions = np.add.reduceat(a.reshape(3, -1)[:, indices], starts, axis=1)
        return np.concatenate([regions, boxsum(a).reshape(3, -1)], axis=1)

    den = sums(np.ones_like(obs))
    return np.stack(
        [
            np.divide(
                sums(abs(m - obs)), den, out=np.full_like(den, np.nan), where=den > 0.01
            )
            for m in (ec, gfs)
        ]
    )


def regional(pairs):
    regions = [v for v in json.loads(Path("site/areas.json").read_text()) if v["cells"]]
    indices = np.concatenate([v["cells"] for v in regions])
    starts = np.cumsum([0] + [len(v["cells"]) for v in regions[:-1]])
    daily = np.stack([aggregate(o, e, g, indices, starts) for o, e, g in pairs])
    count = np.isfinite(daily[:, 0]).sum(axis=0)
    mean = np.nansum(daily, axis=0) / np.maximum(1, count)
    # Per-layer MAE in tenths of a percentage point, followed by paired counts.
    rows = np.concatenate([np.rint(mean.reshape(6, -1) * 10), count]).T.astype("<u2")
    (OUT / "regions.json").write_text(
        json.dumps({str(v["id"]): row.tolist() for v, row in zip(regions, rows)})
    )
    rows[len(regions) :].tofile(OUT / "nearby.dat")
