import runpy
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from PIL import Image

model=runpy.run_path(str(Path(__file__).resolve().parents[1]/'tools'/'learn-clip-quality.py'))


class Quality(unittest.TestCase):
    def test_static(self):
        with TemporaryDirectory() as tmp:
            for size in [(1024,432),(768,288)]:
                path=Path(tmp)/'sample.png'
                Image.new('L',size,50).save(path)
                p=dict(frame=path,transcript='yes',duration=30)
                self.assertEqual(model['features'](p)[5:],[0]*4)

    def test_exclusions(self):
        clips={'viewer':([1],1),'fourth':([0],0)}
        train=[('set','a','1',clips),('set','b','2',clips),('set','c','3',clips)]
        result=model['evaluate'](train,[('test','a','2',clips)])
        self.assertEqual(result[0]['train'],1)

    def test_tie(self):
        clips={'viewer':([0],1),'fourth':([0],0)}
        result=model['evaluate']([('set','a','1',clips)],[('test','b','2',clips)])
        self.assertEqual(result[0]['pick'],'fourth')


if __name__=='__main__':
    unittest.main()
