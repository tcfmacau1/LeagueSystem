"""Publish match results and season totals with no individual match records."""
from collections import Counter, defaultdict
import re

def pick(row, fields):
    return {key:row[key] for key in fields.split() if row.get(key) not in ('', None)}

def player_totals(league):
    rows, ids = [], {}
    aliases = defaultdict(set)
    staff = {p['id'] for p in league['players'] if p.get('position') in ('領隊','助教')}
    for p in league['players']:
        if p['id'] in staff or not (p.get('nameZh') or p.get('nameEn')):
            continue
        i = len(rows)
        row = pick(p,'nameZh nameEn team position number')
        row.setdefault('nameZh',p.get('nameEn',''))
        photo=p.get('photo')
        if isinstance(photo,str) and re.fullmatch(r'data:image/(?:png|jpeg|jpg|gif|webp);base64,[a-zA-Z0-9+/=]+',photo):
            row['photo']=photo
        row['stats'] = Counter()
        rows.append(row)
        ids[p['id']] = i
        for name in {row['nameZh'],p.get('nameEn')} - {None,''}:
            aliases[(row.get('team',''),name)].add(i)
    def stats(pid,team='',name=''):
        if pid in staff:return None
        i = ids.get(pid)
        if i is None and name:
            matches=aliases.get((team,name),set())
            if len(matches)==1:i=next(iter(matches))
        return rows[i]['stats'] if i is not None else None
    for match in league['matches']:
        for side in ('home','away'):
            for e in (match.get('lineup') or {}).get(side,[]):
                s=stats(e.get('playerId'),match.get(side),e.get('player') or e.get('name'))
                if s is None:continue
                status=e.get('status')
                if not status or status in ('start','sub'):
                    s['apps']+=1
                    s['minutes']+=int(float(e.get('minutes') or 0))
        for g in match.get('goals',[]):
            scorer=stats(g.get('playerId'),g.get('team'),g.get('player'))
            if scorer is not None and g.get('type')!='烏龍球':scorer['goals']+=1
            assist=stats(g.get('assistId'),g.get('team'),g.get('assist'))
            if assist is not None:assist['assists']+=1
        yellows=Counter()
        for c in match.get('cards',[]):
            s=stats(c.get('playerId'),c.get('team'),c.get('player'))
            if s is None:continue
            if c.get('type')=='黃牌':
                s['yellow']+=1
                yellows[id(s)]+=1
                if yellows[id(s)]==2:s['red']+=1
            if c.get('type')=='紅牌':s['red']+=1
    return rows

def goal_times(match):
    """Anonymous scoring-team and minute pairs for the original chart engine."""
    events=[]
    for goal in match.get('goals') or []:
        team=goal.get('team')
        minute=goal.get('minute')
        if team not in (match['home'],match['away']) or minute in (None,''):
            continue
        try:
            minute=int(minute)
        except (ValueError, TypeError):
            continue
        if minute<0:continue
        if goal.get('type')=='烏龍球':
            team=match['away'] if team==match['home'] else match['home']
        events.append({'team':team,'minute':minute})
    return events

def project(league,as_of=None):
    result=pick(league,'id country name season seasonEnd teamCount')
    result['teams']=league['teams']
    result['logos']={team:image for team,image in (league.get('logos') or {}).items()
                     if isinstance(image,str) and image.startswith(('data:image/png;base64,','data:image/jpeg;base64,','data:image/webp;base64,','data:image/gif;base64,'))}
    result['zones']=pick(league.get('zones') or {},'promoAuto ucl uel uecl promo relPlay releg')
    result['deductions']={team:pick(v,'points reason') for team,v in (league.get('deductions') or {}).items()}
    result['matches']=[]
    for m in league['matches']:
        match=pick(m,'id round date time venue home away hg ag htHg htAg homeXg awayXg homePoss awayPoss homeShots awayShots homeSot awaySot homeCorners awayCorners homePasses awayPasses homeSuccPasses awaySuccPasses')
        result['matches'].append(dict(match,goals=goal_times(m),cards=[],lineup={}))
    result.update(publicTeamOnly=True, players=player_totals(league))
    return result
