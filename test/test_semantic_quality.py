import runpy
import unittest
from pathlib import Path

m=runpy.run_path(str(Path(__file__).resolve().parents[1]/'tools'/'semantic-quality.py'))
direction=m['direction']
decide=m['decide']


class Semantic(unittest.TestCase):
    def test_exclusions(self):
        pair={'fourth':([1,0],0),'alt1':([0,1],1)}
        other={'fourth':([1,0],1),'alt1':([0,1],0)}
        rows=[('dev','a','1',other),('dev','b','2',other),('dev','c','3',pair)]
        self.assertEqual(direction(rows,'A','2'),[-1,1])
        self.assertIsNone(direction(rows[:2],'A','2'))

    def test_order_and_labels_cannot_change_choice(self):
        first={'fourth':([1,0],1),'alt1':([0,1],0)}
        second={k:(x,1-y) for k,(x,y) in reversed(list(first.items()))}
        for clips in (first,second):
            self.assertEqual(decide(clips,[-1,1]),'alt1')
            self.assertEqual(decide(clips,[1,1]),'fourth')
            self.assertEqual(decide(clips,None),'fourth')


if __name__=='__main__':
    unittest.main()
