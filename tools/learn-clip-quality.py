"""Offline replay of archived blind packets. Requires Pillow."""
import csv
import json
import math
import re
import sys
from pathlib import Path
from statistics import mean, pstdev
from PIL import Image, ImageChops, ImageStat


def features(packet):
    text = packet['transcript'].lower()
    words = re.findall(r"[a-z']+", text)
    size = max(1, len(words))
    speech = [len(words)/packet['duration'], len(set(words))/size,
              (text.count('?')+text.count('!'))/size,
              sum(w in {'wow','oh','no','yes','god','wait','holy','what','crazy','insane','finally','won','win'} for w in words)/size,
              sum(a == b for a,b in zip(words,words[1:]))/size]
    with Image.open(packet['frame']) as sheet:
        assert sheet.size in ((1024,432),(768,288))
        img = sheet.convert('L').resize((sheet.width//4,sheet.height//4))
    tiles = [img.crop((x,y,x+64,y+36)) for y in range(0,img.height,36) for x in range(0,img.width,64)]
    motion = [ImageStat.Stat(ImageChops.difference(a,b)).mean[0] for a,b in zip(tiles,tiles[1:])]
    return speech + [mean(motion), max(motion), pstdev(motion),
                     mean(ImageStat.Stat(tile).stddev[0] for tile in tiles)]


def load(root, reports, extract=features):
    for batch, dirs in [('unfiltered-shortlist-benchmark',['unfiltered','unfiltered-extra']),
                        ('mac-viewer-holdout',['beta-holdout']),
                        ('permissive-viewer-benchmark',['permissive-viewer'])]:
        lookup = {}
        for folder in dirs:
            d = root/('clipspike-'+folder)
            packets = {p['label']:p for p in json.loads((d/'blind/packets.json').read_text())}
            if folder == 'permissive-viewer':
                continue
            for k in json.loads((d/'key.json').read_text()):
                lookup[k['id'],k['method']] = (k,packets[k['label']])
        with (reports/('clipspike-'+batch+'.csv')).open() as f:
            for r in csv.DictReader(f):
                clips = {}
                for role in ('fourth','viewer','reaction'):
                    grade = r.get(role+'_grade',r.get(role+'_rating'))
                    if not grade:
                        continue
                    if batch.startswith('permissive'):
                        p = packets[r[role+'_blind_id']]
                    else:
                        k,p = lookup[r['vod'],role]
                        assert k['start']==float(r[role+'_start']) and k['end']==float(r[role+'_end'])
                    assert grade in ('Keeper','Skip','Borderline')
                    clips[role] = (extract(p),int(grade=='Keeper'))
                if 'fourth' in clips and 'viewer' in clips:
                    yield batch,r['channel'].casefold(),r['vod'],clips


def fit(train, export=False):
    # Equal weight per broadcast, with ridge shrinkage and train-only scaling.
    X = [(x,y,1/len(c)) for c in train for x,y in c.values()]
    cols = list(zip(*(x for x,y,w in X)))
    mu = list(map(mean,cols))
    sd = [max(1e-6,pstdev(c)) for c in cols]
    def scale(x):
        return [max(-3,min(3,(v-m)/s)) for v,m,s in zip(x,mu,sd)]
    data = [(scale(x),y,w/len(train)) for x,y,w in X]
    rate = sum(y*w for x,y,w in data)
    bias = math.log(rate/(1-rate))
    weights = [0.]*len(cols)
    def prob(x):
        return 1/(1+math.exp(-bias-sum(a*b for a,b in zip(x,weights))))
    for _ in range(80):
        error = [(y-prob(x))*w for x,y,w in data]
        bias += .3*sum(error)
        for i in range(len(cols)):
            weights[i] += .3*(sum(x[i]*e for (x,y,w),e in zip(data,error))-.15*weights[i])
    if export:
        return dict(mu=mu,sd=sd,bias=bias,weights=weights)
    return lambda x: prob(scale(x))


def holdout(root,reports,seen,extract=features):
    for folder,name in [('15min-fresh-batch','fresh-15-minute-viewer-beta'),
                        ('15min-fresh-extension','fresh-15-minute-viewer-beta-round-2'),
                        ('live20','live-20-dec13'),('live30min','live-30min-dec13')]:
        d = root/('clipspike-'+folder)
        packets = {p['label']:p for p in json.loads((d/'blind/packets.json').read_text())}
        lookup = {(k['id'],k['method']):k for k in json.loads((d/'key.json').read_text())}
        with (reports/('clipspike-'+name+'.csv')).open() as f:
            for row in csv.DictReader(f):
                vod = row['vod_id']
                if vod in seen or row['complete_chat']!='true' or not row['viewer_grade']:
                    continue
                clips = {}
                for role in ('fourth','viewer'):
                    key = lookup[vod,role]
                    if role=='fourth':
                        assert key['start']==float(row['fourth_timestamp_seconds'])
                    label = row[role+'_grade']
                    assert label in ('Keep','Borderline','Skip')
                    clips[role]=(extract(packets[key['label']]),int(label=='Keep'))
                seen.add(vod)
                yield folder,row['streamer'].casefold(),vod,clips


def evaluate(rows, test=None):
    result = []
    for batch,channel,vod,clips in rows if test is None else test:
        train = [c for _,ch,v,c in rows if ch!=channel and v!=vod]
        score = fit(train)
        p = {role:score(x) for role,(x,y) in clips.items()}
        best = max(p,key=p.get)
        pick = best if p[best]-p['fourth']>=.10 else 'fourth'
        result.append(dict(batch=batch,channel=channel,vod=vod,train=len(train),pick=pick,
            fourth=clips['fourth'][1],viewer=clips['viewer'][1],model=clips[pick][1],
            possible=max(y for x,y in clips.values()),**{'p_'+k:round(p.get(k,0),4) if k in p else '' for k in ['fourth','viewer','reaction']}))
    return result


if __name__=='__main__':
    rows = list(load(Path(sys.argv[1]),Path(sys.argv[2])))
    print(len(rows),len({v for _,_,v,c in rows}),len({ch for _,ch,_,c in rows}))
    if '--holdout' in sys.argv:
        results = evaluate(rows,holdout(Path(sys.argv[1]),Path(sys.argv[2]),{v for _,_,v,_ in rows}))
    else:
        results = evaluate(rows)
    for group in sorted({r['batch'] for r in results}|{'all'}):
        sample = [r for r in results if group=='all' or r['batch']==group]
        print(group,len(sample),{k:sum(r[k] for r in sample) for k in ['fourth','viewer','model','possible']},
              'swaps',sum(r['pick']!='fourth' for r in sample),
              'gain',sum(r['model']>r['fourth'] for r in sample),'loss',sum(r['model']<r['fourth'] for r in sample))
    with Path(sys.argv[3]).open('x') as f:
        w=csv.DictWriter(f,fieldnames=list(results[0]))
        w.writeheader()
        w.writerows(results)
