"""Post-hoc sensitivity analysis for reviewed pairs. Zero human labels."""
import csv,sys
from pathlib import Path
from collections import Counter

# Decisions from manually comparing the overlapping fixed transcripts.
overlaps={
    "2950769606":"unclear", # same reaction, trigger not transcribed in fixed
    "2952951261":"repeat", # same account reveal
    "2948445459":"repeat", # mouse punchline already in fixed interval
    "2952300134":"setup added", # actor and character connection missing in fixed
}

def audit(folder,output):
    rows=[]
    for name in ("editorial-fresh60","editorial-viewer53","laughter-fresh51"):
        with (folder/f"ClipSpike-{name}.csv").open() as stream:
            for r in csv.DictReader(stream):
                if r["status"]!="scored":continue
                tag="no keeper"
                if r["fourth_grade"]=="Keep":
                    tag=overlaps[r["id"]] if float(r["overlap"])>0 else "distinct"
                covered=r["peakCovered"]=="True"
                model=r["pick"]
                source=r.get("source","laughter")
                row=dict(cohort=name,id=r["id"],source=source,covered=covered,review=tag,
                         fourth_grade=r["fourth_grade"],alternative_grade=r["alt1_grade"],
                         fourth="fourth",independent=model,alternative="alt1",
                         coverage="alt1" if covered else "fourth",
                         combined="alt1" if covered else model)
                rows.append(row)
    assert len(set(r["id"] for r in rows))==len(rows)
    with output.open("x") as f:
        w=csv.DictWriter(f,fieldnames=rows[0])
        w.writeheader()
        w.writerows(rows)
    for policy in ("fourth","independent","alternative","coverage","combined"):
        totals=Counter("new" if r[policy]=="alt1" and r["alternative_grade"]=="Keep" else
                       r["review"] if r[policy]=="fourth" else "no keeper" for r in rows)
        print(policy,totals)
if __name__=="__main__":audit(*map(Path,sys.argv[1:]))
