"""Render a sampled checker session with narration and timed captions, entirely offline."""
import sys,json,subprocess as sp,math,wave,array,os,re,functools
from PIL import Image,ImageDraw,ImageFont
spec=json.load(sys.stdin)
fps=24
rate=16000
def run(*args):
    return sp.run(args,check=True,stdout=sp.PIPE,stderr=sp.PIPE,timeout=100).stdout
audio=array.array('h',[0])*3200
segments=[]
for line in spec['lines']:
    run('say','-v','Samantha','-r','166','-o','speech.aiff',line)
    samples=array.array('h',run('ffmpeg','-v','error','-i','speech.aiff','-ac','1','-ar','16000','-f','s16le','-'))
    if len(samples)<rate*.45:raise ValueError('Speech synthesis unavailable')
    a=len(audio)/rate
    audio.extend(samples)
    segments.append([a,len(audio)/rate,line])
    audio.extend([0]*max(5600,round(rate*3.8)-len(samples)))
duration=math.ceil(len(audio)/rate*fps)/fps
if not 15<=duration<=30:raise ValueError('Keep four short lines within 30 seconds')
def wav(name,data):
    with wave.open(name,'wb') as w:
        w.setparams((1,2,rate,0,'NONE','NONE'))
        w.writeframes(data.tobytes())
wav('voice.wav',audio)
run('whisper-cli','-m',spec['model'],'-ng','-t','4','-l','en','-f','voice.wav','-oj','-of','words','-ml','1','-sow')
words=json.load(open('words.json'))['transcription']
matched=total=0
def key(x):return re.sub('[^a-z0-9]','',x.lower())
for scene in segments:
    a,b,line=scene
    tokens=line.split()
    starts=[]
    for j,token in enumerate(tokens):
        approx=a+(b-a)*j/len(tokens)
        matches=[w['offsets']['from']/1000 for w in words if key(token)==key(w['text']) and abs(w['offsets']['from']/1000-approx)<.48]
        start=min(matches,key=lambda v:abs(v-approx)) if matches else approx
        starts.append(max(a,starts[-1]+.07 if starts else a,min(start,b-.07*(len(tokens)-j))))
        matched+=bool(matches)
        total+=1
    scene.append(starts)
json.dump(dict(duration=duration,alignment=round(matched*100/total),segments=segments),open('timings.json','w'))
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
for a,*_ in segments:
    note(a-.08,740,.15,1350);note(a,988,.19,1000)
wav('mix.wav',array.array('h',(int(max(-32000,min(32000,v+music[j]))) for j,v in enumerate(audio))))
mint=['#65ffca','#ffbd70','#c6a7ff','#8edfff','#ff9aaf'][spec['seriesId']]
white='#f9fbff'
bg=Image.new('RGB',(1080,1920),'#090d19')
d=ImageDraw.Draw(bg)
for y in range(1920):
    m=math.exp(-((y-920)/500)**2)
    d.line((0,y,1080,y),fill=(int(9+18*m),int(13+24*m),int(25+38*m)))
for x in range(0,1080,42):
    for y in range(0,1920,42):d.ellipse((x,y,x+2,y+2),'#293344')
@functools.lru_cache(None)
def font(size):
    return ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial Black.ttf',size)
def text(x,y,st,size,col=white,limit=866,anchor='lm'):
    while font(size).getlength(st)>limit:size-=1
    d.text((x,y),st,font=font(size),fill=col,anchor=anchor)
def box(x,y,w,h,col,r=18):d.rounded_rectangle((x,y,x+w,y+h),r,fill=col)
def ease(v):return 1-(1-min(1,max(0,v)))**3
panels=[]
for which in spec['panels']:
    im=Image.open(os.path.join(spec['screens'],spec['sample']+str(which)+'.png')).convert('RGB')
    panels.append(im.crop((0,0,1000,705 if which=='plot' else 735 if which=='input' else 498)))
def frame(t):
    global d
    im=bg.copy();d=ImageDraw.Draw(im)
    n=max([j for j,v in enumerate(segments) if v[0]<=t+.1] or [0])
    a,b,line,times=segments[n]
    u=max(0,t-a+.1)
    for j,h in enumerate((22,45,70,38,18)):box(82+j*14,175-h/2,9,h,mint,4)
    text(170,175,'ClipSpike',46)
    text(937,175,spec['series'].upper(),27,mint,460,'rm')
    head=spec['heads'][n]
    for j,h in enumerate(head.split('|')):
        text(80,337+107*j+24*(1-ease(5*u)),h,96,mint if j else white)
    text(84,570,'SAMPLE   /   '+spec['sample'].upper(),28,'#c4cbdd')
    text(939,570,'0'+str(n+1)+'   /   04',27,mint,200,'rm')
    src=panels[n]
    w=858+int(34*ease(u/3))
    h=round(src.height*w/src.width)
    x=516-w//2;y=956-h//2+int(42*(1-ease(5*u)))
    box(x-5,y-5,w+10,h+10,mint,27)
    mask=Image.new('L',(w,h));ImageDraw.Draw(mask).rounded_rectangle((0,0,w-1,h-1),23,fill=255)
    im.paste(src.resize((w,h),Image.Resampling.BILINEAR),(x,y),mask)
    which=spec['panels'][n]
    px,py=(spec['point'],.46) if which=='plot' else (.29,.47) if which=='input' else (.57,.74)
    cx=x+w*(px+(.83-px)*(1-ease(u/1.4)))
    cy=y+h*(py+(.9-py)*(1-ease(u/1.4)))
    if 1.35<u<2.05:
        r=18+48*(u-1.35)
        d.ellipse((cx-r,cy-r,cx+r,cy+r),outline='#7131ed',width=6)
    d.polygon([(cx,cy),(cx+12,62+cy),(cx+27,46+cy),(cx+45,74+cy),(cx+57,66+cy),(cx+40,39+cy),(cx+62,35+cy)],fill='#151126',outline=white,width=3)
    tokens=line.split()
    idx=max([j for j,v in enumerate(times) if v<=t] or [0])
    j=idx//4*4
    group=tokens[j:j+4]
    size=59
    while sum(font(size).getlength(w)+18 for w in group)>850:size-=1
    xx=515-sum(font(size).getlength(w)+18 for w in group)/2
    for k,word in enumerate(group):
        text(xx,1390,word,size,mint if k+j==idx else white)
        xx+=font(size).getlength(word)+18
    box(82,1485,852,7,'#3d4860',3)
    box(82,1485,max(7,int(852*t/duration)),7,mint,3)
    text(82,1575,'clipspike.com',54,mint)
    text(934,1575,'FREE VOD CHECKER',26,white,362,'rm')
    return im
frame(.85).save('cover.jpg',quality=94)
with sp.Popen(['ffmpeg','-v','error','-nostdin','-f','rawvideo','-pix_fmt','rgb24','-s','1080x1920','-r','24','-i','pipe:0','-i','mix.wav','-af','loudnorm=I=-16:TP=-1.5:LRA=9','-ar','48000','-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart','-c:a','aac','-b:a','160k','video.mp4'],stdin=sp.PIPE) as proc:
    for i in range(round(duration*fps)):proc.stdin.write(frame(i/fps).tobytes())
    proc.stdin.close()
    if proc.wait():raise RuntimeError('Encoding failed')
