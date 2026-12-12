import unittest
from datetime import datetime, timezone
from build import observations, score, np
from fetch import timeline, H


class WeatherTests(unittest.TestCase):
    def test_live_window(self):
        from fetch import recent_scans

        for minute in (2, 19, 39, 59):
            now = datetime(2026, 1, 1, 0, minute, tzinfo=timezone.utc)
            past, _ = timeline(now)
            slots = list(recent_scans(now, past[0]["time"]))
            self.assertTrue(all(past[0]["time"] < t <= now - H / 6 for t in slots))
            self.assertTrue(all(a - b == H / 6 for a, b in zip(slots, slots[1:])))
            self.assertEqual(slots[-1] - past[0]["time"], H / 6)

    def test_replay_rollover(self):
        from replay import slots, scan_key, STEP

        end = datetime(2026, 1, 1, 0, 10, tzinfo=timezone.utc)
        times = list(slots(end, {end - STEP}))
        self.assertEqual(times[0].day, 31)
        self.assertEqual(len(times), 287)
        self.assertEqual(times[-1], end - 48 * H)
        self.assertEqual(len(set(map(scan_key, times))), len(times))

    def test_cycles(self):
        for hour in range(24):
            now = datetime(2026, 1, 1, hour, 42, tzinfo=timezone.utc)
            past, future = timeline(now)
            self.assertEqual(len(past), 17)
            self.assertEqual(past[0]["time"] - past[-1]["time"], 48 * H)
            self.assertGreaterEqual(future[-1]["time"] - now, 168 * H)
            for f in past + future:
                self.assertIn(f["run"].hour, (0, 12))
                self.assertEqual(f["run"] + f["lead"] * H, f["time"])
                self.assertEqual(f["lead"] % (3 if f["lead"] <= 144 else 6), 0)
            for f in past:
                self.assertIn(f["lead"], (12, 15, 18, 21))

    def test_occlusion(self):
        level = np.zeros((905, 1205), dtype="u1")
        level[:5, :5] = 3
        level[:5, 5:10] = 4
        level[:2, 10:15] = 2
        level[2, 10:15] = 1
        a = observations(level)
        self.assertTrue(np.isnan(a[:2, 0, 0]).all())
        self.assertEqual(a[2, 0, 0], 100)
        self.assertTrue(np.isnan(a[:, 0, 1]).all())
        self.assertAlmostEqual(a[0, 0, 2], 100 / 3)
        self.assertAlmostEqual(a[1, 0, 2], 40)
        self.assertEqual(score(a, a), [0] * 3)

    def test_day_night(self):
        from weather import illumination

        self.assertGreater(illumination(datetime(2026, 12, 12, 3)).min(), 0.025)
        self.assertLess(illumination(datetime(2026, 12, 12, 15)).max(), 0)

    def test_area(self):
        from regional import aggregate, boxsum

        a = np.ones((3, 181, 241))
        self.assertEqual(boxsum(a)[0, 0, 0], 9)
        self.assertEqual(boxsum(a)[0, 40, 30], 25)
        a[0, 0, 0] = np.nan
        e = aggregate(a, np.full_like(a, 8), np.full_like(a, 21), [0, 1, 2], [0, 1])
        self.assertTrue(np.isnan(e[0, 0, 0]))
        np.testing.assert_allclose(e[:, 0, 1], [7, 20])
        np.testing.assert_allclose(e[:, 0, 2], [7, 20])

    def test_display_only(self):
        from publish import display_cloud

        level = np.ones((12, 12), dtype="uint8")
        level[3, 3] = 0
        level[3, 7] = 4
        level[6:10, 6:10] = 0
        rgb = np.full((12, 12, 3), 160, dtype="uint8")
        rgb[level != 1] = 0
        mask, display = display_cloud(level, rgb)
        self.assertEqual(mask[3, 3], 1)
        self.assertEqual(mask[7, 7], 0)
        self.assertEqual(mask[3, 7], 4)
        self.assertEqual(display[3, 3, 1], 160)
        self.assertEqual(level[3, 3], 0)
        self.assertEqual(rgb[3, 3, 1], 0)

    def test_mae(self):
        obs = np.zeros((3, 181, 241))
        obs[:, 0, :] = np.nan
        model = np.full_like(obs, 20)
        model[:, 0, :] = 100
        self.assertEqual(score(obs, model), [20] * 3)


if __name__ == "__main__":
    unittest.main()
