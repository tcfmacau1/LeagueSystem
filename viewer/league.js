(async function(){
const catalog=JSON.parse(document.getElementById('catalog').textContent);
const LEAGUES=catalog.leagues;
let currentLeagueId=LEAGUES.find(l=>l.id===sessionStorage.getItem('league-public-choice'))?.id||catalog.currentLeagueId;
function currentLeagueMeta(){return LEAGUES.find(l=>l.id===currentLeagueId)}
async function loadLeague(id){
 const response=await fetch(LEAGUES.find(l=>l.id===id).file);
 if(!response.ok)throw Error('聯賽資料下載失敗');
 return response.json();
}
let STATE=await loadLeague(currentLeagueId),LOGOS=STATE.logos||{},MANAGERS=STATE.managers||{};
const SEED={"goal_time_labels": ["0-15", "16-30", "31-45", "46-60", "61-75", "76-90", "90+"], "default_team": "阿仙奴"};
const GOAL_TIME_LABELS = SEED.goal_time_labels;
/* 半全場賽果：前者為半場、後者為全場，主＝主隊領先、和＝平手、客＝客隊領先。
   完整組合為 9 種（半場 3 × 全場 3）；缺少「和主」「和客」會令半場平手、
   全場分出勝負的場次無法歸類，因此一併列出。 */
const HTFT_KEYS = ['主主','主和','主客','和主','和和','和客','客主','客和','客客'];
/* 球隊角度：勝／和／負一律相對於目前選定的球隊，主客場皆適用 */
const HTFT_TEAM_KEYS = ['勝勝','勝和','勝負','和勝','和和','和負','負勝','負和','負負'];
const DateUtil = (function(){
  function fromExcel(v){
    if(v>20000 && v<60000){ const d=new Date(Math.round((v-25569)*86400000)); return isNaN(d.getTime())?null:d; }
    return null;
  }
  // 檢查日期是否真實存在，避免 2月31日 被 JS 自動滾動成 3月3日
  function build(y, m, d){
    const dt = new Date(y, m-1, d);
    if(isNaN(dt.getTime())) return null;
    if(dt.getFullYear()!==y || dt.getMonth()!==m-1 || dt.getDate()!==d) return null;
    return dt;
  }
  // 三種明確格式：D/M/YYYY（日先，港式／歐式）、YYYY-M-D、YYYY/M/D
  function strict(v){
    if(v==null || v==='' || v==='-') return null;
    if(typeof v==='number') return fromExcel(v);
    const str = String(v).trim();
    let m = str.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
    if(m){ return build(+m[3], +m[2], +m[1]); }
    m = str.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/);
    if(m){ return build(+m[1], +m[2], +m[3]); }
    return null;
  }
  function parse(v){
    const strictHit = strict(v);
    if(strictHit) return strictHit;
    if(v==null || v==='' || v==='-') return null;
    if(typeof v==='number') return null;
    const t = String(v).trim().replace(/[./]/g,'-');
    const m = t.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/);
    if(m){ const d=new Date(+m[1], +m[2]-1, +(m[3]||1)); return isNaN(d.getTime())?null:d; }
    const d = new Date(t);
    return isNaN(d.getTime())?null:d;
  }
  function fmt(d, sep){
    if(!d) return '-';
    const p=n=>String(n).padStart(2,'0');
    const s = sep || '-';
    return `${p(d.getDate())}${s}${p(d.getMonth()+1)}${s}${d.getFullYear()}`;
  }
  function toISO(v){
    const d = strict(v);
    if(!d) return '';
    const p=n=>String(n).padStart(2,'0');
    return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
  }
  return { parse, strict, fmt, toISO };
})();
window.DateUtil = DateUtil;

/* 以下維持原函式名稱，供既有呼叫點使用；實作一律委派給 DateUtil */
function parseJD(v){ return DateUtil.parse(v); }
function fmtDMY(d){ return DateUtil.fmt(d, '-'); }
function normalizeBirthDate(s){ return DateUtil.toISO(s); }
const saveBar=document.getElementById('saveBar');
function sizeSaveBar(){document.documentElement.style.setProperty('--savebar-height',saveBar.offsetHeight+'px');}
if(typeof ResizeObserver!=='undefined')new ResizeObserver(sizeSaveBar).observe(saveBar);sizeSaveBar();
function coverageData(state,team=null,limit=10){
 const present=v=>v!==null&&v!==undefined&&v!==''&&Number.isFinite(Number(v));
 const relevant=state.matches.filter(m=>!team||m.home===team||m.away===team);
 const played=relevant.filter(m=>present(m.hg)&&present(m.ag)).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||Number(b.round)-Number(a.round));
 const sample=limit?played.slice(0,limit):played;
 const definitions=[['全場入球','hg','ag','total'],['半場入球','htHg','htAg','total'],['射門','homeShots','awayShots','total'],['射正','homeSot','awaySot','total'],['角球','homeCorners','awayCorners','total'],['預期入球 xG','homeXg','awayXg','total'],['控球率','homePoss','awayPoss','possession']];
 const metrics=definitions.map(([name,h,a,type])=>{
  const values=[],missing=[];
  sample.forEach(m=>{if(team){const key=m.home===team?h:a;if(present(m[key]))values.push(Number(m[key]));else missing.push(m);}else if(present(m[h])&&present(m[a]))values.push(type==='possession'?Number(m[h]):Number(m[h])+Number(m[a]));else missing.push(m);});
  return {name:!team&&type==='possession'?'主隊控球率':name,n:values.length,total:sample.length,average:values.length?values.reduce((a,b)=>a+b,0)/values.length:null,missing};
 });
 const completeEvents=m=>{let h=0,a=0;for(const g of m.goals||[]){if(!present(g.minute))return false;const side=g.type==='烏龍球'?(g.team===m.home?m.away:m.home):g.team;if(side===m.home)h++;else if(side===m.away)a++;else return false;}return h===Number(m.hg)&&a===Number(m.ag);};
 metrics.push({name:'入球時間明細',n:sample.filter(completeEvents).length,total:sample.length,average:null,missing:sample.filter(m=>!completeEvents(m)),noAverage:true});
 return {metrics,sample,total:relevant.length,played:played.length,unplayed:relevant.length-played.length};
}
function coverageChartHTML(recent5,recent10,season){
 const retained=['全場入球','半場入球','角球','預期入球 xG'];
 const fmt=(v,percent)=>v==null?'—':v.toFixed(2)+(percent?'%':'');
 const rows=recent10.metrics.filter(m=>retained.includes(m.name)).map(m=>{
  const all=season.metrics.find(x=>x.name===m.name),short=recent5.metrics.find(x=>x.name===m.name),percent=m.name.includes('控球率');
  const max=Math.max(short.average||0,m.average||0,all.average||0,0.01);
  const diff=short.average==null||m.average==null?null:short.average-m.average;
  const bar=(metric,label,kind)=>`<div class="meanBarRow"><span>${label}</span><div class="meanTrack"><div class="meanFill ${kind}" style="width:${metric.average==null?0:metric.average/max*100}%"></div></div><strong>${fmt(metric.average,percent)}</strong></div>`;
  return `<article class="meanCard"><div class="meanHead"><h3>${esc(m.name)}</h3><span class="meanDiff">${diff==null?'差值 —':`差值 ${diff>0?'+':''}${diff.toFixed(2)}${percent?' 個百分點':''}`}</span></div>${bar(short,'最近 5 場','five')}${bar(m,'最近 10 場','ten')}${bar(all,'賽季平均','seasonMean')}<small class="meanSample">計入場數：近 5 場 ${short.n}/${short.total} · 近 10 場 ${m.n}/${m.total} · 賽季 ${all.n}/${all.total}</small></article>`;
 }).join('');
 return `<div class="meanLegend"><span><i class="five"></i>最近 5 場（實際 ${recent5.sample.length} 場）</span><span><i class="ten"></i>最近 10 場（實際 ${recent10.sample.length} 場）</span><span><i class="seasonMean"></i>賽季平均（全部 ${season.sample.length} 場）</span><span>差值＝近 5 場 − 近 10 場</span></div><div class="meanGrid">${rows}</div>`;
}
function renderCoverage(){
 const el=document.getElementById('v17CoverageRows');if(!el)return;
 const scope=document.getElementById('v17CoverageScope').value,team=scope==='team'?document.getElementById('teamSelect')?.value:null;
 const selected=team||((scope==='team'&&typeof els!=='undefined')?els.select.value:null);
 const data=coverageData(STATE,selected,10),recent5=coverageData(STATE,selected,5),season=coverageData(STATE,selected,0);
 document.getElementById('v17CoverageSummary').textContent=`${selected||'目前聯賽'} · 最近 5 場、最近 10 場及賽季平均比較。${selected?'數值為該隊場均表現。':'入球、角球及 xG 為主客合計場均。'}${data.played===0?' 尚無完整比分的賽事。':''}`;
 el.innerHTML=coverageChartHTML(recent5,data,season);

 const missing=new Map();for(const m of season.metrics.filter(m=>['全場入球','半場入球','角球','預期入球 xG'].includes(m.name)))for(const match of m.missing){if(!missing.has(match.id))missing.set(match.id,{match,fields:[]});missing.get(match.id).fields.push(m.name);}
 const wrap=document.getElementById('v17CoverageMissing');wrap.innerHTML=missing.size?[...missing.values()].map(({match,fields})=>`<div class="csvRow"><span>${esc(match.home)} ${esc(match.hg)}–${esc(match.ag)} ${esc(match.away)} · 第 ${esc(match.round)} 輪<br><small>缺漏：${esc(fields.join('、'))}</small></span></div>`).join(''):'<p>目前樣本沒有上述欄位缺漏。</p>';

 return data;
}
['v17CoverageScope'].forEach(id=>document.getElementById(id).addEventListener('change',renderCoverage));

function safeImageURL(value){
 const v=String(value||'').trim();
 if(/^data:image\/(png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(v))return v.replace(/\s/g,'');
 try{const u=new URL(v);if(u.protocol==='https:'||u.protocol==='http:')return u.href;}catch(e){}
 return '';
}
function safeJSONParse(text){return JSON.parse(text,(k,v)=>['__proto__','constructor','prototype'].includes(k)?undefined:v);}
function managerRosterEntry(team,managers=MANAGERS,players=STATE.players){
 const rows=players.filter(p=>p.team===team&&p.position==='領隊');
 const linked=rows.find(p=>p.id===managers[team]?.playerId);
 return linked||(rows.length===1?rows[0]:null);
}
function managerForTeam(team){
 const old=MANAGERS[team]||{},p=managerRosterEntry(team);
 if(!p)return old.playerId?null:MANAGERS[team];
 const same=old.playerId===p.id||(!old.playerId&&old.name===(p.nameZh||p.nameEn));
 return {...(same?old:{}),playerId:p.id,name:p.nameZh||p.nameEn||'',nameEn:p.nameEn||'',
  birthDate:p.birthDate||'',nationality:p.nationality||'',photo:p.photo||(!p.managerPhotoSynced&&same?old.photo:null)||null,
  age:p.age??(same?old.age:null),joinDate:p.joinDate??(same?old.joinDate:'')};
}
const TEAM_COLORS = {
  "阿仙奴":"#EF0107","曼城":"#6CABDD","曼聯":"#DA291C","阿士東維拉":"#95BFE5",
  "利物浦":"#C8102E","般尼茅夫":"#B50E12","白禮頓":"#2E7DD1","賓福特":"#E30613",
  "車路士":"#034694","愛華頓":"#274488","富咸":"#CC0000","新特蘭":"#EB172B",
  "紐卡素":"#F2F2F2","列斯聯":"#FFCD00","水晶宮":"#1B458F","諾定咸森林":"#DD0000",
  "熱刺":"#7C93C6","韋斯咸":"#7A263A","般尼":"#6C1D45","狼隊":"#FDB913"
};
const FALLBACK_PALETTE = [
  '#e4572e','#29bf9f','#ee6c4d','#3a86ff','#ffb703','#8338ec','#06d6a0','#f15bb5',
  '#00b4d8','#f77f00','#7209b7','#43aa8b','#e63946','#4361ee','#f8961e','#2a9d8f',
  '#d62828','#577590','#f94144','#90be6d','#9b5de5','#00bbf9','#fee440','#ef476f'
];
function hashColor(str){ let h=0; for(let i=0;i<str.length;i++){ h=(h*31+str.charCodeAt(i))>>>0; } return FALLBACK_PALETTE[h % FALLBACK_PALETTE.length]; }
function teamColor(team){ return TEAM_COLORS[team] || hashColor(team||''); }

/* ================= Helpers ================= */
function esc(s){ return String(s??'').replace(/[&<>"]/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[m])); }
function initials(name){ name=String(name||''); return name.length>=2 ? name.slice(0,2) : name; }
function textColorFor(hex){
  const c=hex.replace('#',''); const r=parseInt(c.substr(0,2),16), g=parseInt(c.substr(2,2),16), b=parseInt(c.substr(4,2),16);
  const yiq=(r*299+g*587+b*114)/1000; return yiq>=150 ? '#05070d' : '#ffffff';
}
function cssVar(name){ return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
/* ================= 違規扣分 =================
   每隊可設定扣分數與原因，存於 STATE.deductions（隨聯賽資料一併儲存／備份）。
   積分榜與每輪快照都會扣除，排名走勢因此與積分榜一致。 */
function getDeductions(){
  if(!STATE.deductions || typeof STATE.deductions!=='object') STATE.deductions = {};
  return STATE.deductions;
}
function deductionOf(team){
  const d = getDeductions()[team];
  const n = d ? Number(d.points) : 0;
  return (!isNaN(n) && n>0) ? n : 0;
}
function deductionReason(team){
  const d = getDeductions()[team];
  return (d && d.reason) ? String(d.reason) : '';
}
const DEFAULT_ZONES = {promoAuto:0, ucl:4, uel:2, uecl:0, promo:0, relPlay:0, releg:3};
function getZones(){
  const meta = currentLeagueMeta();
  return Object.assign({}, DEFAULT_ZONES, meta.zones || {});
}
// Determines which qualification/relegation zone a rank falls in for the current league.
// 由榜首往下堆疊：升班區→歐冠→歐霸→歐協聯→升班附加賽；由榜尾往上堆疊：降班區→降班附加賽。
// 次級聯賽通常把歐洲賽事三項設為 0，改用「升班區」與「升班附加賽」。
function zoneOf(rank, total){
  const z = getZones();
  let t = 0;
  t += z.promoAuto; if(z.promoAuto && rank<=t) return {color:cssVar('--promoauto'), label:'升班區'};
  t += z.ucl;    if(z.ucl    && rank<=t) return {color:cssVar('--ucl'),     label:'歐冠資格'};
  t += z.uel;    if(z.uel    && rank<=t) return {color:cssVar('--uel'),     label:'歐霸資格'};
  t += z.uecl;   if(z.uecl   && rank<=t) return {color:cssVar('--uecl'),    label:'歐協聯資格'};
  t += z.promo;  if(z.promo  && rank<=t) return {color:cssVar('--promo'),   label:'升班附加賽'};
  if(total){
    if(z.releg   && rank>total-z.releg)             return {color:cssVar('--rel'),     label:'降班區'};
    if(z.relPlay && rank>total-z.releg-z.relPlay)   return {color:cssVar('--relplay'), label:'降班附加賽'};
  }
  return null;
}
function zoneColor(rank, total){
  const zi = zoneOf(rank, total);
  return zi ? zi.color : 'rgba(255,255,255,.14)';
}
function zoneCellStyle(rank, total){ const c=zoneColor(rank, total); return c.startsWith('rgba') ? '' : `background:${c};color:#05070d`; }
function renderTableLegend(){
  const wrap = document.getElementById('tableLegend');
  if(!wrap) return;
  const z = getZones();
  const items = [];
  if(z.promoAuto) items.push(['--promoauto','升班區']);
  if(z.ucl)     items.push(['--ucl','歐冠資格']);
  if(z.uel)     items.push(['--uel','歐霸資格']);
  if(z.uecl)    items.push(['--uecl','歐協聯資格']);
  if(z.promo)   items.push(['--promo','升班附加賽']);
  if(z.relPlay) items.push(['--relplay','降班附加賽']);
  if(z.releg)   items.push(['--rel','降班區']);
  wrap.innerHTML = items.map(([v,l])=>`<span><span class="dot" style="background:var(${v})"></span>${l}</span>`).join('');
}
function miniLogoHTML(team){
  const logo = LOGOS[team];
  if(logo) return `<img class="miniLogo" src="${esc(safeImageURL(logo))}" alt="">`;
  const color = teamColor(team);
  return `<span class="miniLogo" style="background:${color}"></span>`;
}
function seasonEndDate(){
  const meta = currentLeagueMeta();
  const v = meta && meta.seasonEnd;
  if(!v) return null;
  const d = new Date(v+'T00:00:00');
  return Number.isNaN(d.getTime()) ? null : d;
}
function ageReferenceDate(){ return seasonEndDate() || new Date(); }
function calculateAge(dateStr){
  if(!dateStr) return '';
  let iso = dateStr;
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso)) iso = normalizeBirthDate(dateStr);
  if(!iso) return '';
  const d = new Date(iso+'T00:00:00');
  if(Number.isNaN(d.getTime())) return '';
  const t = ageReferenceDate();
  let age = t.getFullYear()-d.getFullYear();
  const m = t.getMonth()-d.getMonth();
  if(m<0 || (m===0 && t.getDate()<d.getDate())) age--;
  return age;
}
function getAllTeams(){
  const set = new Set(STATE.teams);
  STATE.matches.forEach(m=>{ if(m.home) set.add(m.home); if(m.away) set.add(m.away); });
  return Array.from(set).sort((a,b)=>a.localeCompare(b,'zh-Hant'));
}
function getTeamPlayers(team){
  return STATE.players.filter(p=>p.team===team).slice().sort((a,b)=>(a.number||999)-(b.number||999));
}
function findPlayer(id){ return STATE.players.find(p=>p.id===id) || null; }

/* ================= Recompute engine (league table / trends) ================= */
function recompute(){
  const matches = STATE.matches;
  const allTeams = getAllTeams();

  const standings = {};
  allTeams.forEach(t=> standings[t] = {played:0,wins:0,draws:0,losses:0,gf:0,ga:0});

  const isPlayed = m => m.hg!==null && m.hg!==undefined && m.hg!=='' && m.ag!==null && m.ag!==undefined && m.ag!=='';
  const played = matches.filter(isPlayed);
  const upcoming = matches.filter(m=>!isPlayed(m));

  played.forEach(m=>{
    const hg=Number(m.hg), ag=Number(m.ag);
    const H=standings[m.home], A=standings[m.away];
    if(!H||!A) return;
    H.played++; A.played++;
    H.gf+=hg; H.ga+=ag; A.gf+=ag; A.ga+=hg;
    if(hg>ag){ H.wins++; A.losses++; }
    else if(hg<ag){ A.wins++; H.losses++; }
    else { H.draws++; A.draws++; }
  });
  // 違規扣分：以勝平負算出的積分扣除該隊的扣分數
  allTeams.forEach(t=>{
    const s=standings[t];
    s.gd=s.gf-s.ga;
    s.rawPoints = s.wins*3+s.draws;
    s.deduction = deductionOf(t);
    s.points = s.rawPoints - s.deduction;
  });

  const cmp=(a,b)=>{
    const sa=standings[a], sb=standings[b];
    if(sb.points!==sa.points) return sb.points-sa.points;
    if(sb.gd!==sa.gd) return sb.gd-sa.gd;
    if(sb.gf!==sa.gf) return sb.gf-sa.gf;
    return a.localeCompare(b,'zh-Hant');
  };
  const ranked = allTeams.slice().sort(cmp);
  const rankOf = {}; ranked.forEach((t,i)=> rankOf[t]=i+1);

  const teamMatches = {}; allTeams.forEach(t=> teamMatches[t]=[]);
  // 按實際比賽日期、時間由舊至新排列；補賽不受輪次影響，未填日期置於最前。
  played.slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')) || String(a.time||'').localeCompare(String(b.time||'')) || String(a.id||'').localeCompare(String(b.id||''))).forEach(m=>{
    const hg=Number(m.hg), ag=Number(m.ag);
    if(teamMatches[m.home]) teamMatches[m.home].push({round:m.round,date:m.date,venue:'主',opponent:m.away,gf:hg,ga:ag,
      result: hg>ag?'W':hg<ag?'L':'D', score:`${hg}-${ag}`, matchId:m.id});
    if(teamMatches[m.away]) teamMatches[m.away].push({round:m.round,date:m.date,venue:'客',opponent:m.home,gf:ag,ga:hg,
      result: ag>hg?'W':ag<hg?'L':'D', score:`${ag}-${hg}`, matchId:m.id});
  });

  const upcomingByTeam = {}; allTeams.forEach(t=> upcomingByTeam[t]=[]);
  upcoming.slice().sort((a,b)=>(a.round||0)-(b.round||0)).forEach(m=>{
    if(upcomingByTeam[m.home]) upcomingByTeam[m.home].push({round:m.round,date:m.date,venue:'主',opponent:m.away});
    if(upcomingByTeam[m.away]) upcomingByTeam[m.away].push({round:m.round,date:m.date,venue:'客',opponent:m.home});
  });

  const teamGoals = {};
  const teamAssists = {};
  const teamGoalLast = {};   // 每位球員最近一次入球：{日期, 對手, 主客, 輪次}
  const flatGoals = [];
  matches.forEach(m=>{
    (m.goals||[]).forEach(g=>{
      const scoring_team = g.type==='烏龍球' ? (g.team===m.home ? m.away : m.home) : g.team;
      const conceding_team = scoring_team===m.home ? m.away : m.home;
      const minute = Number(g.minute)||0;
      flatGoals.push({ team:g.team, player:g.player, playerId:g.playerId||null, type:g.type, minute, scoring_team, conceding_team, round:m.round });
      if(g.type!=='烏龍球' && g.team && g.player){
        if(!teamGoals[g.team]) teamGoals[g.team] = {};
        const label = g.player || '未知球員';
        teamGoals[g.team][label] = (teamGoals[g.team][label]||0) + 1;
        // 記錄最近一次入球（依輪次判斷新舊，同輪則後出現者為準）
        if(!teamGoalLast[g.team]) teamGoalLast[g.team] = {};
        const prev = teamGoalLast[g.team][label];
        const rnd = Number(m.round)||0;
        if(!prev || rnd >= prev.round){
          teamGoalLast[g.team][label] = {
            round: rnd, date: m.date||'', minute,
            opponent: g.team===m.home ? m.away : m.home,
            venue: g.team===m.home ? '主' : '客',
          };
        }
      }
      if(g.type!=='烏龍球' && g.team && g.assist){
        if(!teamAssists[g.team]) teamAssists[g.team] = {};
        const alabel = g.assist;
        teamAssists[g.team][alabel] = (teamAssists[g.team][alabel]||0) + 1;
      }
    });
  });

  function bucketIdx(m){ m=Number(m); if(m<=15) return 0; if(m<=30) return 1; if(m<=45) return 2; if(m<=60) return 3; if(m<=75) return 4; if(m<=90) return 5; return 6; }
  // 半場比分：優先採用手動輸入的半場入球；未填時，若入球明細完整（明細數與全場比分相符）
  // 則以入球時間（<=45 分鐘為上半場）推算，否則視為無法判定。
  function resolveHalfTime(m){
    if(m.htHg!=null && m.htAg!=null) return { hg:Number(m.htHg), ag:Number(m.htAg), source:'manual' };
    if(m.hg==null || m.ag==null) return null;
    const goals = m.goals||[];
    let fhH=0, fhA=0, ftH=0, ftA=0;
    goals.forEach(g=>{
      const scoring = g.type==='烏龍球' ? (g.team===m.home ? m.away : m.home) : g.team;
      const isHome = String(scoring||'').trim()===String(m.home||'').trim();
      if(isHome) ftH++; else ftA++;
      if((Number(g.minute)||0) <= 45){ if(isHome) fhH++; else fhA++; }
    });
    // 明細與比分不符（未填或漏填入球）時不推算，避免產生錯誤的半場賽果
    if(ftH!==Number(m.hg) || ftA!==Number(m.ag)) return null;
    return { hg:fhH, ag:fhA, source:'derived' };
  }
  // 半全場賽果代號：主（主隊領先）／和／客（客隊領先）
  function outcomeCode(h, a){ return h>a ? '主' : (h<a ? '客' : '和'); }
  // 以球隊自身視角：for＝該隊入球，agn＝對手入球
  function teamOutcomeCode(f, a){ return f>a ? '勝' : (f<a ? '負' : '和'); }
  const goalBuckets = {}; allTeams.forEach(t=> goalBuckets[t]=[0,0,0,0,0,0,0]);
  flatGoals.forEach(g=>{ if(goalBuckets[g.scoring_team]) goalBuckets[g.scoring_team][bucketIdx(g.minute)]++; });
  // 失球時間分佈：同一顆入球，對另一隊而言就是失球
  const concededBuckets = {}; allTeams.forEach(t=> concededBuckets[t]=[0,0,0,0,0,0,0]);
  flatGoals.forEach(g=>{ if(concededBuckets[g.conceding_team]) concededBuckets[g.conceding_team][bucketIdx(g.minute)]++; });

  const roundNums = played.map(m=>Number(m.round)).filter(r=>!isNaN(r));
  const maxRound = roundNums.length ? Math.max(...roundNums) : 0;

  const pointsByRound = {}, rankByRoundArr = {};
  allTeams.forEach(t=>{ pointsByRound[t]=[]; rankByRoundArr[t]=[]; });
  const roundSnapshots = {};

  for(let r=1; r<=maxRound; r++){
    const rows = allTeams.map(t=>{
      const upTo = teamMatches[t].filter(m=>Number(m.round)<=r);
      let wins=0, draws=0, losses=0, gf=0, ga=0;
      upTo.forEach(m=>{
        gf+=m.gf; ga+=m.ga;
        if(m.result==='W') wins++; else if(m.result==='D') draws++; else losses++;
      });
      return {
        team:t, played:upTo.length, wins, draws, losses, gf, ga, gd:gf-ga,
        rawPoints:wins*3+draws, deduction:deductionOf(t), points:wins*3+draws-deductionOf(t),
        last5: upTo.slice(-5).reverse().map(m=>m.result),
      };
    });
    rows.sort((a,b)=>{
      if(b.points!==a.points) return b.points-a.points;
      if(b.gd!==a.gd) return b.gd-a.gd;
      if(b.gf!==a.gf) return b.gf-a.gf;
      return a.team.localeCompare(b.team,'zh-Hant');
    });
    rows.forEach((row,i)=>{
      row.rank = i+1;
      pointsByRound[row.team].push({round:r, points:row.points});
      rankByRoundArr[row.team].push({round:r, rank:row.rank});
    });
    roundSnapshots[r] = rows;
  }

  const teamStats = {};
  allTeams.forEach(t=>{
    const tm = teamMatches[t];
    const last10m = tm.slice(-10);
    const last5m = tm.slice(-5);
    const recent = last10m.slice().reverse();
    const nxt = upcomingByTeam[t][0] || null;
    if(STATE.hasSeasonTotals){
      teamGoals[t]={};teamAssists[t]={};
      for(const p of getTeamPlayers(t)){
        for(const [field,totals] of [['goals',teamGoals[t]],['assists',teamAssists[t]]]){
          const n=p.stats?.[field];if(n)totals[p.nameZh]=(totals[p.nameZh]||0)+n;
        }
      }
    }
    const scorersObj = teamGoals[t] || {};
    const lastObj = teamGoalLast[t] || {};
    const top5 = Object.entries(scorersObj).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([player,g])=>({player,goals:g,last:lastObj[player]||null}));
    const assistsObj = teamAssists[t] || {};
    const top5Assists = Object.entries(assistsObj).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([player,a])=>({player,assists:a}));

    const totalPlayed = tm.length;
    const scoreCounts = {};
    tm.forEach(m=>{ scoreCounts[m.score] = (scoreCounts[m.score]||0)+1; });
    const resultOrder = {W:0, D:1, L:2};
    const scoreDist = Object.entries(scoreCounts)
      .map(([score,count])=>{
        const parts = score.split('-').map(Number);
        const result = parts[0]>parts[1] ? 'W' : (parts[0]<parts[1] ? 'L' : 'D');
        return { score, count, result, pct: totalPlayed ? Math.round(count/totalPlayed*1000)/10 : 0 };
      })
      .sort((a,b)=> (resultOrder[a.result]-resultOrder[b.result]) || (b.count-a.count) || a.score.localeCompare(b.score));
    const gsBuckets = [0,0,0,0]; // 0-1 / 2-3 / 4-6 / 7+
    tm.forEach(m=>{
      const gf = m.gf;
      const idx = gf<=1 ? 0 : (gf<=3 ? 1 : (gf<=6 ? 2 : 3));
      gsBuckets[idx]++;
    });
    // 單場總入球數分佈：兩隊得分加總（gf+ga）
    const totalGoalsBuckets = [0,0,0,0];
    tm.forEach(m=>{
      const tot = m.gf + m.ga;
      const idx = tot<=1 ? 0 : (tot<=3 ? 1 : (tot<=6 ? 2 : 3));
      totalGoalsBuckets[idx]++;
    });
    // 半全場賽果，兩種口徑同時統計：
    //  a) 主客角度（HTFT_KEYS）：主＝主隊領先，與博彩市場的半全場一致，但同一場對兩隊記同一代號
    //  b) 球隊角度（HTFT_TEAM_KEYS）：勝／和／負一律相對於該球隊本身，客場作戰時才不會誤記
    const htftCounts = {};
    HTFT_KEYS.forEach(k=> htftCounts[k]=0);
    const htftTeamCounts = {};
    HTFT_TEAM_KEYS.forEach(k=> htftTeamCounts[k]=0);
    let htftUnknown = 0;
    matches.forEach(mm=>{
      if(mm.home!==t && mm.away!==t) return;
      if(mm.hg==null || mm.ag==null) return;
      const ht = resolveHalfTime(mm);
      if(!ht){ htftUnknown++; return; }
      const key = outcomeCode(ht.hg, ht.ag) + outcomeCode(Number(mm.hg), Number(mm.ag));
      if(htftCounts[key]!=null) htftCounts[key]++; else htftUnknown++;
      // 以該球隊自身視角換算：主場取 (主-客)，客場取 (客-主)
      const isHome = mm.home===t;
      const htFor = isHome ? ht.hg : ht.ag, htAgn = isHome ? ht.ag : ht.hg;
      const ftFor = isHome ? Number(mm.hg) : Number(mm.ag), ftAgn = isHome ? Number(mm.ag) : Number(mm.hg);
      const tkey = teamOutcomeCode(htFor, htAgn) + teamOutcomeCode(ftFor, ftAgn);
      if(htftTeamCounts[tkey]!=null) htftTeamCounts[tkey]++;
    });

    teamStats[t] = {
      team:t, rank:rankOf[t],
      played:standings[t].played, wins:standings[t].wins, draws:standings[t].draws, losses:standings[t].losses,
      gf:standings[t].gf, ga:standings[t].ga, gd:standings[t].gd, points:standings[t].points,
      rawPoints:standings[t].rawPoints, deduction:standings[t].deduction,
      last5:last5m.slice().reverse().map(x=>x.result), last10:last10m.slice().reverse().map(x=>x.result),
      last5_matches:last5m.slice().reverse(), last10_matches:last10m.slice().reverse(),
      top_scorers:top5, top_assists:top5Assists, recent_matches:recent, next_match:nxt,
      points_progress:pointsByRound[t], rank_progress:rankByRoundArr[t],
      goal_time_buckets:goalBuckets[t],
      conceded_time_buckets:concededBuckets[t],
      score_distribution:scoreDist, goals_scored_buckets:gsBuckets,
      total_goals_buckets:totalGoalsBuckets, total_played:totalPlayed,
      htft_counts:htftCounts, htft_team_counts:htftTeamCounts, htft_unknown:htftUnknown,
    };
  });

  const leagueTable = ranked.map(t=>({
    team:t, rank:teamStats[t].rank, played:teamStats[t].played, wins:teamStats[t].wins,
    draws:teamStats[t].draws, losses:teamStats[t].losses, gf:teamStats[t].gf, ga:teamStats[t].ga,
    gd:teamStats[t].gd, points:teamStats[t].points, last5:teamStats[t].last5,
    rawPoints:teamStats[t].rawPoints, deduction:teamStats[t].deduction,
  }));

  return { teams:ranked, all_teams:allTeams, team_stats:teamStats, league_table:leagueTable, round_snapshots:roundSnapshots, max_round:maxRound };
}
let MODEL = recompute();

/* ================= Player stats engine ================= */
function computePlayerStats(){
  const stats = {};
  STATE.players.forEach(p=>{ stats[p.id] = {apps:0, minutes:0, goals:0, assists:0, yellow:0, red:0, subIn:0, subOut:0, benchUnused:0}; });
  if(STATE.hasSeasonTotals){for(const p of STATE.players)Object.assign(stats[p.id],p.stats);return stats;}
  STATE.matches.forEach(m=>{
    ['home','away'].forEach(side=>{
      const arr = (m.lineup && m.lineup[side]) || [];
      arr.forEach(entry=>{
        const played = entry.status ? (entry.status==='start' || entry.status==='sub') : true; // old-format entries had no status and always counted
        if(entry.playerId && stats[entry.playerId]){
          if(played){
            stats[entry.playerId].apps++;
            stats[entry.playerId].minutes += Number(entry.minutes)||0;
          }
          // 被換入＝以後備身分上場；被換出＝上場後中途被換走；備選沒下場＝列入後備但未上場
          if(entry.status==='sub') stats[entry.playerId].subIn++;
          if(entry.out && played) stats[entry.playerId].subOut++;
          if(entry.status==='bench') stats[entry.playerId].benchUnused++;
        }
      });
    });
    (m.goals||[]).forEach(g=>{
      if(g.type!=='烏龍球' && g.playerId && stats[g.playerId]) stats[g.playerId].goals++;
      if(g.assistId && stats[g.assistId]) stats[g.assistId].assists++;
    });
    // 卡牌統計：同一球員在同一場取得兩張黃牌，視為「兩黃一紅」——
    // 兩張黃牌照計，並自動追加一張紅牌（累積黃牌數不因此減少）
    const yellowInMatch = {};
    (m.cards||[]).forEach(c=>{
      if(c.playerId && stats[c.playerId]){
        if(c.type==='黃牌'){
          stats[c.playerId].yellow++;
          yellowInMatch[c.playerId] = (yellowInMatch[c.playerId]||0) + 1;
          if(yellowInMatch[c.playerId]===2) stats[c.playerId].red++;   // 第二黃 → 自動紅牌
        }
        else if(c.type==='紅牌') stats[c.playerId].red++;
      }
    });
  });
  return stats;
}
let PLAYER_STATS = computePlayerStats();

// 依「中文名＋英文名」身分合併同一球員（轉會前後）的統計，供名單表顯示合併總數。
// 回傳 {byId: {playerId->mergedStats}}，讓每筆名單列都顯示該球員的生涯合併數據。
function computeMergedPlayerStats(){
  const byIdentity = {};
  STATE.players.forEach(p=>{
    const key = 'id:'+(p.nameZh||'')+'|'+(p.nameEn||'');
    if(!byIdentity[key]) byIdentity[key] = {apps:0,minutes:0,goals:0,assists:0,yellow:0,red:0,subIn:0,subOut:0,benchUnused:0, ids:[]};
    byIdentity[key].ids.push(p.id);
    const s = PLAYER_STATS[p.id];
    if(s){ byIdentity[key].apps+=s.apps; byIdentity[key].minutes+=s.minutes; byIdentity[key].goals+=s.goals; byIdentity[key].assists+=s.assists; byIdentity[key].yellow+=s.yellow; byIdentity[key].red+=s.red; byIdentity[key].subIn+=(s.subIn||0); byIdentity[key].subOut+=(s.subOut||0); byIdentity[key].benchUnused+=(s.benchUnused||0); }
  });
  const byId = {};
  Object.values(byIdentity).forEach(agg=>{
    const merged = {apps:agg.apps,minutes:agg.minutes,goals:agg.goals,assists:agg.assists,yellow:agg.yellow,red:agg.red,subIn:agg.subIn,subOut:agg.subOut,benchUnused:agg.benchUnused, merged: agg.ids.length>1};
    agg.ids.forEach(id=> byId[id] = merged);
  });
  return byId;
}
let PLAYER_STATS_MERGED = computeMergedPlayerStats();

function fullRefresh(keepTeam){
  MODEL = recompute();
  PLAYER_STATS = computePlayerStats();
  PLAYER_STATS_MERGED = computeMergedPlayerStats();
}
const PAGES = ['overview','players','matches'];
function showPage(name){
  PAGES.forEach(p=>{
    document.getElementById('page-'+p).classList.toggle('active', p===name);
  });
  [...document.querySelectorAll('#navTabs button')].forEach(b=> b.classList.toggle('active', b.dataset.page===name));
  if(name==='players'){ renderPlayersTable(); }
  if(name==='matches'){ renderMatchesList(); }
  window.scrollTo({top:0, behavior:'instant' in window ? 'instant' : 'auto'});
}
document.getElementById('navTabs').addEventListener('click', (e)=>{
  const btn = e.target.closest('button[data-page]');
  if(!btn) return;
  showPage(btn.dataset.page);
});

/* ================= Overview: DOM refs ================= */
const els = {
  select: document.getElementById('teamSelect'),
  badge: document.getElementById('badge'),
  teamName: document.getElementById('teamName'),
  recordLine: document.getElementById('recordLine'),
  rankNum: document.getElementById('rankNum'),
  zoneBar: document.getElementById('zoneBar'),
  statPts: document.getElementById('statPts'),
  statGF: document.getElementById('statGF'),
  statGA: document.getElementById('statGA'),
  statGD: document.getElementById('statGD'),
  last5: document.getElementById('last5'),
  last10: document.getElementById('last10'),
  nextMatch: document.getElementById('nextMatch'),
  scorers: document.getElementById('scorers'),
  assists: document.getElementById('assists'),
  matches: document.getElementById('matches'),
};

/* ================= Tooltip for form pills ================= */
const tipEl = document.getElementById('matchTip');
function showTip(anchorEl, m){
  const resTxt = m.result==='W'?'勝':(m.result==='D'?'和':'負');
  tipEl.innerHTML = `<span class="r">第${m.round??'-'}輪 · ${esc(m.date||'日期未知')}</span>${m.venue}戰 <strong>${esc(m.opponent)}</strong><br>比分 ${m.score}（${resTxt}）`;
  tipEl.style.display='block';
  const r = anchorEl.getBoundingClientRect();
  const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
  let left = r.left + r.width/2 - tw/2;
  left = Math.max(8, Math.min(left, window.innerWidth - tw - 8));
  let top = r.top - th - 10;
  if(top < 8) top = r.bottom + 10;
  tipEl.style.left = left+'px';
  tipEl.style.top = top+'px';
}
function hideTip(){ tipEl.style.display='none'; }
document.addEventListener('click', (e)=>{ if(!e.target.closest('.pill')) hideTip(); });

function pillsHTML(results){
  if(!results || !results.length) return '<div class="empty">暫無資料</div>';
  return results.map(r=>`<div class="pill ${r}" tabindex="0">${r}</div>`).join('');
}
function attachPillEvents(container, matchesArr){
  [...container.querySelectorAll('.pill')].forEach((el,i)=>{
    const m = matchesArr[i];
    if(!m) return;
    el.addEventListener('mouseenter', ()=>showTip(el,m));
    el.addEventListener('mouseleave', hideTip);
    el.addEventListener('click', (e)=>{ e.stopPropagation(); showTip(el,m); });
    el.addEventListener('keydown', (e)=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); showTip(el,m); } });
  });
}

/* ================= Badge / logo upload ================= */
function renderBadge(team){
  const logo = LOGOS[team];
  if(logo){
    els.badge.style.background = '#0b0f18';
    els.badge.innerHTML = `<img src="${esc(safeImageURL(logo))}" alt="${esc(team)} logo">`;
  } else {
    const color = teamColor(team);
    els.badge.style.background = color;
    els.badge.style.color = textColorFor(color);
    els.badge.innerHTML = '';
    els.badge.textContent = initials(team);
  }
}
let trendChart=null, trendMode='points';
function buildChart(stats){
  const canvas = document.getElementById('trendChart');
  if(typeof Chart==='undefined') return;
  const ctx = canvas.getContext('2d');
  const accent = cssVar('--accent'), muted = cssVar('--muted'), line = cssVar('--line');
  const src = trendMode==='points' ? stats.points_progress : stats.rank_progress;
  const labels = src.map(p=>p.round);
  const values = src.map(p=> trendMode==='points' ? p.points : p.rank);

  if(trendChart) trendChart.destroy();
  trendChart = new Chart(ctx, {
    type:'line',
    data:{ labels, datasets:[{
      data: values, borderColor: accent, backgroundColor:'rgba(215,255,63,.12)',
      pointRadius:0, pointHoverRadius:4, pointHoverBackgroundColor:accent,
      borderWidth:2.5, tension:.25, fill: trendMode==='points',
    }]},
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:300},
      interaction:{intersect:false,mode:'index'},
      onClick:(evt, elements, ch)=>{
        const points = ch.getElementsAtEventForMode(evt,'index',{intersect:false},true);
        if(points.length){
          const round = labels[points[0].index];
          const team = (typeof els!=='undefined' && els.select) ? els.select.value : undefined;
          showRoundSnapshot(round, team, true);
        }
      },
      plugins:{ legend:{display:false}, tooltip:{
        backgroundColor:'#151b2b', borderColor:line, borderWidth:1,
        titleFont:{family:'Barlow Condensed',weight:700}, bodyFont:{family:'Inter'}, padding:10,
        callbacks:{
          title:(items)=>'第 '+items[0].label+' 輪',
          label:(item)=> trendMode==='points' ? item.formattedValue+' 分' : '第 '+item.formattedValue+' 名'
        }
      }},
      scales:{
        x:{ grid:{display:false}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}, maxTicksLimit:8} },
        y:{
          reverse: trendMode==='rank', min: trendMode==='rank'?1:undefined, max: trendMode==='rank'?20:undefined,
          grid:{color:'rgba(255,255,255,.05)'},
          ticks:{color:muted, font:{family:'Barlow Condensed',size:11}, stepSize: trendMode==='rank'?5:undefined, precision:0}
        }
      }
    }
  });
}

let goalTimeChart=null;
// 明細未齊的場次不會計入時間分佈，於標題旁揭露涵蓋率，避免靜默少算
function timeCoverageText(actual, expected, unit){
  if(expected<=0) return '';
  if(actual===expected) return `共 ${expected} ${unit}`;
  return `已涵蓋 ${actual}/${expected} ${unit}（${expected-actual} ${unit}缺入球明細）`;
}
function buildGoalTimeChart(teamName, stats){
  const canvas = document.getElementById('goalTimeChart');
  const gHint = document.getElementById('goalTimeHint');
  if(gHint) gHint.textContent = timeCoverageText((stats.goal_time_buckets||[]).reduce((a,b)=>a+b,0), stats.gf||0, '球');
  if(typeof Chart==='undefined') return;
  const ctx = canvas.getContext('2d');
  const muted = cssVar('--muted');
  const color = teamColor(teamName);
  if(goalTimeChart) goalTimeChart.destroy();
  goalTimeChart = new Chart(ctx, {
    type:'bar',
    data:{ labels: GOAL_TIME_LABELS, datasets:[{ data: stats.goal_time_buckets||[], backgroundColor: color, borderRadius:5, maxBarThickness:34 }]},
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:300},
      plugins:{ legend:{display:false}, tooltip:{
        backgroundColor:'#151b2b', titleFont:{family:'Barlow Condensed',weight:700}, bodyFont:{family:'Inter'}, padding:10,
        callbacks:{ title:(items)=>items[0].label+' 分鐘', label:(item)=> item.formattedValue+' 個入球' }
      }},
      scales:{
        x:{ grid:{display:false}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}} },
        y:{ beginAtZero:true, grid:{color:'rgba(255,255,255,.05)'}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}, precision:0} }
      }
    }
  });
}

let concededTimeChart=null;
function buildConcededTimeChart(teamName, stats){
  const canvas = document.getElementById('concededTimeChart');
  const buckets = stats.conceded_time_buckets || [];
  const total = buckets.reduce((a,b)=>a+b,0);
  const hint = document.getElementById('concededTimeHint');
  if(hint) hint.textContent = timeCoverageText(total, stats.ga||0, '球');
  if(typeof Chart==='undefined') return;
  const ctx = canvas.getContext('2d');
  const muted = cssVar('--muted');
  if(concededTimeChart) concededTimeChart.destroy();
  concededTimeChart = new Chart(ctx, {
    type:'bar',
    data:{ labels: GOAL_TIME_LABELS, datasets:[{ data: buckets, backgroundColor: cssVar('--loss'), borderRadius:5, maxBarThickness:34 }]},
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:300},
      plugins:{ legend:{display:false}, tooltip:{
        backgroundColor:'#151b2b', titleFont:{family:'Barlow Condensed',weight:700}, bodyFont:{family:'Inter'}, padding:10,
        callbacks:{ title:(items)=>items[0].label+' 分鐘', label:(item)=> item.formattedValue+' 個失球' }
      }},
      scales:{
        x:{ grid:{display:false}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}} },
        y:{ beginAtZero:true, grid:{color:'rgba(255,255,255,.05)'}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}, precision:0} }
      }
    }
  });
}

let scoreDistChart=null;
function buildScoreDistChart(teamName, stats){
  const canvas = document.getElementById('scoreDistChart');
  const wrap = document.getElementById('scoreDistChartWrap');
  const dist = stats.score_distribution || [];
  document.getElementById('scoreDistHint').textContent = stats.total_played ? `共 ${stats.total_played} 場` : '';
  wrap.style.height = Math.max(220, dist.length*34+40) + 'px';
  if(typeof Chart==='undefined') return;
  const ctx = canvas.getContext('2d');
  const muted = cssVar('--muted');
  const winC = cssVar('--win'), drawC = cssVar('--draw'), lossC = cssVar('--loss');
  const resultColor = (r)=> r==='W'?winC : (r==='L'?lossC : (r==='D'?drawC : muted));
  const resultLabel = (r)=> r==='W'?'勝':(r==='L'?'負':(r==='D'?'和':''));
  if(scoreDistChart) scoreDistChart.destroy();
  if(!dist.length) return;
  scoreDistChart = new Chart(ctx, {
    type:'bar',
    data:{ labels: dist.map(x=>x.score), datasets:[{ data: dist.map(x=>x.count), backgroundColor: dist.map(x=>resultColor(x.result)), borderRadius:5, maxBarThickness:22 }]},
    options:{
      indexAxis:'y',
      responsive:true, maintainAspectRatio:false, animation:{duration:300},
      plugins:{ legend:{display:false}, tooltip:{
        backgroundColor:'#151b2b', titleFont:{family:'Barlow Condensed',weight:700}, bodyFont:{family:'Inter'}, padding:10,
        callbacks:{
          title:(items)=> `比分 ${items[0].label}（${resultLabel(dist[items[0].dataIndex].result)}）`,
          label:(item)=> `${item.formattedValue} 場（佔 ${dist[item.dataIndex].pct}%）`
        }
      }},
      scales:{
        x:{ beginAtZero:true, grid:{color:'rgba(255,255,255,.05)'}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}, precision:0} },
        y:{ grid:{display:false}, ticks:{color:muted, font:{family:'Barlow Condensed',size:12,weight:700}} }
      }
    }
  });
}

let goalsBucketChart=null;
const GOALS_BUCKET_LABELS = ['0–1 球','2–3 球','4–6 球','7 球或以上'];
function buildGoalsBucketChart(teamName, stats){
  const canvas = document.getElementById('goalsBucketChart');
  if(typeof Chart==='undefined') return;
  const ctx = canvas.getContext('2d');
  const muted = cssVar('--muted');
  const color = teamColor(teamName);
  const buckets = stats.goals_scored_buckets || [0,0,0,0];
  const total = stats.total_played || 0;
  if(goalsBucketChart) goalsBucketChart.destroy();
  goalsBucketChart = new Chart(ctx, {
    type:'bar',
    data:{ labels: GOALS_BUCKET_LABELS, datasets:[{ data: buckets, backgroundColor: color, borderRadius:5, maxBarThickness:60 }]},
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:300},
      plugins:{ legend:{display:false}, tooltip:{
        backgroundColor:'#151b2b', titleFont:{family:'Barlow Condensed',weight:700}, bodyFont:{family:'Inter'}, padding:10,
        callbacks:{
          title:(items)=> items[0].label,
          label:(item)=> `${item.formattedValue} 場${total?`（佔 ${Math.round(item.raw/total*1000)/10}%）`:''}`
        }
      }},
      scales:{
        x:{ grid:{display:false}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}} },
        y:{ beginAtZero:true, grid:{color:'rgba(255,255,255,.05)'}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}, precision:0} }
      }
    }
  });
}

let htftMode = 'team';   // 'team' = 勝/和/負（相對該球隊）；'venue' = 主/和/客（相對主隊）
function renderHtFt(teamName, stats){
  const wrap = document.getElementById('htftWrap');
  const hint = document.getElementById('htftHint');
  if(!wrap) return;
  const byTeam = htftMode==='team';
  const keys = byTeam ? HTFT_TEAM_KEYS : HTFT_KEYS;
  const counts = (byTeam ? stats.htft_team_counts : stats.htft_counts) || {};
  const unknown = stats.htft_unknown || 0;
  const total = keys.reduce((a,k)=>a+(counts[k]||0),0);
  const tBtn = document.getElementById('htftModeTeam');
  const vBtn = document.getElementById('htftModeVenue');
  if(tBtn && vBtn){
    tBtn.className = 'btn sm' + (byTeam?'':' ghost');
    vBtn.className = 'btn sm' + (byTeam?' ghost':'');
  }
  if(hint){
    const scope = byTeam
      ? `以 ${teamName} 自身賽果計算（勝＝${teamName}領先）`
      : '以主隊為基準（主＝主隊領先），與博彩市場半全場一致';
    hint.textContent = total
      ? `${scope}　·　已判定 ${total} 場${unknown?`　·　${unknown} 場未能判定`:''}`
      : (unknown ? `${unknown} 場未能判定：請於「賽事紀錄」填寫半場入球，或補齊入球明細` : '');
  }
  if(!total){
    wrap.innerHTML = `<div class="empty">尚無可判定的半全場賽果。請於「賽事紀錄」填寫主／客隊半場入球，或補齊入球時間明細後自動推算。</div>`;
    return;
  }
  const max = Math.max(...keys.map(k=>counts[k]||0), 1);
  wrap.innerHTML = `<div class="htftGrid">${keys.map(k=>{
    const n = counts[k]||0;
    const pct = total ? Math.round(n/total*1000)/10 : 0;
    const tip = byTeam ? `半場${k[0]}／全場${k[1]}（${teamName}）` : `半場${k[0]}／全場${k[1]}（主隊視角）`;
    return `<div class="htftCell${n?'':' zero'}" title="${esc(tip)}">
      <div class="k">${k[0]}<span class="half">／</span>${k[1]}</div>
      <div class="n"><b>${n}</b><span>場 · ${pct}%</span></div>
      <div class="bar"><i style="width:${Math.round((n/max)*100)}%"></i></div>
    </div>`;
  }).join('')}</div>`;
}
(function initHtftToggle(){
  const t = document.getElementById('htftModeTeam');
  const v = document.getElementById('htftModeVenue');
  if(!t || !v) return;
  const set = (mode)=>{
    htftMode = mode;
    const team = (typeof els!=='undefined' && els.select) ? els.select.value : '';
    const s = MODEL.team_stats && MODEL.team_stats[team];
    if(s) renderHtFt(team, s);
  };
  t.addEventListener('click', ()=> set('team'));
  v.addEventListener('click', ()=> set('venue'));
})();

let totalGoalsBucketChart=null;
function buildTotalGoalsBucketChart(teamName, stats){
  const canvas = document.getElementById('totalGoalsBucketChart');
  if(typeof Chart==='undefined') return;
  const ctx = canvas.getContext('2d');
  const muted = cssVar('--muted');
  const buckets = stats.total_goals_buckets || [0,0,0,0];
  const total = stats.total_played || 0;
  if(totalGoalsBucketChart) totalGoalsBucketChart.destroy();
  totalGoalsBucketChart = new Chart(ctx, {
    type:'bar',
    data:{ labels: GOALS_BUCKET_LABELS, datasets:[{ data: buckets, backgroundColor: cssVar('--draw'), borderRadius:5, maxBarThickness:60 }]},
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:300},
      plugins:{ legend:{display:false}, tooltip:{
        backgroundColor:'#151b2b', titleFont:{family:'Barlow Condensed',weight:700}, bodyFont:{family:'Inter'}, padding:10,
        callbacks:{
          title:(items)=> items[0].label+'（兩隊合計）',
          label:(item)=> `${item.formattedValue} 場${total?`（佔 ${Math.round(item.raw/total*1000)/10}%）`:''}`
        }
      }},
      scales:{
        x:{ grid:{display:false}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}} },
        y:{ beginAtZero:true, grid:{color:'rgba(255,255,255,.05)'}, ticks:{color:muted, font:{family:'Barlow Condensed',size:11}, precision:0} }
      }
    }
  });
}

let rankSpaghettiChart=null, selectedRound=1;
function buildRankSpaghettiChart(selectedTeam){
  const canvas = document.getElementById('rankSpaghettiChart');
  if(typeof Chart==='undefined') return;
  const ctx = canvas.getContext('2d');
  const muted = cssVar('--muted');
  const rounds = Array.from({length: MODEL.max_round}, (_,i)=>i+1);

  const datasets = MODEL.teams.map(t=>{
    const isMe = t===selectedTeam;
    const map = {};
    MODEL.team_stats[t].rank_progress.forEach(x=>{ map[x.round]=x.rank; });
    const data = rounds.map(r=> map[r]!==undefined ? map[r] : null);
    const color = teamColor(t);
    return { label:t, data, borderColor: isMe?color:'rgba(255,255,255,.12)', backgroundColor: isMe?color:'rgba(255,255,255,.12)',
      borderWidth: isMe?3:1.25, pointRadius:0, pointHoverRadius: isMe?5:3, tension:.2, order: isMe?0:1 };
  });

  if(rankSpaghettiChart) rankSpaghettiChart.destroy();
  rankSpaghettiChart = new Chart(ctx, {
    type:'line',
    data:{ labels:rounds, datasets },
    options:{
      responsive:true, maintainAspectRatio:false, animation:{duration:250},
      interaction:{intersect:false,mode:'index'},
      plugins:{ legend:{display:false}, tooltip:{
        backgroundColor:'#151b2b', titleFont:{family:'Barlow Condensed',weight:700}, bodyFont:{family:'Inter'}, padding:10,
        filter:(item)=> item.dataset.label===selectedTeam,
        callbacks:{ title:(items)=>'第 '+items[0].label+' 輪', label:(item)=> item.dataset.label+' · 第 '+item.formattedValue+' 名' }
      }},
      onClick:(evt, elements, ch)=>{
        const points = ch.getElementsAtEventForMode(evt,'index',{intersect:false},true);
        if(points.length){ showRoundSnapshot(rounds[points[0].index], selectedTeam, true); }
      },
      scales:{
        x:{ grid:{display:false}, ticks:{color:muted, font:{family:'Barlow Condensed',size:10.5}, maxTicksLimit:9} },
        y:{ reverse:true, min:1, max:20, grid:{color:'rgba(255,255,255,.05)'}, ticks:{color:muted, font:{family:'Barlow Condensed',size:10.5}, stepSize:5, precision:0} }
      }
    }
  });
}

/* ================= League table & round snapshots ================= */
function renderLeagueTableRows(rows, selectedTeam){
  const tbody = document.getElementById('leagueTableBody');
  tbody.innerHTML = (rows||[]).map(row=>{
    const isMe = row.team===selectedTeam;
    return `<tr class="${isMe?'me':''}">
      <td><span class="rankcell" style="${zoneCellStyle(row.rank, rows.length)}">${row.rank}</span></td>
      <td><div class="teamcell">${miniLogoHTML(row.team)}<span>${esc(row.team)}</span>${row.deduction?`<span class="deductTag" title="${esc(deductionReason(row.team)||'違規扣分')}">-${row.deduction}</span>`:''}</div></td>
      <td>${row.played}</td><td>${row.wins}</td><td>${row.draws}</td><td>${row.losses}</td>
      <td>${row.gf}</td><td>${row.ga}</td><td>${row.gd>0?'+':''}${row.gd}</td>
      <td class="pts">${row.points}</td>
      <td><div class="formcell">${(row.last5||[]).map(r=>`<span class="${r}">${r}</span>`).join('')}</div></td>
    </tr>`;
  }).join('');
}
function renderLeagueTable(selectedTeam){
  const round = MODEL.round_snapshots[selectedRound] ? selectedRound : MODEL.max_round;
  renderLeagueTableRows(MODEL.round_snapshots[round] || MODEL.league_table, selectedTeam);
}

function showRoundSnapshot(round, selectedTeam, scrollToTable){
  if(!MODEL.round_snapshots[round]) round = MODEL.max_round;
  selectedRound = round;
  document.getElementById('tableRoundHint').textContent = `第 ${round} 輪`;
  [...document.querySelectorAll('.roundChip')].forEach(c=> c.classList.toggle('active', Number(c.dataset.round)===round));
  const active = document.querySelector('.roundChip.active');
  if(active) active.scrollIntoView({inline:'center', block:'nearest', behavior:'smooth'});
  renderLeagueTableRows(MODEL.round_snapshots[round] || MODEL.league_table, selectedTeam);
  if(scrollToTable){
    const sec = document.getElementById('standingsSection');
    if(sec) sec.scrollIntoView({behavior:'smooth', block:'start'});
  }
}

function buildRoundScroller(selectedTeam){
  const wrap = document.getElementById('roundScroller');
  wrap.innerHTML = '';
  for(let r=1; r<=MODEL.max_round; r++){
    const chip = document.createElement('div');
    chip.className = 'roundChip' + (r===selectedRound?' active':'');
    chip.textContent = r;
    chip.dataset.round = r;
    chip.addEventListener('click', ()=> showRoundSnapshot(r, els.select.value));
    wrap.appendChild(chip);
  }
}

/* ================= League-wide player leaderboards ================= */
// 以「中文名＋英文名」作為球員唯一身分：轉會後雖為兩筆名單，仍視為同一人合併統計。
function playerIdentityKey(playerId, name){
  let zh = name||'', en = '';
  if(playerId){ const p = findPlayer(playerId); if(p){ zh = p.nameZh||zh; en = p.nameEn||''; } }
  if(!en && zh){
    const cand = STATE.players.filter(p=>p.nameZh===zh && p.nameEn);
    if(cand.length){ const ens = [...new Set(cand.map(p=>p.nameEn))]; if(ens.length===1) en = ens[0]; }
  }
  return 'id:'+zh+'|'+en;
}
function seasonRanks(field){
  const groups=new Map();
  for(const p of STATE.players){
    const n=p.stats?.[field]||0;if(!n)continue;
    const key=JSON.stringify([p.nameZh,p.nameEn||'']);
    const row=groups.get(key)||{name:p.nameZh,team:p.team,playerId:p.id,count:0};
    row.count+=n;groups.set(key,row);
  }
  return [...groups.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'zh-Hant'));
}
function computeLeagueLeaders(){
  if(STATE.hasSeasonTotals){
    const mvps = (STATE.mvpSummary?.leaders || []).slice()
      .sort((a,b)=>b.count-a.count || a.name.localeCompare(b.name,'zh-Hant')).slice(0,5);
    return {scorers:seasonRanks('goals').slice(0,5), assists:seasonRanks('assists').slice(0,5), mvps};
  }
  // 依「中文名＋英文名」身分彙總全聯賽入球、助攻與全場 MVP，轉會不再拆成兩人。
  const goalAgg = {}, assistAgg = {}, mvpAgg = {};
  function bump(agg, key, entry){
    if(!agg[key]) agg[key] = { count:0, ...entry };
    agg[key].count++;
    if((entry.round||0) >= (agg[key].round||0)){ agg[key].team = entry.team; agg[key].round = entry.round; if(entry.playerId) agg[key].playerId = entry.playerId; }
  }
  STATE.matches.forEach(m=>{
    const round = Number(m.round)||0;
    (m.goals||[]).forEach(g=>{
      if(g.type!=='烏龍球' && (g.playerId || g.player)){
        const key = playerIdentityKey(g.playerId, g.player);
        bump(goalAgg, key, { playerId:g.playerId||null, name:g.player, team:g.team, round });
      }
      if(g.assistId || g.assist){
        const key = playerIdentityKey(g.assistId, g.assist);
        bump(assistAgg, key, { playerId:g.assistId||null, name:g.assist, team:g.team, round });
      }
    });
    // 全場 MVP：m.mvp 儲存球員 ID，需解析出姓名與所屬球隊
    if(m.mvp){
      const p = findPlayer(m.mvp);
      const nm = p ? p.nameZh : '';
      if(nm){
        const key = playerIdentityKey(m.mvp, nm);
        bump(mvpAgg, key, { playerId:m.mvp, name:nm, team:(p&&p.team)||'', round });
      }
    }
  });
  const toList = (agg)=> Object.values(agg)
    .filter(x=>x.name)
    .sort((a,b)=> b.count-a.count || (a.name||'').localeCompare(b.name||'','zh-Hant'))
    .slice(0,5);
  return { scorers: toList(goalAgg), assists: toList(assistAgg), mvps: toList(mvpAgg) };
}
// Resolve a leaderboard entry to a roster player: by ID first, then by (team + 中文姓名), then by name alone.
// The name fallbacks cover records whose ID links were broken by an older CSV import.
function lbResolvePlayer(entry){
  if(entry.playerId){
    const byId = findPlayer(entry.playerId);
    if(byId) return byId;
  }
  if(entry.name){
    if(Object.hasOwn(entry,'nameEn')){
      return STATE.players.find(p=>p.nameZh===entry.name && (p.nameEn||'')===entry.nameEn
        && (p.team||'')===(entry.team||'')) || null;
    }
    const byTeamName = STATE.players.find(p=>p.team===entry.team && p.nameZh===entry.name);
    if(byTeamName) return byTeamName;
    const byName = STATE.players.find(p=>p.nameZh===entry.name);
    if(byName) return byName;
  }
  return null;
}
function lbAvatarHTML(entry){
  const p = lbResolvePlayer(entry);
  if(p && p.photo) return `<span class="lbAvatar"><img src="${esc(safeImageURL(p.photo))}" alt=""></span>`;
  return `<span class="lbAvatar">${esc(initials(entry.name))}</span>`;
}
function lbBadgeHTML(team){
  const logo = LOGOS[team];
  if(logo) return `<span class="lbBadge" style="background:#0b0f18"><img src="${esc(safeImageURL(logo))}" alt=""></span>`;
  const color = teamColor(team);
  return `<span class="lbBadge" style="background:${color};color:${textColorFor(color)}">${esc(initials(team))}</span>`;
}
function lbRowHTML(entry, unit){
  const p = lbResolvePlayer(entry);
  const displayName = p ? p.nameZh : entry.name;
  const nameEn = entry.nameEn || p?.nameEn || '';
  return `<div class="lbRow">
    ${lbAvatarHTML(entry)}
    <span class="lbMid">
      <span class="lbNum">${esc(entry.count)}</span>
      <span class="lbName">${esc(displayName)}${nameEn?` · ${esc(nameEn)}`:''}</span>
      <span class="lbTeamSub">${esc(entry.team||'')}</span>
    </span>
    ${lbBadgeHTML(entry.team)}
  </div>`;
}

/* ================= 領隊資料卡渲染與編輯 ================= */
let currentMgrTeam = null;
let pendingMgrPhoto = undefined;
function managerTenureYears(joinDate){
  const iso = normalizeBirthDate(joinDate);
  if(!iso) return null;
  const dt = new Date(iso+'T00:00:00');
  if(isNaN(dt.getTime())) return null;
  const y = (Date.now()-dt.getTime())/(365.25*86400000);
  return y<0?0:Math.round(y*10)/10;
}
function renderManagerCard(teamName){
  currentMgrTeam = teamName;
  const m = managerForTeam(teamName);
  const photoEl = document.getElementById('mgrPhoto');
  const nameEl = document.getElementById('mgrName');
  const nameEnEl = document.getElementById('mgrNameEn');
  const metaEl = document.getElementById('mgrMeta');
  if(!photoEl) return;
  if(!m || !m.name){
    photoEl.innerHTML = '領隊';
    nameEl.textContent = '未設定';
    nameEnEl.textContent = '';
    metaEl.textContent = '尚無領隊資料';
    return;
  }
  photoEl.innerHTML = m.photo ? `<img src="${esc(safeImageURL(m.photo))}" alt="">` : '領隊';
  nameEl.textContent = m.name;
  nameEnEl.textContent = m.nameEn || '';
  const parts = [];
  const age = m.birthDate ? calculateAge(m.birthDate) : (m.age||'');
  if(age!=='' && age!=null) parts.push(`${age} 歲`);
  if(m.nationality) parts.push(esc(m.nationality));
  const tenure = managerTenureYears(m.joinDate);
  if(tenure!=null) parts.push(`執教 ${tenure} 年`);
  else if(m.joinDate) parts.push(`上任 ${esc(fmtDMY(parseJD(m.joinDate)))}`);
  metaEl.innerHTML = parts.length ? parts.join('<span class="sep">·</span>') : '（未填寫其他資料）';
}
function disciplineAndTimeRanks(matches){
 if(STATE.hasSeasonTotals)return {Red:seasonRanks('red'),Yellow:seasonRanks('yellow'),Minutes:seasonRanks('minutes')};
 const agg=new Map();
 for(const m of matches){
  const yellows=new Map();
  function entry(id,name,team){
   const player=id&&findPlayer(id);
   if(player&&isStaffPosition(player.position))return null;
   name=player?.nameZh||name||id;if(!name)return null;
   const key=playerIdentityKey(id,name);
   if(!agg.has(key))agg.set(key,{name,team,playerId:id,round:-1,Red:0,Yellow:0,Minutes:0});
   const row=agg.get(key);
   if(Number(m.round||0)>=row.round){row.team=team||player?.team||row.team;row.round=Number(m.round||0);if(id)row.playerId=id;}
   return row;
  }
  for(const c of m.cards||[]){
   const row=entry(c.playerId,c.player,c.team);if(!row)continue;
   if(c.type==='紅牌')row.Red++;
   if(c.type==='黃牌'){row.Yellow++;const n=(yellows.get(row)||0)+1;yellows.set(row,n);if(n===2)row.Red++;}
  }
  for(const side of ['home','away'])for(const l of m.lineup?.[side]||[]){
   if(l.status&&l.status!=='start'&&l.status!=='sub')continue;
   const n=Number(l.minutes);if(!Number.isFinite(n)||n<=0)continue;
   const row=entry(l.playerId,l.player||l.name,m[side]);if(row)row.Minutes+=n;
  }
 }
 return Object.fromEntries(['Red','Yellow','Minutes'].map(k=>[k,[...agg.values()].filter(r=>r[k]>0).map(r=>({...r,count:r[k]})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name,'zh-Hant'))]));
}
function renderDisciplineAndTime(){
 const lists=disciplineAndTimeRanks(STATE.matches),meta=currentLeagueMeta();
 for(const [k,label,unit] of [['Red','紅牌','張'],['Yellow','黃牌','張'],['Minutes','出場時間','分鐘']]){
  document.getElementById('lb'+k+'Sub').textContent=[meta.name,meta.season].filter(Boolean).join(' ')+' · 累計'+label+'（'+unit+'）';
  const rows=lists[k],html=r=>lbRowHTML(r,unit);
  document.getElementById('lb'+k+'List').innerHTML=rows.length?rows.slice(0,5).map(html).join('')+(rows.length>5?'<details><summary>查看第 6–'+Math.min(rows.length,10)+' 位球員</summary>'+rows.slice(5,10).map(html).join('')+'</details>':''):'<div class="lbEmpty">暫無'+label+'紀錄</div>';
 }
}
function renderLeagueLeaderboards(){
  renderDisciplineAndTime();
  const { scorers, assists, mvps } = computeLeagueLeaders();
  const meta = currentLeagueMeta();
  document.getElementById('lbGoalsSub').textContent = `${meta.name}${meta.season?' '+meta.season:''} · 依進球數排名`;
  document.getElementById('lbAssistsSub').textContent = `${meta.name}${meta.season?' '+meta.season:''} · 依助攻數排名`;
  document.getElementById('lbMvpSub').textContent = `${meta.name}${meta.season?' '+meta.season:''} · 依 MVP 次數排名`;
  document.getElementById('leagueTopScorers').innerHTML = scorers.length
    ? scorers.map(e=>lbRowHTML(e,'球')).join('')
    : `<div class="lbEmpty">暫無進球紀錄</div>`;
  document.getElementById('leagueTopAssists').innerHTML = assists.length
    ? assists.map(e=>lbRowHTML(e,'次')).join('')
    : `<div class="lbEmpty">暫無助攻紀錄</div>`;
  const summary = STATE.mvpSummary;
  let mvpEmpty = '暫無 MVP 紀錄';
  if (STATE.hasSeasonTotals && !summary) mvpEmpty = '本版資料尚未匯入 MVP 統計';
  if (summary) {
    const matched = summary.leaders.reduce((n,p)=>n+p.count,0);
    const missing = summary.recorded - matched;
    if (missing > 0) {
      document.getElementById('lbMvpSub').textContent += ' · '+missing+' 場 MVP 未能對應球員名單';
      mvpEmpty = '暫無可對應的 MVP 紀錄';
    }
  }
  document.getElementById('leagueTopMvps').innerHTML = mvps.length
    ? mvps.map(e=>lbRowHTML(e,'次')).join('')
    : `<div class="lbEmpty">${mvpEmpty}</div>`;
}

/* ================= Main overview render ================= */
function renderEmptyState(){
  renderDisciplineAndTime();
  renderCoverage();
  document.getElementById('badge').style.background = 'var(--surface-2)';
  document.getElementById('badge').innerHTML = '';
  els.teamName.textContent = '尚無球隊資料';
  els.recordLine.textContent = '本球季尚無球隊資料';
  els.rankNum.textContent = '–';
  els.zoneBar.style.background = 'transparent';
  els.statPts.textContent = '–'; els.statGF.textContent='–'; els.statGA.textContent='–'; els.statGD.textContent='–';
  els.last5.innerHTML = '<div class="empty">暫無資料</div>';
  els.last10.innerHTML = '<div class="empty">暫無資料</div>';
  els.nextMatch.innerHTML = `<span>暫無排定賽事</span>`;
  els.scorers.innerHTML = '<div class="empty">暫無射手資料</div>';
  els.assists.innerHTML = '<div class="empty">暫無助攻資料</div>';
  els.matches.innerHTML = '<div class="empty">暫無比賽資料</div>';
  document.getElementById('leagueTableBody').innerHTML = '';
  document.getElementById('roundScroller').innerHTML = '';
  document.getElementById('tableRoundHint').textContent = '–';
  if(trendChart){ trendChart.destroy(); trendChart=null; }
  if(goalTimeChart){ goalTimeChart.destroy(); goalTimeChart=null; }
  if(concededTimeChart){ concededTimeChart.destroy(); concededTimeChart=null; }
  if(scoreDistChart){ scoreDistChart.destroy(); scoreDistChart=null; }
  if(goalsBucketChart){ goalsBucketChart.destroy(); goalsBucketChart=null; }
  if(totalGoalsBucketChart){ totalGoalsBucketChart.destroy(); totalGoalsBucketChart=null; }
  const htftW = document.getElementById('htftWrap'); if(htftW) htftW.innerHTML='';
  const htftH = document.getElementById('htftHint'); if(htftH) htftH.textContent='';
  if(rankSpaghettiChart){ rankSpaghettiChart.destroy(); rankSpaghettiChart=null; }
  document.getElementById('scoreDistHint').textContent = '';
  document.getElementById('leagueTopScorers').innerHTML = `<div class="lbEmpty">暫無進球紀錄</div>`;
  document.getElementById('leagueTopAssists').innerHTML = `<div class="lbEmpty">暫無助攻紀錄</div>`;
  document.getElementById('leagueTopMvps').innerHTML = `<div class="lbEmpty">暫無 MVP 紀錄</div>`;
  currentMgrTeam = null;
  document.getElementById('mgrPhoto').innerHTML = '領隊';
  document.getElementById('mgrName').textContent = '未設定';
  document.getElementById('mgrNameEn').textContent = '';
  document.getElementById('mgrMeta').textContent = '尚無球隊資料';
  const tcWrap = document.getElementById('teamCompareTableWrap');
  if(tcWrap) tcWrap.innerHTML = '';
  const tcLeft = document.getElementById('tcLeftName');
  if(tcLeft) tcLeft.textContent = '–';
  updateHeaderMeta();
}

function render(teamName){
  renderCoverage();
  const s = MODEL.team_stats[teamName];
  if(!s){ renderEmptyState(); return; }

  renderBadge(teamName);
  els.teamName.textContent = teamName;
  els.recordLine.textContent = `${s.played} 場 · ${s.wins}勝 ${s.draws}和 ${s.losses}負`;
  els.rankNum.textContent = '#'+s.rank;
  els.zoneBar.style.background = zoneColor(s.rank, MODEL.league_table.length);

  els.statPts.textContent = s.points;
  els.statGF.textContent = s.gf;
  els.statGA.textContent = s.ga;
  els.statGD.textContent = (s.gd>0?'+':'')+s.gd;

  els.last5.innerHTML = pillsHTML(s.last5);
  attachPillEvents(els.last5, s.last5_matches);
  els.last10.innerHTML = pillsHTML(s.last10);
  attachPillEvents(els.last10, s.last10_matches);

  if(s.next_match){
    const nm = s.next_match;
    els.nextMatch.innerHTML = `<span class="tag">下一場 · R${nm.round}</span> <span>${nm.date||''} ${nm.venue}戰 <strong>${esc(nm.opponent)}</strong></span>`;
  } else {
    els.nextMatch.innerHTML = `<span>暫無排定賽事</span>`;
  }

  const playerEnName = (nm)=>{
    const p = STATE.players.find(pp=>pp.team===teamName && pp.nameZh===nm) || STATE.players.find(pp=>pp.nameZh===nm);
    return (p && p.nameEn) ? p.nameEn : '';
  };
  els.scorers.innerHTML = (s.top_scorers && s.top_scorers.length)
    ? s.top_scorers.map((x,i)=>{
        const en = playerEnName(x.player);
        // 最近一次入球：日期 · 主/客戰對手（第N輪）
        let lastHTML = '';
        if(x.last){
          const dateTxt = x.last.date ? x.last.date : `第${x.last.round}輪`;
          lastHTML = `<span class="lastGoal">最近入球：${esc(dateTxt)} · ${esc(x.last.venue)}戰 ${esc(x.last.opponent)}</span>`;
        }
        return `<div class="scorer"><span class="rk">${i+1}</span><span class="name">${esc(x.player)}${en?`<span class="en">${esc(en)}</span>`:''}${lastHTML}</span><span class="g">${x.goals}<small>球</small></span></div>`;
      }).join('')
    : '<div class="empty">暫無射手資料</div>';

  els.assists.innerHTML = (s.top_assists && s.top_assists.length)
    ? s.top_assists.map((x,i)=>{ const en = playerEnName(x.player); return `<div class="scorer"><span class="rk">${i+1}</span><span class="name">${esc(x.player)}${en?`<span class="en">${esc(en)}</span>`:''}</span><span class="g">${x.assists}<small>次</small></span></div>`; }).join('')
    : '<div class="empty">暫無助攻資料</div>';

  els.matches.innerHTML = (s.recent_matches && s.recent_matches.length)
    ? s.recent_matches.map(m=>`<div class="match">
        <span class="venue">${m.venue}</span>
        <span class="opp">${esc(m.opponent)}<span class="rd">第${m.round}輪 · ${m.date||''}</span></span>
        <span class="score">${m.score}</span>
        <span class="res ${m.result}">${m.result}</span>
      </div>`).join('')
    : '<div class="empty">暫無比賽資料</div>';

  buildChart(s);
  buildGoalTimeChart(teamName, s);
  buildConcededTimeChart(teamName, s);
  buildScoreDistChart(teamName, s);
  buildGoalsBucketChart(teamName, s);
  buildTotalGoalsBucketChart(teamName, s);
  renderHtFt(teamName, s);
  buildRankSpaghettiChart(teamName);
  if(!MODEL.round_snapshots[selectedRound]) selectedRound = MODEL.max_round;
  buildRoundScroller(teamName);
  showRoundSnapshot(selectedRound, teamName);
  renderLeagueLeaderboards();
  renderManagerCard(teamName);
  renderTeamCompare(teamName);
  updateHeaderMeta();
}

/* ================= 球隊對比表 ================= */
// 由賽事逐場彙總某球隊的進階平均數據（xG、控球率、射門命中率、角球、傳球成功率）
function computeTeamAdvancedStats(team){
  let games=0, gf=0, ga=0;
  let xgSum=0, xgN=0, possSum=0, possN=0;
  let shots=0, sot=0, corners=0, cornersN=0;
  let passSucc=0, passTot=0;
  STATE.matches.forEach(m=>{
    const isH = m.home===team, isA = m.away===team;
    if(!isH && !isA) return;
    if(m.hg==null || m.ag==null) return; // 未有比分的未來賽事不計
    games++;
    gf += isH ? Number(m.hg) : Number(m.ag);
    ga += isH ? Number(m.ag) : Number(m.hg);
    const xg = isH ? m.homeXg : m.awayXg;
    if(xg!=null && xg!==''){ xgSum+=Number(xg); xgN++; }
    const poss = isH ? m.homePoss : m.awayPoss;
    if(poss!=null && poss!==''){ possSum+=Number(poss); possN++; }
    const sh = isH ? m.homeShots : m.awayShots;
    const st = isH ? m.homeSot : m.awaySot;
    if(sh!=null && sh!=='') shots+=Number(sh);
    if(st!=null && st!=='') sot+=Number(st);
    const co = isH ? m.homeCorners : m.awayCorners;
    if(co!=null && co!==''){ corners+=Number(co); cornersN++; }
    const pass = isH ? m.homePasses : m.awayPasses;
    if(pass){ const parts=String(pass).split('/'); if(parts.length===2){ const s=Number(parts[0].trim()), t=Number(parts[1].trim()); if(!isNaN(s)&&!isNaN(t)){ passSucc+=s; passTot+=t; } } }
  });
  const st = MODEL.team_stats[team] || {};
  return {
    rank: st.rank ?? null,
    points: st.points ?? null,
    gf: st.gf ?? gf,
    ga: st.ga ?? ga,
    avgXg: xgN? xgSum/xgN : null,
    avgPoss: possN? possSum/possN : null,
    shotAcc: shots>0? (sot/shots*100) : null,
    avgCorners: cornersN? corners/cornersN : null,
    passAcc: passTot>0? (passSucc/passTot*100) : null,
  };
}
function populateTeamCompareRight(leftTeam){
  const sel = document.getElementById('tcRightSelect');
  if(!sel) return;
  const prev = sel.value;
  const teams = MODEL.teams.filter(t=>t!==leftTeam);
  sel.innerHTML = teams.map(t=>`<option value="${esc(t)}">#${MODEL.team_stats[t].rank} ${esc(t)}</option>`).join('');
  if(prev && teams.includes(prev)) sel.value = prev;
  else if(teams.length) sel.value = teams[0];
}
function renderTeamCompare(leftTeam){
  const wrap = document.getElementById('teamCompareTableWrap');
  const leftNameEl = document.getElementById('tcLeftName');
  if(!wrap || !leftNameEl) return;
  if(!leftTeam || !MODEL.team_stats[leftTeam]){ wrap.innerHTML=''; leftNameEl.textContent='–'; return; }
  leftNameEl.textContent = leftTeam;
  populateTeamCompareRight(leftTeam);
  const rightTeam = document.getElementById('tcRightSelect').value;
  if(!rightTeam){ wrap.innerHTML = '<div class="empty">目前沒有其他球隊可對比</div>'; return; }
  const L = computeTeamAdvancedStats(leftTeam);
  const R = computeTeamAdvancedStats(rightTeam);
  const fmt = (v, d=1, suffix='')=> v==null ? '–' : (Math.round(v*Math.pow(10,d))/Math.pow(10,d)) + suffix;
  // metric: [label, leftVal, rightVal, betterIsHigher, formatter]
  const rows = [
    ['排名', L.rank, R.rank, false, v=>v==null?'–':'#'+v],
    ['積分', L.points, R.points, true, v=>fmt(v,0)],
    ['入球', L.gf, R.gf, true, v=>fmt(v,0)],
    ['失球', L.ga, R.ga, false, v=>fmt(v,0)],
    ['平均 xG', L.avgXg, R.avgXg, true, v=>fmt(v,2)],
    ['平均控球率', L.avgPoss, R.avgPoss, true, v=>fmt(v,1,'%')],
    ['平均射門命中率', L.shotAcc, R.shotAcc, true, v=>fmt(v,1,'%')],
    ['平均角球', L.avgCorners, R.avgCorners, true, v=>fmt(v,1)],
    ['平均傳球成功率', L.passAcc, R.passAcc, true, v=>fmt(v,1,'%')],
  ];
  const cell = (val, other, higher, f, isLeft)=>{
    let cls='tcVal';
    if(val!=null && other!=null && val!==other){ const win = higher ? val>other : val<other; if(win) cls+=' tcWin'; }
    return `<td class="${cls}">${f(val)}</td>`;
  };
  wrap.innerHTML = `<table class="tcTable">
    <thead><tr><th class="tcMetric">對比項目</th><th class="tcHeadTeam">${esc(leftTeam)}</th><th class="tcHeadTeam">${esc(rightTeam)}</th></tr></thead>
    <tbody>
    ${rows.map(([label,lv,rv,higher,f])=>`<tr><td class="tcMetric">${label}</td>${cell(lv,rv,higher,f,true)}${cell(rv,lv,higher,f,false)}</tr>`).join('')}
    </tbody>
  </table>`;
}
document.addEventListener('change', (e)=>{ if(e.target && e.target.id==='tcRightSelect'){ renderTeamCompare(document.getElementById('tcLeftName').textContent); } });

function populateTeamSelect(keepValue){
  const prev = keepValue || els.select.value;
  els.select.innerHTML = '';
  MODEL.teams.forEach(t=>{
    const o = document.createElement('option');
    o.value = t; o.textContent = `#${MODEL.team_stats[t].rank} ${t}`;
    els.select.appendChild(o);
  });
  if(MODEL.teams.includes(prev)) els.select.value = prev;
  else if(MODEL.teams.includes(SEED.default_team)) els.select.value = SEED.default_team;
  else if(MODEL.teams.length) els.select.value = MODEL.teams[0];
}

// 分頁標題隨目前選定的聯賽／賽季更新（多聯賽系統，不應寫死英超）
function updateDocumentTitle(){
  const meta = currentLeagueMeta();
  const name = (meta.name||'').trim() || '聯賽';
  const season = (meta.season||'').trim();
  document.title = `${name}${season?' '+season:''} · 數據管理系統`;
}
function updateHeaderMeta(){
  const meta = currentLeagueMeta();
  updateDocumentTitle();
  const seasonPart = meta.season ? `${esc(meta.season)} · ` : '';
  const closed = meta.seasonEnd ? ` · <span style="color:var(--accent)">已完結 ${esc(meta.seasonEnd)}</span>` : '';
  document.getElementById('leagueMetaLabel').innerHTML = `${seasonPart}資料截至第 ${MODEL.max_round} 輪${closed}`;
}

function overviewRefresh(keepTeam){
  fullRefresh();
  selectedRound = MODEL.max_round;
  populateTeamSelect(keepTeam);
  render(els.select.value);
}

els.select.addEventListener('change', e=>render(e.target.value));
document.getElementById('trendToggle').addEventListener('click', e=>{
  const btn = e.target.closest('button[data-mode]');
  if(!btn) return;
  trendMode = btn.dataset.mode;
  [...document.querySelectorAll('#trendToggle button')].forEach(b=>b.classList.toggle('active', b===btn));
  render(els.select.value);
});
let editingPlayerId = null;
let pendingPlayerPhoto = undefined; // undefined = unchanged, null = cleared, string = new
let playerSort = { field:'number', dir:'asc' };
let playerPage = 1;
const PLAYER_PAGE_SIZE = 20;
function posClass(pos){
  if(pos==='門將') return 'gk';
  if(pos==='後衛') return 'df';
  if(pos==='中場') return 'mf';
  if(pos==='前鋒') return 'fw';
  if(pos==='領隊') return 'mgr';    // 教練團：與上場位置區隔
  if(pos==='助教') return 'ast';
  return 'none';
}
// 教練團職銜（不參與上場位置統計）
const STAFF_POSITIONS = ['領隊','助教'];
function isStaffPosition(pos){ return STAFF_POSITIONS.includes(String(pos||'').trim()); }
// 場區球員（門將／後衛／中場／前鋒，以及未設定位置者）
function isFieldPlayer(p){ return !isStaffPosition(p && p.position); }
function countFieldPlayers(arr){ return (arr||[]).filter(isFieldPlayer).length; }
function countStaff(arr){ return (arr||[]).filter(p=>isStaffPosition(p && p.position)).length; }
window.STAFF_POSITIONS = STAFF_POSITIONS;
function posBadgeHTML(pos){
  return `<span class="posBadge ${posClass(pos)}">${pos ? esc(pos) : '未設定'}</span>`;
}
function avatarHTML(p){
  return p.photo ? `<img class="avatar zoomable" src="${esc(safeImageURL(p.photo))}" data-zoom="${esc(safeImageURL(p.photo))}" alt="">` : `<span class="avatarPh">${esc(initials(p.nameZh))}</span>`;
}

// 滑鼠移到球員相片上時放大預覽。使用 position:fixed 浮層而非直接放大縮圖本身，
// 因為球員名單包在 .tableScroll（overflow-x:auto）內，直接 scale 會被容器上下裁切。
(function initAvatarZoom(){
  const zoom = document.getElementById('avatarZoom');
  if(!zoom) return;
  const W = 210, H = 280, GAP = 14;
  let hideTimer = null;
  function show(img){
    const r = img.getBoundingClientRect();
    // 預設由縮圖右側展開（對應附件的 transform-origin:left center）；右方空間不足則改向左展開
    let left = r.right + GAP, origin = 'left center';
    if(left + W + 8 > window.innerWidth){ left = r.left - W - GAP; origin = 'right center'; }
    if(left < 4){ left = 4; origin = 'left center'; }
    let top = r.top + r.height/2 - H/2;
    top = Math.max(8, Math.min(top, window.innerHeight - H - 8));
    zoom.style.transformOrigin = origin;
    zoom.style.left = left + 'px';
    zoom.style.top = top + 'px';
    zoom.src = img.dataset.zoom;
    zoom.style.display = 'block';
    clearTimeout(hideTimer);
    requestAnimationFrame(()=> zoom.classList.add('show'));
  }
  function hide(){
    zoom.classList.remove('show');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(()=>{ zoom.style.display='none'; }, 260);
  }
  document.addEventListener('mouseover', (e)=>{
    const img = e.target.closest('img.zoomable');
    if(img && img.dataset.zoom) show(img);
  });
  document.addEventListener('mouseout', (e)=>{
    const img = e.target.closest('img.zoomable');
    if(img) hide();
  });
  window.addEventListener('scroll', hide, true);
})();

document.getElementById('playerTeamFilter').addEventListener('change', ()=>{ playerPage=1; renderPlayersTable(); });
document.getElementById('playerPosFilter').addEventListener('change', ()=>{ playerPage=1; renderPlayersTable(); });
document.getElementById('playerSearch').addEventListener('input', ()=>{ playerPage=1; renderPlayersTable(); });
document.getElementById('playersTable').querySelector('thead').addEventListener('click', (e)=>{
  const th = e.target.closest('th[data-sort]');
  if(!th) return;
  const field = th.dataset.sort;
  if(playerSort.field===field) playerSort.dir = playerSort.dir==='asc' ? 'desc' : 'asc';
  else { playerSort.field = field; playerSort.dir = 'asc'; }
  renderPlayersTable();
});

function getFilteredSortedPlayers(){
  const teamF = document.getElementById('playerTeamFilter').value;
  const posF = document.getElementById('playerPosFilter').value;
  const q = document.getElementById('playerSearch').value.trim().toLowerCase();
  let list = STATE.players.filter(p=>{
    if(teamF && p.team!==teamF) return false;
    if(posF && p.position!==posF) return false;
    if(q){
      const hay = `${p.nameZh} ${p.nameEn} ${p.nationality}`.toLowerCase();
      if(hay.indexOf(q)===-1) return false;
    }
    return true;
  });
  const {field, dir} = playerSort;
  const mult = dir==='asc' ? 1 : -1;
  list.sort((a,b)=>{
    let va, vb;
    const EMPTY_S = {apps:0,minutes:0,goals:0,assists:0,yellow:0,red:0,subIn:0,subOut:0,benchUnused:0};
    const sa = PLAYER_STATS_MERGED[a.id] || PLAYER_STATS[a.id] || EMPTY_S;
    const sb = PLAYER_STATS_MERGED[b.id] || PLAYER_STATS[b.id] || EMPTY_S;
    switch(field){
      case 'team': va=a.team||''; vb=b.team||''; return mult*va.localeCompare(vb,'zh-Hant');
      case 'position': va=a.position||''; vb=b.position||''; return mult*va.localeCompare(vb,'zh-Hant');
      case 'nationality': va=a.nationality||''; vb=b.nationality||''; return mult*va.localeCompare(vb,'zh-Hant');
      case 'age': va=(a.age ?? calculateAge(a.birthDate)); vb=(b.age ?? calculateAge(b.birthDate)); va=va===''?-1:va; vb=vb===''?-1:vb; return mult*(va-vb);
      case 'apps': return mult*(sa.apps-sb.apps);
      case 'goals': return mult*(sa.goals-sb.goals);
      case 'assists': return mult*(sa.assists-sb.assists);
      case 'subIn': return mult*((sa.subIn||0)-(sb.subIn||0));
      case 'subOut': return mult*((sa.subOut||0)-(sb.subOut||0));
      case 'benchUnused': return mult*((sa.benchUnused||0)-(sb.benchUnused||0));
      case 'cards': return mult*((sa.yellow+sa.red)-(sb.yellow+sb.red));
      case 'minutes': return mult*(sa.minutes-sb.minutes);
      default: va=a.number||999; vb=b.number||999; return mult*(va-vb);
    }
  });
  return list;
}

function renderPager(containerId, page, totalPages, onGo){
  const wrap = document.getElementById(containerId);
  if(totalPages<=1){ wrap.innerHTML=''; return; }
  wrap.innerHTML = `
    <button type="button" ${page<=1?'disabled':''} data-go="prev">‹ 上一頁</button>
    <span>第 ${page} / ${totalPages} 頁</span>
    <button type="button" ${page>=totalPages?'disabled':''} data-go="next">下一頁 ›</button>`;
  wrap.querySelectorAll('button').forEach(b=>{
    b.addEventListener('click', ()=>{
      onGo(b.dataset.go==='prev' ? page-1 : page+1);
    });
  });
}

function renderPlayersTable(){
  if(STATE.publicTeamOnly && !STATE.hasSeasonTotals){
    document.getElementById('playerCountHint').textContent='此球季的球員統計尚未發佈';
    document.getElementById('playersTableBody').innerHTML='<tr><td colspan="8" class="empty">本次已更新球隊及賽事資料，球員統計待發佈。</td></tr>';
    document.getElementById('playersPager').replaceChildren();populateCompareSelects();return;
  }
  const list = getFilteredSortedPlayers();
  const fieldN = countFieldPlayers(list), staffN = countStaff(list);
  document.getElementById('playerCountHint').textContent =
    `共 ${fieldN} 位球員${staffN?`（另有教練團 ${staffN} 人）`:''}`;
  const totalPages = Math.max(1, Math.ceil(list.length / PLAYER_PAGE_SIZE));
  if(playerPage>totalPages) playerPage = totalPages;
  const pageItems = list.slice((playerPage-1)*PLAYER_PAGE_SIZE, playerPage*PLAYER_PAGE_SIZE);

  const tbody = document.getElementById('playersTableBody');
  if(!pageItems.length){
    tbody.innerHTML = `<tr><td colspan="8" class="left"><div class="empty">尚無符合條件的球員資料</div></td></tr>`;
  } else {
    tbody.innerHTML = pageItems.map(p=>{
      const s = PLAYER_STATS_MERGED[p.id] || PLAYER_STATS[p.id] || {apps:0,minutes:0,goals:0,assists:0,yellow:0,red:0,subIn:0,subOut:0,benchUnused:0};
      const age = (p.age ?? calculateAge(p.birthDate));
      const mergedTip = s.merged ? ` <span title="已合併轉會前後同一球員的生涯數據" style="color:var(--accent);font-size:10px;cursor:help">⇄</span>` : '';
      return `<tr class="${editingPlayerId===p.id?'editing':''}">
        <td class="left"><div class="playerCell">${avatarHTML(p)}<span class="numTag">${p.number??'–'}</span><span>${esc(p.nameZh)}${p.nameEn?`<br><small style="color:var(--muted-2)">${esc(p.nameEn)}</small>`:''}</span></div></td>
        <td>${miniLogoHTML(p.team)} ${esc(p.team)}</td>
        <td>${posBadgeHTML(p.position)}</td>
        <td>${s.apps}</td>
        <td>${s.goals}${mergedTip}</td>
        <td>${s.assists}</td>
        <td>${s.yellow?`<span class="cardDot y"></span>${s.yellow}`:''} ${s.red?`<span class="cardDot r"></span>${s.red}`:''}${(!s.yellow&&!s.red)?'–':''}</td>
        <td>${s.minutes}'</td>
      </tr>`;
    }).join('');
  }
  renderPager('playersPager', playerPage, totalPages, (p)=>{ playerPage=p; renderPlayersTable(); });
  populateCompareSelects();
}
const CMP_IDS = ['cmp1','cmp2','cmp3','cmp4'];
function populateCompareSelects(){
  const byTeam = {};
  STATE.players.forEach(p=>{ (byTeam[p.team||'未設定'] ||= []).push(p); });
  const teams = Object.keys(byTeam).sort((a,b)=>a.localeCompare(b,'zh-Hant'));
  const optsHTML = '<option value="">未選擇</option>' + teams.map(t=>{
    const inner = byTeam[t]
      .slice().sort((a,b)=>(a.number||999)-(b.number||999))
      .map(p=>`<option value="${esc(p.id)}">${p.number!=null?('#'+p.number+' '):''}${esc(p.nameZh)}</option>`).join('');
    return `<optgroup label="${esc(t)}">${inner}</optgroup>`;
  }).join('');
  CMP_IDS.forEach(id=>{
    const sel = document.getElementById(id);
    if(!sel) return;
    const prev = sel.value;
    sel.innerHTML = optsHTML;
    if(prev && STATE.players.some(p=>p.id===prev)) sel.value = prev;
  });
  renderCompareTable();
}
function renderCompareTable(){
  const wrap = document.getElementById('cmpTableWrap');
  if(!wrap) return;
  const chosen = CMP_IDS.map(id=>document.getElementById(id)?.value).filter(Boolean);
  const uniq = [...new Set(chosen)];
  const players = uniq.map(id=>findPlayer(id)).filter(Boolean);
  if(players.length < 2){
    wrap.innerHTML = '<div class="empty">請先選擇至少兩位球員</div>';
    return;
  }
  const stats = players.map(p=>{
    const s = PLAYER_STATS[p.id] || {apps:0,minutes:0,goals:0,assists:0,yellow:0,red:0};
    return {
      p, ...s,
      g90: s.minutes>0 ? Math.round(s.goals/s.minutes*90*100)/100 : null,
      a90: s.minutes>0 ? Math.round(s.assists/s.minutes*90*100)/100 : null,
      age: (p.age ?? calculateAge(p.birthDate)),
    };
  });
  const headCells = stats.map(x=>`<th>
    <div style="display:flex;flex-direction:column;align-items:center;gap:5px;padding:2px 0">
      ${x.p.photo?`<img src="${x.p.photo}" style="width:44px;height:44px;border-radius:12px;object-fit:cover">`:`<span style="width:44px;height:44px;border-radius:12px;background:var(--surface-2);display:grid;place-items:center;color:var(--muted-2);font-size:12px">${esc(initials(x.p.nameZh))}</span>`}
      <span style="font-size:13px;text-transform:none;letter-spacing:0;color:var(--text)">${x.p.number!=null?('#'+x.p.number+' '):''}${esc(x.p.nameZh)}</span>
      ${x.p.nameEn?`<span style="font-size:10px;font-weight:400;text-transform:none;letter-spacing:.02em;color:var(--muted-2)">${esc(x.p.nameEn)}</span>`:''}
      <span style="font-size:10px;font-weight:400;text-transform:none;color:var(--muted-2)">${miniLogoHTML(x.p.team)} ${esc(x.p.team||'')}</span>
    </div>
  </th>`).join('');
  const fmtMin = (m)=> m>=60 ? `${Math.floor(m/60)}小時${m%60?`${m%60}分`:''}` : `${m}分`;
  const rows = [
    {label:'位置',     vals: stats.map(x=> x.p.position || '–'), best:null},
    {label:'年齡',     vals: stats.map(x=> x.age===''?'–':x.age), best:null},
    {label:'出場',     vals: stats.map(x=>x.apps),    nums: stats.map(x=>x.apps),    best:'max'},
    {label:'上陣時間', vals: stats.map(x=> x.minutes? fmtMin(x.minutes) : '0分'), nums: stats.map(x=>x.minutes), best:'max'},
    {label:'入球',     vals: stats.map(x=>x.goals),   nums: stats.map(x=>x.goals),   best:'max'},
    {label:'助攻',     vals: stats.map(x=>x.assists), nums: stats.map(x=>x.assists), best:'max'},
    {label:'每90分鐘入球', vals: stats.map(x=> x.g90==null?'–':x.g90), nums: stats.map(x=> x.g90==null?-1:x.g90), best:'max'},
    {label:'每90分鐘助攻', vals: stats.map(x=> x.a90==null?'–':x.a90), nums: stats.map(x=> x.a90==null?-1:x.a90), best:'max'},
    {label:'黃牌',     vals: stats.map(x=>x.yellow), best:null},
    {label:'紅牌',     vals: stats.map(x=>x.red),    best:null},
  ];
  const bodyHTML = rows.map(r=>{
    let bestIdx = new Set();
    if(r.best==='max' && r.nums){
      const mx = Math.max(...r.nums);
      if(mx>0) r.nums.forEach((v,i)=>{ if(v===mx) bestIdx.add(i); });
    }
    return `<tr><td class="left" style="color:var(--muted);white-space:nowrap">${r.label}</td>${
      r.vals.map((v,i)=>`<td style="${bestIdx.has(i)?'color:var(--accent);font-weight:800;font-size:14px':''}">${v}</td>`).join('')
    }</tr>`;
  }).join('');
  wrap.innerHTML = `<div class="tableScroll"><table class="dataTable" style="min-width:${240+players.length*150}px">
    <thead><tr><th class="left" style="width:110px"></th>${headCells}</tr></thead>
    <tbody>${bodyHTML}</tbody>
  </table></div>`;
}
CMP_IDS.forEach(id=>{
  const sel = document.getElementById(id);
  if(sel) sel.addEventListener('change', renderCompareTable);
});
let matchPage = 1;
const MATCH_PAGE_SIZE = 20;
function parseSubTime(raw,duration){
 const m=String(raw).trim().match(/^(\d+)(?:\s*\+\s*(\d+))?$/);
 if(!m)return null;
 const base=Number(m[1]),extra=m[2]===undefined?0:Number(m[2]);
 if(!Number.isSafeInteger(base)||!Number.isSafeInteger(extra))return null;
 if(m[2]!==undefined&&(base>duration||![45,90,105,120].includes(base)))return null;
 const time=Math.min(base,+duration),added=base>duration?base-duration:extra;
 // Preserve stoppage-time ordering even when playing minutes share the same cap.
 return {time,order:time+added/(added+1)};
}
function parseSubMinute(raw,duration){return parseSubTime(raw,duration)?.time??null;}
function computeSubstitutionMinutes(lineup,pairs,duration){
 const errors=[],minutes={home:{},away:{}},entered={home:[],away:[]},exited={home:[],away:[]};
 if(![90,120].includes(+duration))return {errors:['本場時長須為 90 或 120 分鐘'],minutes,entered,exited};
 ['home','away'].forEach(side=>{
  const rows=lineup[side]||[],known=new Set(rows.map(x=>x.playerId)),active=new Map(),used=new Set();
  rows.filter(x=>x.status==='start').forEach(x=>{active.set(x.playerId,0);used.add(x.playerId);});
  const sorted=pairs.filter(x=>x.side===side).map((x,i)=>{const parsed=parseSubTime(x.minute,duration);return {...x,index:i,time:parsed?.time??null,order:parsed?.order??Infinity};}).sort((a,b)=>a.order-b.order||a.index-b.index);
  for(const pair of sorted){
   const label=(side==='home'?'主隊':'客隊')+'換人 '+String(pair.minute)+'′：';
   if(pair.time===null){errors.push(label+'時間無效');continue;}
   if(!pair.outId||!pair.inId||pair.outId===pair.inId){errors.push(label+'換入及換出須為不同球員');continue;}
   if(!known.has(pair.outId)||!known.has(pair.inId)){errors.push(label+'配對球員已不在本場陣容，請重新配對');continue;}
   if(!active.has(pair.outId)){errors.push(label+'換出球員當時不在場上');continue;}
   if(used.has(pair.inId)){errors.push(label+'換入球員已上場，不可重複換入');continue;}
   minutes[side][pair.outId]=active.get(pair.outId)>=+duration?1:pair.time-active.get(pair.outId);active.delete(pair.outId);exited[side].push(pair.outId);
   active.set(pair.inId,pair.time);used.add(pair.inId);entered[side].push(pair.inId);
  }
  active.forEach((start,pid)=>minutes[side][pid]=start>=+duration?1:+duration-start);
 });
 if(pairs.some(x=>!['home','away'].includes(x.side)))errors.push('換人球隊無效');
 return {errors,minutes,entered,exited};
}
function reviewMatchEntry(m){
 const missing=[],errors=[],checks=[];
 const has=v=>v!==null&&v!==undefined&&String(v).trim()!=='';
 const add=(label,target,ok)=>{checks.push({label,target,ok});if(!ok)missing.push({label,target});};
 const bad=(label,target)=>errors.push({label,target});
 const profile=['fixture','result','full'].includes(m.entryReview?.profile)?m.entryReview.profile:'result';
 if(profile!=='fixture')add('全場 MVP','m_mvp',has(m.mvp));
 add('輪次','m_round',has(m.round));add('比賽日期','m_date',has(m.date));add('主隊','m_home',has(m.home));add('客隊','m_away',has(m.away));
 if(has(m.round)&&(!Number.isInteger(+m.round)||+m.round<1))bad('輪次須為正整數','m_round');
 if(m.home&&m.home===m.away)bad('主客隊不能相同','m_away');
 const fields=[['hg','全場主隊入球','m_hg',99],['ag','全場客隊入球','m_ag',99],['htHg','半場主隊入球','m_hthg',99],['htAg','半場客隊入球','m_htag',99],['homeXg','主隊 xG','m_hxg',Infinity],['awayXg','客隊 xG','m_axg',Infinity],['homePoss','主隊控球率','m_hposs',100],['awayPoss','客隊控球率','m_aposs',100],['homeShots','主隊射門','m_hshots',200],['awayShots','客隊射門','m_ashots',200],['homeSot','主隊射正','m_hsot',200],['awaySot','客隊射正','m_asot',200],['homeCorners','主隊角球','m_hcorners',60],['awayCorners','客隊角球','m_acorners',60]];
 fields.forEach(([k,label,target,max],i)=>{
  if(profile==='full'||(profile==='result'&&i<2))add(label,target,has(m[k]));
  if(has(m[k])&&(!Number.isFinite(+m[k])||+m[k]<0||+m[k]>max||(!/Xg|Poss/.test(k)&&!Number.isInteger(+m[k]))))bad(label+'數值不合理',target);
 });
 [['hg','ag','m_ag'],['htHg','htAg','m_htag']].forEach(([a,b,t])=>{if(has(m[a])!==has(m[b]))bad('主客隊比分須成對填寫',t);});
 if(has(m.homePoss)&&has(m.awayPoss)&&Math.abs(+m.homePoss + +m.awayPoss-100)>1)bad('兩隊控球率合計應為 100%','m_hposs');
 ['home','away'].forEach((side,i)=>{
  const prefix=i?'客隊':'主隊',id=i?'a':'h';
  if(has(m[side+'Shots'])&&has(m[side+'Sot'])&&+m[side+'Sot']>+m[side+'Shots'])bad(prefix+'射正不可多於射門','m_'+id+'sot');
  const ft=i?'ag':'hg',ht=i?'htAg':'htHg';
  if(has(m[ht])&&has(m[ft])&&+m[ht]>+m[ft])bad(prefix+'半場入球不可多於全場',i?'m_htag':'m_hthg');
  const passes=m[side+'Passes'];if(profile==='full')add(prefix+'傳球（成功/總數）','m_'+id+'passes',has(passes));
  if(has(passes)){const parts=String(passes).trim().match(/^(\d+)\s*\/\s*(\d+)$/);if(!parts||+parts[1]>+parts[2])bad(prefix+'傳球須為成功/總數，成功數不可多於總數','m_'+id+'passes');}
  const rows=m.lineup?.[side]||[],target=side+'LineupList',starts=rows.filter(r=>r.status==='start');
  if(profile==='full'){
   add(prefix+'正選陣容（'+starts.length+'/11）',target,starts.length===11);
   const played=rows.filter(r=>r.status==='start'||r.status==='sub');
   add(prefix+'出場分鐘',target,played.length>0&&played.every(r=>has(r.minutes)));
  }
  if(profile!=='full')return;
  if(starts.length>11)bad(prefix+'正選超過 11 人',target);
  rows.filter(r=>r.status!=='bench').forEach(r=>{if(has(r.minutes)&&(!Number.isInteger(+r.minutes)||+r.minutes<0||+r.minutes>120))bad(prefix+'球員分鐘須介乎 0–120',target);});
 });
 const count={home:0,away:0};
 (m.goals||[]).forEach(g=>{let side=g.team===m.home||g.team==='home'?'home':g.team===m.away||g.team==='away'?'away':null;if(g.type==='烏龍球'&&side)side=side==='home'?'away':'home';if(side)count[side]++;else bad('入球事件球隊不屬於本場','goalPanel');});
 for(const [rows,target] of [[m.goals||[],'goalPanel'],[m.cards||[],'cardPanel']])rows.forEach(e=>{if(!e.playerId&&!e.player)bad('事件缺少球員',target);if(!has(e.minute)||!Number.isFinite(+e.minute)||+e.minute<0||+e.minute>150)bad('事件分鐘須介乎 0–150',target);});
 if(has(m.hg)&&has(m.ag)&&(count.home>+m.hg||count.away>+m.ag))bad('入球事件多於全場比分','goalPanel');
 if(profile==='full'){
  add('入球事件與比分一致','goalPanel',has(m.hg)&&has(m.ag)&&count.home===+m.hg&&count.away===+m.ag);
 }
 if(profile==='full'){
 ['home','away'].forEach(side=>{const pending=(m.lineup?.[side]||[]).filter(x=>x.pending);if(pending.length)add((side==='home'?'主隊':'客隊')+'陣容待確認 '+pending.length+' 人',side+'LineupList',false);});
 const subReview=computeSubstitutionMinutes(m.lineup||{home:[],away:[]},m.lineupTools?.substitutions||[],m.lineupTools?.duration||90);
 subReview.errors.forEach(label=>bad(label,'lineupTools'));
 }
 return {profile,missing,errors,checks,percent:Math.round(checks.filter(c=>c.ok).length/checks.length*100),complete:missing.length===0&&errors.length===0};
}
function completionPercentMarkup(review){
 return `<span${review.complete&&review.percent===100?' class="completion-complete"':''}>${review.percent}%</span>`;
}
function populateMatchRoundFilter(){
  const sel = document.getElementById('matchRoundFilter');
  const prev = sel.value;
  const rounds = Array.from(new Set(STATE.matches.map(m=>m.round))).filter(r=>r!=null).sort((a,b)=>a-b);
  sel.innerHTML = '<option value="">全部輪次</option>' + rounds.map(r=>`<option value="${r}">第 ${r} 輪</option>`).join('');
  if(rounds.map(String).includes(prev)) sel.value = prev;
}

function renderMatchesList(){
  populateMatchRoundFilter();
  const roundF = document.getElementById('matchRoundFilter').value;
  const teamF = document.getElementById('matchTeamFilter').value;
  const q = document.getElementById('matchSearch').value.trim().toLowerCase();

  let list = STATE.matches.filter(m=>{
    if(roundF && String(m.round)!==roundF) return false;
    if(teamF && m.home!==teamF && m.away!==teamF) return false;
    if(q){
      const hay = `${m.home} ${m.away} ${m.venue||''}`.toLowerCase();
      if(hay.indexOf(q)===-1) return false;
    }
    return true;
  });
  // 排序：日期由新至舊，同日則開賽時間較晚者在上（較早的排在下方），
  // 同日同時間則依球隊名稱排序。未填日期／時間者排在最後。
  const dateKey = (m)=> m.date || '';
  const timeKey = (m)=> m.time || '';
  list.sort((a,b)=>{
    const da = dateKey(a), db = dateKey(b);
    if(da !== db){
      if(!da) return 1;          // 無日期者排最後
      if(!db) return -1;
      return db.localeCompare(da);   // 日期新→舊
    }
    const ta = timeKey(a), tb = timeKey(b);
    if(ta !== tb){
      if(!ta) return 1;          // 無時間者排在同日的最後
      if(!tb) return -1;
      return tb.localeCompare(ta);   // 時間晚→早（越早越靠底）
    }
    const home = (a.home||'').localeCompare(b.home||'', 'zh-Hant');
    if(home !== 0) return home;
    return (a.away||'').localeCompare(b.away||'', 'zh-Hant');
  });

  document.getElementById('matchCountHint').textContent = `共 ${list.length} 場賽事`;
  const totalPages = Math.max(1, Math.ceil(list.length / MATCH_PAGE_SIZE));
  if(matchPage>totalPages) matchPage = totalPages;
  const pageItems = list.slice((matchPage-1)*MATCH_PAGE_SIZE, matchPage*MATCH_PAGE_SIZE);

  const wrap = document.getElementById('matchesListWrap');
  if(!pageItems.length){
    wrap.innerHTML = `<div class="empty">尚無符合條件的賽事資料</div>`;
  } else {
    wrap.innerHTML = pageItems.map(m=>{
      const played = m.hg!==null && m.hg!==undefined;
      const score = played ? `${m.hg} - ${m.ag}` : '未開賽';
      const review=reviewMatchEntry(m);
      return `<details><summary class="matchListRow">
        <span class="rd">R${m.round??'-'}</span>
        <span class="teams">${esc(m.home)} <span style="color:var(--muted-2)">vs</span> ${esc(m.away)}<span class="sub">${m.date||'日期未定'}${m.time?(' <span style="color:var(--accent)">'+esc(m.time)+'</span>'):''}${m.venue?(' · '+esc(m.venue)):''}</span><span class="sub">${STATE.publicTeamOnly?'':(review.complete?'✓ 填報完成':'待補 '+review.missing.length+' 項／需修正 '+review.errors.length+' 項')+' · '+completionPercentMarkup(review)}</span></span>
        <span class="sc">${score}</span>
      </summary><div class="hintBox">${matchEvents(m)}</div></details>`;
    }).join('');
  }
  renderPager('matchesPager', matchPage, totalPages, (p)=>{ matchPage=p; renderMatchesList(); });
}
function leagueCountry(l){
  if(String(l.country||'').trim()) return String(l.country).trim();
  const groups={'丹麥':['丹超'],'比利時':['比超'],'越南':['越超'],'沙特阿拉伯':['沙超'],'英格蘭':['英超','英冠','英甲','英乙','英格蘭超級聯賽'],'德國':['德甲','德乙','德丙'],'西班牙':['西甲','西乙'],'意大利':['意甲','意乙'],'法國':['法甲','法乙'],'葡萄牙':['葡超','葡甲'],'荷蘭':['荷甲','荷乙'],'蘇格蘭':['蘇超','蘇冠'],'日本':['日職','日職聯','日乙','日丙','J1','J2','J3'],'南韓':['韓職','韓職聯','K1','K2'],'中國':['中超','中甲','中乙'],'香港':['港超','港超聯'],'澳門':['澳門甲組'],'澳洲':['澳職','澳超'],'美國':['美職','美職聯']};
  return Object.keys(groups).find(c=>groups[c].includes(String(l.name||'').trim()))||'未分類';
}
function fillLeagueCascade(prefix,country,name,selectedId){
  const countryEl=document.getElementById(prefix+'Country'),nameEl=document.getElementById(prefix+'Name'),seasonEl=document.getElementById(prefix+'Season');
  const countries=[...new Set(LEAGUES.map(leagueCountry))].sort((a,b)=>a.localeCompare(b,'zh-Hant'));
  if(!countries.includes(country))country=countries[0]||'';
  countryEl.innerHTML=countries.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');countryEl.value=country;
  const leagues=LEAGUES.filter(l=>leagueCountry(l)===country),names=[...new Set(leagues.map(l=>l.name))];
  if(!names.includes(name))name=names[0]||'';
  nameEl.innerHTML=names.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');nameEl.value=name;
  const seasons=leagues.filter(l=>l.name===name).sort((a,b)=>(b.season||'').localeCompare(a.season||'',undefined,{numeric:true}));
  seasonEl.innerHTML='<option value="">請選擇球季</option>'+seasons.map(l=>`<option value="${esc(l.id)}">${esc(l.season||'未設定球季')}</option>`).join('');
  seasonEl.value=seasons.some(l=>l.id===selectedId)?selectedId:'';
  countryEl.disabled=!countries.length;nameEl.disabled=!names.length;seasonEl.disabled=!seasons.length;
}
function matchEvents(m){
 if(STATE.publicTeamOnly)return '個人入球及紅黃牌明細待發佈。';
 const events=[...(m.goals||[]),...(m.cards||[])].sort((a,b)=>a.minute-b.minute);
 return events.length?events.map(e=>[e.minute==null?'':e.minute+'′',e.team,e.player||findPlayer(e.playerId)?.nameZh,e.type].filter(Boolean).map(esc).join(' · ')).join('<br>'):'尚無入球或紅黃牌事件紀錄。';
}
function refresh(){
 const meta=currentLeagueMeta();
 fillLeagueCascade('navLeague',leagueCountry(meta),meta.name,currentLeagueId);
 document.getElementById('tableLeagueName').textContent=meta.name;
 for(const id of ['playerTeamFilter','matchTeamFilter']){
  const sel=document.getElementById(id);sel.replaceChildren(new Option('全部球隊',''),...getAllTeams().map(t=>new Option(t,t)));
 }
 playerPage=matchPage=1;overviewRefresh();renderTableLegend();renderPlayersTable();renderMatchesList();
}
for(const field of ['Country','Name','Season']){
 document.getElementById('navLeague'+field).onchange=async(e)=>{
  if(field!=='Season'){
   fillLeagueCascade('navLeague',document.getElementById('navLeagueCountry').value,field==='Name'?e.target.value:'','');return;
  }
  if(!e.target.value)return;
  const id=e.target.value,overlay=document.getElementById('busyOverlay');overlay.hidden=false;
  try{const next=await loadLeague(id);STATE=next;currentLeagueId=id;LOGOS=next.logos||{};MANAGERS=next.managers||{};sessionStorage.setItem('league-public-choice',id);refresh()}
  catch(err){document.getElementById('sync').textContent=err.message;const meta=currentLeagueMeta();fillLeagueCascade('navLeague',leagueCountry(meta),meta.name,currentLeagueId)}
  finally{overlay.hidden=true}
 };
}
for(const id of ['matchRoundFilter','matchTeamFilter','matchSearch'])document.getElementById(id).addEventListener(id==='matchSearch'?'input':'change',()=>{matchPage=1;renderMatchesList()});
refresh();document.getElementById('busyOverlay').hidden=true;
})().catch(err=>{console.error(err);document.getElementById('busyOverlay').textContent='載入未完成：'+err.message;});
