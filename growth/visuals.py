"""Procedural, time-based vertical video graphics. All artwork is drawn locally."""
from PIL import Image, ImageDraw, ImageFont
from functools import lru_cache
import math,random,os,re
from math import sin,cos,pi

W,H=1080,1920
purple='#9146ff'
lilac='#c89aff'
ink='#10091f'
mint='#58ffcf'
gold='#ffda59'
pink='#ff639f'
white='#fffaff'
colors=(gold,mint,pink)

@lru_cache(None)
def font(size,face):
    return ImageFont.truetype('/System/Library/Fonts/Supplemental/'+face+'.ttf',size)

def label(d,x,y,s,size,c=white,w=860,face='Arial Black',anchor='mm',stroke=0):
    f=font(size,face)
    if f.getlength(s)>w:
        f=font(max(10,int(size*w/f.getlength(s))),face)
    d.text((x,y),s,font=f,fill=c,anchor=anchor,stroke_width=stroke,stroke_fill=ink)

def ease(x):return 1-(1-min(1,max(0,x)))**3
def clock(x):return '%02d:%02d'%divmod(int(x),60)

@lru_cache(60)
def headline(s,size,c):
    f=font(size,'Impact')
    if f.getlength(s)>812:f=font(int(size*812/f.getlength(s)),'Impact')
    a=Image.new('RGBA',(930,215))
    d=ImageDraw.Draw(a)
    for dy,col in [(11,'#4e1ca5'),(0,c)]:
        d.text((465,95+dy),s,anchor='mm',font=f,fill=col,stroke_width=3,stroke_fill=col)
    return a.transform(a.size,Image.Transform.AFFINE,(1,.11,-12,0,1,0),Image.Resampling.BICUBIC)

def backdrop(seed,style):
    rng=random.Random(seed)
    a=Image.new('RGB',(270,480))
    d=ImageDraw.Draw(a)
    for y in range(480):
        for x in range(270):
            z=math.exp(-((x-130)/136)**2-((y-226)/122)**2)
            d.point((x,y),(int(14+86*z),int(7+29*z),int(31+174*z)))
    a=a.resize((W,H),Image.Resampling.BICUBIC)
    d=ImageDraw.Draw(a,'RGBA')
    for j in range(0,1920,20):
        for i in range(0,1080,20):
            if sin(i/300+j/240+seed)>.35:d.ellipse((i,j,i+3,j+3),(186,127,255,37))
    for i in range(140):
        x,y=rng.randrange(W),rng.randrange(90,1610)
        d.line((x,y,x+4,y-5),(197,156,255,rng.randrange(28,94)),2)
    return a

def emblem(d,x,y,k,s):
    def rect(a,b,c,e,col):
        d.rectangle((x+a*s,y+b*s,x+c*s,y+e*s),col)
    if k==0:
        for side in (-1,1):
            left=-10 if side<0 else 5
            rect(left,-7,left+5,0,'#efa240');rect(left+2,-5,left+4,-2,ink)
        for width,top,end,col in [(7,-9,-7,'#fff6a9'),(6,-7,0,gold),(5,0,2,'#ffb334'),(3,2,3,gold),(1,3,6,'#ffac37'),(4,6,8,gold),(6,8,10,'#c56930')]:
            rect(-width,top,width,end,col)
        rect(-5,-6,-3,-1,'#fffac1');rect(4,-7,6,0,'#ffad24')
    elif k==1:
        for dx,col in [(1,'#11796f'),(0,mint)]:
            d.polygon([(x+(a+dx)*s,y+(b+dx)*s) for a,b in [(0,-10),(8,-10),(2,-2),(8,-2),(-6,11),(-2,2),(-8,2)]],col)
    else:
        rect(-3,-11,3,-9,pink);rect(-1,-9,1,-7,white)
        d.ellipse((x-9*s,y-8*s,x+9*s,y+10*s),ink,pink,2*s)
        d.line((x,y-5*s,x,y+s,x+4*s,y+3*s),white,s)

def contest(d,t,n,u,peaks):
    if n:
        k=n-1
        c=colors[k]
        cx,cy=508,862
        for j in range(32):
            theta=pi*j/16+t*.21
            r=216+(t*96+j*47)%138
            length=17+j%4*13
            def point(rad):return (cx+rad*cos(theta),cy+rad*sin(theta)*.68)
            d.line((point(r),point(r+length)),c if j%3==0 else '#9953ed',3+j%4)
        radius=int(190+14*sin(u*5)+40*(1-ease(u/.36)))
        for extra,col in [(19,'#351073'),(12,c),(3,ink)]:
            r=radius+extra
            d.ellipse((cx-r,cy-r,cx+r,cy+r),col)
        emblem(d,cx,cy+int(7*sin(4*t)),k,int(15+4*(1-ease(u/.34))))
        for j in range(3):
            x=78+290*j
            y=1110+(0 if j==k else 18)
            d.rounded_rectangle((x,y,x+274,y+120),20,colors[j] if j==k else ink,colors[j],3)
            label(d,x+136,y+56,str(j+1)+'  '+peaks[j]['keywords'][0],39,ink if j==k else colors[j],242,'Impact')
        label(d,502,1310,'WHICH ONE WOULD YOU CLIP?' if n==3 else str(peaks[k]['messagesPerMinute'])+' MESSAGES / MIN',38,c)
        return
    for i in range(3):
        c=colors[i]
        x=int(78+8*sin(2*t+i)+94*(1-ease((t-i*.06)/.34)))
        y=608+i*224
        w=852
        shape=[(x,y),(x+w-32,y),(x+w,y+32),(x+w,y+158),(x+w-32,y+190),(x+23,y+190),(x,y+167)]
        d.polygon([(a,b+12) for a,b in shape],'#100523')
        d.polygon(shape,'#211039',outline=c,width=5)
        d.polygon([(x,y),(x+140,y),(x+105,y+190),(x+23,y+190),(x,y+167)],c)
        label(d,x+64,y+94,str(i+1),122,ink,106,'Impact')
        d.ellipse((x+142,y+14,x+304,y+176),ink)
        emblem(d,x+223,y+94+int(4*sin(t*5+i)),i,6)
        label(d,x+330,y+67,peaks[i]['keywords'][0],75,white,w-365,'Impact','lm')
        label(d,x+332,y+139,clock(peaks[i]['seconds'])+'   /   '+str(peaks[i]['messagesPerMinute'])+' MSG/MIN',33,c,w-350,'DIN Alternate Bold','lm')
    label(d,502,1316,'1   /   2   /   3       PICK YOUR CLIP',37,lilac)

@lru_cache(1)
def field():
    a=Image.new('RGB',(270,164));d=ImageDraw.Draw(a)
    for y in range(120):d.line((0,y,270,y),(66+y,24+y//2,156+y//3))
    d.ellipse((90,5,180,95),'#ffb853')
    for i in range(8):d.rectangle((88,44+i*6,182,44+i*6+i//2),'#fa578b')
    rng=random.Random(29)
    for j,col in [(0,'#6b3294'),(1,'#301858')]:
        for x in range(0,270,12):
            y=rng.randint(29+j*28,86)
            d.rectangle((x,y,x+10,105),col)
            for a1 in range(x+2,x+10,4):
                for b1 in range(y+3,97,6):
                    if rng.random()<.42:d.rectangle((a1,b1,a1+1,b1+2),'#d68aff')
    d.rectangle((0,90,270,164),'#170d38')
    for i in range(520):
        x,y=rng.randrange(270),rng.randrange(92,111)
        d.rectangle((x,y,x+1,y+1),rng.choice([purple,pink,lilac,mint]))
    for i in range(0,55,3):d.line((0,112+i,270,112+i),'#482395' if i%2 else '#3d2081',3)
    for i in range(-10,11):d.line((135+i*16,112,135+i*32,164),'#8045d6')
    d.line((0,112,270,112),mint,2)
    d.rectangle((212,75,251,133),outline=white,width=3)
    for x in range(215,251,6):d.line((x,78,x,130),'#a883d7')
    for y in range(79,131,6):d.line((216,y,248,y),'#a883d7')
    return a

def match(im,d,t,n,u,span):
    # Replay the same kick with a score reveal in the last scene.
    a=field().copy();p=ImageDraw.Draw(a)
    q=1 if n in (1,2) else min(1,(u+.22)/1.65)
    for x,c,j in [(68,mint,0),(196,pink,1)]:
        y=132-int(12*max(0,sin(8*t))*(1-j) if q==1 else (11*j*sin(q*pi)))
        p.ellipse((x-15,132,x+15,137),ink)
        for side in (-1,1):
            l=x+side*8
            p.rectangle((l-4,y-8,l+4,y),white)
            arm=y-34 if q==1 and not j else y-20
            p.rectangle((x+side*15-3,arm,x+side*15+3,arm+10),c)
        p.rectangle((x-10,y-23,x+10,y-6),c)
        p.rectangle((x-13,y-43,x+13,y-21),ink)
        p.rectangle((x-11,y-41,x+11,y-24),c)
        p.rectangle((x-10,y-37,x+10,y-28),ink)
        for i in [-5,4]:p.rectangle((x+i,y-35,x+i+2,y-31),white)
    if q<.45:
        kick=int(13*sin(q/.45*pi))
        p.rectangle((73,125-kick,86,131-kick),white)
    for i in reversed(range(8)):
        v=max(0,q-i*.009)
        x,y=int(85+146*v),int(121-263*v*(1-v)-11*v)
        if q<1:p.ellipse((x-5,y-4,x+4,y+4),lilac)
    x,y=int(85+146*q),int(121-263*q*(1-q)-11*q)
    p.ellipse((x-7,y-7,x+7,y+7),white,ink);p.rectangle((x-2,y-2,x+2,y+2),ink)
    if q>=1:
        for j in range(65):
            x=(j*87+int(8*sin(t*4+j)))%270;y=int((j*47+t*(29+j%19))%130)
            p.rectangle((x,y,x+1,y+3),colors[j%3])
    im.paste(a.resize((1080,656),Image.Resampling.NEAREST),(0,594))
    d.rectangle((0,591,1080,597),lilac)
    d.rectangle((0,1247,1080,1253),mint)
    if n in (0,1):
        label(d,505,715,'WHO WON?' if n==0 else 'GG!',116,white,730,'Impact','mm',7)
    elif n==2:
        label(d,505,715,'?   –   ?',124,white,745,'Impact','mm',8)
    else:
        d.rounded_rectangle((286,620,727,790),25,ink,white,4)
        label(d,505,700,'2   –   1' if q==1 else '1   –   1',125,mint if q==1 else white,395,'Impact')
    label(d,500,1312,['RANKED   /   REPLAY','CHAT   /   GG     LET’S GO     WP','WITHOUT THE SCORE','WITH THE SCORE'][n],37,mint)

def graph(d,t,n,u,peak,data,accent):
    buckets=data['buckets']
    k=int(peak['seconds']/20)
    start=max(0,min(len(buckets)-49,k-24))
    window=buckets[start:start+49]
    d.rounded_rectangle((65,592,948,1232),38,ink,'#8e55de',4)
    label(d,112,673,'CHAT ACTIVITY',38,lilac,400,'DIN Alternate Bold','lm')
    label(d,897,673,clock(peak['seconds']),54,white,300,'DIN Alternate Bold','rm')
    for y in range(760,1121,90):d.line((110,y,899,y),'#392856',2)
    for i,b in enumerate(window):
        x=111+i*16
        h=int(350*b/max(window)*(.45+.55*ease((u-i*.008)/.46)))
        d.rounded_rectangle((x,1120-h,x+10,1120),4,accent if i+start==k else purple)
    x=116+16*(k-start)
    d.line((x,739,x,1141),accent,3)
    label(d,505,1179,str(peak['messagesPerMinute'])+' MESSAGES / MIN',37,accent)
    label(d,505,1300,'   /   '.join(peak['keywords']),45,white)

def chat(d,t,u,peak):
    label(d,500,638,'CHAT AT  '+clock(peak['seconds']),42,lilac,800,'DIN Alternate Bold')
    for i,word in enumerate(peak['keywords']):
        z=ease((u+.14-i*.18)/.46)
        x=int([86,237,98][i]+(1-z)*580+8*sin(t*3+i))
        y=709+i*177
        c=colors[i]
        d.rounded_rectangle((x,y+9,x+680,y+151),30,ink)
        d.rounded_rectangle((x,y,x+680,y+142),30,c)
        d.polygon([(x+32,y+125),(x+32,y+163),(x+80,y+125)],c)
        d.rounded_rectangle((x+26,y+24,x+120,y+118),21,ink)
        for offset in [50,84]:
            h=3 if (t+i*.31)%2<.12 else 27
            d.rounded_rectangle((x+offset,y+70-h/2,x+offset+10,y+70+h/2),4,c)
        label(d,x+153,y+65,word,77,ink,490,'Impact','lm')
    label(d,505,1303,str(peak['messagesPerMinute'])+' MESSAGES / MIN',39,white)

def scrub(d,u,peak,offset):
    at=peak['seconds']
    q=ease((u-.08)/1.25)
    x=788-int(540*q)
    d.rounded_rectangle((68,619,942,1226),34,ink,lilac,3)
    label(d,505,701,'REWIND   /   '+str(offset)+' SECONDS',36,mint)
    label(d,505,874,clock(at-round(offset*q)),180,white,700,'Impact')
    for j in range(54):
        h=18+abs(math.sin(j*3.29)*cos(j*.8))*64+90*math.exp(-((j-44)**2)/8)
        xx=121+j*15
        d.rounded_rectangle((xx,1060-h/2,xx+9,1060+h/2),4,mint if x<=xx<=790 else '#6945aa')
    d.line((x,959,x,1155),white,5)
    d.polygon([(x-16,952),(x+16,952),(x,975)],white)
    label(d,245,1175,clock(at-offset),38,mint)
    label(d,788,1175,clock(at),38,lilac)
    label(d,504,1306,'SETUP      →      REACTION',41,lilac,790,'DIN Alternate Bold')

def demo(im,d,u,spec,which):
    pic=screen(spec['screens'],spec['sample'],which)
    w=806+int(58*ease(u/1.7));h=int(w*pic.height/pic.width)
    x=508-w//2;y=938-h//2
    d.rounded_rectangle((x-9,y-9,x+w+9,y+h+9),29,purple)
    mask=Image.new('L',(w,h));ImageDraw.Draw(mask).rounded_rectangle((0,0,w-1,h-1),22,255)
    im.paste(pic.resize((w,h),Image.Resampling.LANCZOS),(x,y),mask)
    label(d,506,1310,'CLIPSPIKE   /   VOD CHECKER',35,lilac)

@lru_cache(8)
def screen(folder,sample,which):
    with Image.open(os.path.join(folder,sample+str(which)+'.png')) as pic:
        return pic.convert('RGB').crop((0,0,1000,705 if which=='plot' else 735 if which=='input' else 498))

def timer(d,t,u,peak):
    # The dial shows the second hand at the selected replay timestamp.
    at=peak['seconds']
    cx,cy=509,930
    seconds=at-5*(1-ease(u/1.5))
    angle=seconds*pi/30-pi/2
    d.ellipse((cx-314,cy-314,cx+314,cy+314),ink,purple,8)
    for i in range(60):
        theta=i*pi/30-pi/2
        inner=251 if i%5==0 else 269
        d.line((cx+inner*cos(theta),cy+inner*sin(theta),cx+286*cos(theta),cy+286*sin(theta)),lilac if i%5 else white,5)
    d.arc((cx-306,cy-306,cx+306,cy+306),-90,(seconds%60)*6-90,mint,13)
    x,y=cx+306*cos(angle),cy+306*sin(angle)
    d.ellipse((x-15,y-15,x+15,y+15),white)
    label(d,cx,776,'REPLAY TIME',35,lilac)
    label(d,cx,918,clock(int(seconds+.001)),158,white,472,'Impact')
    label(d,cx,1054,'CHAT PEAK',40,mint)
    label(d,cx,1306,'SPEEDRUN   /   SAMPLE',36,lilac)

def medal(d,t,u,peak,k):
    x=501
    for j in range(14):
        r=277+j*17
        angle=j*37+int(t*36)*(-1 if j%2 else 1)
        d.arc((x-r,900-r*.62,x+r,900+r*.62),angle,angle+67,colors[k] if j%4==0 else '#7954c9',5)
    d.ellipse((290,690,712,1112),ink,colors[k],9)
    emblem(d,x,902+round(sin(t*4)*9),k,16+int(4*(1-ease(u/.45))))
    label(d,x,1218,peak['keywords'][0],88,colors[k],813,'Impact')
    label(d,x,1310,'TOURNAMENT   /   '+clock(peak['seconds']),39,lilac)

def renderer(spec,segments,duration):
    data=spec['chart']
    peaks=data['spikes']
    series=spec['seriesId']
    choices=spec['sample']=='tournament' and spec['panels'][1:]==[0,1,2]
    score=spec['sample']=='ranked' and re.search(r'\bscore\b',' '.join(spec['lines']),re.I)
    accent=colors[series%3]
    bg=backdrop(spec['number']%100,series)
    def frame(t):
        im=bg.copy();d=ImageDraw.Draw(im)
        n=max([j for j,v in enumerate(segments) if v[0]<=t+.075] or [0])
        a,b,line,times=segments[n]
        u=max(0,t-a+.075)
        for i,h in enumerate([23,47,71,38,19]):
            h+=int(8*sin(t*9+i))
            d.rounded_rectangle((78+i*14,166-h/2,86+i*14,166+h/2),4,purple)
        label(d,167,166,'ClipSpike',46,lilac,370,'Arial Black','lm')
        label(d,936,166,spec['sample'].upper()+'  /  SAMPLE',32,lilac,430,'DIN Alternate Bold','rm')
        heads=spec['heads'][n].upper().split('|')
        for j,word in enumerate(heads):
            title=headline(word.strip(),158 if j==0 else 171,white if j==0 else lilac)
            x=46+int((1-ease((u+.06-j*.04)/.32))*(80 if j else -70))
            y=238+158*j if len(heads)>1 else 312
            im.paste(title,(x,y),title)
        if choices:contest(d,t,n,u,peaks)
        elif score:match(im,d,t,n,u,b-a)
        else:
            which=spec['panels'][n]
            peak=peaks[which if isinstance(which,int) else spec['rank']]
            # Only illustrate an earlier cut if it is actually specified by the script.
            stamps=re.findall(r'(\d+):(\d\d)',spec['heads'][n])
            offset=peak['seconds']-sum(int(v)*k for v,k in zip(stamps[-1],(60,1))) if stamps else 0
            if not offset and re.search(r'(rewind|back|earlier|before)',line,re.I) and re.search(r'\bten seconds\b',line,re.I):
                offset=10
            if n==0 and spec['sample']=='speedrun' and series!=2:
                timer(d,t,u,peak)
            elif n==0 and spec['sample']=='tournament' and series!=2:
                medal(d,t,u,peak,spec['rank'])
            elif n==0 and spec['sample']=='ranked' and series==1:
                chat(d,t,u,peak)
            elif which=='input' or (n==3 and not offset and (series in (2,4) or 'clipspike' in line.lower())):
                demo(im,d,u,spec,which)
            elif 0<offset<=30:
                scrub(d,u,peak,offset)
            elif (isinstance(which,int) and n==(1 if series in (1,3) else 2)) or (n==0 and series==2):
                chat(d,t,u,peak)
            elif n==3 and not isinstance(which,int):
                demo(im,d,u,spec,which)
            else:graph(d,t,n,u,peak,data,accent)
        words=line.split()
        index=max([j for j,start in enumerate(times) if start<=t+.025] or [0])
        start=index//4*4;chunk=words[start:start+4]
        size=65
        while sum(font(size,'Arial Black').getlength(w)+22 for w in chunk)>827:size-=1
        lengths=[font(size,'Arial Black').getlength(w) for w in chunk]
        x=503-(sum(lengths)+22*(len(chunk)-1))/2
        for j,w in enumerate(chunk):
            if index==j+start:
                d.rounded_rectangle((x-10,1401-size*.66,x+lengths[j]+10,1401+size*.72),12,'#7b32db')
            label(d,x,1400,w,size,white,860,'Arial Black','lm')
            x+=lengths[j]+22
        for i,(at,end,*_) in enumerate(segments):
            x=78+216*i
            d.rounded_rectangle((x,1500,x+204,1508),4,'#493461')
            if t>at:d.rounded_rectangle((x,1500,x+max(8,204*min(1,(t-at)/(end-at))),1508),4,lilac)
        label(d,78,1580,'clipspike.com',53,lilac,512,'Arial Black','lm')
        label(d,931,1580,'FREE VOD CHECKER',31,white,350,'DIN Alternate Bold','rm')
        return im
    return frame
