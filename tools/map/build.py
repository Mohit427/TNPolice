"""Turns OpenStreetMap data into the small map the front page flies over (map.json and shade.jpg in frontend/src/assets/chennai).

First run fetch.py and photos.py, which save the raw layers here, then this file. Neither is needed to run the app.
Needs: pip install pyarrow shapely numpy
"""
import json
import math
import random
import re
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapely
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon, box
from shapely.ops import unary_union
from shapely.strtree import STRtree

HERE = Path(__file__).parent
LAT0, LON0 = 13.0610, 80.2745  # x runs east and z south from here, in metres
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110610
proj = lambda g: shapely.transform(g, lambda a: np.column_stack([(a[:, 0] - LON0) * KX, -(a[:, 1] - LAT0) * KY]))
rd = lambda f: pq.read_table(HERE / (f + '.parquet')).to_pylist()
osm = lambda x: x['sources'][0]['dataset'] == 'OpenStreetMap'
nm = lambda x: (x['names'] or {}).get('primary')
seg = [(x, proj(shapely.from_wkb(x['geometry']))) for x in rd('segment') if osm(x)]
CL = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary'}
random.seed(7)
EYE=[(-560,-2170),(-230,-2255),(60,-2190),(170,-1750),(95,-1330),(-250,-880),(-640,-600),(-760,-300),(-620,-330),(-200,-560),(250,-470),(860,-330),(900,700),(640,1930),(700,2150),(395,2290)]
R=LineString(EYE)
q=lambda g:[int(round(v*5)) for p in g for v in p]   # 0.2 m units
def ring(r,tol):
    c=list(r.simplify(tol).coords)[:-1]
    return c
B=[(x,proj(shapely.from_wkb(x['geometry']))) for x in rd('building')]
B.sort(key=lambda b:not osm(b[0]))  # mapped outlines first; outlines traced from satellite photos only fill the gaps
LMK={'Ripon Building - Greater Chennai Corporation':1,'Life Insurance Corporation':2,'MA Chidambaram Stadium':3,'Commissioner of Police HQ':4,'Chennai Lighthouse':5}
cen=affinity.translate(affinity.rotate(box(-60,-14,60,14),-9),112,-2386)
WID={'motorway':11,'trunk':11,'primary':10.5,'secondary':9,'tertiary':8,'residential':5.5,'unclassified':5.5,'living_street':4.5,'service':4,'pedestrian':5}
MAPPED=STRtree([g for x,g in B if osm(x)]); mapped=[g for x,g in B if osm(x)]
wide=STRtree([g.buffer(WID[x['class']]/2-1) for x,g in seg if x['class'] in WID]); wides=[g.buffer(WID[x['class']]/2-1) for x,g in seg if x['class'] in WID]
out=[];info=[];tagged=0;filled=0
for x,g in B:
    if g.geom_type=='MultiPolygon': gs=list(g.geoms)
    else: gs=[g]
    for g in gs:
        a=g.area; d=R.distance(g)
        if a<14 or not (d<430 or (a>500 and d<900)): continue
        if g.intersects(cen) and a<2000: continue
        if not osm(x):
            if d>420 or a<22: continue
            if sum(g.intersection(mapped[i]).area for i in MAPPED.query(g,'intersects'))>.08*a: continue
            if len(wide.query(g,'intersects')): continue
            filled+=1
        if x['class'] in('roof','shelter','carport','canopy'): h=5;st=3
        else: st=0
        n=nm(x) or ''; L=LMK.get(n,0); r=random.Random(x['id'])
        if x['height']: h=x['height'];tagged+=1
        elif x['num_floors']: h=x['num_floors']*3.4+1;tagged+=1
        elif st!=3:
            f=r.choice([1,1,2,2,3]) if a<70 else r.choice([2,2,3,3,4]) if a<300 else r.choice([3,3,4,4,5]) if a<1500 else r.choice([2,3,3,4]) 
            if x['class'] in('train_station','industrial','warehouse','hangar'): f=2
            h=f*3.4+1
        if x['class'] in('temple','mosque','church','place_of_worship') or re.search('temple|kovil|koil|mosque|church|dargah',n,re.I): st=2
        elif a>900 and d<430 and st==0: st=1
        if L==3: h=22
        if L==4: h=14
        if L==1: h=15
        g=shapely.geometry.polygon.orient(g,1)
        ex=ring(g.exterior,.5)
        if len(ex)<3: continue
        ho=[ring(i,.8) for i in g.interiors if Polygon(i).area>50]
        out.append([round(h*10),st,L]+[q(ex)]+[q(i) for i in ho]); info.append(g)
print('buildings',len(out),'filled in',filled,'tagged heights',tagged)
W=box(-3200,-4200,3500,5200)
roads=[]
main=[]
for x,g in seg:
    d=R.distance(g); c=x['class']
    if x['subtype']=='rail' and x['class']!='standard_gauge': continue
    if x['subtype']=='rail':
        if d<700: roads.append([9,round(3*5),q(g.simplify(.5).coords)])
        continue
    if c not in WID: continue
    big=c in CL
    if not(d<(1500 if big else 450)): continue
    k=2 if c in('motorway','trunk','primary','secondary') else 1 if c=='tertiary' else 0
    co=list(g.simplify(.4).coords); roads.append([k,round(WID[c]*5),q(co)])
    if k and d<330: main.append((x,g,WID[c]))
print('roads',len(roads),'main',len(main))
def polys(f,sel,dist,tol,clip=W):
    o=[]
    for x in rd(f):
        if not sel(x): continue
        g=proj(shapely.from_wkb(x['geometry']))
        if 'Polygon' not in g.geom_type: continue
        g=g.buffer(0)
        if R.distance(g)>dist: continue
        g=g.intersection(clip)
        for p in getattr(g,'geoms',[g]):
            if p.geom_type=='Polygon' and p.area>40: o.append((x,p))
    return o
flat=lambda ps,tol:[[q(ring(p.exterior,tol))]+[q(ring(i,tol)) for i in p.interiors if Polygon(i).area>100] for _,p in ps if len(ring(p.exterior,tol))>2]
SEAC=box(-3200,-9000,6500,9500)   # int range handled in js by extending east edge
sea=[(None,p) for x in rd('water') if x['class']=='ocean' for g in [proj(shapely.from_wkb(x['geometry'])).buffer(0).intersection(SEAC)] for p in getattr(g,'geoms',[g]) if p.geom_type=='Polygon' and p.area>1000]
wat=polys('water',lambda x:x['class'] in('river','canal','water','pond') or x['subtype'] in ('river','canal'),1100,1)
sand=polys('land',lambda x:x['class']=='beach',2500,2)
green=polys('land_use',lambda x:x['subtype'] in('park','horticulture','managed','recreation','cemetery','golf') ,800,1)+polys('land',lambda x:x['class'] in('wood','scrub','grass'),900,1)
print('sea',len(sea),[len(p.exterior.coords) for _,p in sea],'wat',len(wat),'sand',len(sand),'green',len(green))
T=STRtree(info); rdln=STRtree([g.buffer(WID.get(x['class'],3)/2+.6) for x,g in seg if x['class'] in WID]); rl=[g.buffer(WID.get(x['class'],3)/2+.6) for x,g in seg if x['class'] in WID]
wt=unary_union([p for _,p in wat+sea])
ok=lambda p,b: not len(T.query(p.buffer(b),'intersects')) and not len(rdln.query(p,'intersects')) and not wt.intersects(p)
trees=[]
for x in rd('land'):
    if x['class']=='tree':
        p=proj(shapely.from_wkb(x['geometry']))
        if R.distance(p)<600: trees.append((p.x,p.y,0))
nt=len(trees)
for x,g,w in main:
    for side in(1,-1):
        o=g.offset_curve(side*(w/2+2.3))
        for l in getattr(o,'geoms',[o]):
            s=random.random()*14
            while s<l.length:
                p=l.interpolate(s); s+=11+random.random()*14
                if ok(p,2.2): trees.append((p.x,p.y,1 if p.x>560 and p.y>-300 and random.random()<.8 else 0))
# The rest stand where the satellite sees leaves (see photos.py)
leaf=np.load(HERE/'green.npy'); beach=unary_union([p for _,p in sand])
for X in np.arange(-1500,1500,8.5):
    for Z in np.arange(-2900,3000,8.5):
        t=Point(X+random.uniform(-3,3),Z+random.uniform(-3,3)); v=leaf[int((t.y+5000)//5),int((t.x+4000)//5)]
        if v<.3 or random.random()>(v-.26)*2.1: continue
        d=R.distance(t)
        if d>620 or d>330 and random.random()<.5: continue
        if ok(t,1.2) and not beach.contains(t): trees.append((t.x,t.y,1 if random.random()<(.3 if t.x>500 else .1) else 0))
print('trees',len(trees),'mapped',nt)
D=dict(b=out,r=roads,sea=flat(sea,2),wat=flat(wat,1),sand=flat(sand,2),t=[int(round(v*5)) if i<2 else v for t in trees for i,v in enumerate(t)])
s=json.dumps(D,separators=(',',':')); (HERE.parents[1]/'frontend/src/assets/chennai/map.json').write_text(s); print(len(s),'bytes')

# How much open sky each spot on the ground sees, 1.5 m per pixel: dark between houses and under trees
from PIL import Image, ImageDraw, ImageFilter
SX,SZ,PX=-1500,-3000,1.5; size=(2000,4000)
at=lambda c:[((a-SX)/PX,(b-SZ)/PX) for a,b in c]
low,high,under=(Image.new('L',size) for _ in range(3)); dl,dh,du=map(ImageDraw.Draw,(low,high,under))
for (h,*_),g in zip(out,info):
    dl.polygon(at(g.exterior.coords),fill=255); dh.polygon(at(g.exterior.coords),fill=min(255,int(h/10*9)))
for x,z,_ in trees: a,b=at([(x,z)])[0]; du.ellipse([a-2.4,b-2.4,a+2.4,b+2.4],fill=255)
f=lambda i,r:np.asarray(i.filter(ImageFilter.GaussianBlur(r)),'float32')/255
sky=(1-.5*f(low,1.6))*(1-.62*f(high,7))*(1-.42*f(under,1.8))
Image.fromarray((np.clip(sky,0,1)*255).astype('uint8')).save(HERE.parents[1]/'frontend/src/assets/chennai/shade.jpg',quality=80)
