import {publish, sameSources} from './github.js';

const $ = id => document.getElementById(id);
const desktop = !navigator.userAgentData?.mobile && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  && !(navigator.maxTouchPoints > 1 && navigator.platform === 'MacIntel')
  && matchMedia('(hover: hover) and (pointer: fine)').matches;
let plan, release, worker, selection = 0, busy = false;

function status(text, error = false) {
  $('status').textContent = text;
  $('status').dataset.error = String(error);
}
function updateButton() {
  $('publish').disabled = !plan || busy || !$('token').value.trim().startsWith('github_pat_')
    || (!$('loss').hidden && !$('ack').checked);
}
async function liveRelease() {
  const response = await fetch('./release.json?t=' + Date.now(), { cache:'no-store', credentials:'omit' });
  if (!response.ok) throw Error('未能讀取目前網站版本。');
  const info = await response.json();
  if (!info.splitSource) throw Error('網站現正使用另一個完整備份，請先核對 GitHub 資料來源。');
  return info;
}
function work(message) {
  return new Promise((resolve,reject) => {
    const active = new Worker(new URL('./worker.js', import.meta.url));
    worker = active;
    function finish() { active.terminate(); if (worker === active) worker = null; }
    active.onmessage = ({data}) => {
      if (data.type === 'progress') { status(data.text); return; }
      finish();
      if (data.type === 'error') reject(Error(data.text));
      else resolve(data.plan);
    };
    active.onerror = () => { finish(); reject(Error('瀏覽器未能完成處理，請用電腦版 Edge 或 Chrome 重新開啟。')); };
    active.postMessage(message);
  });
}

function readableTime(value) {
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return '未知';
  return new Intl.DateTimeFormat('zh-HK',{timeZone:'Asia/Macau',dateStyle:'short',timeStyle:'short'}).format(ms);
}

function review(p) {
  const total = {};
  const tbody = $('seasons');
  tbody.replaceChildren();
  const fields = ['matches','players','numbers','photos','crests','timed','goals','mvps','mvpRecorded'];
  for (const {label, counts} of p.summaries) {
    for (const k of fields) total[k] = (total[k] || 0) + counts[k];
    const tr = tbody.insertRow();
    for (const value of [label,...fields.slice(0,5).map(k => counts[k]),counts.timed+' / '+counts.goals,counts.mvps+' / '+counts.mvpRecorded]) {
      tr.insertCell().textContent = value;
    }
  }
  const metrics = $('metrics');
  metrics.replaceChildren();
  for (const [label,value] of [['球季',p.summaries.length],['賽事',total.matches],['球員名單',total.players],
    ['有號碼',total.numbers],['相片',total.photos],['會徽',total.crests],['有時間明細／總入球',total.timed+' / '+total.goals],
    ['全場 MVP（已配對／已填）',total.mvps+' / '+total.mvpRecorded]]) {
    const span = document.createElement('span'), count = document.createElement('b');
    count.textContent = value;
    span.append(label+' ',count);
    metrics.append(span);
  }
  $('dates').textContent = '匯出時間（澳門）：目前網站 ' + readableTime(release.exportedAt) + '　／　本次備份 ' + readableTime(p.exportedAt);
  $('changes').textContent = '與網站相比，' + p.changedMatches + ' 場賽事及 ' + p.changedPlayers
    + ' 筆球員名單有變更（包括增減及相片重新編碼）。全場 MVP 統計有變更的球季：' + p.changedMvpSeasons + ' 個。';
  const warnings = [];
  if (Date.parse(p.exportedAt) < Date.parse(release.exportedAt)) warnings.push('本次備份較網站資料舊');
  if (p.removed.length) warnings.push('將移除球季：' + p.removed.join('、'));
  $('loss').hidden = !warnings.length;
  $('lossText').textContent = warnings.join('。')+'。我已核對這項變更。';
  $('ack').checked = false;
  $('review').hidden = false;
  $('authorization').hidden = false;
  updateButton();
}

async function selectFile() {
  const id = ++selection;
  worker?.terminate();
  plan = null;
  $('token').value = '';
  for (const key of ['review','authorization','commit','action']) $(key).hidden = true;
  updateButton();
  const file = $('backup').files[0];
  if (!file) { status(''); return; }
  try {
    status('正在讀取現有網站版本…');
    const live = await liveRelease();
    if (id !== selection) return;
    release = live;
    const result = await work({type:'prepare', file, release});
    if (id !== selection) return;
    plan = result;
    review(plan);
    if (sameSources(plan.sources, release.sources)) {
      $('authorization').hidden = true;
      await work({type:'verify',release,checks:plan.checks});
      if (id === selection) status('備份與已發佈的各球季相同。');
    } else status('核對完成。請確認上述變更，再授權發佈。');
  } catch (error) {
    if (id === selection) { plan = null; $('authorization').hidden = true; status(error.message,true); }
  }
}

async function verifyDeployment() {
  const end = Date.now()+10*60*1000;
  let failedChecks = 0;
  while (Date.now() < end) {
    let live;
    try { live = await liveRelease(); } catch { /* Retry transient Pages failures. */ }
    if (live && sameSources(live.sources,plan.sources)) {
      try {
        await work({type:'verify',release:live, checks:plan.checks});
        return live.version;
      } catch (error) {
        if (++failedChecks >= 3) throw error;
        status('新版本已出現，正在重試讀回各球季…');
      }
    }
    await new Promise(resolve => setTimeout(resolve,5000));
  }
  throw Error('尚未核實網站上線。可查看部署進度，稍後重新選取同一備份核對。');
}

async function confirmPublish() {
  if ($('publish').disabled) return;
  busy = true;
  $('backup').disabled = true;
  $('token').disabled = true;
  updateButton();
  let submitted = false;
  try {
    const credential = $('token').value.trim();
    $('token').value = '';
    const result = await publish(credential, plan, release, status);
    submitted = true;
    $('token').value = '';
    $('commit').href = 'https://github.com/tcfmacau1/LeagueSystem/commit/' + result.commit;
    $('commit').hidden = $('action').hidden = false;
    status((result.unchanged ? 'GitHub 已有相同資料。' : '已提交 GitHub。') + '正在等候 Pages 並讀回各球季…');
    const version = await verifyDeployment();
    $('authorization').hidden = true;
    status('已發佈並核對全部 ' + plan.checks.size + ' 個球季。網站版本 ' + version);
  } catch (error) {
    status((submitted ? 'GitHub 已收到資料。' : '') + error.message, true);
  } finally {
    busy = false;
    $('token').value = '';
    $('token').disabled = $('backup').disabled = false;
    updateButton();
  }
}

if (desktop && self === top) {
  if (location.origin !== 'https://tcfmacau1.github.io' || !location.pathname.startsWith('/LeagueSystem/publisher/')) {
    $('intro').textContent = '請從 tcfmacau1.github.io/LeagueSystem 的電腦版「更新聯賽網站」開啟。';
  } else if (window.isSecureContext && window.Worker && window.OffscreenCanvas && window.createImageBitmap) {
    $('intro').textContent = '選取備份，核對變更，再發佈到聯賽網站。';
    $('desktop').hidden = false;
    $('backup').addEventListener('change',selectFile);
    $('token').addEventListener('input',updateButton);
    $('ack').addEventListener('change',updateButton);
    $('publish').addEventListener('click',confirmPublish);
    window.addEventListener('pagehide',() => { $('token').value = ''; });
  } else $('intro').textContent = '請使用最新版電腦版 Edge 或 Chrome 開啟此工具。';
}
