"""Build Black Pass in metres. Run with Blender -b --python tools/build_truck.py.
Optional arguments after -- are view names, or --model-only to skip rendering.
Blender X right, Y forward, Z up becomes game X right, -Z forward, Y up.
"""
import bpy
import bmesh
import json
import math
import re
import struct
import sys
from pathlib import Path
from math import sin, cos, pi, tau
from mathutils import Matrix, Vector as V
from mathutils.bvhtree import BVHTree

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "assets/truck.glb"
RENDERS = ROOT / "tools/renders"
OUT.parent.mkdir(exist_ok=True)
RENDERS.mkdir(parents=True, exist_ok=True)
args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
physics = (ROOT / "physics.mjs").read_text()

def constant(key):
    return float(re.search(r"\b"+key+r"\s*=\s*([.\d]+)", physics)[1])

R, TRACK, BASE, MOUNT, REST, MASS = map(constant, ("RADIUS","TRACK","WHEELBASE","MOUNT","REST","MASS"))
MIN = float(re.search(r"hit.timeOfImpact-RADIUS,([.\d]+),REST", physics)[1])
RATE = float(re.search(r"spring:.*?value:\s*([\d.]+)", physics)[1])
L = REST - MASS * 9.81 / (4 * RATE)
HUB = MOUNT - L
X, Y = TRACK/2, BASE/2
ARCH = MOUNT - MIN + R + .045
boxes = re.findall(r"cuboid\(([^)]+)\)\s*.setTranslation\(([^)]+)\)", physics)
(shell, centre), (cab, top) = [[V(tuple(map(float, p.split(',')))) for p in pair] for pair in boxes]
ROOF = cab.y + top.y
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def material(name, rgb, metal=0, rough=.4, glow=0, alpha=1):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = m.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*rgb,1)
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Roughness"].default_value = rough
    if glow:
        bs.inputs["Emission Color"].default_value = (*rgb,1)
        bs.inputs["Emission Strength"].default_value = glow
    if alpha < 1:
        bs.inputs["Alpha"].default_value = alpha
        m.surface_render_method = 'BLENDED'
    return m

paint = material("Expedition orange",(.95,.119,.005),.24,.27)
edge = material("Exposed alloy",(.52,.51,.44),.72,.36)
steel = material("Brushed steel",(.34,.38,.41),.76,.29)
dark = material("Gunmetal",(.075,.092,.103),.6,.36)
frame = material("Powder coat",(.028,.037,.043),.32,.34)
black = material("Recess",(.007,.009,.012),.05,.55)
rubber = material("Rubber",(.019,.022,.026),0,.63)
lug = material("Tread",(.029,.032,.035),0,.57)
seat = material("Seat fabric",(.052,.064,.07),0,.84)
bone = material("Ivory",(.92,.86,.65),.06,.36)
gold = material("Anodized bronze",(.57,.26,.055),.66,.29)
glass = material("Smoked glass",(.11,.24,.27),.14,.11,alpha=.26)
led = material("Driving lights",(.84,.96,1),.03,.17,2.6)
amber = material("Marker", (1,.28,.012),.05,.2,1.8)
red = material("Brake",(.86,.014,.003),.08,.18,.85)
A, B, C = V((1,0,0)), V((0,1,0)), V((0,0,1))
I = Matrix.Identity(3)
def rot(axis,a): return Matrix.Rotation(a,3,axis)

# Merge pieces by moving assembly, keeping material slots and actual hub pivots.
class Assembly:
    def __init__(self,name,pivot=(0,0,0)):
        self.name, self.pivot = name, V(pivot)
        self.verts, self.faces, self.indices, self.mats, self.smooth = [],[],[],[],[]
    def add(self,vs,fs,m,bevel=0,smooth=False,segments=1):
        if m not in self.mats: self.mats.append(m)
        bm = bmesh.new()
        points = [bm.verts.new(p) for p in vs]
        for f in fs: bm.faces.new([points[i] for i in f])
        bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        if bevel:
            bmesh.ops.bevel(bm,geom=list(bm.edges),offset=bevel,segments=segments,
                            affect='EDGES',clamp_overlap=True)
        bm.verts.index_update()
        start = len(self.verts)
        self.verts.extend(tuple(v.co-self.pivot) for v in bm.verts)
        for f in bm.faces:
            self.faces.append(tuple(start+v.index for v in f.verts))
            self.indices.append(self.mats.index(m))
            self.smooth.append(smooth and len(f.verts)==4)
        bm.free()
    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.verts,[],self.faces)
        for m in self.mats: mesh.materials.append(m)
        mesh.polygons.foreach_set("material_index",self.indices)
        mesh.polygons.foreach_set("use_smooth",self.smooth)
        obj = bpy.data.objects.new(self.name,mesh)
        scene.collection.objects.link(obj)
        obj.location = self.pivot
        mesh.update()
        mesh.calc_loop_triangles()
        print(self.name,len(mesh.loop_triangles),flush=True)
        return obj

def bridge(n,k=2,closed=False):
    fs = []
    for j in range(k if closed else k-1):
        a,b = n*j,n*((j+1)%k)
        fs.extend((a+i,a+(i+1)%n,b+(i+1)%n,b+i) for i in range(n))
    if not closed: fs.extend([tuple(range(n)),tuple(range(n*(k-1),n*k))])
    return fs

def prism(m,points,delta,bv=0,segments=1):
    points = list(map(V,points))
    part.add(points+[v+V(delta) for v in points],bridge(len(points)),m,bv,segments=segments)

def box(m,p,size,bv=0,mat=I,segments=1):
    x,y,z = (d/2 for d in size)
    prism(m,[V(p)+mat@V((u,v,-z)) for u,v in [(-x,-y),(x,-y),(x,y),(-x,y)]],
          mat@V((0,0,2*z)),bv,segments)

def side(m,x,width,points,bv=0):
    prism(m,[(x-width/2,y,z) for y,z in points],(width,0,0),bv)

def face(m,y,depth,points,bv=0):
    prism(m,[(x,y-depth/2,z) for x,z in points],(0,depth,0),bv)

def tube(m,a,b,r,n=10):
    a,b = V(a),V(b)
    t = (b-a).normalized()
    u = t.orthogonal().normalized()
    v = t.cross(u)
    prism(m,[a+r*(cos(i*tau/n)*u+sin(i*tau/n)*v) for i in range(n)],b-a)

def rail(m,r,*pts,n=10):
    for p,q in zip(pts,pts[1:]):
        d = (V(q)-V(p)).normalized()*r*.38
        tube(m,V(p)-d,V(q)+d,r,n)

def drum(m,p,axis,r,width,n=16):
    tube(m,V(p)-axis*width/2,V(p)+axis*width/2,r,n)

def lathe(m,p,axis,profile,n=32,smooth=False):
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    pts = [V(p)+axis*d+r*(u*cos(t*tau/n)+v*sin(t*tau/n)) for d,r in profile for t in range(n)]
    part.add(pts,bridge(n,len(profile),True),m,smooth=smooth)

def ring(m,p,axis,r,w,d,n=32):
    lathe(m,p,axis,[(-d/2,r-w),(-d/2,r),(d/2,r),(d/2,r-w)],n)

def sweep(m,pts,r,n=6):
    vs=[]
    for i,p in enumerate(pts):
        t=(pts[min(i+1,len(pts)-1)]-pts[max(i-1,0)]).normalized()
        u=t.cross(C).normalized()
        v=t.cross(u)
        vs.extend(p+r*(cos(j*tau/n)*u+sin(j*tau/n)*v) for j in range(n))
    part.add(vs,bridge(n,len(pts)),m,smooth=True)

def tyre(p,axis,up):
    # Convex sidewall, two raised moulding lines, chevron centre and hooked shoulders.
    u=up.cross(axis)
    def pos(x,y,z): return p+x*axis+y*u+z*up
    lathe(rubber,p,axis,[(-.181,.207),(-.21,.245),(-.216,.323),(-.194,.383),
        (-.154,R-.036),(.154,R-.036),(.194,.383),(.216,.323),(.21,.245),(.181,.207)],32,True)
    for i in range(24):
        a=tau*i/24
        for s in [-1,1]:
            # Stagger the outboard and inboard lugs by half a pitch.
            angle=a+s*.052
            outline=[(.067,-.002),(.139,-.049),(.217,-.054),(.217,.008),(.151,.009),(.067,.056)]
            vs=[]
            for outer in (False,True):
                for x,t in outline:
                    radius=(R if outer else R-.048) - (.045 if x>.2 else 0)
                    b=angle+t/R
                    vs.append(pos(s*x,radius*sin(b),radius*cos(b)))
            part.add(vs,bridge(6),lug)
        # Radial wrap-down shoulder blocks keep the tread legible in profile.
            vs=[pos(s*x,r*sin(angle+t/R),r*cos(angle+t/R))
                for x in (.184,.224) for r,t in [(.338,-.028),(.397,-.053),(.414,.007),(.351,.022)]]
            part.add(vs,bridge(4),lug)
        outline=[(-.055,-.021),(.005,-.047),(.054,-.026),(.054,.009),(-.003,.04),(-.055,.029)]
        part.add([pos(x,r*sin(a+t/R),r*cos(a+t/R)) for r in (R-.05,R) for x,t in outline],
                 bridge(6),lug)
    ring(lug,pos(.214,0,0),axis,.304,.009,.008)
    ring(lug,pos(.21,0,0),axis,.253,.01,.012)
    lathe(dark,p,axis,[(-.2,.178),(-.2,.221),(.2,.221),(.195,.184),(.08,.173),(-.13,.173)],24)
    ring(paint,pos(.204,0,0),axis,.227,.025,.021)
    ring(steel,pos(.208,0,0),axis,.201,.009,.019,24)
    drum(black,pos(.035,0,0),axis,.184,.048,24)
    ring(steel,pos(.07,0,0),axis,.156,.042,.02,24)
    for i in range(8):
        d=tau*i/8
        v=u*cos(d)+up*sin(d)
        t=axis.cross(v)
        prism(dark,[p+v*r+t*w+axis*h for r,w,h in
              [(.05,-.024,.132),(.2,-.01,.175),(.2,.041,.175),(.05,.026,.132)]],axis*.033,.005)
        drum(edge,p+axis*.187+v*.069,axis,.011,.018,6)
        for j in (0,pi/8):
            drum(steel,pos(.218,.215*cos(d+j),.215*sin(d+j)),axis,.008,.012,6)
    drum(dark,pos(.125,0,0),axis,.091,.104)
    drum(steel,pos(.18,0,0),axis,.054,.029,12)
    drum(black,pos(.199,0,0),axis,.041,.02,12)
    drum(gold,pos(.212,0,0),axis,.025,.012,6)

for e,end in [(1,"F"),(-1,"R")]:
    for s,sidecode in [(-1,"L"),(1,"R")]:
        key=end+sidecode
        hub = V((s*X,e*Y,HUB))
        part=Assembly("Wheel_"+key,hub)
        tyre(hub,s*A,C)
        part.finish()
        # Mount height and hub travel are the ray suspension's. The seat is
        # inboard on the beam, clear of the tyre at full steering lock.
        p=V((s*.535,e*Y,MOUNT))
        part=Assembly("Spring_"+key,p)
        sweep(paint,[p+V((.075*cos(tau*6*t/96),.075*sin(tau*6*t/96),-L*t/96))
                     for t in range(97)],.014)
        part.finish()
        part=Assembly("Damper_"+key,p)
        tube(steel,p,p-C*L,.024,12)
        tube(gold,p-C*.015,p-C*L*.58,.044,12)
        for h in (.012,L*.58,L-.012): drum(dark,p-C*h,C,.093 if h!=L*.58 else .05,.024,12)
        part.finish()
        # Trailing arms pivot at their chassis end.
        a=V((s*.41,e*.51,-.105))
        part=Assembly("Link_"+key,a)
        tube(dark,a,V((a.x,e*Y,HUB)),.043)
        drum(steel,a,A,.064,.12,10)
        part.finish()
    p=V((0,e*Y,HUB))
    part=Assembly("Axle_"+end,p)
    tube(dark,p-X*A,p+X*A,.069,12)
    for s in [-1,1]:
        drum(steel,p+s*.705*A,A,.093,.106,12)
        drum(dark,p+s*.76*A,A,.124,.078,12)
    drum(frame,p,B,.163,.23,12)
    drum(steel,p+e*.12*B,B,.134,.03,12)
    drum(dark,p+e*.141*B,B,.095,.026,8)
    for j in range(8):
        drum(edge,p+e*.14*B+.114*(A*cos(j*pi/4)+C*sin(j*pi/4)),B,.012,.02,6)
    part.finish()
    a=V((0,e*.34,-.115))
    part=Assembly("Shaft_"+end,a)
    tube(steel,a,p,.046,12)
    tube(frame,a,a.lerp(p,.62),.064,12)
    part.finish()

part=Assembly("Body")
# Keel, skid plates and transmission.
box(frame,(0,0,.211),(1.21,4.18,.196),.032)
for e in (-1,1):
    # Tubbed wheel wells leave the steering envelope open below the wings.
    box(frame,(0,e*Y,.414),(1.361,1.327,.139),.028)
    for s in (-1,1):
        box(dark,(s*.599,e*Y,.244),(.051,1.197,.267),.023)
        rail(steel,.026,(s*.637,e*(Y-.54),.119),(s*.637,e*Y,.338),(s*.637,e*(Y+.54),.119))
box(dark,(0,0,.005),(.73,1.72,.244),.055)
box(steel,(0,0,-.126),(.57,1.08,.046),.016)
for x in (-.19,-.095,0,.095,.19): box(dark,(x,0,-.15),(.036,.69,.014),.006)
for e in (-1,1):
    y=e*Y
    for s in [-1,1]:
        box(frame,(s*.426,y,.11),(.406,.235,.14),.022)
    box(dark,(0,e*1.97,.042),(1.19,.42,.106),.019)
    for i in range(-2,3): box(steel,(.175*i,e*1.97,-.012),(.078,.28,.017),.006)
for s in (-1,1):
    x=s*.474
    box(frame,(x,0,-.024),(.14,1.89,.167),.025)
    for y in (-.81,-.51,.51,.81):
        drum(steel,(x,y,-.111),C,.037,.025,6)
    rail(steel,.046,(x,-2.08,.15),(x,-.78,-.044),(x,.78,-.044),(x,2.08,.15))
    tube(dark,(s*.615,-2.18,.115),(s*.586,-.84,.115),.064,12)
    drum(steel,(s*.615,-2.15,.115),B,.072,.16)
    drum(black,(s*.615,-2.235,.115),B,.056,.013)
    # Door cutout and faceted lower armour.
    side(paint,s*.757,.215,[(-.975,.348),(-.79,.044),(.82,.044),(1.01,.411),
        (.998,.75),(.54,.616),(-.18,.469),(-.66,.832),(-.96,.78)],.025)
    side(frame,s*.872,.042,[(-.865,.225),(.912,.236),(.813,.035),(-.78,.035)],.012)
    side(dark,s*.905,.128,[(-.77,.117),(.793,.117),(.701,.013),(-.696,.013)],.016)
    rail(frame,.048,(s*.68,-.945,.124),(s*.979,-.718,.019),(s*.979,.718,.019),(s*.68,.945,.124))
    for i in range(9):
        box(steel,(s*.925,(i-4)*.143,.123),(.086,.055,.012))
    for i in range(3):
        y=.43+.11*i
        side(black,s*.867,.009,[(y,.315),(y+.073,.315),(y+.151,.52),(y+.074,.498)],.003)
    # Basalt coloured wheel arch lips under orange folded wings.
    for e in (-1,1):
        outline=[(-.684,.184),(-.534,ARCH+.012),(-.348,.567),(.341,.572),(.64,.414),(.65,.221)]
        def wing(m,x,w,h,t):
            pts=[(e*(Y+d),z+h) for d,z in outline]
            side(m,s*x,w,pts+[(y,z-t) for y,z in reversed(pts)],.012)
        wing(frame,.867,.469,-.016,.073)
        wing(paint,.842,.457,.079,.101)
        for d,h in [(-.54,ARCH+.052),(-.332,.594),(.291,.594),(.564,.49)]:
            drum(steel,(s*1.073,e*(Y+d),h),A,.016,.012,6)
    # Rear flying buttress and side number field.
    side(paint,s*.795,.185,[(-1.66,.675),(-1.392,.86),(-.58,1.16),
        (-.255,.526),(-.712,.324),(-1.034,.61)],.024)
    side(frame,s*.895,.021,[(-1.325,.762),(-.589,1.086),(-.339,.562),(-.737,.401)],.008)
    for i in range(2):
        y=-1.377-i*.092
        side(bone,s*.89,.009,[(y,.627),(y+.047,.627),(y+.119,.843-i*.04),(y+.073,.825-i*.04)])
    # Hand-cut numerals in local reading order.
    for digit,offset in [("2",-.212),("7",.014)]:
        pts=([(0,1),(.94,1),(.94,.413),(.308,.413),(.308,.219),(.94,.219),
              (.94,0),(0,0),(0,.608),(.63,.608),(.63,.792),(0,.792)] if digit=="2"
             else [(0,1),(.94,1),(.94,.773),(.401,0),(.07,0),(.62,.78),(0,.78)])
        side(bone,s*.91,.007,[(-.765+s*(offset+u*.19+v*.044),.584+v*.282) for u,v in pts])
    # Broken highlights where the rock sliders and outer panels have rubbed through.
    for i,(y,z,length) in enumerate([(-.604,.242,.211),(-.351,.245,.074),(.028,.241,.224),
        (.273,.244,.047),(.682,.246,.125),(-.762,.286,.114),(-.531,.277,.053)]):
        side(edge,s*.867,.006,[(y,z),(y+.34*length,z+.009+i%2*.004),(y+length,z+.004),(y+.38*length,z-.005)])
    for e in [-1,1]:
        for i in range(4):
            d=-.279+i*.154
            side(edge,s*1.072,.004,[(e*(Y+d),.629),(e*(Y+d+.047),.64),
                (e*(Y+d+.122-i*.014),.633),(e*(Y+d+.028),.627)])
# Cockpit. Seat shells, harnesses and dash are visible through the open sides.
box(frame,(0,0,.25),(1.635,1.91,.16),.045)
box(dark,(0,-.522,.579),(1.474,.12,.61),.025)
box(black,(0,.785,.658),(1.6,.312,.305),.052)
box(dark,(0,.614,.708),(1.414,.067,.147),.016)
box(black,(0,0,.416),(.206,1.073,.21),.036)
tube(steel,(0,.085,.503),(0,.019,.697),.017)
drum(dark,(0,.019,.716),C,.039,.053)
for s in [-1,1]:
    x=s*.399
    box(seat,(x,-.006,.418),(.538,.509,.176),.061,segments=2)
    box(black,(x,-.29,.801),(.554,.17,.82),.067,rot(A,.133),2)
    box(seat,(x,-.204,.836),(.404,.123,.61),.045,rot(A,.133))
    box(seat,(x,-.341,1.206),(.367,.191,.237),.065,segments=2)
    for t in (-1,1):
        box(frame,(x+t*.221,-.156,.829),(.102,.235,.568),.036,rot(A,.133))
        box(paint,(x+t*.103,-.129,.856),(.063,.021,.576),.008,rot(A,.133))
        box(steel,(x+t*.103,-.117,.825),(.075,.038,.073),.008)
    box(black,(x,.57,.755),(.356,.042,.121),.009)
    for i in range(3):
        box(amber if i==1 else steel,(x+(i-1)*.091,.543,.755),(.067,.012,.028))
    # Exoskeleton: main hoop, raked screen, waist bars and diagonal rear stays.
    rail(frame,.049,(s*.824,-.619,.627),(s*.774,-.429,1.472),
         (s*.694,-.334,1.557),(s*.694,.678,1.557),(s*.863,1.23,.798))
    rail(frame,.044,(s*.844,-.476,.836),(s*.894,-.037,.514),(s*.897,.451,.636),(s*.817,1.113,.873))
    rail(frame,.046,(s*.756,-.417,1.456),(s*.795,-1.548,.774),(s*.757,-2.088,.628))
    tube(dark,(s*.792,-1.505,.768),(s*.783,-.493,.902),.034)
    for y,z,a in [(-.473,1.258,.22),(.894,1.26,.626)]:
        box(steel,(s*(.791 if y<0 else .757),y,z),(.105,.098,.073),.009,rot(A,a))
    rail(frame,.023,(s*.827,.95,1.079),(s*1.008,.905,1.11),(s*1.045,.91,1.169))
    box(frame,(s*1.066,.902,1.186),(.212,.093,.125),.032,rot(C,-s*.23),2)
    box(steel,(s*1.056,.857,1.186),(.178,.014,.096),.015,rot(C,-s*.23))
    tube(frame,(-s*.728,-.451,1.448),(s*.755,-.503,.813),.032)
for y,z in [(-.339,1.553),(.678,1.553),(1.212,.827),(-.51,.836)]:
    drum(frame,(0,y,z),A,.046,1.53 if z>1 else 1.705)
box(paint,(0,.154,ROOF-.042),(1.574,1.197,.084),.039,segments=2)
box(frame,(0,.15,ROOF+.002),(1.265,.952,.012),.005)
for x in (-.55,.55):
    box(dark,(x,.148,ROOF+.013),(.036,.89,.019),.007)
# Cut windscreen and one wiper.
prism(glass,[(-.809,1.194,.85),(.809,1.194,.85),(.669,.702,1.528),(-.669,.702,1.528)],(0,.009,.006))
tube(frame,(-.438,1.199,.867),(.128,1.102,1.011),.012,8)
tube(black,(-.213,1.139,.968),(.547,1.065,1.07),.014,8)
box(frame,(0,.733,1.608),(1.374,.138,.149),.032,segments=2)
for i in range(-5,6):
    box(steel,(i*.118,.807,1.61),(.101,.025,.094),.012)
    box(amber if abs(i)==5 else led,(i*.118,.824,1.61),(.083,.016,.071),.007)

# Low wedge nose. A folded centre spine splits the armoured hood.
side(paint,0,1.612,[(.847,.437),(.908,.755),(1.185,.868),(1.719,.795),(2.16,.648),(2.16,.433)],.041)
for s in (-1,1):
    side(frame,s*.395,.42,[(1.313,.843),(1.694,.793),(1.691,.821),(1.334,.875)],.008)
    for i in range(5):
        box(dark,(s*.395,1.376+.065*i,.877-.009*i),(.353,.035,.038),.007,rot(A,-.17))
    side(black,s*.657,.089,[(1.199,.87),(1.701,.802),(2.108,.665),(2.108,.675),(1.704,.814),(1.199,.88)])
    side(bone,s*.732,.026,[(1.199,.87),(1.701,.802),(2.108,.665),(2.108,.675),(1.704,.814),(1.199,.88)])
    box(steel,(s*.715,1.841,.762),(.078,.088,.025),.009,rot(A,-.32))
    drum(frame,(s*.715,1.841,.782),C,.024,.022,8)
face(frame,2.154,.105,[(-.94,.622),(-.8,.302),(-.389,.21),(.389,.21),(.8,.302),
     (.94,.622),(.783,.696),(.336,.597),(-.336,.597),(-.783,.696)],.017)
face(black,2.213,.02,[(-.439,.562),(-.282,.313),(.282,.313),(.439,.562)],.007)
for i in range(4):
    box(dark,(0,2.229,.352+.054*i),(.55+i*.068,.033,.022),.006)
for s in [-1,1]:
    for m,y,points in [
        (steel,2.214,[(.397,.565),(.829,.655),(.787,.466),(.539,.409)]),
        (black,2.232,[(.431,.555),(.802,.631),(.764,.483),(.551,.434)]),
        (led,2.249,[(.463,.546),(.79,.614),(.782,.562),(.528,.506),(.55,.458)]),
        (amber,2.251,[(.656,.495),(.77,.521),(.762,.484),(.667,.461)])]:
        face(m,y,.019,[(x*s,z) for x,z in points],.004)
    box(dark,(s*.676,2.158,.175),(.626,.244,.185),.032,rot(C,-s*.135))
    rail(steel,.037,(s*.893,2.115,.169),(s*.814,2.277,.327),(s*.392,2.304,.335),(s*.328,2.255,.105))
    rail(paint,.026,(s*.567,2.265,.18),(s*.567,2.326,.068),(s*.695,2.326,.068),(s*.695,2.265,.18))
    # Edge scuffs on the nose and rock guards.
    for x,z,w in [(.731,.214,.081),(.777,.208,.042),(.445,.122,.086)]:
        y=2.158+.122/cos(.135)-(x-.676)*math.tan(.135)
        prism(edge,[(s*(x+u),y-u*math.tan(.135)+.002,z+h) for u,h in
              [(0,0),(.31*w,.009),(w,.01),(.7*w,.003)]],(0,.002,0))
# Exposed winch drum, motor, cable and fairlead.
box(frame,(0,2.147,.108),(.845,.29,.074),.015)
drum(dark,(0,2.192,.237),A,.099,.696)
for i in range(-8,9):
    drum(steel,(i*.021,2.192,.237),A,.104,.016)
for s in (-1,1):
    drum(frame,(s*.211,2.192,.237),A,.126,.049)
    drum(gold,(s*.323,2.192,.237),A,.102,.057)
box(steel,(0,2.317,.153),(.467,.037,.106),.017)
box(black,(0,2.34,.153),(.372,.021,.046),.009)
rail(gold,.019,(.025,2.343,.164),(.025,2.388,.073),(-.012,2.389,.028),(-.072,2.389,.045),(-.085,2.389,.099),(-.054,2.389,.117))
# Open tail. Tilted spare, load rails, rear lighting, shackle points.
box(dark,(0,-1.373,.491),(1.534,1.521,.145),.034)
box(frame,(0,-1.263,.563),(1.39,1.346,.075),.014)
for s in (-1,1):
    box(paint,(s*.739,-1.669,.604),(.23,.977,.174),.031)
    rail(steel,.034,(s*.634,-.646,.601),(s*.634,-.845,.779),(s*.634,-1.872,.779),(s*.634,-2.042,.583))
    rail(frame,.048,(s*.566,-1.893,.55),(s*.265,-1.55,.938),(s*.104,-1.205,.599))
    box(frame,(s*.565,-.912,.777),(.152,.382,.276),.027)
    box(gold,(s*.565,-.912,.836),(.173,.088,.179),.014)
    box(dark,(s*.801,-1.595,.817),(.208,.317,.136),.019)
    for y in (-1.676,-1.581,-1.486):
        box(black,(s*.801,y,.884),(.158,.042,.023),.005)
tyre(V((0,-1.573,.989)),V((0,-.756,.655)).normalized(),V((0,.655,.756)).normalized())
box(paint,(0,-2.089,.423),(1.733,.208,.453),.056,segments=2)
box(frame,(0,-2.183,.472),(1.759,.087,.247),.022)
for s in (-1,1):
    for j in range(3):
        face(red,-2.242,.035,[(s*(x+j*.093),z) for x,z in [(.484,.395),(.548,.395),(.62,.555),(.553,.555)]],.007)
    box(amber,(s*.799,-2.237,.466),(.049,.021,.137),.007)
    box(dark,(s*.587,-2.132,.194),(.685,.203,.147),.03)
    rail(paint,.025,(s*.409,-2.169,.208),(s*.409,-2.295,.104),(s*.524,-2.295,.104),(s*.524,-2.169,.208))
    rail(frame,.039,(s*.918,-1.987,.287),(s*.855,-2.257,.292),(s*.345,-2.264,.276),(s*.289,-2.165,.118))
    for x,z,w in [(.657,.147,.095),(.608,.149,.03),(.41,.223,.113),(.702,.192,.028)]:
        face(edge,-2.236,.004,[(s*(x+u),z+h) for u,h in [(0,0),(.45*w,.012),(w,.012),(.7*w,.004)]])
    for x in [.328,.794]:
        drum(steel,(s*x,-2.237,.189),B,.017,.017,6)
box(steel,(0,-2.137,.165),(.573,.218,.124),.021)
box(black,(0,-2.258,.165),(.178,.063,.092),.013)
box(dark,(0,-2.291,.165),(.107,.028,.053),.008)
# Convert Blender's built-in lettering to polygons; no font files required.
def label(words,pos,right,height,width,m):
    curve=bpy.data.curves.new("Type",'FONT')
    curve.body=words
    curve.align_x='CENTER'
    curve.align_y='CENTER'
    curve.resolution_u=3
    curve.space_character=1.1
    curve.offset=.012
    o=bpy.data.objects.new("Type",curve)
    scene.collection.objects.link(o)
    bpy.context.view_layer.update()
    mesh=o.to_mesh()
    mesh.calc_loop_triangles()
    sx,sy=width/o.dimensions.x,height/o.dimensions.y
    base=len(part.verts)
    part.verts.extend(tuple(V(pos)+right*v.co.x*sx+C*v.co.y*sy) for v in mesh.vertices)
    if m not in part.mats: part.mats.append(m)
    for tri in mesh.loop_triangles:
        part.faces.append(tuple(base+i for i in tri.vertices))
        part.indices.append(part.mats.index(m))
        part.smooth.append(False)
    o.to_mesh_clear()
    bpy.data.objects.remove(o,do_unlink=True)
label("BLACK PASS",(0,-2.233,.479),A,.107,.845,bone)
body=part.finish()
body["restLength"],body["minLength"],body["mountHeight"]=REST,MIN,MOUNT
body["wheelRadius"],body["track"],body["wheelbase"]=R,TRACK,BASE
p=V((-.398,.344,.822))
axis=V((0,-.85,.526)).normalized()
part=Assembly("SteeringWheel",p)
lathe(rubber,p,axis,[(.018*cos(i*pi/4),.173+.018*sin(i*pi/4)) for i in range(8)],28,True)
for a in [0,pi,1.5*pi]:
    tube(steel,p,p+.17*(A*cos(a)+axis.cross(A)*sin(a)),.017,8)
drum(dark,p,axis,.062,.074)
drum(paint,p+axis*.041,axis,.039,.01)
tube(frame,p,p-axis*.327,.036,12)
wheel=part.finish()
wheel["steeringAxis"]=[axis.x,axis.z,-axis.y]

# Check the wheel envelope before publishing, including extreme bump and steering.
def collision_tree(obj,transform):
    return BVHTree.FromPolygons([transform@v.co for v in obj.data.vertices],
                                [p.vertices[:] for p in obj.data.polygons])

bpy.context.view_layer.update()
fixed=collision_tree(body,body.matrix_world)
lo,hi=[V((op(v.co[i] for v in body.data.vertices) for i in range(3))) for op in (min,max)]
assert abs(hi.z-ROOF)<.1 and abs(lo.z-(centre.y-shell.y))<.05
assert max(abs(abs(v)-shell.z) for v in [hi.y,lo.y])<.15
assert max(abs(abs(v)-shell.x) for v in [hi.x,lo.x])<.25
lock=float(re.search(r"maxAngle = ([.\d]+)",physics)[1])
for obj in scene.objects:
    if not obj.name.startswith("Wheel_"): continue
    for a in ([-lock,0,lock] if obj.name.startswith("Wheel_F") else [0]):
        for length in (MIN,L,REST):
            p=obj.location.copy()
            p.z=MOUNT-length
            mat=Matrix.Translation(p)@rot(C,a).to_4x4()
            assert not fixed.overlap(collision_tree(obj,mat)), (obj.name,length,a)
bpy.ops.export_scene.gltf(filepath=str(OUT),export_format='GLB',export_extras=True,
    export_yup=True,export_animations=False,export_cameras=False,export_lights=False)
data=OUT.read_bytes()
doc=json.loads(data[20:20+struct.unpack_from("<I",data,12)[0]])
tris=sum(doc['accessors'][prim['indices']]['count']//3 for node in doc['nodes'] if 'mesh' in node
         for prim in doc['meshes'][node['mesh']]['primitives'])
print("Exported triangles:",tris,flush=True)
assert tris<=60000, tris
if "--model-only" in args: sys.exit(0)

scene.render.engine='CYCLES'
scene.cycles.device='CPU'
scene.cycles.samples=16
scene.cycles.seed=27
scene.cycles.use_denoising=True
scene.cycles.max_bounces=4
scene.render.use_compositing=False
scene.render.use_sequencer=False
scene.render.resolution_x,scene.render.resolution_y=960,540
scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
world=bpy.data.worlds.new("Studio")
scene.world=world
world.use_nodes=True
world.node_tree.nodes.get("Background").inputs['Color'].default_value=(.46,.54,.63,1)
world.node_tree.nodes.get("Background").inputs['Strength'].default_value=.52
part=Assembly("Stage")
box(material("Slate",(.166,.201,.224),.08,.56),(0,0,HUB-R-.026),(200,200,.05))
stage=part.finish()
def aim(o,point):
    o.rotation_euler=(V(point)-o.location).to_track_quat('-Z','Y').to_euler()

def softbox(pos,energy,size,color):
    light=bpy.data.lights.new("Softbox",'AREA')
    light.energy,light.shape,light.size,light.color=energy,'DISK',size,color
    obj=bpy.data.objects.new("Softbox",light)
    scene.collection.objects.link(obj)
    obj.location=pos
    aim(obj,(0,0,.32))
    return obj

softbox((3,4,6),965,4.5,(1,.84,.66))
softbox((-4,1,3),625,4,(.69,.81,1))
softbox((1,-4,4),1130,3.4,(1,.93,.8))
softbox((-1,-3,-4),640,3,(.82,.9,1))
cam=bpy.data.objects.new("Camera",bpy.data.cameras.new("Camera"))
scene.collection.objects.link(cam)
scene.camera=cam
views={"three-quarter":((5.7,7.35,3.21),6.35),"front":((0,9,.95),5.93),
       "rear":((0,-9,1.74),6.18),"side":((9,0,1.04),6.17),"underside":((9,.01,-32),5.86)}
for name,(pos,width) in views.items():
    if args and name not in args: continue
    stage.hide_render=name=="underside"
    cam.location=pos
    cam.data.type='PERSP' if name=="three-quarter" else 'ORTHO'
    cam.data.lens=44
    cam.data.ortho_scale=width
    aim(cam,(0,0,.17 if name in ("underside","three-quarter") else .383))
    scene.render.filepath=str(RENDERS/(name+".png"))
    bpy.ops.render.render(write_still=True)
