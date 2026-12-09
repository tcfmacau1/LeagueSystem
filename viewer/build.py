"""Build the public, read-only projection of a v19 backup."""
import hashlib
import json
import re
import shutil
from pathlib import Path
from datetime import datetime, timezone

root = Path(__file__).resolve().parents[1]
source = root / 'league-backup.json'
if source.exists():
    backup = json.loads(source.read_text(encoding='utf-8-sig'))
    leagues = backup.get('leagues', [backup])
    if not leagues or backup.get('schema', 0) > 3:
        raise ValueError('無法辨認備份版本或聯賽清單')
    label = 'JSON 備份'
else:
    original = (root/'league-data-system-v19-export.html').read_text()
    seed = json.loads(re.search(r'<script id="seed-data"[^>]*>(.*?)</script>', original, re.S)[1])
    leagues = [dict(seed, name='英格蘭超級聯賽', season='2025/26', country='英格蘭')]
    label = 'HTML 內置資料'

def project(league):
    teams, players, matches = (league[k] for k in ('teams', 'players', 'matches'))
    if not all(isinstance(rows, list) for rows in (teams, players, matches)):
        raise ValueError('聯賽資料格式不符')
    roster = {}
    for p in players:
        if p.get('position') in ('領隊', '助教'):
            continue
        roster[p['id']] = dict(name=p.get('nameZh') or p.get('nameEn') or p['id'],
            en=p.get('nameEn',''), team=p.get('team',''), goals=0, assists=0, apps=0, minutes=0, yellow=0, red=0)
    results = []
    for m in sorted(matches, key=lambda r: tuple(str(r.get(k) or '') for k in ('date','time','id'))):
        row = {k:m.get(k) for k in ('home','away','hg','ag','date','round','time','venue')}
        row['events'] = []
        if not row['home'] or not row['away']:
            raise ValueError('缺少主客隊')
        yellows = {}
        for e in m.get('goals') or []:
            scorer = roster.get(e.get('playerId'))
            if scorer and e.get('type') != '烏龍球':
                scorer['goals'] += 1
            assist = roster.get(e.get('assistId'))
            if assist:
                assist['assists'] += 1
            row['events'].append([e.get('minute'), e.get('team'), e.get('player') or (scorer or {}).get('name'), e.get('type') or '入球'])
        for c in m.get('cards') or []:
            pid, kind = c.get('playerId'), c.get('type')
            p = roster.get(pid)
            if p and kind == '黃牌':
                p['yellow'] += 1
                yellows[pid] = yellows.get(pid,0)+1
                p['red'] += yellows[pid] == 2
            elif p and kind == '紅牌':
                p['red'] += 1
            row['events'].append([c.get('minute'),c.get('team'),c.get('player') or (p or {}).get('name'),kind])
        for side in ('home','away'):
            for entry in (m.get('lineup') or {}).get(side) or []:
                p = roster.get(entry.get('playerId'))
                if p and entry.get('status') in (None,'','start','sub'):
                    p['apps'] += 1
                    p['minutes'] += int(float(entry.get('minutes') or 0))
        results.append(row)
    merged = {}
    for p in roster.values():
        key = (p['name'],p['en'])
        if key not in merged:
            merged[key] = dict(p, teams=[p['team']])
        else:
            item = merged[key]
            if p['team'] not in item['teams']:
                item['teams'].append(p['team'])
            for k in ('goals','assists','apps','minutes','yellow','red'):
                item[k] += p[k]
    return dict(title=' · '.join(str(league.get(k) or '') for k in ('country','name','season') if league.get(k)) or '聯賽',
        teams=list(dict.fromkeys(teams+[m[s] for m in results for s in ('home','away')])),
        deductions={k:max(0,int(v.get('points') or 0)) for k,v in (league.get('deductions') or {}).items()},
        players=list(merged.values()), matches=results)

here = root/'viewer'
out = root/'public'
out.mkdir(exist_ok=True)
data = json.dumps([project(l) for l in leagues], ensure_ascii=False, separators=(',',':')).replace('<',r'\u003c')
html = (here/'index.html').read_text().replace('__SOURCE__',label).replace('__DATA__',data)
worker = (here/'sw.js').read_text()
version = hashlib.sha256((html+worker).encode()).hexdigest()[:16]
(out/'index.html').write_text(html.replace('__VERSION__',version))
(out/'sw.js').write_text(worker.replace('__VERSION__',version))
(out/'version.json').write_text(json.dumps({'version':version}))
shutil.copy(here/'manifest.webmanifest',out)
# Generate an opaque pitch icon with only the Python standard library.
import struct, zlib
def chunk(tag, body):
    return struct.pack('>I',len(body))+tag+body+struct.pack('>I',zlib.crc32(tag+body))
for size in (180,192,512):
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)
        for x in range(size):
            a,b = x/size,y/size
            line = (.18<a<.82 and (.225<b<.245 or .755<b<.775 or .49<b<.51)) or (.23<b<.77 and (.17<a<.19 or .81<a<.83)) or .083<((a-.5)**2+(b-.5)**2)**.5<.101
            pixels.extend((195,245,114) if line else (15,55,46))
    (out/f'icon-{size}.png').write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',size,size,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(pixels))+chunk(b'IEND',b''))
