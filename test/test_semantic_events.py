import runpy
import unittest
from pathlib import Path

m=runpy.run_path(str(Path(__file__).resolve().parents[1]/'tools'/'semantic-events.py'))


class EventTests(unittest.TestCase):
    def test_coverage(self):
        for n in (1,48,49,72,73,215):
            words=list(map(str,range(n)))
            spans=m['spans'](' '.join(words))
            self.assertEqual(set(words),set(' '.join(spans).split()))
            self.assertTrue(all(len(s.split())<=48 for s in spans))

    def test_guard(self):
        for score in (.02,.049,float('nan')):
            self.assertEqual(m['choose']({'fourth':0,'viewer':score}),'fourth')
        self.assertEqual(m['choose']({'fourth':-.3,'viewer':-.1}),'fourth')
        self.assertEqual(m['choose']({'viewer':.2,'fourth':.1}),'viewer')

    def test_contrast(self):
        anchors=[[1,0]]*8+[[0,1]]*8
        self.assertEqual(m['score']([[0,1]],anchors),-1)
        self.assertEqual(m['score']([[0,1],[1,0]],anchors),1)


if __name__=='__main__':
    unittest.main()
