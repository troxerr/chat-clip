"""Offline feedback audit. Read a JSON array from stdin. Never print individual records."""
import json
import math
import sys
from collections import defaultdict
from statistics import mean

FIELDS = ('score','chattersPerMinute','clipRequests','duration','thirdScore')


def signature(row):
    scan = row['scan']
    values = tuple(row[k] for k in FIELDS)
    if scan not in ('standard','15m') or any(type(x) not in (float,int) or
            not math.isfinite(x) or x < 0 for x in values) or row['duration'] <= 0:
        raise ValueError('invalid features')
    return (scan, *values)


def features(key):
    return (float(key[0]=='15m'), *(math.log1p(x) for x in key[1:]))


def predict(train, key):
    # Each signature gets one vote, averaging conflicting ratings.
    y = list(train.values())
    base = (sum(y)+1)/(len(y)+2)
    cols = list(zip(*(features(k) for k in train)))
    mu = [mean(c) for c in cols]
    sd = [max(.1, math.sqrt(mean((x-m)**2 for x in c))) for c,m in zip(cols,mu)]
    def scale(k):
        return [(x-m)/s for x,m,s in zip(features(k),mu,sd)]
    X = [scale(k) for k in train]
    w = [0.] * len(cols)
    intercept = math.log(base/(1-base))
    def probability(x):
        z = intercept + sum(a*b for a,b in zip(x,w))
        return 1/(1+math.exp(-max(-40,min(40,z))))
    for _ in range(80):
        errors = [label-probability(x) for x,label in zip(X,y)]
        for i,col in enumerate(zip(*X)):
            w[i] += .25*(sum(a*b for a,b in zip(errors,col))/len(y)-.25*w[i])
    return base, probability(scale(key))


def audit(rows, channel=False):
    groups, owners = defaultdict(list), defaultdict(set)
    for r in rows:
        key = signature(r)
        if r['decision'] not in ('keep','skip'):
            raise ValueError('invalid decision')
        groups[key].append(int(r['decision']=='keep'))
        if channel:
            owners[key].add(r['channel'].casefold())
    result = dict(ratings=len(rows),keeps=sum(map(sum,groups.values())),
                  signatures=len(groups),conflicts=sum(len(set(v))>1 for v in groups.values()))
    if len(groups)<3 or result['keeps'] in (0,len(rows)):
        return result
    labels = {k:mean(v) for k,v in groups.items()}
    errors = []
    for key,target in labels.items():
        train = {k:v for k,v in labels.items() if k!=key and owners[k].isdisjoint(owners[key])}
        if not train or len(set(train.values()))<2:
            return result
        errors.append([(p-target)**2 for p in predict(train,key)])
    result['prior_mse'],result['model_mse'] = map(mean,zip(*errors))
    return result


if __name__=='__main__':
    print(json.dumps(audit(json.load(sys.stdin)),indent=2))
