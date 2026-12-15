import runpy
import unittest
from pathlib import Path

score=runpy.run_path(str(Path(__file__).resolve().parents[1]/'tools'/'event-ballots.py'))['score']
key=dict(queues=['a','b'],pairs=[dict(batch='test',base=dict(id=str(i)),alternative=dict(id=str(i+1))) for i in range(0,8,2)])
a=dict(queue='a',answers=dict(zip('0123',['Keep','Skip','Unavailable','Keep'])))
b=dict(queue='b',answers=dict(zip('4567',['Skip','Keep','Keep','Keep'])))


class BallotTests(unittest.TestCase):
    def test_partial(self):
        self.assertEqual(score(key,[a]),dict(returned=1,pending=1,outcomes={'loss':1,'unavailable':1},net=-1))

    def test_both(self):
        self.assertEqual(score(key,[b,a])['outcomes'],dict(gain=1,loss=1,both_Keep=1,unavailable=1))

    def test_invalid(self):
        for group in ([a,a],[dict(a,queue='x')],[dict(b,answers={})],[dict(b,answers=a['answers'])]):
            with self.assertRaises(ValueError):
                score(key,group)


if __name__=='__main__':
    unittest.main()
