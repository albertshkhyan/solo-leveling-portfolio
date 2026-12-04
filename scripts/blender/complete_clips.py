"""Give every single-frame clip an explicit key for every joint (T/R/S), using the node's rest
TRS for channels the clip omits — so Blender evaluates the poses exactly like three.js does."""
import json, struct, sys, os, base64
src_dir, out_dir = sys.argv[1], sys.argv[2]
g = json.load(open(os.path.join(src_dir, 'scene.gltf')))
binary = bytearray(open(os.path.join(src_dir, g['buffers'][0]['uri']), 'rb').read())
N = g['nodes']; joints = g['skins'][0]['joints']

def pad4():
    while len(binary) % 4: binary.append(0)

def add_accessor(floats, typ):
    pad4(); off = len(binary)
    binary.extend(struct.pack(f'<{len(floats)}f', *floats))
    g['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': len(floats) * 4})
    count = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[typ]
    acc = {'bufferView': len(g['bufferViews']) - 1, 'componentType': 5126, 'count': len(floats) // count, 'type': typ}
    if typ == 'SCALAR': acc['min'] = [min(floats)]; acc['max'] = [max(floats)]
    g['accessors'].append(acc)
    return len(g['accessors']) - 1

time_acc = add_accessor([0.0], 'SCALAR')
added = 0
for anim in g['animations']:
    have = {(c['target']['node'], c['target']['path']) for c in anim['channels']}
    for j in joints:
        n = N[j]
        assert 'matrix' not in n, 'joint uses matrix'
        for path, default, typ in (('translation', [0, 0, 0], 'VEC3'), ('rotation', [0, 0, 0, 1], 'VEC4'), ('scale', [1, 1, 1], 'VEC3')):
            if (j, path) in have: continue
            out = add_accessor(n.get(path, default), typ)
            anim['samplers'].append({'input': time_acc, 'output': out, 'interpolation': 'LINEAR'})
            anim['channels'].append({'sampler': len(anim['samplers']) - 1, 'target': {'node': j, 'path': path}})
            added += 1
g['buffers'][0]['byteLength'] = len(binary)
open(os.path.join(out_dir, g['buffers'][0]['uri']), 'wb').write(binary)
json.dump(g, open(os.path.join(out_dir, 'scene.gltf'), 'w'))
print('channels added', added)
