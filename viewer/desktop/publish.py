"""Desktop-only importer. Only explicit public paths are ever staged."""
import base64
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from functools import lru_cache
from pathlib import Path
from tkinter import Tk, filedialog, messagebox

from PIL import Image

REPO = 'https://github.com/tcfmacau1/LeagueSystem.git'
SITE = 'https://tcfmacau1.github.io/LeagueSystem/'
FILES = ('fixtures.json', 'season-details.json', 'season-totals.json', 'club-crests.json')


def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def write(path, data):
    path.write_bytes(json.dumps(data, ensure_ascii=False, separators=(',', ':')).encode())


@lru_cache(maxsize=256)
def thumbnail(data, size):
    payload = base64.b64decode(data.split(',', 1)[1], validate=True)
    with Image.open(io.BytesIO(payload)) as img:
        img.thumbnail((size, size), Image.Resampling.LANCZOS)
        out = io.BytesIO()
        img.convert('RGBA').save(out, format='WEBP', quality=85)
    return 'data:image/webp;base64,' + base64.b64encode(out.getvalue()).decode()


def unique(rows, label):
    keys = [row['id'] for row in rows]
    if len(keys) != len(set(keys)):
        raise ValueError(label + ' ID 重複')


def split(backup, viewer, project):
    leagues = backup['leagues']
    if backup.get('format') != 'league-data-system' or not leagues:
        raise ValueError('請選取聯賽系統匯出的完整備份。')
    unique(leagues, '球季')
    totals, details, crests, fixtures = {}, {}, {}, []
    expected = {}
    counts = [0] * 8
    folder = viewer / 'portraits'
    folder.mkdir(exist_ok=True)
    for path in folder.glob('*.json'):
        path.unlink()
    for league in leagues:
        key = league['id']
        if not re.fullmatch(r'[A-Za-z0-9_-]+', key):
            raise ValueError('球季 ID 格式不符')
        unique(league['matches'], '賽事')
        unique(league['players'], '球員')
        row = project(league)
        people = row.pop('players')
        badges = row.pop('logos')
        if set(badges) != {t for t, pic in league.get('logos', {}).items() if pic}:
            raise ValueError(f'{key} 有未能轉換的會徽')
        crests[key] = {t: thumbnail(pic, 160) for t, pic in badges.items()}
        numbers, times = [], {}
        portraits = {}
        roster = [p for p in league['players'] if p.get('position') not in ('領隊','助教') and (p.get('nameZh') or p.get('nameEn'))]
        photo_count = 0
        for i, (p, original) in enumerate(zip(people, roster, strict=True)):
            numbers.append(p.pop('number', None))
            pic = p.pop('photo', None)
            if bool(pic) != bool(original.get('photo')) or str(numbers[-1] or '') != str(original.get('number') or ''):
                raise ValueError(f'{key} {p["nameZh"]} 相片或號碼轉換失敗')
            if pic:
                portraits[str(i)] = [p['nameZh'], p.get('team',''), thumbnail(pic, 160)]
                photo_count += 1
            if portraits and (len(portraits) == 100 or i == len(people)-1):
                write(folder / f'{key}-{i}.json', portraits)
                portraits = {}
        minutes = score = 0
        for m, original in zip(row['matches'], league['matches'], strict=True):
            events = m.pop('goals')
            source_events = [g for g in original.get('goals', []) if g.get('minute') not in ('', None)]
            if len(events) != len(source_events):
                raise ValueError(f'{key} 賽事 {m["id"]} 入球時間或球隊未能轉換')
            if events:
                times[m['id']] = [['home' if e['team']==m['home'] else 'away', e['minute']] for e in events]
            m['goals'] = []
            minutes += len(events)
            score += sum(int(m.get(k) or 0) for k in ('hg','ag'))
        totals[key] = people
        awards = row.pop('mvpSummary')
        details[key] = dict(numbers=numbers, times=times, mvpSummary=awards)
        row.update(players=[], managers=[])
        fixtures.append(row)
        expected[key] = (len(people), numbers, photo_count, set(badges), times, awards)
        for i, v in enumerate((len(row['matches']), len(people), photo_count, len(badges), minutes, score,
                               sum(p['count'] for p in awards['leaders']), awards['recorded'])):
            counts[i] += v
    feed = dict(leagues=fixtures, currentLeagueId=backup.get('currentLeagueId'), exportedAt=backup.get('exportedAt'))
    for name, data in zip(FILES, (feed, details, totals, crests), strict=True):
        write(viewer / name, data)
    return expected, counts


def run(directory, *args):
    p = subprocess.run(args, cwd=directory, text=True, encoding='utf-8', errors='replace',
                       stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    if p.returncode:
        raise RuntimeError(p.stdout[-2500:])
    return p.stdout


def verify_build(public, expected):
    hashes = {}
    for path in public.glob('season-*.json'):
        league = read(path)
        n, numbers, photos, badges, times, awards = expected.pop(league['id'])
        players = league['players']
        actual = {m['id']: [['home' if e['team']==m['home'] else 'away', e['minute']] for e in m['goals']]
                  for m in league['matches'] if m['goals']}
        if (len(players), [p.get('number') for p in players], sum(bool(p.get('photo')) for p in players),
            set(league['logos']), actual, league.get('mvpSummary')) != (n, numbers, photos, badges, times, awards):
            raise ValueError(f'{league["id"]} 發佈檔與備份不符')
        hashes[path.name] = hashlib.sha256(path.read_bytes()).hexdigest()
    if expected:
        raise ValueError('發佈檔缺少球季')
    return hashes


def live(path):
    req = urllib.request.Request(SITE + path, headers={'Cache-Control': 'no-cache'})
    with urllib.request.urlopen(req, timeout=30) as response:
        return response.read()


def changed_records(old, new, key):
    def index(rows):
        # Keep duplicate names within a team together.
        groups = {}
        for row in rows:
            groups.setdefault(key(row), []).append(row)
        return groups
    before, after = index(old), index(new)
    return sum(max(len(before.get(k, [])), len(after.get(k, [])))
               for k in before.keys() | after.keys() if before.get(k) != after.get(k))


def public_rows(viewer):
    totals = read(viewer/'season-totals.json')
    details = read(viewer/'season-details.json')
    fixtures = read(viewer/'fixtures.json')
    matches, people = [], []
    for league in fixtures['leagues']:
        k = league['id']
        for m in league['matches']:
            matches.append(dict(m, seasonId=k, times=details[k]['times'].get(m['id'], [])))
        roster = totals[k]
        for path in (viewer/'portraits').glob(k+'-*.json'):
            for idx, (_, _, photo) in read(path).items():
                roster[int(idx)]['imageHash'] = hashlib.sha256(photo.encode()).hexdigest()
        for person, number in zip(roster, details[k]['numbers'], strict=True):
            people.append(dict(person, seasonId=k, number=number))
    return matches, people


def main():
    app = Tk()
    app.withdraw()
    chosen = filedialog.askopenfilename(title='更新聯賽網站：選取完整 JSON 備份', filetypes=[('JSON 備份','*.json')])
    if not chosen:
        return
    pushed = False
    try:
        print('正在讀取備份及下載最新網站程式…', flush=True)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / 'site'
            run(tmp, 'git', 'clone', '--quiet', '--depth', '1', '--branch', 'main', REPO, str(root))
            if (root/'league-backup.json').exists():
                raise ValueError('儲存庫根目錄有優先載入的備份，請先處理資料來源。')
            viewer = root/'viewer'
            sys.path.insert(0, str(viewer))
            from project import project
            backup = read(Path(chosen))
            previous = read(viewer/'fixtures.json')
            old_matches, old_people = public_rows(viewer)
            expected, counts = split(backup, viewer, project)
            removed = {l['id'] for l in previous['leagues']} - set(expected)
            run(root, sys.executable, '-X', 'utf8', 'viewer/build.py')
            public = root/'public'
            hashes = verify_build(public, expected)
            version = read(public/'version.json')['version']
            run(root, 'git', 'add', '-A', '--', *['viewer/'+f for f in FILES], 'viewer/portraits')
            if not run(root, 'git', 'diff', '--cached', '--name-only').strip():
                messagebox.showinfo('更新聯賽網站', '備份與 GitHub 現有資料相同。')
                return
            matches, players, photos, crests, minutes, goals, mvps, mvp_recorded = counts
            new_matches, new_people = public_rows(viewer)
            match_changes = changed_records(old_matches, new_matches, lambda m: (m['seasonId'], m['id']))
            player_changes = changed_records(old_people, new_people, lambda p: (p['seasonId'], p.get('team'), p['nameZh']))
            summary = (f'有變更（含增減）：賽事 {match_changes} 場，球員名單 {player_changes} 筆\n'
f'上次匯出：{previous.get("exportedAt")}\n本次匯出：{backup.get("exportedAt")}\n'
                       f'球季 {len(hashes)} 個｜賽事 {matches} 場｜球員名單 {players} 筆\n'
                       f'有號碼 {sum(n not in (None,"") for l in read(viewer/"season-details.json").values() for n in l["numbers"])} 筆'
                       f'｜相片 {photos} 筆｜會徽 {crests} 筆\n有時間明細 {minutes} 球／總入球 {goals} 球\n'
                       f'全場 MVP 已配對 {mvps}／已填 {mvp_recorded} 場')
            if removed:
                summary += '\n本次會移除球季：' + ', '.join(sorted(removed))
            if not messagebox.askyesno('確認更新聯賽網站', summary+'\n\n要將以上資料公開發佈嗎？'):
                return
            run(root, 'git', '-c','user.name=League desktop publisher','-c','user.email=publisher@users.noreply.github.com',
                'commit','-m','Update public league data from desktop backup')
            run(root, 'git', 'push', 'origin', 'HEAD:main')
            pushed = True
            print('已提交 GitHub，正在等候 GitHub Pages 並核對各季資料…', flush=True)
            for _ in range(60):
                try:
                    if json.loads(live('version.json?t='+str(time.time_ns())))['version']==version:
                        if all(hashlib.sha256(live(f)).hexdigest()==h for f,h in hashes.items()):
                            messagebox.showinfo('更新聯賽網站', '已發佈並核對所有球季。版本 '+version)
                            return
                except (OSError, ValueError):
                    pass
                time.sleep(10)
            raise RuntimeError('等候網站版本逾時，請查看 GitHub Actions 的 Publish league viewer。')
    except Exception as exc:
        messagebox.showerror('更新聯賽網站', ('已提交，尚未確認上線。' if pushed else '更新未完成。')+'\n'+str(exc))


if __name__ == '__main__':
    main()
