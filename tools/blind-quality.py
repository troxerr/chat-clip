"""Prepare a private key, randomized browser review, or summarize a returned ballot."""
import csv
import json
import sys
import secrets
import re
from pathlib import Path
from collections import Counter


def prepare(root, reports, key):
    folders = {'unfiltered-shortlist-benchmark':['unfiltered','unfiltered-extra'],
               'mac-viewer-holdout':['beta-holdout'],
               'permissive-viewer-benchmark':['permissive-viewer'],'live20':['live20']}
    pairs = []
    for batch in ('model','holdout'):
        with (reports/f'ClipSpike-quality-{batch}.csv').open() as f:
            for r in csv.DictReader(f):
                if r['pick']=='fourth':
                    continue
                clips = {}
                for folder in folders[r['batch']]:
                    name = 'review-key.json' if folder=='permissive-viewer' else 'key.json'
                    for c in json.loads((root/('clipspike-'+folder)/name).read_text()):
                        if c['id']!=r['vod']:
                            continue
                        role=c.get('method',c.get('role'))
                        if role not in ('fourth',r['pick']):
                            continue
                        assert role not in clips and re.fullmatch(r'[0-9]+',c['id'])
                        assert 0<=c['start']<c['end']
                        clips[role] = dict(id=secrets.token_hex(6),vod=c['id'],start=c['start'],end=c['end'])
                pairs.append(dict(batch=batch,base=clips['fourth'],alternative=clips[r['pick']]))
    with key.open('x') as f:
        json.dump(dict(queue=secrets.token_hex(10),pairs=pairs),f)


def render(key, target):
    items=[p[k] for p in key['pairs'] for k in ('base','alternative')]
    secrets.SystemRandom().shuffle(items)
    template=Path(__file__).with_name('blind-quality.html').read_text()
    with target.open('x') as f:
        f.write(template.replace('QUEUE_DATA',json.dumps(dict(queue=key['queue'],items=items))))


def summarize(key, ballot):
    if ballot['queue']!=key['queue']:
        raise ValueError('wrong queue')
    answers=ballot['answers']
    ids={p[k]['id'] for p in key['pairs'] for k in ('base','alternative')}
    if set(answers)!=ids or not set(answers.values())<={'Keep','Skip','Unavailable'}:
        raise ValueError('incomplete or invalid ballot')
    counts=Counter()
    for p in key['pairs']:
        a,b=(answers[p[k]['id']] for k in ('base','alternative'))
        outcome='unavailable' if 'Unavailable' in (a,b) else 'both_'+a if a==b else 'gain' if b=='Keep' else 'loss'
        counts[p['batch']+'_'+outcome]+=1
    return dict(counts)


if __name__=='__main__':
    action=sys.argv[1]
    if action=='prepare':
        prepare(*map(Path,sys.argv[2:]))
    elif action=='render':
        render(json.loads(Path(sys.argv[2]).read_text()),Path(sys.argv[3]))
    elif action=='score':
        print(summarize(*(json.loads(Path(p).read_text()) for p in sys.argv[2:])))
    else:
        raise ValueError('expected prepare, render or score')
