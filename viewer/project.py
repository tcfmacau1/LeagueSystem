"""Select the competition fields used by the public v19 views."""
from datetime import date
def pick(row, fields):
    return {key:row[key] for key in fields.split() if row.get(key) not in ('',None)}
def project(l,as_of):
    result=pick(l,'id country name season seasonEnd teamCount')
    result['teams']=l['teams']
    result['zones']=pick(l.get('zones') or {},'promoAuto ucl uel uecl promo relPlay releg')
    result['deductions']={team:pick(v,'points reason') for team,v in (l.get('deductions') or {}).items()}
    result['players']=[]
    for p in l['players']:
        player=pick(p,'id number nameZh nameEn team position nationality')
        try:
            birthday=date.fromisoformat(p['birthDate'])
            end=date.fromisoformat(l.get('seasonEnd') or as_of[:10])
            player['age']=end.year-birthday.year-((end.month,end.day)<(birthday.month,birthday.day))
        except (KeyError,TypeError,ValueError):
            if isinstance(p.get('age'),int):player['age']=p['age']
        result['players'].append(player)
    result['managers']={t:pick(m,'name nameEn playerId nationality age joinDate') for t,m in (l.get('managers') or {}).items()}
    result['matches']=[]
    for m in l['matches']:
        row=pick(m,'id round date time venue home away hg ag htHg htAg homeXg awayXg homePoss awayPoss homeShots awayShots homeSot awaySot homeCorners awayCorners homePasses awayPasses homeSuccPasses awaySuccPasses mvp')
        row['entryReview']=pick(m.get('entryReview') or {},'profile')
        tools=m.get('lineupTools') or {}
        row['lineupTools']={'duration':tools.get('duration',90),'substitutions':[pick(e,'side minute inId outId') for e in tools.get('substitutions',[])]}
        for key in ('goals','cards'):
            row[key]=[pick(e,'team playerId player type minute assistId assist') for e in m.get(key,[])]
        row['lineup']={s:[pick(e,'playerId player name status out minutes pending') for e in (m.get('lineup') or {}).get(s,[])] for s in ('home','away')}
        result['matches'].append(row)
    return result
