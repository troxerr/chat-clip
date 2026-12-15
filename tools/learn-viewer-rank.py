"""Offline pairwise logistic ranking with channel-held-out predictions."""
import csv
import json
import math
import statistics
import sys
from pathlib import Path


def features(s):
    words = set(s['keywords'])
    return [math.log1p(s[k]) for k in ('score', 'clipRequests', 'chattersPerMinute', 'messagesPerMinute')] + [
        (s['end'] - s['start']) / 10, len(words),
        len(words.intersection({'LOL', 'KEKW', 'LUL', 'OMEGALUL', 'LMAO', 'LMFAO', 'HAHA', 'WTF'}))]


def match(s, c):
    shared = min(s['end'], c['end']) - max(s['start'], c['start'])
    return shared >= .5 * min(s['end']-s['start'], c['end']-c['start'])


def examples(row, clips):
    spikes = row['spikes']
    columns = list(zip(*map(features, spikes)))
    scaled = []
    for col in columns:
        mu, sd = statistics.mean(col), statistics.pstdev(col)
        scaled.append([(x-mu)/(sd or 1) for x in col])
    return [(x, any(match(s, c) for c in clips)) for x, s in zip(zip(*scaled), spikes)]


def differences(rows, held):
    for login, data in rows:
        if login.casefold() == held.casefold():
            continue
        pairs = [[a-b for a,b in zip(x,y)] for x,hit in data if hit for y,other in data if not other]
        if pairs:
            yield pairs


def dot(a,b):
    return sum(x*y for x,y in zip(a,b))


def fit(groups):
    w = [0.] * 7
    for _ in range(100):
        gradient = [-.15*v for v in w]
        for group in groups:
            for diff in group:
                factor = 1/(1+math.exp(dot(w,diff)))/len(group)/len(groups)
                for j,d in enumerate(diff):
                    gradient[j] += d*factor
        w = [v+.15*g for v,g in zip(w,gradient)]
    return w


def main(folder, output):
    def read(name):
        return [json.loads(s) for s in (folder/name).read_text().splitlines()]
    clips = {r['id']:r['clips'] for r in read('viewers') if not r.get('error')}
    trained, cases = [], []
    for source in ('centered','scans.jsonl'):
        rows = read(source)
        print(source, len(rows), sum(bool(r.get('complete')) for r in rows), sum(r['ms']<70000 for r in rows))
        for row in rows:
            if not row.get('complete') or row['id'] not in clips:
                continue
            assert row['fixed'] == row['spikes'][:3]
            data = examples(row, clips[row['id']])
            if source == 'centered':
                trained.append((row['login'],data))
            if len(data) >= 4:
                cases.append((source,row,data))
    print('informative windows',len(list(differences(trained,''))))
    out = []
    for source,row,data in cases:
        groups = list(differences(trained,row['login']))
        if not groups:
            raise ValueError('no training windows')
        weights = fit(groups)
        choices = [i for i,s in enumerate(row['spikes']) if i>=3 and
                   all(s['start']>=t['end'] or s['end']<=t['start'] for t in row['fixed'])]
        pick = max(choices,key=lambda i:dot(weights,data[i][0])) if 3 in choices else 3
        out.append(dict(source=source,channel=row['login'],vod=row['id'],start=row.get('start',1800),
                        baseline=int(data[3][1]),rank=pick+1,model=int(data[pick][1]),
                        possible=int(any(data[i][1] for i in choices)),training=len(groups)))
    for src in ('centered','scans.jsonl'):
        group = [r for r in out if r['source']==src]
        print(src,len(group),{k:sum(r[k] for r in group) for k in ('baseline','model','possible')},
              'changes',[(r['channel'],r['rank'],r['baseline'],r['model']) for r in group if r['rank']!=4])
    with output.open('x') as f:
        writer = csv.DictWriter(f,fieldnames=out[0])
        writer.writeheader()
        writer.writerows(out)


if __name__ == '__main__':
    main(Path(sys.argv[1]),Path(sys.argv[2]))
