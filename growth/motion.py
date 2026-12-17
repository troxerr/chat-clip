"""Local vertical motion graphics. All example chat and music are synthesized."""
import json, math, sys, subprocess, wave, array, tempfile, os
from functools import lru_cache
from PIL import Image,ImageDraw,ImageFont
sin,exp,pi=math.sin,math.exp,math.pi
spec=json.load(sys.stdin)
index=spec['index']
mode=index%3
lavender='#BF94FF'
brand='#A970FF'
tw='#9146FF'
white='#FAFAFF'
muted='#B9AFD2'
bg=Image.new('RGB',(720,1280))
base=ImageDraw.Draw(bg)
for y in range(1280):
    f=exp(-((y-700)/410)**2)
    base.line((0,y,720,y),fill=(int(14+f*26),int(9+f*8),int(24+f*42)))
for x in range(0,720,36):
    for y in range(450,960,36): base.point((x,y),'#4A3B6E')
@lru_cache(None)
def font(size,bold):
    return ImageFont.truetype('/System/Library/Fonts/Supplemental/Arial '+('Black' if bold else 'Bold')+'.ttf',size)
def label(x,y,text,size,color=white,bold=False,anchor='lm',limit=570):
    while font(size,bold).getlength(text)>limit: size-=1
    d.text((x,y),text,font=font(size,bold),anchor=anchor,fill=color)
def box(x,y,w,h,color,r=18):
    d.rounded_rectangle((x,y,x+w,y+h),radius=r,fill=color)
def ease(x):return 1-(1-min(1,max(0,x)))**3
def stamp(s):return '%02d:%02d'%(s//60,s%60)
peak=spec['peak']
def graph(t,phase):
    box(48,480,578,370,'#1F1637',28)
    label(76,528,'CHAT ACTIVITY',21,muted)
    label(599,528,stamp(peak),32,lavender,True,'rm')
    for y in (600,660,720,780):d.line((76,y,599,y),fill='#3A2D5C')
    center=39+index%5
    cursor=round(center*ease(t/2.8))
    if mode==1 and phase>=1: cursor-=round(10*ease((t-3.75)/1.5))
    for i in range(58):
        h=13+abs(15*sin(i*2.1+index)+9*sin(i*.52))+68*exp(-((i-13)/3)**2)+166*exp(-((i-center)/2.6)**2)
        h*=ease((t-i*.014)*2)
        x=78+i*9
        box(x,780-h,5,h,tw if i<=cursor else '#5B4C82',2)
    x=80+cursor*9
    d.line((x,566,x,788),fill=white,width=2)
    d.polygon([(x-8,563),(x+8,563),(x,574)],fill=white)
    if cursor>9:label(76,815,stamp(peak-center),20,muted)
    label(598,815,stamp(peak+57-center),20,muted,False,'rm')
    label(x,815,stamp(peak+cursor-center),22,white,False,'mm')
def frame(t):
    global d
    im=bg.copy()
    d=ImageDraw.Draw(im)
    phase=int(t/3.75)
    local=t%3.75
    for i,h in enumerate([15,33,53,26,13]):
        h+=6*sin(10*t+i)
        box(53+10*i,98-h/2,6,h,tw,3)
    label(117,97,'ClipSpike',33,brand,True)
    label(620,99,'VOD TIP   /   %02d'%(index+1),19,lavender,False,'rm')
    lines=spec['lines'][phase]
    for j,line in enumerate(lines):
        label(51,300+82*j+round(35*(1-ease((local-.08*j)*3))),line,69,lavender if not j else brand,True)
    if mode==2 and phase<2:
        for i,(name,msg) in enumerate(spec['chat']):
            progress=ease((t-i*.56)*3)
            if progress==0:continue
            if phase==0: msg=['wait what','NO WAY','look at chat','what happened?'][i]
            y=477+i*91+int((1-progress)*35)
            box(48,y,574,77,'#241A3E')
            label(71,y+39,name,22,[lavender,'#D7BDFF','#A970FF',lavender][i])
            label(220,y+39,msg,27,white,False,'lm',370)
    elif phase==2 and mode!=2:
        for i,part in enumerate(spec['steps']):
            offset=round(55*(1-ease((local-i*.32)*3)))
            y=488+i*120
            box(48+offset,y,563,102,'#241A3E')
            active=i<=int(local/.85)
            label(75+offset,y+51,'0'+str(i+1),27,lavender if active else muted,True)
            label(148+offset,y+51,part,33,white if active else muted,False,'lm',440)
    else:graph(t,phase)
    label(53,897,'ILLUSTRATIVE EXAMPLE',18,muted)
    label(53,985,'clipspike.com' if phase==3 else spec['tag'],44 if phase==3 else 28,brand,True)
    for i in range(4):
        box(53+i*143,1067,132,6,'#3C2F5F',3)
        if i<=phase:box(53+i*143,1067,132*(1 if i<phase else local/3.75),6,tw,3)
    return im.tobytes()

def score(path):
    rate=44100
    audio=array.array('f',[0])*(15*rate)
    def note(start,freq,dur,amp,kind):
        for n in range(min(int(dur*rate),len(audio)-round(start*rate))):
            t=n/rate
            a=2*pi*freq*t
            v=sin(a+10*(1-exp(-t*50))) if kind=='kick' else (sin(a)+.23*sin(2*a)+.09*sin(3*a))*min(1,t*180)
            audio[round(start*rate)+n]+=amp*v*exp(-5*t/dur)
    for beat in range(24):
        time=beat*.625
        root=[146.83,174.61,130.81,164.81][(beat//6+index)%4]
        if beat%3!=2:note(time,52,.39,.33,'kick')
        if beat%2==0:note(time,root/2,1.2,.25,'bass')
        for j in range(2):
            step=[0,7,12,15,19,12,7,15][(beat*2+j+index*2)%8]
            if (beat+j)%4!=3:note(time+j*.3125,root*2*2**(step/12),.66,.13,'pluck')
    with wave.open(path,'wb') as w:
        w.setparams((1,2,rate,0,'NONE','NONE'))
        w.writeframes(array.array('h',(int(30000*v*min(1,(len(audio)-i)/18000)) for i,v in enumerate(audio))).tobytes())
with tempfile.TemporaryDirectory() as tmp:
    path=os.path.join(tmp,'music.wav')
    score(path)
    with subprocess.Popen(['ffmpeg','-nostdin','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s','720x1280','-r','24','-i','pipe:0','-i',path,'-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart','-c:a','aac','-b:a','128k',sys.argv[1]],stdin=subprocess.PIPE) as proc:
        for frame_id in range(360):proc.stdin.write(frame(frame_id/24))
        proc.stdin.close()
        if proc.wait():raise RuntimeError('Encoding failed')
