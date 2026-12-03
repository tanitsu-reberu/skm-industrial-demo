"""Deterministic original SKM vector animations. No raster images, fonts or effects."""
import gzip
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/telegram/assets/tgs'
RED = [0.91, 0.02, 0.08, 1]
WHITE = [0.97, 0.97, 0.98, 1]
DARK = [0.09, 0.09, 0.105, 1]
GREEN = [0.25, 0.84, 0.57, 1]


def fixed(value):
    return {'a': 0, 'k': value}


def loop(values):
    frames = []
    for index, value in enumerate(values):
        frame = {'t': index * 72 / (len(values) - 1), 's': value}
        if index + 1 < len(values):
            frame.update(e=values[index + 1], i={'x': [0.67], 'y': [1]}, o={'x': [0.33], 'y': [0]})
        frames.append(frame)
    return {'a': 1, 'k': frames}


def path(points, color=WHITE, width=14, closed=False, fill=None):
    shape = {'ty': 'sh', 'ks': fixed({'i': [[0, 0]] * len(points), 'o': [[0, 0]] * len(points), 'v': points, 'c': closed})}
    result = [shape]
    if fill:
        result.append({'ty': 'fl', 'c': fixed(fill), 'o': fixed(100), 'r': 1})
    if color:
        result.append({'ty': 'st', 'c': fixed(color), 'o': fixed(100), 'w': fixed(width), 'lc': 2, 'lj': 2, 'ml': 4})
    return group(result)


def group(items, **transform):
    return {'ty': 'gr', 'it': [*items, {'ty': 'tr', 'p': fixed([0, 0]), 'a': fixed([0, 0]),
            's': fixed([100, 100]), 'r': fixed(0), 'o': fixed(100), **transform}]}


def ellipse(center, size, color, stroke=None):
    items = [{'ty': 'el', 'p': fixed(center), 's': fixed(size)}]
    if color:
        items.append({'ty': 'fl', 'c': fixed(color), 'o': fixed(100), 'r': 1})
    if stroke:
        items.append({'ty': 'st', 'c': fixed(stroke), 'o': fixed(100), 'w': fixed(12), 'lc': 2, 'lj': 2})
    return group(items)


def layer(name, shapes, scale=None, rotation=None):
    return {'ddd': 0, 'ind': 1, 'ty': 4, 'nm': name, 'sr': 1,
            'ks': {'o': fixed(100), 'r': rotation or fixed(0), 'p': fixed([256, 256, 0]),
                   'a': fixed([256, 256, 0]), 's': scale or fixed([100, 100, 100])},
            'ao': 0, 'shapes': shapes, 'ip': 0, 'op': 72, 'st': 0, 'bm': 0}


def tile():
    return group([{'ty': 'rc', 'p': fixed([256, 256]), 's': fixed([388, 388]), 'r': fixed(72)},
                  {'ty': 'fl', 'c': fixed(DARK), 'o': fixed(100), 'r': 1},
                  {'ty': 'st', 'c': fixed(WHITE), 'o': fixed(100), 'w': fixed(8), 'lc': 2, 'lj': 2}])


def badge(color):
    return [ellipse([366, 156], [96, 96], color, WHITE)]


def envelope():
    return [path([[130, 192], [382, 192], [382, 338], [130, 338]], closed=True),
            path([[132, 196], [256, 274], [380, 196]], RED, 16),
            path([[134, 332], [212, 270]], WHITE, 10), path([[378, 332], [300, 270]], WHITE, 10)]


def animation(kind):
    layers = [layer('SKM frame', [tile()])]
    if kind == 'new':
        layers.insert(0, layer('Envelope / arrival', envelope(), rotation=loop([[0], [-13], [9], [-4], [0], [0]])))
        layers.insert(0, layer('New / pulse', [path([[366, 132], [366, 159]], WHITE, 12), ellipse([366, 177], [12, 12], WHITE)] + badge(RED),
                              scale=loop([[100, 100, 100], [78, 78, 100], [100, 100, 100]])))
    elif kind == 'read':
        layers.insert(0, layer('Read / eye', [path([[123, 260], [178, 212], [256, 192], [334, 212], [389, 260], [334, 308], [256, 328], [178, 308]], closed=True),
                                             ellipse([256, 260], [74, 74], RED)],
                              scale=loop([[100, 100, 100], [100, 100, 100], [100, 12, 100], [100, 100, 100]])))
        layers.insert(0, layer('Read / confirmed', [path([[340, 156], [358, 174], [393, 137]], DARK, 12)] + badge(GREEN)))
    elif kind == 'answered':
        layers.insert(0, layer('Answered / envelope', envelope()))
        layers.insert(0, layer('Answered / reply arrow', [path([[282, 176], [230, 134], [282, 92]], RED, 20),
                                                        path([[234, 134], [336, 134], [366, 164]], RED, 20)],
                              rotation=loop([[0], [-12], [0], [0]])))
        layers.insert(0, layer('Answered / tick', [path([[341, 340], [359, 358], [391, 319]], DARK, 12), ellipse([366, 340], [92, 92], GREEN, WHITE)]))
    elif kind in {'open', 'closed'}:
        layers.insert(0, layer('Session / lock body', [ellipse([256, 283], [22, 22], WHITE), path([[256, 290], [256, 320]], WHITE, 11), group([{'ty': 'rc', 'p': fixed([256, 292]), 's': fixed([192, 154]), 'r': fixed(26)},
                                                                 {'ty': 'fl', 'c': fixed(RED), 'o': fixed(100), 'r': 1}])]))
        bow = [[193, 218], [193, 161], [216, 129], [256, 119], [296, 129], [319, 161], [319, 218]]
        if kind == 'open':
            bow = [[193, 218], [193, 153], [214, 119], [254, 107], [294, 117], [319, 148]]
        layers.insert(0, layer('Session / shackle', [path(bow, WHITE, 20)], rotation=loop([[0], [-4 if kind == 'open' else 1], [0]])))
    else:
        blades = [group([ellipse([256, 193], [52, 104], RED)],
                        a=fixed([256, 256]), p=fixed([256, 256]), r=fixed(angle)) for angle in (0, 120, 240)]
        layers.insert(0, layer('SKM / airflow', [ellipse([256, 256], [48, 48], WHITE), *blades,
                                               ellipse([256, 256], [240, 240], None, WHITE)],
                              rotation=loop([[0], [240], [480], [720]])))
    # Custom emoji must remain legible inline: no large sticker tile.
    layers = [item for item in layers if item['nm'] != 'SKM frame']
    for item in layers:
        movement = {
            'Envelope / arrival': [0, -31, 4, 0, 0],
            'Answered / reply arrow': [0, -42, 0, 0],
            'Session / shackle': [0, -32, -32, 0] if kind == 'open' else [0, -21, 5, 0, 0],
        }.get(item['nm'])
        if movement:
            horizontal = item['nm'] == 'Answered / reply arrow'
            item['ks']['p'] = loop([[256 + (d if horizontal else 0), 256 + (0 if horizontal else d), 0] for d in movement])

        scale = item['ks']['s']
        if scale['a'] == 0:
            scale['k'] = [scale['k'][0] * 1.4, scale['k'][1] * 1.4, 100]
        else:
            for keyframe in scale['k']:
                for name in ('s', 'e'):
                    if name in keyframe:
                        keyframe[name] = [keyframe[name][0] * 1.4, keyframe[name][1] * 1.4, 100]
    for index, item in enumerate(layers):
        item['ind'] = index + 1
    return {'tgs': 1, 'v': '5.7.4', 'fr': 60, 'ip': 0, 'op': 72, 'w': 512, 'h': 512,
            'nm': 'SKM / ' + kind, 'ddd': 0, 'assets': [], 'layers': layers}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    files = []
    for name, kind, emoji in [('01-skm-brand', 'brand', '⚙️'), ('02-message-new', 'new', '📩'),
                               ('03-message-read', 'read', '👁'), ('04-message-answered', 'answered', '✅'),
                               ('05-session-open', 'open', '🔓'), ('06-session-closed', 'closed', '🔒')]:
        data = gzip.compress(json.dumps(animation(kind), separators=(',', ':'), ensure_ascii=False).encode(), mtime=0)
        if len(data) >= 65536:
            raise ValueError('TGS exceeds Telegram size limit')
        file = OUT / (name + '.tgs')
        file.write_bytes(data)
        files.append({'file': file.name, 'kind': kind, 'emoji': emoji, 'sha256': hashlib.sha256(data).hexdigest(), 'bytes': len(data)})
    (OUT / 'manifest.json').write_text(json.dumps({'format': 'tgs', 'type': 'custom_emoji', 'fps': 60, 'frames': 72, 'canvas': [512, 512], 'files': files}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


if __name__ == '__main__':
    main()
