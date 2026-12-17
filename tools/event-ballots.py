"""Separate private scoring keys from short, method-blind event review pages."""
import csv
import json
import re
import runpy
import secrets
import sys
from pathlib import Path
from collections import Counter

blind=runpy.run_path(str(Path(__file__).with_name('blind-quality.py')))


def prepare(root,reports,target):
    pairs=[]
    for name in ['test','slate']:
        with (reports/f'ClipSpike-events-{name}.csv').open() as f:
            for row in csv.DictReader(f):
                if row['pick']=='fourth':
                    continue
                folder=row['batch']
                if folder=='slate':
                    folder='listwise'
                d=root/('clipspike-'+folder)
                if folder in ('quality-run','distinct60'):
                    d=d/row['vod']
                parts={}
                for c in json.loads((d/'key.json').read_text()):
                    role=c['method']
                    if c['id']!=row['vod'] or role not in ('fourth',row['pick']):
                        continue
                    assert re.fullmatch('[0-9]+',c['id']) and 0<=c['start']<c['end']
                    assert role not in parts
                    parts[role]=dict(id=secrets.token_hex(8),vod=c['id'],start=c['start'],end=c['end'])
                pairs.append(dict(batch=folder,base=parts['fourth'],alternative=parts[row['pick']]))
    assert len(pairs)==len({p['base']['vod'] for p in pairs})==14
    secrets.SystemRandom().shuffle(pairs)
    with target.open('x') as f:
        json.dump(dict(pairs=pairs,queues=[secrets.token_hex(10) for _ in range(7)]),f)


def decks(key):
    excluded=set(key.get('unavailable',[]))
    return [dict(queue=q,pairs=[p for p in key['pairs'][2*i:2*i+2]
                               if not excluded or p['base']['vod'] not in excluded])
            for i,q in enumerate(key['queues'])]


def score(key,ballots):
    index={d['queue']:d for d in decks(key)}
    totals=Counter()
    seen=set()
    for b in ballots:
        q=b['queue']
        if q in seen or q not in index:
            raise ValueError('duplicate or unknown ballot')
        seen.add(q)
        for k,n in blind['summarize'](index[q],b).items():
            totals[k.split('_',1)[1]]+=n
    return dict(returned=len(seen),pending=len(index)-len(seen),outcomes=dict(totals),
                net=totals['gain']-totals['loss'])


if __name__=='__main__':
    action=sys.argv[1]
    if action=='prepare':
        prepare(*map(Path,sys.argv[2:]))
    else:
        key=json.loads(Path(sys.argv[2]).read_text())
        if action=='render':
            out=Path(sys.argv[3])
            out.mkdir()
            for i,d in enumerate(decks(key),1):
                blind['render'](d,out/f'ClipSpike-review-{i}.html')
        elif action=='score':
            print(json.dumps(score(key,[json.loads(Path(p).read_text()) for p in sys.argv[3:]])))
        else:
            raise ValueError('invalid action')
