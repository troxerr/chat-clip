"""Fixed contrastive MiniLM descriptions for archived English Twitch transcripts."""
import csv
import json
import math
import runpy
import sys
import time
from pathlib import Path
from statistics import median

semantic = runpy.run_path(str(Path(__file__).with_name('semantic-quality.py')))
strong = [
    "A player wins the round with a last second comeback against impossible odds.",
    "An overconfident prediction immediately backfires and everyone bursts out laughing.",
    "An absurd joke has a surprising punchline and a hilarious reaction.",
    "A streamer suddenly realizes they made an embarrassing mistake.",
    "A shocking reveal or unexpected announcement makes the crowd erupt.",
    "A player pulls off a difficult trick and celebrates a personal best.",
    "A terrifying jump scare catches the streamer completely off guard.",
    "A teammate accidentally ruins the plan and the group reacts in disbelief."
]
weak = [
    "Explaining game mechanics, item stats, controls and strategy.",
    "Troubleshooting a technical problem and waiting for the game to load.",
    "Chatting about plans for the next stream and what to play.",
    "Routine team communication and instructions during a match.",
    "Thanking viewers for subscriptions and reading chat messages.",
    "Discussing opinions on a new patch, game trailer or character.",
    "A casual conversation about daily life with no resolution.",
    "Background music, silence and disconnected fragments of speech."
]


def spans(text):
    words=text.split()
    if len(words)<=48:
        return [text]
    # Overlapping local evidence prevents a long lead-in hiding a short payoff.
    starts=sorted(set(range(0,len(words)-47,24))|{len(words)-48})
    return [' '.join(words[i:i+48]) for i in starts]


def score(vectors, anchors):
    def contrast(v):
        sims=[sum(a*b for a,b in zip(v,x,strict=True)) for x in anchors]
        return max(sims[:len(strong)])-max(sims[len(strong):])
    return max(map(contrast,vectors))


def choose(scores):
    if not all(math.isfinite(s) for s in scores.values()):
        return 'fourth'
    best=max(['fourth']+sorted(set(scores)-{'fourth'}),key=scores.get)
    return best if scores[best]>0 and scores[best]-scores['fourth']>=.05 else 'fourth'


def slate(root):
    d=root/'clipspike-listwise'
    grades=dict(zip(json.loads((d/'order.json').read_text()),
                    [s.split('\t')[0] for s in (d/'grades.tsv').read_text().splitlines()],strict=True))
    packets={p['label']:p['transcript'] for p in json.loads((d/'blind/packets.json').read_text())}
    keys=json.loads((d/'key.json').read_text())
    for r in map(json.loads,(d/'scans.jsonl').read_text().splitlines()):
        clips={k['method']:(packets[k['label']],int(grades[k['label']]=='Keep'))
               for k in keys if k['id']==r['id']}
        if len(clips)>1:
            assert r['complete'] and r['fixed']==r['spikes'][:3]
            yield 'slate',r['login'],r['id'],clips


def run(root,reports,output,phase):
    archive=semantic['archive']
    text=lambda p:p['transcript']
    dev=list(archive['load'](root,reports,text))
    if phase=='dev':
        rows=dev
    elif phase=='slate':
        rows=list(slate(root))
        assert not {x[2] for x in rows}.intersection(x[2] for x in dev)
    elif phase=='test':
        rows=list(archive['holdout'](root,reports,{x[2] for x in dev},text))+list(semantic['prospective'](root))
        assert not {x[2] for x in rows}.intersection(x[2] for x in dev)
    else:
        raise ValueError(phase)
    assert len({x[2] for x in rows})==len(rows)
    embed=semantic['vectorize']
    anchors=embed(strong+weak)
    out=[]
    for batch,ch,vid,clips in rows:
        t=time.monotonic()
        chunks={k:spans(v[0]) for k,v in clips.items()}
        vectors=iter(embed([s for group in chunks.values() for s in group]))
        scores={k:score([next(vectors) for _ in group],anchors) for k,group in chunks.items()}
        pick=choose(scores)
        alt='viewer' if 'viewer' in clips else 'alt1'
        out.append(dict(batch=batch,channel=ch,vod=vid,pick=pick,ms=round((time.monotonic()-t)*1000),
                        fourth=clips['fourth'][1],alternative=clips[alt][1],model=clips[pick][1],
                        fourth_score=round(scores['fourth'],4),alternative_score=round(scores[alt],4),
                        reaction_score=round(scores['reaction'],4) if 'reaction' in scores else ''))
    with output.open('x') as f:
        writer=csv.DictWriter(f,fieldnames=list(out[0]))
        writer.writeheader()
        writer.writerows(out)
    print(len(rows),{k:sum(r[k] for r in out) for k in ('fourth','alternative','model')},
          'swaps',sum(r['pick']!='fourth' for r in out),'gains',sum(r['model']>r['fourth'] for r in out),
          'losses',sum(r['model']<r['fourth'] for r in out),'median ms',median(r['ms'] for r in out))


if __name__=='__main__':
    run(*map(Path,sys.argv[1:4]),sys.argv[4])
