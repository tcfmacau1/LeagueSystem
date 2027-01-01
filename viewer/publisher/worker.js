// The worker receives the selected file and the public catalogue. GitHub credentials
// remain in the UI and are never provided to the converter.
const encoder = new TextEncoder();
const matchFields = 'id round date time venue home away hg ag htHg htAg homeXg awayXg homePoss awayPoss homeShots awayShots homeSot awaySot homeCorners awayCorners homePasses awayPasses homeSuccPasses awaySuccPasses';
const imageCache = new Map();
const present = value => value !== undefined && value !== null && value !== '';

function pick(row, fields) {
  const result = {};
  for (const key of fields.split(' ')) {
    const value = row[key];
    if (!present(value)) continue;
    if (!['number', 'string', 'boolean'].includes(typeof value)) throw Error('公開欄位格式不符：' + key);
    result[key] = value;
  }
  return result;
}

function unique(rows, field) {
  if (!Array.isArray(rows)) throw Error('缺少' + field + '清單。');
  const ids = new Set();
  for (const row of rows) {
    if (!row || !present(row.id) || ids.has(String(row.id))) throw Error(field + ' ID 缺失或重複。');
    ids.add(String(row.id));
  }
}

function stable(value) {
  return JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]));
  });
}

async function digest(bytes, algo = 'SHA-256') {
  const result = new Uint8Array(await crypto.subtle.digest(algo, bytes));
  return Array.from(result, byte => byte.toString(16).padStart(2,'0')).join('');
}

async function blobId(text) {
  const data = encoder.encode(text);
  const header = encoder.encode('blob ' + data.length + '\0');
  const input = new Uint8Array(header.length + data.length);
  input.set(header);
  input.set(data, header.length);
  return digest(input, 'SHA-1');
}

async function picture(url) {
  if (imageCache.has(url)) return imageCache.get(url);
  const comma = typeof url === 'string' ? url.indexOf(',') : -1;
  if (comma < 0 || !/^data:image\/(?:jpeg|jpg|png|webp|gif);base64$/i.test(url.slice(0, comma))) {
    throw Error('圖片格式不符，請檢查備份內的球員相片及會徽。');
  }
  const binary = atob(url.slice(comma + 1));
  const pixels = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) pixels[i] = binary.charCodeAt(i);
  const image = await createImageBitmap(new Blob([pixels], { type: url.slice(5, comma).split(';')[0] }));
  let canvas;
  try {
    const scale = Math.min(1, 160 / Math.max(image.width, image.height));
    canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width*scale)), Math.max(1, Math.round(image.height*scale)));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  } finally {
    image.close();
  }
  const small = await canvas.convertToBlob({ type:'image/webp', quality:0.85 });
  const result = new FileReaderSync().readAsDataURL(small);
  if (imageCache.size >= 256) imageCache.delete(imageCache.keys().next().value);
  imageCache.set(url, result);
  return result;
}

function playersForSeason(roster) {
  const rows = [], originals = [], byId = new Map(), byName = new Map(), staff = new Set();
  for (const p of roster) {
    if (['領隊','助教'].includes(p.position)) { staff.add(p.id); continue; }
    if (!p.nameZh && !p.nameEn) continue;
    const row = pick(p, 'nameZh nameEn team position');
    row.nameZh ||= p.nameEn;
    row.stats = {};
    rows.push(row);
    originals.push(p);
    byId.set(p.id, row.stats);
    for (const name of new Set([row.nameZh, p.nameEn].filter(Boolean))) {
      const key = JSON.stringify([row.team || '', name]);
      byName.set(key, byName.has(key) ? null : row.stats);
    }
  }
  function stats(id, team, name) {
    if (staff.has(id)) return null;
    return byId.get(id) || byName.get(JSON.stringify([team || '', name]));
  }
  return {rows, originals, stats};
}

function bump(row, field, amount = 1) {
  if (row) row[field] = (row[field] || 0) + amount;
}

// Keep only season award counts and the name/club used by the original board.
// The match's private roster ID is resolved before public players are renumbered.
function mvpSummary(matches, originals, rows) {
  const byId = new Map(), english = new Map(), groups = new Map();
  for (const [i, p] of originals.entries()) {
    const row = rows[i];
    byId.set(p.id, row);
    if (row.nameEn) {
      if (!english.has(row.nameZh)) english.set(row.nameZh, new Set());
      english.get(row.nameZh).add(row.nameEn);
    }
  }
  let recorded = 0;
  for (const m of matches) {
    if (!present(m.mvp)) continue;
    recorded++;
    const p = byId.get(m.mvp);
    if (!p) continue;
    const aliases = english.get(p.nameZh);
    const en = p.nameEn || (aliases?.size === 1 ? aliases.values().next().value : '');
    const key = JSON.stringify([p.nameZh, en]);
    const round = Number(m.round) || 0;
    const group = groups.get(key) || {count:0, round:-Infinity};
    group.count++;
    if (round >= group.round) {
      group.round = round;
      group.display = {name:p.nameZh, nameEn:p.nameEn || '', team:p.team || ''};
    }
    groups.set(key, group);
  }
  return {recorded, leaders:Array.from(groups.values(), g => ({...g.display, count:g.count}))};
}

function matchData(m, stats) {
  const row = pick(m, matchFields);
  row.id = String(row.id);
  if (!row.home || !row.away || row.home === row.away) throw Error('主客隊資料不符：' + row.id);
  for (const side of ['home','away']) {
    for (const e of m.lineup?.[side] || []) {
      if (e.status && !['start','sub'].includes(e.status)) continue;
      const s = stats(e.playerId, m[side], e.player || e.name);
      if (!s) continue;
      const minutes = Number(e.minutes || 0);
      if (!Number.isFinite(minutes)) throw Error('上陣時間格式不符：' + row.id);
      bump(s, 'apps');
      bump(s, 'minutes', Math.trunc(minutes));
    }
  }
  const times = [];
  for (const g of m.goals || []) {
    const own = g.type === '烏龍球';
    if (!own) bump(stats(g.playerId, g.team, g.player), 'goals');
    bump(stats(g.assistId, g.team, g.assist), 'assists');
    if (!present(g.minute)) continue;
    const minute = Number(g.minute);
    if (!Number.isSafeInteger(minute) || minute < 0 || ![m.home,m.away].includes(g.team)) {
      throw Error('入球時間或所屬球隊無法核對：' + row.id);
    }
    times.push([(g.team === m.home) !== own ? 'home' : 'away', minute]);
  }
  const yellows = new Map();
  for (const card of m.cards || []) {
    const s = stats(card.playerId, card.team, card.player);
    if (!s) continue;
    if (card.type === '黃牌') {
      bump(s,'yellow');
      yellows.set(s, (yellows.get(s) || 0) + 1);
      if (yellows.get(s) === 2) bump(s,'red');
    } else if (card.type === '紅牌') bump(s,'red');
  }
  return { row:{ ...row, goals:[], cards:[], lineup:{} }, times };
}

async function seasonParts(league, files) {
  const key = league.id;
  if (typeof key !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(key)) throw Error('球季 ID 格式不符。');
  if (!Array.isArray(league.teams) || !league.teams.every(t => typeof t === 'string')) throw Error('球隊名單格式不符。');
  unique(league.matches,'賽事');
  unique(league.players,'球員');
  const fixture = pick(league, 'id country name season seasonEnd teamCount');
  fixture.teams = league.teams;
  fixture.zones = pick(league.zones || {}, 'promoAuto ucl uel uecl promo relPlay releg');
  fixture.deductions = Object.fromEntries(Object.entries(league.deductions || {}).map(([t,v]) => [t,pick(v,'points reason')]));
  Object.assign(fixture, { players:[], managers:[], matches:[], publicTeamOnly:true });
  const { rows, originals, stats } = playersForSeason(league.players);
  const awards = mvpSummary(league.matches, originals, rows);
  const details = {numbers:[], times:Object.create(null), mvpSummary:awards};
  const scored = [], publicPlayers = [], crests = Object.create(null);
  let totalGoals = 0, timed = 0, withNumber = 0, withPhoto = 0;

  for (const match of league.matches) {
    const {row,times} = matchData(match,stats);
    fixture.matches.push(row);
    if (times.length) details.times[row.id] = times;
    scored.push({...row, goals:times.map(([side,minute]) => ({team:row[side], minute}))});
    timed += times.length;
    totalGoals += Number(row.hg || 0) + Number(row.ag || 0);
  }
  if (!Number.isFinite(totalGoals)) throw Error('入球總數格式不符。');
  for (const [team,img] of Object.entries(league.logos || {})) {
    if (img) crests[team] = await picture(img);
  }
  let shard = {}, part = 0, inShard = 0;
  function flush() {
    if (inShard) files.set('viewer/portraits/' + key + '-' + part++ + '.json', JSON.stringify(shard));
    shard = {};
    inShard = 0;
  }
  for (const [i,p] of rows.entries()) {
    const original = originals[i];
    const player = {...p, id:String(i+1), ...pick(original,'number')};
    details.numbers.push(player.number ?? null);
    if (present(player.number)) withNumber++;
    if (original.photo) {
      player.photo = await picture(original.photo);
      shard[i] = [p.nameZh, p.team || '', player.photo];
      withPhoto++;
      if (++inShard === 100) flush();
    }
    publicPlayers.push(player);
  }
  flush();
  const season = {...fixture, matches:scored, logos:crests, players:publicPlayers, hasSeasonTotals:true, mvpSummary:awards};
  const counts = {matches:scored.length, players:rows.length, numbers:withNumber, photos:withPhoto,
                  crests:Object.keys(crests).length, timed, goals:totalGoals,
                  mvps:awards.leaders.reduce((n,p) => n+p.count,0), mvpRecorded:awards.recorded};
  return { fixture, rows, details, crests, season, counts };
}

async function liveSeason(entry) {
  if (!/^season-[a-f0-9]{20}\.json$/.test(entry.file)) throw Error('已發佈球季檔名不符。');
  const response = await fetch('../' + entry.file, { cache:'no-store', credentials:'omit' });
  if (!response.ok) throw Error('未能讀取已發佈球季：' + entry.file);
  const bytes = await response.arrayBuffer();
  if (entry.file !== 'season-' + (await digest(bytes)).slice(0,20) + '.json') throw Error('網站球季檔案版本未同步，請稍後重試。');
  return JSON.parse(new TextDecoder().decode(bytes));
}

function differences(a, b, identity, ignoreId = false) {
  function groups(rows) {
    const map = new Map();
    for (const row of rows) {
      const key = identity(row);
      if (!map.has(key)) map.set(key, []);
      if (ignoreId) {
        const {id, ...record} = row;
        map.get(key).push(stable(record));
      } else map.get(key).push(stable(row));
    }
    return map;
  }
  const before = groups(a), after = groups(b);
  let changed = 0;
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const left = (before.get(key) || []).sort(), right = (after.get(key) || []).sort();
    if (left.length !== right.length || left.some((v,i) => v !== right[i])) changed += Math.max(left.length,right.length);
  }
  return changed;
}

async function prepare(file, release) {
  let raw;
  try { raw = JSON.parse(new FileReaderSync().readAsText(file,'utf-8')); }
  catch { throw Error('檔案無法讀取為 JSON，請選取聯賽系統匯出的完整備份。'); }
  if (raw?.format !== 'league-data-system' || !raw.leagues?.length) throw Error('請選取 league_system_full_backup.json 完整備份。');
  const {leagues, currentLeagueId, exportedAt} = raw;
  raw = null;
  unique(leagues, '球季');
  if (exportedAt != null && typeof exportedAt !== 'string') throw Error('匯出日期格式不符。');
  const files = new Map(), checks = new Map(), summaries = [], fixtures = [];
  const totals = Object.create(null), crests = Object.create(null), details = Object.create(null);
  const old = new Map(release.leagues.map(l => [l.id,l]));
  let changedMatches = 0, changedPlayers = 0, changedMvpSeasons = 0;
  for (const [i,l] of leagues.entries()) {
    self.postMessage({type:'progress', text:'正在核對 ' + (i+1) + ' / ' + leagues.length + ' · ' + [l.name,l.season].join(' ')});
    let result;
    try { result = await seasonParts(l,files); }
    catch (error) { throw Error([l.name,l.season].join(' ') + '：' + error.message); }
    const {fixture,rows,details:detail,crests:badges,season,counts} = result;
    fixtures.push(fixture);
    totals[l.id] = rows;
    details[l.id] = detail;
    crests[l.id] = badges;
    summaries.push({label:[l.country,l.name,l.season].filter(Boolean).join(' · '), counts});
    checks.set(l.id, await digest(encoder.encode(stable(season))));
    const previous = old.has(l.id) ? await liveSeason(old.get(l.id)) : {players:[],matches:[]};
    changedMatches += differences(previous.matches, season.matches, m => String(m.id));
    changedPlayers += differences(previous.players, season.players, p => JSON.stringify([p.team,p.nameZh]), true);
    if (stable(previous.mvpSummary) !== stable(season.mvpSummary)) changedMvpSeasons++;
    old.delete(l.id);
  }
  for (const entry of old.values()) {
    const previous = await liveSeason(entry);
    changedMatches += previous.matches.length;
    changedPlayers += previous.players.length;
    if (previous.mvpSummary) changedMvpSeasons++;
  }
  const selected = checks.has(currentLeagueId) ? currentLeagueId : leagues[0].id;
  files.set('viewer/fixtures.json', JSON.stringify({leagues:fixtures, currentLeagueId:selected, exportedAt:exportedAt ?? null}));
  files.set('viewer/season-details.json', JSON.stringify(details));
  files.set('viewer/club-crests.json', JSON.stringify(crests));
  files.set('viewer/season-totals.json', JSON.stringify(totals));
  const sources = Object.create(null);
  for (const [path, content] of files) sources[path] = await blobId(content);
  return {files, sources, checks, summaries, changedMatches, changedPlayers, changedMvpSeasons, exportedAt,
          removed:Array.from(old.values(), l => [l.name,l.season].join(' '))};
}

async function verify(release, checks) {
  if (release.leagues.length !== checks.size) throw Error('網站球季數量與備份不符。');
  for (const entry of release.leagues) {
    const season = await liveSeason(entry);
    if (checks.get(entry.id) !== await digest(encoder.encode(stable(season)))) {
      throw Error('網站球季與本機核對結果不同：' + [entry.name,entry.season].join(' '));
    }
  }
}

self.onmessage = async ({data}) => {
  try {
    if (data.type === 'verify') {
      await verify(data.release, data.checks);
      self.postMessage({type:'verified'});
    } else {
      const plan = await prepare(data.file, data.release);
      self.postMessage({type:'ready', plan});
    }
  } catch (error) {
    self.postMessage({type:'error', text:error.message || '處理備份失敗。'});
  } finally {
    imageCache.clear();
  }
};
