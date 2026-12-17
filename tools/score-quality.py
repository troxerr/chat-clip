import sys, json, math, runpy
from pathlib import Path

model=runpy.run_path(str(Path(__file__).with_name('learn-clip-quality.py')))


def score(m,x):
    z=m['bias']+sum(w*max(-3,min(3,(v-a)/b)) for w,v,a,b in zip(m['weights'],x,m['mu'],m['sd']))
    return 1/(1+math.exp(-z))


if __name__=='__main__':
    root=Path(sys.argv[2])
    if sys.argv[1]=='freeze':
        rows=list(model['load'](Path(sys.argv[3]),Path(sys.argv[4])))
        pool=json.loads((root/'pool.json').read_text())
        weights={}
        for r in pool:
            ch=r['login'].casefold()
            assert all(v!=r['id'] for _,_,v,_ in rows)
            train=[c for _,name,_,c in rows if name!=ch]
            weights[ch]=model['fit'](train,export=True)
            check=model['fit'](train)
            for clips in train:
                for x,y in clips.values():
                    assert abs(check(x)-score(weights[ch],x))<1e-10
        with (root/'weights.json').open('x') as out:
            json.dump(weights,out)
    else:
        w=json.loads((root/'weights.json').read_text())[sys.argv[1].casefold()]
        d=Path(sys.argv[3])
        packets=json.loads((d/'blind/packets.json').read_text())
        if any(not p['frame'] or not (p['transcript'] or '').strip() for p in packets):
            raise ValueError('missing evidence')
        print(json.dumps({p['label']:score(w,model['features'](p)) for p in packets}))
