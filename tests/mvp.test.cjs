// Exercise both production conversion paths without loading a real player database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {execFileSync} = require('node:child_process');
const {test} = require('node:test');
const viewer = path.join(__dirname, '../viewer');

test('full backup MVPs survive publication, transfers and different same-name players', async () => {
  const player = (id, nameEn, team, position='FW') => ({id, nameZh:'同名', nameEn, team, position});
  const match = (mvp, round, i) => ({id:'match'+i, home:'A', away:'B', round, mvp});
  const league = {
    id:'cup', name:'測試', teams:['A','B'],
    players:[player('old','One','A'), player('new','One','B'), player('two','Two','A'), player('staff','Coach','B','領隊')],
    matches:[['new',7],['old',2],['two',3],['new',8],['',9],['removed',10],['staff',11]].map(([id,r],i)=>match(id,r,i))
  };
  const py = raw => JSON.parse(execFileSync('python3',['-c',
    'import json,sys; from project import project; print(json.dumps(project(json.load(sys.stdin))))'
  ],{cwd:viewer,input:JSON.stringify(raw),encoding:'utf8'}));
  const ctx = vm.createContext({self:{},TextEncoder});
  vm.runInContext(fs.readFileSync(path.join(viewer,'publisher/worker.js'),'utf8'),ctx);
  const expected = {recorded:6, leaders:[
    {name:'同名',nameEn:'One',team:'B',count:3},
    {name:'同名',nameEn:'Two',team:'A',count:1}
  ]};
  for (const [raw, awards] of [[league,expected],[{...league,matches:[]},{recorded:0,leaders:[]}]]) {
    const python = py(raw);
    const web = JSON.parse(JSON.stringify(await ctx.seasonParts(raw,new Map())));
    assert.deepEqual(python.mvpSummary,awards);
    assert.deepEqual(web.details.mvpSummary,awards);
    assert.deepEqual(web.season.mvpSummary,awards);
    assert.equal(web.counts.mvps,awards.leaders.reduce((n,row)=>n+row.count,0));
    assert.ok([...python.matches,...web.season.matches].every(m=>!Object.hasOwn(m,'mvp')));
  }
});
