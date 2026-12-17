"""Render a sampled checker session with narration and timed captions, entirely offline."""
import sys,json,subprocess as sp,math,wave,array,os,re
spec=json.load(sys.stdin)
fps=30
rate=24000
def run(*args):
    return sp.run(args,check=True,stdout=sp.PIPE,stderr=sp.PIPE,timeout=100).stdout
root_dir=os.path.dirname(os.path.abspath(__file__))
python=os.path.join(root_dir,'data','narrator','bin','python')
if not os.path.isfile(python):raise RuntimeError('Run bash growth/setup-narrator.sh before rendering')
narration=json.loads(sp.run([python,os.path.join(root_dir,'narrate.py')],input=json.dumps(spec['lines']).encode(),stdout=sp.PIPE,check=True,timeout=180).stdout)
segments=narration.pop('segments')
with wave.open('narration.wav','rb') as source:
    if source.getframerate()!=rate or source.getnchannels()!=1:raise ValueError('Unexpected narration format')
    audio=array.array('h',source.readframes(source.getnframes()))
duration=math.ceil(len(audio)/rate*fps)/fps
if not 15<=duration<=30:raise ValueError('Keep four short lines within 30 seconds')
def wav(name,data):
    with wave.open(name,'wb') as w:
        w.setparams((1,2,rate,0,'NONE','NONE'))
        w.writeframes(data.tobytes())
# Whisper writes timestamps like 28.20 even when three words were spoken.
units='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
def number_words(n):
    if n<20:return [units[n]]
    return ['zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split()[n//10]]+([units[n%10]] if n%10 else [])
matched=total=0
def key(x):return re.sub('[^a-z0-9]','',x.lower())
for scene in segments:
    a,b,line=scene
    tokens=line.split()
    # Narration has exact scene boundaries. Reset the recognizer clock at each cut.
    wav('scene.wav',audio[round(a*rate):round(b*rate)])
    run('ffmpeg','-v','error','-y','-i','scene.wav','-ar','16000','voice.wav')
    run('whisper-cli','-m',spec['model'],'-ng','-t','4','-l','en','-f','voice.wav','-oj','-of','words','-ml','1','-sow')
    words=[]
    for word in json.load(open('words.json'))['transcription']:
        raw=word['text'].strip().rstrip('.,?!')
        parts=[raw]
        if re.fullmatch(r'[0-9]{1,2}(?:[.:][0-9]{2})?',raw):
            expanded=[w for n in re.split('[.:]',raw) for w in number_words(int(n))]
            if ' '.join(expanded) in line.lower():parts=expanded
        start,end=word['offsets']['from'],word['offsets']['to']
        for i,part in enumerate(parts):
            words.append({'text':part,'offsets':{'from':start+(end-start)*i/len(parts)}})
    from difflib import SequenceMatcher
    order=SequenceMatcher(None,list(map(key,tokens)),[key(w['text']) for w in words],autojunk=False)
    anchors={len(tokens):b}
    for i,k,count in order.get_matching_blocks():
        for j in range(count):
            onset=a+words[k+j]['offsets']['from']/1000
            if a<=onset<b and abs(onset-(a+(b-a)*(i+j)/len(tokens)))<.65:
                anchors[i+j]=onset
                matched+=1
    total+=len(tokens)
    anchors.setdefault(0,a)
    starts=[]
    for j in range(len(tokens)):
        left=max(i for i in anchors if i<=j)
        right=min(i for i in anchors if i>j)
        start=anchors[left]+(anchors[right]-anchors[left])*(j-left)/(right-left)
        starts.append(max(a,starts[-1]+.07 if starts else a,min(start,b-.07*(len(tokens)-j))))
    scene.append(starts)
json.dump(dict(narration=narration,duration=duration,alignment=round(matched*100/total),segments=segments),open('timings.json','w'))
# Original arpeggio and cue accents, mixed well below narration.
music=[0.0]*len(audio)
def note(at,hz,length,amp):
    start=round(at*rate)
    for i in range(min(int(length*rate),len(music)-start)):
        t=i/rate
        music[start+i]+=amp*math.sin(t*math.tau*hz)*min(1,100*t)*math.exp(-5*t/length)
for k in range(int(duration*3.2)):
    root=[146.83,174.61,130.81,164.81][(k//8+spec['number'])%4]
    note(k/3.2,root*[2,3,4,3,2,3,5,4][k%8],.65,660)
    if k%2==0:note(k/3.2,root/2,.85,910)
for i,(at,*_) in enumerate(segments):
    note(at,[523.25,659.25,783.99,1046.5][i],.19,1550)
    note(at+.078,[659.25,783.99,1046.5,1318.5][i],.13,920)
wav('mix.wav',array.array('h',(int(max(-32000,min(32000,v+music[j]*.40))) for j,v in enumerate(audio))))
from visuals import renderer
frame=renderer(spec,segments,duration)
frame(.85).save('cover.jpg',quality=94)
# Measure the complete stereo mix before encoding to keep levels consistent between scripts.
target='loudnorm=I=-14:TP=-1.8:LRA=9'
meter=sp.run(['ffmpeg','-hide_banner','-nostdin','-i','mix.wav','-af','aformat=channel_layouts=stereo,'+target+':print_format=json','-f','null','-'],stderr=sp.PIPE,check=True,timeout=45).stderr.decode()
levels=json.loads(meter[meter.rfind('{'):meter.rfind('}')+1])
mix='aformat=channel_layouts=stereo,'+target+':linear=true'+''.join(':measured_'+k+'='+levels['input_'+k] for k in ['i','tp','lra','thresh'])+':offset='+levels['target_offset']
with sp.Popen(['ffmpeg','-v','error','-nostdin','-f','rawvideo','-pix_fmt','rgb24','-s','1080x1920','-r',str(fps),'-i','pipe:0','-i','mix.wav','-af',mix,'-ar','48000','-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart','-c:a','aac','-b:a','160k','video.mp4'],stdin=sp.PIPE) as proc:
    for i in range(round(duration*fps)):proc.stdin.write(frame(i/fps).tobytes())
    proc.stdin.close()
    if proc.wait():raise RuntimeError('Encoding failed')
