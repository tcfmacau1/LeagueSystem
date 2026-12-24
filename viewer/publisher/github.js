const repository = 'https://api.github.com/repos/tcfmacau1/LeagueSystem';
const dataFiles = new Set(['viewer/fixtures.json','viewer/season-totals.json','viewer/season-details.json','viewer/club-crests.json']);
const managed = path => dataFiles.has(path) || /^viewer\/portraits\/[a-zA-Z0-9_-]+-\d+\.json$/.test(path);
const emptyHeaders = {'Accept':'application/vnd.github+json', 'X-GitHub-Api-Version':'2022-11-28'};

export function sameSources(a, b) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(key => a[key] === b[key]);
}

async function request(token, path, method = 'GET', body) {
  const headers = {...emptyHeaders, Authorization:'Bearer ' + token};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(repository + path, {
    method, headers, body:body ? JSON.stringify(body) : undefined,
    cache:'no-store', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer'
  });
  if (!response.ok) {
    const reasons = {401:'權杖無效或已過期。', 403:'請核對 LeagueSystem 的 Contents 寫入權限、分支規則及 GitHub API 配額。',
      404:'請核對權杖的儲存庫選擇及 Contents 權限。', 409:'分支有其他更新，請重新選檔核對。',
      422:'GitHub 拒絕此變更，請檢查 main 分支規則或重新核對。', 429:'GitHub 正限制請求，請稍後重試。'};
    throw Error('GitHub ' + response.status + '。' + (reasons[response.status] || '請稍後重試。'));
  }
  return response.json();
}

function objectId(response) {
  if (!/^[a-f0-9]{40}$/.test(response?.sha)) throw Error('GitHub 回傳的版本編號無效。');
  return response.sha;
}

export async function publish(token, plan, release, progress) {
  if (location.origin !== 'https://tcfmacau1.github.io' || !location.pathname.startsWith('/LeagueSystem/publisher/')) {
    throw Error('請從正式聯賽網站的電腦版入口開啟工具。');
  }
  if (!token.startsWith('github_pat_')) throw Error('請使用只限 LeagueSystem 的精細存取權杖。');
  progress('正在核對 GitHub 上的資料版本…');
  const branch = await request(token,'/git/ref/heads/main');
  const head = objectId(branch.object);
  const baseTree = objectId((await request(token,'/git/commits/'+head)).tree);
  const tree = await request(token,'/git/trees/'+baseTree+'?recursive=1');
  if (tree.truncated) throw Error('GitHub 未傳回完整檔案清單。');
  if (tree.tree.some(n => n.path === 'league-backup.json')) throw Error('儲存庫現正使用另一個完整備份，請先核對資料來源。');
  const current = Object.fromEntries(tree.tree.filter(n => n.type === 'blob' && managed(n.path)).map(n => [n.path, n.sha]));
  const expected = plan.sources;
  if (sameSources(current, expected)) return {commit:head, unchanged:true};
  if (!sameSources(current, release.sources)) throw Error('GitHub 資料已經改動。請待上一版部署完成，再重新選檔核對。');
  if (![...dataFiles].every(path => plan.files.has(path)) || plan.files.size !== Object.keys(expected).length) {
    throw Error('公開資料檔案未齊。');
  }
  const changes = [];
  let count = 0;
  const uploadCount = [...plan.files.keys()].filter(path => expected[path] !== current[path]).length;
  for (const [path,content] of plan.files) {
    if (!managed(path)) throw Error('公開資料路徑無效。');
    if (expected[path] === current[path]) continue;
    progress('正在提交公開資料檔 ' + (++count) + ' / ' + uploadCount + '…');
    const sha = objectId(await request(token, '/git/blobs', 'POST', {content, encoding:'utf-8'}));
    if (sha !== expected[path]) throw Error('GitHub 檔案與本機公開資料不符。');
    changes.push({path, mode:'100644', type:'blob', sha});
  }
  for (const path of Object.keys(current)) {
    if (!plan.files.has(path)) changes.push({path, mode:'100644', type:'blob', sha:null});
  }
  const nextTree = objectId(await request(token,'/git/trees','POST',{base_tree:baseTree, tree:changes}));
  const commit = objectId(await request(token,'/git/commits','POST',{
    tree:nextTree, parents:[head], message:'Update public league data from the desktop web publisher'
  }));
  try {
    await request(token,'/git/refs/heads/main','PATCH',{sha:commit, force:false});
  } catch (error) {
    // If a response was lost after GitHub accepted the push, verify the branch first.
    let latest;
    try { latest = await request(token,'/git/ref/heads/main'); } catch { /* retain original error */ }
    if (latest?.object?.sha !== commit) {
      if (!latest) throw Error('未能確認提交結果，請先在 GitHub 檢查 main 最新提交，再重新核對。');
      throw error;
    }
  }
  return {commit, unchanged:false};
}
