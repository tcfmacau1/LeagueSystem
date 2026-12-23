"""Build the original v19 read-only pages with one immutable file per season."""
import hashlib,json,re,shutil
from pathlib import Path
from project import project
here=Path(__file__).resolve().parent
root=here.parent
out=root/'public'
out.mkdir(exist_ok=True)
source=root/'league-backup.json'
if source.exists():
    backup=json.loads(source.read_text(encoding='utf-8-sig'))
    metadata=backup
    leagues=[project(l,backup.get('exportedAt','')) for l in backup.get('leagues',[backup])]
else:
    metadata=json.loads((here/'fixtures.json').read_text())
    leagues=metadata['leagues']
    totals=json.loads((here/'season-totals.json').read_text())
    crests=json.loads((here/'club-crests.json').read_text())
    supplement=json.loads((here/'season-details.json').read_text())
    for league in leagues:
        detail=supplement[league['id']]
        for match in league['matches']:
            match['goals']=[{'team':match[side],'minute':minute}
                            for side,minute in detail['times'].get(match['id'],[])]
        league['logos']=crests.get(league['id'],{})
        league['players']=totals[league['id']]
        for part in sorted((here/'portraits').glob(league['id']+'-*.json')):
            for index,(name,team,photo) in json.loads(part.read_text()).items():
                player=league['players'][int(index)]
                if (player['nameZh'],player.get('team',''))!=(name,team):
                    raise ValueError('球員相片與球季名單不符')
                player['photo']=photo
        for player,number in zip(league['players'],detail['numbers'],strict=True):
            if number is not None:player['number']=number
if not leagues:raise ValueError('備份缺少聯賽')
def digest(data):return hashlib.sha256(data).hexdigest()[:20]
catalog=[]
for league in leagues:
    for i,player in enumerate(league['players']):
        player['id']=str(i+1)
    league['hasSeasonTotals']=True
    raw=json.dumps(league,ensure_ascii=False,separators=(',',':')).encode()
    file='season-'+digest(raw)+'.json'
    (out/file).write_bytes(raw)
    catalog.append({k:league.get(k) for k in ('id','name','season','seasonEnd','zones','country')}|{'file':file})
current=metadata.get('currentLeagueId')
if not any(l['id']==current for l in catalog):current=catalog[0]['id']
record={'leagues':catalog,'currentLeagueId':current,'exportedAt':metadata.get('exportedAt')}
original=(root/'league-data-system-v19-export.html').read_text()
chart=re.search(r'<script>/\*!.*?</script>',original,re.S)[0]
html=(here/'index.html').read_text().replace('__CHART__',chart).replace('__UPDATES__',(here/'updates.js').read_text()).replace('__LEAGUE__',(here/'league.js').read_text()).replace('__CATALOG__',json.dumps(record,ensure_ascii=False).replace('<',r'\u003c'))
worker=(here/'sw.js').read_text().replace('__SEASON_FILES__',json.dumps([l['file'] for l in catalog]))
version=digest((html+worker).encode())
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
            pixels.extend((78,220,230) if line else (12,17,29))
    (out/f'icon-{size}.png').write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',size,size,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(pixels))+chunk(b'IEND',b''))

# Package the native publisher separately from the mobile/offline shell.
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
with ZipFile(out/'league-desktop.zip', 'w') as package:
    for name in ('start.cmd', 'publish.py'):
        data = (here/'desktop'/name).read_bytes()
        if name.endswith('.cmd'):
            data = data.replace(b'\r\n',b'\n').replace(b'\n',b'\r\n')
        package.writestr(ZipInfo(name), data, compress_type=ZIP_DEFLATED)
