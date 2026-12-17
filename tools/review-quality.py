"""Shuffle fresh quality comparisons and later join frozen grades to the key."""
from pathlib import Path
import csv, json, secrets, sys
from PIL import Image

root=Path(sys.argv[1])
rows=list(map(json.loads,(root/'timings.jsonl').read_text().splitlines()))
assert len(rows)==len({r['id'] for r in rows})==len(json.loads((root/'pool.json').read_text()))
packets={}
lookup={}
for r in rows:
    if r['status']!='scored':
        continue
    assert r['complete'] and r['fixed']
    d=root/r['id']
    for p in json.loads((d/'blind/packets.json').read_text()):
        assert p['label'] not in packets
        packets[p['label']]=p
    for k in json.loads((d/'key.json').read_text()):
        lookup[r['id'],k['method']]=k['label']
order=root/'order.json'
if sys.argv[2]=='blind':
    ids=list(packets)
    secrets.SystemRandom().shuffle(ids)
    with order.open('x') as f:
        json.dump(ids,f)
    for i in range(0,len(ids),6):
        sheet=Image.new('RGB',(1024,648))
        lines=[]
        for j,label in enumerate(ids[i:i+6]):
            p=packets[label]
            sheet.paste(Image.open(p['frame']).resize((512,216)),(j%2*512,j//2*216))
            lines.append(str(i+j)+' '+' '.join(p['transcript'].split()))
        sheet.save(root/f'{i}.jpg')
        (root/f'{i}.txt').write_text('\n'.join(lines))
    print(len(ids))
else:
    ids=json.loads(order.read_text())
    grades=(root/'grades.txt').read_text().split()
    assert len(ids)==len(grades)==len(packets) and set(ids)==set(packets)
    assert set(grades)<={'Keep','Skip','Borderline'}
    marks=dict(zip(ids,grades))
    for r in rows:
        r['under_70s']=r['ms']<70000
        if r['status'] in ('scan','no fourth','incomplete','no viewer window','lookup'):
            r['pick']=''
        if r['status']=='scan':
            r['status']='scan error'
        if r['status']!='scored':
            continue
        for role in ('fourth','alt1'):
            r[role+'_grade']=marks[lookup[r['id'],role]]
        r['model_grade']=r[r['pick']+'_grade']
        r['viewer_first_grade']=r['alt1_grade'] if r.get('source')=='viewer' else r['fourth_grade']
        if 'overlap' in r:
            r['overlap_rule_grade']=r['alt1_grade'] if r['overlap']>0 else r['fourth_grade']
    with Path(sys.argv[2]).open('x') as f:
        w=csv.DictWriter(f,fieldnames=list(dict.fromkeys(k for r in rows for k in r)))
        w.writeheader()
        w.writerows(rows)
