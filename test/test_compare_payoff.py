import runpy
import unittest
from pathlib import Path

compare=runpy.run_path(str(Path(__file__).resolve().parents[1]/"tools/compare-payoff.py"))["compare"]

class Payoff(unittest.TestCase):
    def test_both_orders(self):
        for first in range(3):
            for reverse in range(3):
                calls=[]
                def ask(a,b,remaining):
                    calls.append((a,b))
                    return first if a=="baseline" else reverse
                out=compare("baseline","challenger",ask=ask)
                self.assertEqual(calls,[("baseline","challenger"),("challenger","baseline")])
                self.assertEqual(out["pick"]=="alt1",(first,reverse)==(2,1))

    def test_fallback(self):
        for a,b,limit in [("","b",1),("a","b",0),("a","b",1)]:
            def fail(*args):
                raise TimeoutError
            out=compare(a,b,limit,fail)
            self.assertTrue(out["error"])
            self.assertEqual(out["pick"],"fourth")

class Evidence(unittest.TestCase):
    def test_quote_check(self):
        import json
        from unittest.mock import patch
        vote=runpy.run_path(str(Path(__file__).resolve().parents[1]/"tools/payoff-controls.py"))["vote"]
        with patch("urllib.request.urlopen") as call:
            for quote,expected in [("fell",2),("invented",0),("",0),("waiting",0)]:
                data=json.dumps(dict(red_payoff="",blue_payoff=quote,winner="BLUE"))
                message=dict(content="```json\n"+data+"\n```")
                call.return_value.__enter__.return_value.read.return_value=json.dumps(dict(message=message))
                self.assertEqual(vote("freequotes","waiting","I fell",1),expected)
