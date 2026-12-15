import runpy
import unittest
from pathlib import Path

rank = runpy.run_path(str(Path(__file__).resolve().parents[1]/'tools'/'learn-viewer-rank.py'))


class ViewerRank(unittest.TestCase):
    def test_channel_exclusion(self):
        data = [([1]*7, True), ([0]*7, False)]
        rows = [('held', data), ('HELD', data), ('other', data)]
        pairs = list(rank['differences'](rows, 'Held'))
        self.assertEqual(pairs, [[[1]*7]])
        self.assertTrue(all(x>0 for x in rank['fit'](pairs)))

    def test_half_overlap(self):
        s = dict(start=5,end=40)
        self.assertTrue(rank['match'](s, dict(start=30,end=50)))
        self.assertFalse(rank['match'](s, dict(start=31,end=51)))

    def test_no_timestamp_or_rank(self):
        s = dict(start=5,end=40,score=5,clipRequests=1,chattersPerMinute=20,
                 messagesPerMinute=30,keywords=['LOL'])
        self.assertEqual(rank['features'](s),rank['features'](dict(s,start=505,end=540,rank=10)))


if __name__ == '__main__':
    unittest.main()
