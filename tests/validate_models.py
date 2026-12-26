"""Check GLB structure, skeleton, normalized skin weights and non-static clips."""
from pathlib import Path
import struct,json, math
ROOT=Path(__file__).resolve().parents[1]
def check(path, expected):
    raw=path.read_bytes(); magic,version,total=struct.unpack_from('<4sII',raw)
    assert magic==b'glTF' and version==2 and total==len(raw)
    json_len,typ=struct.unpack_from('<II',raw,12)
    assert typ==0x4e4f534a
    model=json.loads(raw[20:20+json_len])
    binary=raw[28+json_len:]
    def data(index):
        a=model['accessors'][index]; v=model['bufferViews'][a['bufferView']]
        kind={5120:'b',5121:'B',5122:'h',5123:'H',5125:'I',5126:'f'}[a['componentType']]
        width={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
        fmt='<'+kind*width; step=v.get('byteStride',struct.calcsize(fmt))
        offset=v.get('byteOffset',0)+a.get('byteOffset',0)
        return [struct.unpack_from(fmt,binary,offset+step*i) for i in range(a['count'])]
    assert model.get('skins') and len(model['skins'][0]['joints'])>=17
    assert all('uri' not in i for i in model.get('images',[]))
    triangles=0
    for mesh in model['meshes']:
        for p in mesh['primitives']:
            att=p['attributes']; assert 'JOINTS_0' in att and 'WEIGHTS_0' in att
            weights=data(att['WEIGHTS_0'])
            assert all(abs(sum(w)-1)<.002 for w in weights)
            triangles+=model['accessors'][p['indices']]['count']//3
    assert {a['name'] for a in model['animations']}==expected
    print(path.name, 'triangles',triangles,'joints',len(model['skins'][0]['joints']),'size',round(len(raw)/1e6,2),'MB')
    for anim in model['animations']:
        moving=0;duration=0
        for channel in anim['channels']:
            sampler=anim['samplers'][channel['sampler']]
            times=data(sampler['input']); values=data(sampler['output'])
            duration=max(duration,times[-1][0])
            if any(any(abs(x-y)>1e-4 for x,y in zip(values[0],v)) for v in values[1:]): moving+=1
        assert moving>0 and duration>0
        print(' ',anim['name'],round(duration,3),'sec',moving,'animated channels')
check(ROOT/'models/amaan.glb',{'Idle','Walk','Run','Flash'})
check(ROOT/'models/mitraman.glb',{'Idle','Walk','Run','Pose','Attack'})
