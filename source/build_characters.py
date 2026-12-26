import bpy, math, os, random, sys
from mathutils import Vector, Quaternion
from math import sin,cos,pi
import numpy as np
OUT=os.path.abspath(sys.argv[sys.argv.index('--')+1]) if '--' in sys.argv else os.getcwd()
os.makedirs(OUT+'/models',exist_ok=True); os.makedirs(OUT+'/previews',exist_ok=True)
random.seed(8)
def material(name, color, rough=.8, metal=0, emission=None, tex=False):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF'); p.inputs['Base Color'].default_value=(*color,1); p.inputs['Roughness'].default_value=rough; p.inputs['Metallic'].default_value=metal
    if emission: p.inputs['Emission Color'].default_value=(*emission,1); p.inputs['Emission Strength'].default_value=2.6
    if tex:
        n=256; rng=np.random.default_rng(142); yy,xx=np.mgrid[0:n,0:n]; grain=1+.075*rng.standard_normal((n,n))+.055*np.sin(xx*2*pi/5)*np.cos(yy*2*pi/5)+.035*np.sin(xx*.09+yy*.12)
        a=np.ones((n,n,4),np.float32)
        # Texture pixel colors are linear when stored in Blender generated image.
        for i,c in enumerate(color): a[:,:,i]=np.clip(c*grain,0,1)
        im=bpy.data.images.new(name+' woven surface',n,n); im.colorspace_settings.name='Linear Rec.709'; im.pixels.foreach_set(a.ravel()); im.pack()
        node=m.node_tree.nodes.new('ShaderNodeTexImage'); node.image=im; m.node_tree.links.new(node.outputs['Color'],p.inputs['Base Color'])
    return m
def setup():
    bpy.ops.object.select_all(action='SELECT'); bpy.ops.object.delete(use_global=False)
    for m in list(bpy.data.materials): bpy.data.materials.remove(m)
def rig_make():
    global rig, parts
    arm=bpy.data.armatures.new('HumanoidSkeleton'); rig=bpy.data.objects.new('CharacterRig',arm); bpy.context.collection.objects.link(rig); bpy.context.view_layer.objects.active=rig; rig.select_set(True); bpy.ops.object.mode_set(mode='EDIT')
    defs={'hips':((0,0,.94),(0,0,1.09),None),'spine':((0,0,1.09),(0,0,1.28),'hips'),'chest':((0,0,1.28),(0,0,1.46),'spine'),'neck':((0,0,1.46),(0,0,1.56),'chest'),'head':((0,0,1.56),(0,0,1.82),'neck')}
    for s,k in [(-1,'L'),(1,'R')]:
        defs.update({'upperArm.'+k:((s*.208,0,1.43),(s*.275,0,1.19),'chest'),'forearm.'+k:((s*.275,0,1.19),(s*.31,-.008,.99),'upperArm.'+k),'hand.'+k:((s*.31,-.008,.99),(s*.315,-.012,.88),'forearm.'+k),
        'thigh.'+k:((s*.088,0,.98),(s*.095,0,.53),'hips'),'shin.'+k:((s*.095,0,.53),(s*.10,0,.13),'thigh.'+k),'foot.'+k:((s*.10,0,.13),(s*.10,-.15,.07),'shin.'+k)})
    for name,(a,b,parent) in defs.items():
        bone=arm.edit_bones.new(name); bone.head=a; bone.tail=b
        if parent: bone.parent=arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT'); parts=[]
def bind(obj,fn):
    obj.parent=rig; mod=obj.modifiers.new('Skin','ARMATURE'); mod.object=rig
    groups={}
    for v in obj.data.vertices:
        weights=fn(obj.matrix_local@v.co)
        for b,w in weights.items():
            if w<.0001: continue
            if b not in groups: groups[b]=obj.vertex_groups.new(name=b)
            groups[b].add([v.index],w,'REPLACE')
    parts.append(obj); return obj
def rigid(b): return lambda p:{b:1}
def blend(a,b,z,lo,hi):
    t=max(0,min(1,(z-lo)/(hi-lo))); return {a:1-t,b:t}
def torso_w(p):
    z=p.z
    if z<1.2:return blend('hips','spine',z,1.03,1.18)
    return blend('spine','chest',z,1.2,1.35)
def mesh(name,verts,faces,mat,weights,uvs=None):
    me=bpy.data.meshes.new(name); me.from_pydata(verts,[],faces); me.update()
    ob=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(ob); ob.data.materials.append(mat)
    for poly in me.polygons: poly.use_smooth=True
    if uvs:
        layer=me.uv_layers.new(name='UVMap')
        for poly in me.polygons:
            for li in poly.loop_indices: layer.data[li].uv=uvs[me.loops[li].vertex_index]
    return bind(ob,weights)
def loft(name,rings,mat,weights,n=32,fold=.0,face=False):
    # z, x center, y center, x radius, y radius; front is -Y
    v=[]; uv=[]
    for j,(z,x,y,rx,ry) in enumerate(rings):
        for i in range(n):
            a=2*pi*i/n; f=1+fold*(sin(5*a+j*.9)+.6*cos(9*a-j*1.2))
            xx=x+rx*cos(a)*f; yy=y+ry*sin(a)*f
            if face and sin(a)<0:
                # Brow, cheekbones, jaw and eye sockets built into facial surface.
                u=abs(cos(a)); front=(-sin(a))**4
                yy+=front*(.011*math.exp(-((z-1.662)/.018)**2)*math.exp(-((u-.43)/.32)**2)-.012*math.exp(-((z-1.635)/.022)**2)*math.exp(-((u-.56)/.35)**2)-.008*math.exp(-((z-1.693)/.019)**2))
            v.append((xx,yy,z)); uv.append((i/n,j/max(1,len(rings)-1)))
    f=[]
    for j in range(len(rings)-1):
        for i in range(n): a=j*n+i; b=j*n+(i+1)%n; f.append((a,b,b+n,a+n))
    f+=[tuple(range(n-1,-1,-1)),tuple((len(rings)-1)*n+i for i in range(n))]
    return mesh(name,v,f,mat,weights,uv)
def ell(name,loc,scale,mat,bone,seg=20,rings=12,rot=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg,ring_count=rings,location=loc); o=bpy.context.object; o.name=name; o.scale=scale
    if rot:o.rotation_euler=rot
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    o.data.materials.append(mat)
    for p in o.data.polygons:p.use_smooth=True
    return bind(o,rigid(bone))
def box(name,loc,scale,mat,bone,bevel=.004,rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc); o=bpy.context.object; o.name=name; o.dimensions=scale
    if rot:o.rotation_euler=rot
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel:
        mod=o.modifiers.new('Rounded edges','BEVEL');mod.width=bevel;mod.segments=2
        bpy.context.view_layer.objects.active=o;bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True);o.data.materials.append(mat)
    return bind(o,rigid(bone))
def strand(name,points,radius,mat,bone):
    c=bpy.data.curves.new(name,'CURVE');c.dimensions='3D';c.resolution_u=3;c.bevel_depth=radius;c.bevel_resolution=2; sp=c.splines.new('POLY');sp.points.add(len(points)-1)
    for p,co in zip(sp.points,points):p.co=(*co,1)
    o=bpy.data.objects.new(name,c);bpy.context.collection.objects.link(o);o.data.materials.append(mat)
    bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o;bpy.ops.object.convert(target='MESH');return bind(o,rigid(bone))
def build(enemy):
    setup();rig_make()
    skin=material('Ashened skin' if enemy else 'Warm skin',(.22,.18,.15) if enemy else (.31,.13,.055),.82,tex=True)
    lip=material('Lip and eyelid',(.13,.065,.048) if enemy else (.29,.093,.052))
    hair=material('Coal-black hair',(.019,.013,.011),.88,tex=True)
    hair_hi=material('Hair ridges',(.033,.024,.019),.85)
    white=material('Eye whites',(.69,.63,.52),.36)
    iris=material('Amber curse' if enemy else 'Brown iris',(.58,.22,.02) if enemy else (.073,.031,.012),.34,emission=(1,.26,.035) if enemy else None)
    black=material('Charcoal leather',(.018,.022,.026),.52,tex=True)
    shirt=material('Wine theatrical brocade' if enemy else 'Ivory cotton',(.105,.012,.022) if enemy else (.63,.60,.54),.92,tex=True)
    edge=material('Antique gold' if enemy else 'Shirt seam',(.45,.25,.065) if enemy else (.42,.40,.36),.62,.43 if enemy else 0)
    pants=material('Coal twill' if enemy else 'Black trousers',(.042,.035,.038) if enemy else (.038,.042,.046),.91,tex=True)
    mask=material('Weathered bronze mask',(.34,.21,.083),.52,.6,tex=True)
    metal=material('Brushed gunmetal',(.27,.28,.30),.36,.7)
    # Trousers and shoes. Knee and hip transitions are skinned, not rigid.
    loft('Pelvis',[(.90,0,.005,.133,.069),(.94,0,0,.161,.096),(.99,0,0,.156,.103),(1.025,0,0,.147,.095)],pants,rigid('hips'),fold=.015)
    for s,k in [(-1,'L'),(1,'R')]:
        thigh='thigh.'+k; shin='shin.'+k;foot='foot.'+k
        def legw(p,thigh=thigh,shin=shin):return blend(shin,thigh,p.z,.48,.60)
        loft('Tailored trouser '+k,[(.12,s*.10,0,.052,.054),(.17,s*.10,0,.064,.061),(.26,s*.10,0,.066,.067),(.35,s*.099,0,.068,.071),(.48,s*.095,0,.066,.069),(.55,s*.095,0,.071,.073),(.64,s*.093,.002,.078,.083),(.77,s*.09,.005,.087,.088),(.90,s*.088,0,.094,.092),(.955,s*.086,0,.090,.093),(.99,s*.08,0,.079,.083)],pants,legw,fold=.035)
        loft('Boot sole '+k,[(.025,s*.10,-.055,.068,.125),(.047,s*.10,-.055,.069,.125),(.064,s*.10,-.055,.066,.121)],black,rigid(foot),n=24)
        loft('Leather shoe '+k,[(.057,s*.10,-.055,.066,.121),(.082,s*.10,-.055,.065,.118),(.105,s*.10,-.035,.058,.093),(.145,s*.10,.004,.049,.058),(.18,s*.10,.006,.052,.051)],black,rigid(foot),n=28)
        for j in range(4):strand('Lace',[(s*.10-.035,-.10+j*.015,.116+j*.006),(s*.10+.035,-.095+j*.015,.116+j*.006)],.002,edge if enemy else metal,foot)
    # Tailored torso with waist, chest, shoulder and fabric folds.
    loft('Fitted shirt or coat',[(.981,0,0,.149,.098),(1.02,0,0,.155,.105),(1.06,0,0,.153,.105),(1.13,0,0,.151,.105),(1.20,0,0,.171,.111),(1.30,0,0,.193,.12),(1.39,0,.001,.21,.103),(1.43,0,0,.203,.09),(1.47,0,0,.09,.062)],shirt,torso_w,fold=.028)
    # belt, metal buckle, placket, buttons
    loft('Waist belt',[(.976,0,0,.161,.109),(1.009,0,0,.161,.113)],black,rigid('hips'),n=36)
    box('Belt buckle',(0,-.116,.989),(.052,.012,.03),edge if enemy else metal,'hips')
    if enemy:
        # Dramatic split tails, irregular hem. Different silhouette from existing game.
        v=[]; uv=[]; f=[]; n=47
        # Split front at the bottom, gradually closing at the belt. Contoured drape.
        for j,(z,rx,ry,gap) in enumerate([(.575,.243,.173,.43),(.67,.231,.158,.38),(.775,.220,.149,.28),(.88,.216,.136,.14),(.945,.202,.126,.08),(.985,.171,.115,.03)]):
            for i in range(n):
                t=i/(n-1); a=-pi/2+gap+(2*pi-2*gap)*t
                wave=.006*sin(a*11+j); zz=z+(.027*sin(a*3)+.013*sin(a*7) if j==0 else 0)
                v.append(((rx+wave)*cos(a),(ry+wave)*sin(a),zz));uv.append((t,j/5))
        for j in range(5):
            for i in range(n-1):
                a=j*n+i;f.append((a,a+1,a+1+n,a+n))
        def coat_skin(p):
            t=max(0,min(.78,(.96-p.z)/.43))
            side=max(0,min(1,.5+p.x/.22))
            return {'hips':1-t,'thigh.L':t*(1-side),'thigh.R':t*side}
        mesh('Open draped theatre coat',v,f,shirt,coat_skin,uv)
    else:
        box('Front shirt placket',(0,-.112,1.245),(.025,.007,.44),shirt,'chest',.002)
    for j in range(6):
        z=1.05+j*.062; yy=-.111-.009*sin(j*.55)
        ell('Button',(0,yy,z),(.009,.004,.009),edge,'spine' if z<1.22 else 'chest',12,8)
    # Neck and collar
    loft('Neck',[(1.415,0,0,.064,.06),(1.50,0,0,.056,.053),(1.55,0,0,.061,.059),(1.58,0,0,.07,.064)],skin,rigid('neck'),n=28)
    if enemy:
        loft('High embroidered collar',[(1.438,0,0,.091,.073),(1.485,0,0,.079,.069),(1.504,0,0,.077,.069)],shirt,rigid('chest'),n=32)
        loft('Gold collar piping',[(1.50,0,0,.079,.071),(1.506,0,0,.079,.071)],edge,rigid('chest'))
        for s in [-1,1]:
            strand('Gold lapel',[(s*.065,-.069,1.48),(s*.117,-.105,1.36),(s*.068,-.121,1.25),(s*.043,-.115,1.15)],.006,edge,'chest')
    else:
        for s in [-1,1]:
            mesh('Spread collar',[(s*.052,-.065,1.48),(s*.107,-.091,1.44),(s*.081,-.127,1.365),(s*.025,-.113,1.42),(s*.066,-.075,1.486)],[(0,1,2,3),(0,4,1)],shirt,rigid('chest'))
        box('Press badge',(-.121,-.115,1.31),(.064,.008,.035),black,'chest')
        box('Badge line',(-.121,-.121,1.313),(.042,.003,.006),metal,'chest',.001)
    # Upper sleeve and exposed forearms / sleeve cuff. Each sleeve is skin weighted across elbow.
    for s,k in [(-1,'L'),(1,'R')]:
        upper='upperArm.'+k; fore='forearm.'+k; hand='hand.'+k
        def armw(p,upper=upper,fore=fore):return blend(fore,upper,p.z,1.14,1.24)
        sleeve_bottom=1.005 if enemy else 1.135
        rings=[(sleeve_bottom,s*(.307 if enemy else .284),0,.041,.043),(sleeve_bottom+.022,s*(.30 if enemy else .279),0,.045,.046)]
        if enemy:rings.extend([(1.14,s*.284,0,.05,.05),(1.20,s*.273,0,.052,.055)])
        else:rings.append((1.19,s*.275,0,.056,.055))
        rings.extend([(1.28,s*.248,0,.061,.060),(1.36,s*.225,0,.068,.065),(1.409,s*.204,0,.067,.066),(1.436,s*.185,0,.049,.052)])
        loft('Sleeve '+k,rings,shirt,armw,n=28,fold=.044)
        loft('Folded cuff '+k,[(sleeve_bottom-.007,s*(.308 if enemy else .284),0,.045,.046),(sleeve_bottom+.025,s*(.301 if enemy else .279),0,.047,.048)],edge if enemy else shirt,armw,n=24,fold=.025)
        if not enemy:
            loft('Exposed forearm '+k,[(.982,s*.31,-.006,.029,.032),(1.03,s*.300,0,.036,.036),(1.09,s*.291,0,.043,.042),(1.16,s*.28,0,.045,.043)],skin,rigid(fore),n=24)
        else:
            loft('Wrist '+k,[(.977,s*.311,-.007,.028,.030),(1.025,s*.306,0,.035,.035)],skin,rigid(fore),n=24)
        ell('Palm '+k,(s*.314,-.009,.952),(.035,.024,.046),skin,hand)
        for j in range(4):
            x=s*(.29+j*.015); z=.923- (.012 if j in [1,2] else 0)
            ell('Finger '+k+str(j),(x,-.012,z-.015),(.0085,.012,.029),skin,hand,16,9,rot=(.16,0,s*.04))
            ell('Nail '+k+str(j),(x,-.023,z-.030),(.005,.003,.009),lip if enemy else skin,hand,12,7)
        ell('Thumb '+k,(s*.282,-.020,.946),(.012,.013,.033),skin,hand,16,10,rot=(0,s*.45,0))
    if not enemy:
        loft('Wristwatch band',[(1.004,-.306,0,.039,.037),(1.034,-.301,0,.039,.037)],black,rigid('forearm.L'),n=24)
        box('Watch face',(-.304,-.039,1.02),(.04,.014,.037),metal,'forearm.L');box('Watch glass',(-.304,-.048,1.02),(.030,.006,.029),black,'forearm.L')
        # small handheld camera in player's right hand
        box('Camcorder body',(.319,-.057,.944),(.083,.098,.064),black,'hand.R',.008)
        ell('Camera lens rim',(.319,-.111,.945),(.026,.013,.026),metal,'hand.R')
        ell('Camera glass',(.319,-.121,.945),(.021,.006,.021),black,'hand.R')
    if enemy:
        darkmask=material('Blackened theatrical enamel',(.042,.029,.027),.48,.42,tex=True)
        recess=material('Eye cavity',(.004,.003,.003),.95)
        # Original continuous angular mask, sculpted ridge, angular sockets, long chin.
        loft('Head behind mask',[(1.51,0,0,.045,.045),(1.55,0,0,.071,.068),(1.61,0,0,.09,.085),(1.68,0,.005,.099,.094),(1.74,0,.009,.095,.089),(1.79,0,.013,.058,.055),(1.805,0,.013,.018,.018)],black,rigid('head'),n=32)
        # Front face shield is a grid with sculpted depth and taper.
        v=[]; f=[]; uv=[]; n=27
        profile=[(1.515,.025,.050),(1.54,.053,.078),(1.57,.076,.095),(1.61,.093,.104),(1.65,.101,.099),(1.685,.107,.105),(1.725,.10,.098),(1.76,.073,.083),(1.79,.032,.056)]
        for j,(z,w,d) in enumerate(profile):
            for i in range(n):
                a=-1+2*i/(n-1);xx=w*a
                yy=-d*math.sqrt(max(.15,1-.70*a*a))
                yy-=.028*math.exp(-(a/.20)**2)*math.exp(-((z-1.635)/.046)**2)
                yy-=.009*math.exp(-((abs(a)-.63)/.22)**2)*math.exp(-((z-1.61)/.036)**2)
                v.append((xx,yy,z+.006*a if j>5 else z));uv.append((i/(n-1),j/(len(profile)-1)))
        for j in range(len(profile)-1):
            for i in range(n-1):
                aa=j*n+i;f.append((aa,aa+1,aa+1+n,aa+n))
        mesh('Sculpted lacquer mask',v,f,darkmask,rigid('head'),uv)
        # oblique amber eye slits framed by dark recessed eye sockets
        for side in [-1,1]:
            def slit(name,points,mat): return mesh(name,[(side*x,y,z) for x,y,z in points],[(0,1,2,3)],mat,rigid('head'))
            slit('Recessed eye socket',[(.018,-.107,1.668),(.075,-.094,1.682),(.077,-.099,1.651),(.025,-.114,1.647)],recess)
            slit('Amber eye slit',[(.027,-.115,1.661),(.067,-.103,1.673),(.062,-.105,1.658),(.032,-.116,1.653)],iris)
            strand('Bronze brow blade',[(side*.018,-.118,1.675),(side*.055,-.108,1.69),(side*.092,-.083,1.687)],.005,mask,'head')
            strand('Bronze cheek contour',[(side*.091,-.079,1.65),(side*.074,-.098,1.61),(side*.044,-.093,1.57)],.003,mask,'head')
        strand('Mask expression slit',[(-.044,-.092,1.584),(-.024,-.104,1.578),(0,-.109,1.576),(.024,-.104,1.578),(.044,-.092,1.584)],.005,recess,'head')
        strand('Asymmetric gold fracture',[(-.039,-.086,1.77),(-.021,-.102,1.736),(-.044,-.106,1.71),(-.026,-.117,1.69)],.003,mask,'head')
        strand('Mask center line',[(0,-.058,1.787),(0,-.105,1.728),(0,-.137,1.64),(0,-.112,1.60)],.003,mask,'head')
        # Hood-like high swept head covering and flared back, distinct silhouette.
        loft('Tapered stage hood',[(1.575,0,.044,.082,.055),(1.63,0,.038,.102,.073),(1.70,0,.029,.109,.083),(1.75,0,.018,.109,.091),(1.80,0,.016,.082,.069),(1.83,0,.022,.055,.05),(1.845,0,.03,.019,.023)],black,rigid('head'),n=36,fold=.025)
    else:
        # Sculpted head silhouette, not primitive sphere.
        loft('Sculpted facial anatomy',[(1.51,0,-.001,.037,.041),(1.53,0,-.012,.057,.066),(1.55,0,-.006,.078,.078),(1.58,0,.001,.087,.084),(1.61,0,0,.092,.091),(1.635,0,.002,.097,.092),(1.66,0,.003,.095,.090),(1.685,0,.003,.096,.090),(1.71,0,.005,.093,.088),(1.74,0,.009,.084,.082),(1.766,0,.012,.063,.063),(1.78,0,.012,.026,.028)],skin,rigid('head'),n=48,face=True)
        for s in [-1,1]:
            ell('Ear',(s*.098,.0,1.638),(.017,.012,.032),skin,'head',22,12)
            ell('Inner ear',(s*.102,-.010,1.639),(.012,.006,.023),lip,'head')
            # almond eyes with lids and iris inset
            ell('Eye socket',(s*.042,-.084,1.665),(.026,.006,.012),lip,'head')
            ell('Eye',(s*.042,-.087,1.665),(.020,.005,.0075),white,'head')
            ell('Iris',(s*.042,-.093,1.665),(.0072,.003,.0072),iris,'head',20,12)
            if not enemy:ell('Pupil',(s*.042,-.096,1.665),(.004,.002,.004),black,'head',16,8)
            strand('Upper eyelid',[(s*.017,-.092,1.666),(s*.03,-.093,1.672),(s*.048,-.094,1.672),(s*.063,-.088,1.667)],.0032,skin,'head')
            strand('Eyebrow',[(s*.018,-.095,1.688),(s*.037,-.096,1.696),(s*.055,-.091,1.695),(s*.075,-.085,1.688)],.006 if not enemy else .004,hair,'head')
        ell('Nose bridge',(0,-.094,1.652),(.012,.015,.029),skin,'head')
        ell('Nose tip',(0,-.114,1.626),(.016,.013,.013),skin,'head')
        for s in [-1,1]:
            ell('Nostril wing',(s*.014,-.106,1.619),(.009,.009,.008),skin,'head')
            ell('Nostril',(s*.011,-.119,1.616),(.005,.003,.004),lip,'head')
        strand('Upper lip',[(-.032,-.086,1.587),(-.016,-.097,1.594),(0,-.098,1.592),(.015,-.097,1.594),(.032,-.086,1.587)],.004,lip,'head')
        strand('Lower lip',[(-.029,-.089,1.586),(0,-.101,1.582),(.029,-.089,1.586)],.004,lip,'head')
        if not enemy:
            # beard follows jaw, moustache follows upper lip; discrete sculpted strands
            for s in [-1,1]:
                for j in range(8):
                    t=j/7; x=s*(.081*(1-t)+.024*t); y=-.041-.042*t; z=1.61-.067*t
                    ell('Coherent beard',(x,y,z),(.016,.014,.022),hair,'head',14,9,rot=(0,s*.48,0))
                strand('Moustache',[(s*.005,-.106,1.608),(s*.019,-.105,1.605),(s*.038,-.091,1.595)],.008,hair,'head')
            ell('Chin beard',(0,-.070,1.549),(.052,.026,.028),hair,'head')
            ell('Soul patch',(0,-.093,1.569),(.015,.006,.008),hair,'head')
        # Sculpted hair volume, side taper and locks. Distinct asymmetrical swept shapes.
        loft('Hair cap',[(1.648,0,.036,.086,.059),(1.681,0,.028,.101,.083),(1.715,0,.016,.100,.094),(1.746,0,.009,.096,.092),(1.775,0,.014,.081,.078),(1.798,0,.015,.056,.050),(1.811,0,.018,.023,.027)],hair,rigid('head'),n=36,fold=.05)
        for j in range(9):
            x=-.076+j*.017; z=1.752+.023*sin((j+1)*.32)+.005*sin(j*2.4)
            ell('Swept hair lock',(x,-.029,z),(.022,.057,.019),hair,'head',18,12,rot=(0,-.3,.48))
            strand('Hair flow',[(x-.018,-.053,z+.013),(x,-.071,z+.01),(x+.025,-.048,z+.017)],.0015,hair_hi,'head')
        for s in [-1,1]:
            ell('Sideburn',(s*.085,-.039,1.679),(.019,.024,.043),hair,'head')
    # Join skin meshes to one draw object (one primitive per material).
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:o.select_set(True)
    bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();body=bpy.context.object;body.name=('Mitraman' if enemy else 'Amaan')+'_SkinnedMesh'
    # Correct normals and triangulation upon GLTF export.
    bpy.context.view_layer.objects.active=rig
    return body
def rot(bone,xyz):
    pb=rig.pose.bones[bone];q=pb.bone.matrix_local.to_quaternion()
    rx=Quaternion((1,0,0),xyz[0]); ry=Quaternion((0,1,0),xyz[1]);rz=Quaternion((0,0,1),xyz[2])
    pb.rotation_mode='QUATERNION';pb.rotation_quaternion=q.inverted()@rz@ry@rx@q
def action(name,frames,enemy):
    rig.animation_data_create();a=bpy.data.actions.new(name);rig.animation_data.action=a
    for i in range(0,frames+1,3):
        t=i/frames; phase=2*pi*t
        for pb in rig.pose.bones:pb.rotation_mode='QUATERNION';pb.rotation_quaternion=(1,0,0,0);pb.location=(0,0,0)
        hip=rig.pose.bones['hips']; # hip rest axis local Y maps world Z
        if name in ['Walk','Run']:
            run=name=='Run'; amp=.76 if run else .40
            hip.location.y=(.035 if run else .014)*(1-cos(2*phase))*.5
            rot('spine',(.16 if run else .065, .035*sin(phase), .035*cos(phase)))
            rot('head',(-.06 if run else -.02,0,-.025*cos(phase)))
            for s,k in [(-1,'L'),(1,'R')]:
                sw=s*sin(phase);rot('thigh.'+k,(amp*sw,0,0));rot('shin.'+k,(max(0,sw)*(.9 if run else .48),0,0));rot('foot.'+k,(.16*sw,0,0))
                rot('upperArm.'+k,(-amp*sw*(.6 if enemy else .85)-(.26 if enemy and run else 0),0,s*.055))
                rot('forearm.'+k,(-.30-(.38 if run else .12)*max(0,sw),0,0))
        elif name=='Idle':
            hip.location.y=.005*sin(phase);rot('chest',(.023*sin(phase),.01*sin(phase),0));rot('head',(.02*sin(phase),0,.05*sin(phase)))
            for s,k in [(-1,'L'),(1,'R')]:rot('upperArm.'+k,(.04*sin(phase+s),0,s*.015));rot('forearm.'+k,(-.18 if not enemy else -.12,0,0))
        elif name=='Pose':
            p=sin(pi*t);rot('spine',(.15*p,0,0));rot('head',(-.12*p,0,.16*sin(phase)));rot('upperArm.R',(-1.9*p,0,.3*p));rot('forearm.R',(-.65*p,0,0));rot('upperArm.L',(-.5*p,0,-.26*p));rot('forearm.L',(-.8*p,0,0))
        elif name=='Attack':
            p=sin(pi*t);rot('spine',(.28*p,0,0));rot('head',(-.12*p,0,.12*p))
            for s,k in [(-1,'L'),(1,'R')]:rot('upperArm.'+k,(-1.33*p,0,s*.22*p));rot('forearm.'+k,(-.55*p,0,0))
        elif name=='Flash':
            p=sin(pi*t);rot('upperArm.R',(-1.05*p,0,.12*p));rot('forearm.R',(-1.1*p,0,0));rot('head',(-.08*p,0,0))
        for pb in rig.pose.bones:
            pb.keyframe_insert('rotation_quaternion',frame=i)
            pb.keyframe_insert('location',frame=i)
    track=rig.animation_data.nla_tracks.new();track.name=name;strip=track.strips.new(name,0,a);track.mute=True;rig.animation_data.action=None
    return track
def render(name,enemy,head=False):
    # render geometry alone, no environment assets needed
    scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=24;scene.cycles.use_denoising=False
    scene.world.color=(.035,.035,.035)
    bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,.016)); floor=bpy.context.object;floor.data.materials.append(material('Gallery floor',(.035,.038,.046),.84))
    target=Vector((0,0,1.64 if head else .92))
    bpy.ops.object.camera_add(location=(.44,-1.7,1.7) if head else (2.1,-5.2,2.0));cam=bpy.context.object;cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=.46 if head else 2.02;scene.camera=cam
    for loc,power,col,size in [((-.9,-2.5,3.3),155,(1,.81,.62),2),((1,-1.5,2.2),80,(.50,.68,1),1.6),((.4,1.2,2.6),150,(1,.47,.21),1.2)]:
        bpy.ops.object.light_add(type='AREA',location=loc);l=bpy.context.object;l.data.energy=power;l.data.color=col;l.data.shape='DISK';l.data.size=size;l.rotation_euler=(target-l.location).to_track_quat('-Z','Y').to_euler()
    scene.render.resolution_x=660 if head else 550;scene.render.resolution_y=660 if head else 850;scene.render.resolution_percentage=100
    scene.view_settings.view_transform='AgX';scene.render.image_settings.file_format='PNG';scene.render.filepath=OUT+'/previews/'+name+'.png';bpy.ops.render.render(write_still=True)
def create(enemy):
    name='mitraman' if enemy else 'amaan';body=build(enemy)
    tracks=[action(n,f,enemy) for n,f in ([('Idle',60),('Walk',30),('Run',24),('Pose',48),('Attack',24)] if enemy else [('Idle',60),('Walk',30),('Run',24),('Flash',18)])]
    for t in tracks:t.mute=False
    bpy.context.scene.render.fps=30;bpy.context.scene.frame_set(0)
    bpy.ops.object.select_all(action='DESELECT');rig.select_set(True);body.select_set(True);bpy.context.view_layer.objects.active=rig
    # export NLA tracks as separate named glTF animations
    bpy.ops.export_scene.gltf(filepath=OUT+'/models/'+name+'.glb',export_format='GLB',use_selection=True,export_animations=True,export_animation_mode='NLA_TRACKS',export_yup=True)
    for t in tracks:t.mute=True
    bpy.context.scene.frame_set(0)
    for p in rig.pose.bones:p.rotation_quaternion=(1,0,0,0);p.location=(0,0,0)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=OUT+'/source/'+name+'.blend')
    render(name,enemy)
    if enemy:
        # remove non-model render objects and make a separate close-up
        for o in list(bpy.context.scene.objects):
            if o!=rig and o!=body:bpy.data.objects.remove(o,do_unlink=True)
        render('mitraman_closeup',enemy,True)
for enemy in ((True,) if '--enemy-only' in sys.argv else (False,True)):create(enemy)
