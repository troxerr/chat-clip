import json,csv,runpy
from pathlib import Path
audit=runpy.run_path('tools/audit-keep.py')['audit']
import sys
first,grades_file,d=map(Path,sys.argv[1:])
rows=[]
for file,grades,idkey,label in [(first,grades_file,'vod','fourth'),(d/'scans.jsonl',d/'report.csv','vod','grade_4')]:
 scans={r['id']:r for r in map(json.loads,open(file))}
 for g in csv.DictReader(open(grades)):
  if not g[label]:continue
  s=scans[g[idkey]]
  c=s.get('fourth') or s['spikes'][3]
  assert float(g.get('fourth_start',g.get('start_4')))==c['start']
  assert s.get('complete',s.get('incomplete')==False)
  rows.append(dict(c,channel=s['login'],vod=s['id'],scan='15m',duration=c['end']-c['start'],thirdScore=s['spikes'][2]['score'],decision='keep' if g[label]=='Keep' else 'skip',grade=g[label]))
assert len(set(r['vod'] for r in rows))==len(rows)
print(len(set(r['channel'] for r in rows)))
for sample in [rows,[r for r in rows if r['grade']!='Borderline']]:print(audit(sample,True))
