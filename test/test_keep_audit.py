import runpy
import unittest
from pathlib import Path

module = runpy.run_path(str(Path(__file__).resolve().parents[1]/'tools'/'audit-keep.py'))
audit = module['audit']
base = dict(scan='15m',score=3,chattersPerMinute=84,clipRequests=0,duration=35,thirdScore=4,decision='skip')


class Audit(unittest.TestCase):
    def test_empty_or_one_class(self):
        self.assertNotIn('model_mse',audit([]))
        self.assertNotIn('model_mse',audit([dict(base,score=i) for i in range(10)]))

    def test_no_outcome_features(self):
        rows = [dict(base,score=i,decision=('keep' if i%2 else 'skip')) for i in range(8)]
        self.assertEqual(audit(rows),audit([dict(r,reason=r['decision'],revision=i) for i,r in enumerate(rows)]))
        self.assertIn('model_mse',audit(rows))
        self.assertNotIn('model_mse',audit([dict(r,channel='same') for r in rows],True))

    def test_different_decisions_same_features(self):
        report = audit([base,dict(base,decision='keep')])
        self.assertEqual(report['conflicts'],1)
        self.assertEqual(report['signatures'],1)

    def test_invalid_input(self):
        with self.assertRaises(ValueError):
            audit([dict(base,score=float('nan'))])


if __name__=='__main__':
    unittest.main()
