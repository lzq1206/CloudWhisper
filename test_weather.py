import unittest
from datetime import datetime, timezone
from build import observations, score, np
from fetch import timeline, H


class WeatherTests(unittest.TestCase):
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

    def test_mae(self):
        obs = np.zeros((3, 181, 241))
        obs[:, 0, :] = np.nan
        model = np.full_like(obs, 20)
        model[:, 0, :] = 100
        self.assertEqual(score(obs, model), [20] * 3)


if __name__ == "__main__":
    unittest.main()
