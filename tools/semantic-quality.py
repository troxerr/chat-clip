"""Replay local MiniLM against paired blind ratings. No production requests."""
import csv
import json
import math
import runpy
import sys
import time
import urllib.request
from pathlib import Path
from statistics import mean

archive = runpy.run_path(str(Path(__file__).with_name('learn-clip-quality.py')))


def vectorize(texts):
    body = json.dumps(dict(model='all-minilm:22m',input=texts,truncate=True)).encode()
    with urllib.request.urlopen('http://127.0.0.1:11434/api/embed',body,timeout=60) as response:
        vectors = json.load(response)['embeddings']
    assert len(vectors)==len(texts)
    assert all(len(x)==384 and abs(math.hypot(*x)-1)<.01 for x in vectors)
    return vectors


def direction(train,channel,vod):
    groups=[[],[]]
    for _,name,vid,clips in train:
        if channel.casefold()==name.casefold() or vid==vod:
            continue
        for x,label in clips.values():
            groups[label].append(x)
    if not all(groups):
        return None
    neg,pos=([mean(column) for column in zip(*g)] for g in groups)
    return [a-b for a,b in zip(pos,neg)]


def decide(clips,w):
    if w is None:
        return 'fourth'
    return max(['fourth']+sorted(set(clips)-{'fourth'}),key=lambda k:sum(a*b for a,b in zip(w,clips[k][0])))


def prospective(root):
    for directory in ('quality-run','distinct60'):
        d=root/('clipspike-'+directory)
        grades=dict(zip(json.loads((d/'order.json').read_text()),(d/'grades.txt').read_text().split(),strict=True))
        for row in map(json.loads,(d/'timings.jsonl').read_text().splitlines()):
            if row['status']!='scored':
                continue
            assert row['complete'] and row['fixed']
            folder=d/row['id']
            packets={p['label']:p['transcript'] for p in json.loads((folder/'blind/packets.json').read_text())}
            clips={k['method']:(packets[k['label']],int(grades[k['label']]=='Keep')) for k in json.loads((folder/'key.json').read_text())}
            yield directory,row['login'].casefold(),row['id'],clips


def run(root,reports,target):
    text=lambda p:p['transcript']
    raw=list(archive['load'](root,reports,text))
    seen={r[2] for r in raw}
    test=list(archive['holdout'](root,reports,seen,text))+list(prospective(root))
    assert len({r[2] for r in raw+test})==len(raw+test)
    train=[]
    out=[]
    for batch,ch,vid,clips in raw+test:
        t=time.monotonic()
        vectors=vectorize([c[0] for c in clips.values()])
        data={k:(x,clips[k][1]) for k,x in zip(clips,vectors)}
        ms=round((time.monotonic()-t)*1000)
        if len(train)<len(raw):
            train.append((batch,ch,vid,data))
        out.append((batch,ch,vid,data,ms))
    records=[]
    for i,(batch,ch,vid,clips,ms) in enumerate(out):
        phase='development' if i<len(raw) else 'spike' if batch in ('quality-run','distinct60') else 'viewer'
        pick=decide(clips,direction(train,ch,vid))
        alt='viewer' if 'viewer' in clips else 'alt1'
        records.append(dict(phase=phase,batch=batch,channel=ch,vod=vid,pick=pick,embed_ms=ms,
             fourth=clips['fourth'][1],alternative=clips[alt][1],semantic=clips[pick][1]))
    with target.open('x') as f:
        writer=csv.DictWriter(f,fieldnames=list(records[0]))
        writer.writeheader()
        writer.writerows(records)
    for phase in ('development','viewer','spike'):
        rows=[r for r in records if r['phase']==phase]
        print(phase,len(rows),{k:sum(r[k] for r in rows) for k in ('fourth','alternative','semantic')},
              'swaps',sum(r['pick']!='fourth' for r in rows),'gains',sum(r['semantic']>r['fourth'] for r in rows),
              'losses',sum(r['semantic']<r['fourth'] for r in rows),'max_ms',max(r['embed_ms'] for r in rows))


if __name__=='__main__':
    run(*map(Path,sys.argv[1:]))
