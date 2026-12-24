const $=id=>document.getElementById(id);
const dialog=$('promptUpdate');let reg,declined='',version='',applying=false;
function offer(){if(!dialog.open&&(!declined||declined!==version))dialog.showModal()}
async function check(manual=false){
 try{
  const res=await fetch('./version.json?t='+Date.now(),{cache:'no-store'});if(!res.ok)throw Error();
  version=(await res.json()).version;
  if(manual)declined='';
  if(version!=='__VERSION__'){await reg?.update();offer()}else $('sync').textContent=manual?'已是最新版本':'';
 }catch{$('sync').textContent='暫時無法檢查更新'}
}
$('later').onclick=()=>{declined=version;dialog.close()};
$('apply').onclick=async()=>{
 try{if(reg){await reg.update();const worker=reg.installing;
 if(worker)await new Promise((resolve,reject)=>{worker.addEventListener('statechange',()=>{if(worker.state==='installed'||worker.state==='activated')resolve();if(worker.state==='redundant')reject()})});
 if(reg.waiting){applying=true;reg.waiting.postMessage('apply');return}}
 location.reload()
 }catch{dialog.close();$('sync').textContent='更新未完成，請再試'}
};
if('serviceWorker' in navigator){
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(applying)location.reload()});
 navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).then(r=>{reg=r;check()}).catch(()=>check());
}else check();
$('check').onclick=()=>check(true);setInterval(()=>{if(!document.hidden)check()},60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()});window.addEventListener('online',()=>check());

function desktopPublisher(device, desktopPointer) {
 return desktopPointer && !device.mobile && !(device.touch > 1 && device.platform === 'MacIntel') &&
   !/Android|iPhone|iPad|iPod|Mobile/i.test(device.ua);
}
if (desktopPublisher({mobile:navigator.userAgentData?.mobile, touch:navigator.maxTouchPoints,
 platform:navigator.platform, ua:navigator.userAgent}, matchMedia('(hover: hover) and (pointer: fine)').matches)) {
 const link=document.createElement('a');
 link.href='./publisher/';link.target='_blank';link.rel='noopener noreferrer';link.className='btn';
 link.textContent='更新聯賽網站';link.title='在電腦瀏覽器開啟發佈工具';
 $('check').after(link);
 if (new URLSearchParams(location.search).get('open') === 'publisher') location.replace(link.href);
}
