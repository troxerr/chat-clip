import io
import json
import runpy
import unittest
from pathlib import Path
from unittest.mock import patch

editor=runpy.run_path(str(Path(__file__).resolve().parents[1]/'tools'/'editorial-score.py'))
choose=editor['choose']


class Editorial(unittest.TestCase):
    def test_guard(self):
        for a,b,result in [(0,2,'fourth'),(2,3,'alternative'),(3,3,'fourth'),(3,4,'alternative'),(None,4,'fourth'),(0,None,'fourth')]:
            self.assertEqual(choose(dict(fourth=a,alternative=b)),result)

    def test_request(self):
        response=io.BytesIO(json.dumps({'message':{'content':'3'}}).encode())
        with patch('urllib.request.urlopen',return_value=response) as call:
            self.assertEqual(editor['query']('transcript example',10),3)
            url,payload=call.call_args.args
            self.assertTrue(url.startswith('http://127.0.0.1:'))
            self.assertEqual(json.loads(json.loads(payload)['messages'][1]['content']),dict(transcript='transcript example'))

    def test_bad_output(self):
        for value in ('true','3.5','-1','5','3 because',''):
            response=io.BytesIO(json.dumps({'message':{'content':value}}).encode())
            with patch('urllib.request.urlopen',return_value=response):
                with self.assertRaises(ValueError):
                    editor['query']('example',10)


if __name__=='__main__':
    unittest.main()
