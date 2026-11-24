// C1 browser regression. Speech and permission errors are mocked; native camera integration uses a generated device only.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const modules=process.env.RINGO_QA_MODULES||path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const {chromium,webkit,firefox}=require(path.join(modules,'playwright'))
const channel=process.env.RINGO_QA_BROWSER||'chrome',url=process.env.RINGO_QA_URL||'http://127.0.0.1:5181'
const project=path.resolve(__dirname,'..'),output=path.join(project,'artifacts/spatial-voice',channel)
const VK='ringo.voice-guidance.v1',AK='ringo.activities.v1',OLD='ringo.demo.memories.v1',DK='ringo.presentation.device.v1',LK='ringo.language.v1'
const report={generatedAt:new Date().toISOString(),tests:[],layouts:[],axe:[],runtimeErrors:[],browsers:{},limits:['Web Speech and permission-error scenarios mocked; audible speech not verified','No iPhone, iOS Safari, VoiceOver or TalkBack device testing']};let browser
async function test(name,fn){try{await fn();report.tests.push({name,status:'passed'});console.log('PASS',name)}catch(e){report.tests.push({name,status:'failed',error:e.stack});console.error('FAIL',name,e.message)}}
async function session(options={}){
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',...options.context})
 await context.addInitScript(({seed,block,unsupported})=>{
  if(!/^https?:$/.test(location.protocol))return
  if(!localStorage.getItem('qa.seeded')){for(const[k,v]of Object.entries(seed||{}))localStorage.setItem(k,typeof v==='string'?v:JSON.stringify(v));localStorage.setItem('qa.seeded','1')}
  if(block){const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===block)throw new DOMException('Full','QuotaExceededError');return set.call(this,k,v)}}
  window.__speech={calls:[],active:null,cancels:0,reject:false,noStart:false,voices:[{name:'Chinese Natural',lang:'zh-CN',localService:true},{name:'English Natural',lang:'en-US',localService:true}]}
  const listeners=new Set()
  Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:unsupported?undefined:class{constructor(text){this.text=text}}})
  if(unsupported){delete window.SpeechSynthesisUtterance;delete window.speechSynthesis;return}
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>window.__speech.voices,addEventListener:(e,fn)=>listeners.add(fn),removeEventListener:(e,fn)=>listeners.delete(fn),cancel:()=>{window.__speech.active=null;window.__speech.cancels++},speak:u=>{const s=window.__speech;if(s.active)throw new Error('overlapping speech');s.active=u;s.calls.push({text:u.text,lang:u.lang,voice:u.voice?.lang});if(s.reject)u.onerror?.({error:'not-allowed'});else if(!s.noStart)u.onstart?.()}}})
  window.__finish=()=>{const s=window.__speech,u=s.active;s.active=null;u?.onend?.()}
  window.__voices=()=>{for(const fn of listeners)fn()}
 },options)
 if(options.camera)await context.addInitScript(()=>{
  window.__camera={calls:[],streams:[],stops:0,reject:null,pending:false,facing:'environment',rejectPlay:false};
  const originalPlay=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){if(window.__camera.rejectPlay)return Promise.reject(new DOMException('Blocked','NotAllowedError'));return originalPlay.call(this)};
  window.__makeStream=()=>{const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;const ctx=canvas.getContext('2d');ctx.fillStyle='#01a6eb';ctx.fillRect(0,0,640,480);ctx.fillStyle='black';ctx.font='40px sans-serif';ctx.fillText('LOCAL TEST',30,80);const stream=canvas.captureStream(1);for(const t of stream.getTracks()){const stop=t.stop.bind(t);t.stop=()=>{window.__camera.stops++;stop()};t.getSettings=()=>({facingMode:window.__camera.facing})}window.__camera.streams.push(stream);return stream};
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async constraints=>{const c=window.__camera;c.calls.push(constraints);if(c.reject)throw new DOMException(c.reject,c.reject);if(c.pending)return new Promise(resolve=>{window.__resolveCamera=()=>resolve(window.__makeStream())});return window.__makeStream()}}});
 })
 context.on('page',page=>page.on('pageerror',e=>report.runtimeErrors.push(e.message)))
 const page=await context.newPage();page.setDefaultTimeout(8000);return{context,page}
}
async function at(page,route){await page.goto(url+route);await page.waitForFunction(()=>document.documentElement.lang==='zh-CN'&&document.querySelectorAll('h1').length===1);await page.waitForTimeout(70)}
async function shot(page,name){await page.screenshot({path:path.join(output,'screenshots',name+'.png'),fullPage:true})}
async function audit(page,label){
 await page.addScriptTag({path:path.join(project,'artifacts/refinement/tools/axe.min.js')})
 const result=await page.evaluate(async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return{version:axe.version,violations:r.violations.map(v=>({id:v.id,impact:v.impact,help:v.help,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),incomplete:r.incomplete.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))}})
 report.axe.push({label,...result});assert.deepEqual(result.violations,[],label+' accessibility violations')
}
const pad=(page,name)=>page.locator('.pad-cell').filter({has:page.getByText(name,{exact:true})})
async function enable(page){await pad(page,'位置与语音').click();await pad(page,'启用 Ringo 语音').click();await pad(page,'返回任务').click()}
async function main(){
 await fs.mkdir(path.join(output,'screenshots'),{recursive:true});browser=await chromium.launch({channel,headless:true});report.browsers[channel]=await browser.version()
 for(const[name,type]of Object.entries({webkit,firefox})){try{const b=await type.launch({headless:true});report.browsers[name]='available, not tested in this run';await b.close()}catch{report.browsers[name]='not installed; not tested'}}
 const routes = ['/home','/device','/support','/support?view=contacts','/support?view=camera','/trusted','/memories','/memories?item=clothes&stage=lesson','/memories?item=clothes&stage=1','/feedback','/welcome']
 await test('Four whole-screen targets at every depth, including enlarged text and landscape',async()=>{
  const {context,page}=await session({context:{isMobile:true,hasTouch:true}})
  try {
   for(const [width,height,scale] of [[320,568,1],[390,844,1],[844,390,1],[320,568,2],[844,390,2],[1200,800,1]]){
    await page.setViewportSize({width,height})
    for(const route of routes){
     await at(page,route); await page.evaluate(scale=>document.documentElement.style.fontSize=scale*100+'%',scale)
     const rects=await page.locator('.pad-cell').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return [r.x,r.y,r.width,r.height]}))
     assert.equal(rects.length,4)
     for(const [i,rect] of rects.entries()){
      const x=i%2*width/2,y=Math.floor(i/2)*height/2
      ;[x,y,width/2,height/2].forEach((v,k)=>assert.ok(Math.abs(v-rect[k])<=1,route+' '+JSON.stringify(rect)))
      for(const [dx,dy] of [[1,1],[width/2-1,height/2-1]])assert.equal(await page.evaluate(([x,y])=>Array.from(document.querySelectorAll('.pad-cell')).indexOf(document.elementFromPoint(x,y)?.closest('.pad-cell')),[x+dx,y+dy]),i)
     }
     assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight <= innerHeight+1 && document.documentElement.scrollWidth<=innerWidth+1))
     assert.ok(await page.locator('.pad-cell').evaluateAll(nodes=>nodes.every(n=>n.querySelector('strong').getBoundingClientRect().bottom<=n.querySelector('.pad-body').getBoundingClientRect().bottom+1)),route+' primary label clipped')
     report.layouts.push({width,height,scale,route})
    }
   }
  }finally{await context.close()}
 })
 await test('Touch, keyboard, readout positions, screen-reader mode, activity storage and return focus',async()=>{
  const {context,page}=await session({context:{isMobile:true,hasTouch:true}})
  try {
   await at(page,'/');await page.waitForURL('**/home')
   for(const name of ['连接设备，左上','请求协助，右上','练习重复事项，左下','语音反馈，右下']){
    await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),name)
   }
   await page.touchscreen.tap(1,1);await pad(page,'查找设备').click()
   await page.getByText('尚未配置电脑端设备接口。网页仍可预览，暂不能查找硬件。',{exact:true}).first().waitFor()
   await pad(page,'听设备状态').click();assert.match(await page.locator('.task-announcements').innerText(),/尚未配置/)
   await pad(page,'返回首页').click();await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='连接设备，左上')
   await pad(page,'请求协助').click();await pad(page,'选择联系人').click();await pad(page,'请求志愿者').click()
   assert.match(await page.locator('.task-announcements').innerText(),/志愿者/)
   await pad(page,'联系亲友').click();await pad(page,'呼叫杰米').click()
   await page.getByText('杰米联系界面已就绪，尚未发起实际通话。',{exact:true}).first().waitFor()
   await at(page,'/memories');await pad(page,'换个事项').click();await pad(page,'练习衣物辨认').click()
   await pad(page,'加入常用').click();assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).items[0].id,AK),'clothes')
   await pad(page,'开始练习').click();await pad(page,'重听这一步').click();assert.match(await page.locator('.task-announcements').innerText(),/衣物/)
   await pad(page,'下一步').click();await pad(page,'完成练习').click();await pad(page,'返回首页').click()
   assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
  }finally{await context.close()}
 })
 await test('Device probe cancellation, stale result and loss of presence',async()=>{
  const {context,page}=await session()
  try{
   await at(page,'/device')
   const states=await page.evaluate(async()=>{
    const {DeviceSearchController}=await import('/src/services/deviceFinder.ts')
    const pending=[]
    const service={available:true,find:signal=>new Promise(resolve=>pending.push({signal,resolve}))}
    const events=[],controller=new DeviceSearchController(service,state=>events.push(state))
    const first=controller.start(),cancelSignal=pending[0].signal
    controller.cancel();pending[0].resolve({name:'Ringo-0374',source:'hardware'});await first
    const cancelled=controller.state==='cancelled'&&controller.connection===null&&cancelSignal.aborted
    const second=controller.start();pending[1].resolve({name:'Ringo-0374',source:'hardware'});await second
    const online=controller.state==='found'&&controller.connection?.name==='Ringo-0374'
    const retry=controller.start(),clearedOnRetry=controller.connection===null
    controller.cancel();pending[2].resolve({name:'Ringo-0374',source:'hardware'});await retry
    const stillOffline=controller.connection===null
    const third=controller.start();pending[3].resolve({name:'Ringo-0374',source:'hardware'});await third
    const refresh=controller.refresh();pending[4].resolve('not-found');await refresh
    const offline=controller.state==='not-found'&&controller.connection===null
    controller.dispose()
    return {cancelled,online,clearedOnRetry,stillOffline,offline,events}
   })
   assert.equal(states.cancelled,true);assert.equal(states.online,true);assert.equal(states.clearedOnRetry,true)
   assert.equal(states.stillOffline,true);assert.equal(states.offline,true)
   assert.deepEqual(states.events,['searching','cancelled','searching','found','searching','cancelled','searching','found','not-found'])
  }finally{await context.close()}
 })
 await test('Ringo speech opt-in, orientation guide, opt-out and cross-tab preference',async()=>{
  const {context,page}=await session()
  try{
   await at(page,'/device');await enable(page);assert.match(await page.evaluate(()=>window.__speech.active?.text),/设备连接/)
   await pad(page,'位置与语音').click();await pad(page,'重听位置').click()
   assert.match(await page.evaluate(()=>window.__speech.active?.text),/左上查找设备.*左下返回首页/)
   const other=await context.newPage();await at(other,'/home');await other.evaluate(()=>localStorage.setItem('ringo.speech-mode.v1','reader'))
   await pad(page,'启用 Ringo 语音').waitFor();assert.equal(await page.evaluate(()=>window.__speech.active),null)
   await pad(page,'返回任务').click();assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'位置与语音，右下')
  }finally{await context.close()}
 })
 await test('Legacy preset never becomes a live device; common activities survive navigation',async()=>{
  const {context,page}=await session({seed:{[LK]:'en-US',[DK]:{version:1,source:'preset',name:'Ringo0374',battery:85,connected:true},[OLD]:[{id:'metro-elevator',templateId:'metro-elevator',schemaVersion:2,savedAt:'2026-11-03T00:00:00Z'}]}})
  try{
   await at(page,'/memories');await pad(page,'练习电梯按钮辨认').click();await pad(page,'移出常用').waitFor()
   await pad(page,'返回选项').click();await pad(page,'换个事项').click();await pad(page,'练习倒水').click()
   await pad(page,'加入常用').click();assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).items[0].source,AK),'legacy')
   await page.reload();await pad(page,'移出常用').click()
   await at(page,'/device');assert.doesNotMatch(await page.locator('.pad-grid').innerText(),/85%/)
   await pad(page,'查找设备').click();await page.getByText(/尚未配置电脑端设备接口/).first().waitFor()
   await page.reload();await pad(page,'听设备状态').click();assert.match(await page.locator('.task-announcements').innerText(),/尚未配置/)
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),LK),'en-US');assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN')
  }finally{await context.close()}
  const blocked=await session({block:AK});try{await at(blocked.page,'/memories?item=clothes&stage=lesson');await pad(blocked.page,'加入常用').click();await blocked.page.getByText(/未能保存更改/).first().waitFor();assert.equal(await blocked.page.evaluate(k=>localStorage.getItem(k),AK),null)}finally{await blocked.context.close()}
 })
 await test('Saved speech preference is re-armed manually; missing voices and unsupported speech give a readable result',async()=>{
  const {context,page}=await session({seed:{[VK]:'on'}})
  try{
   await at(page,'/device');assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
   await page.evaluate(()=>window.__speech.voices=[]);await enable(page)
   await page.getByText(/没有可用的当前语言语音/).first().waitFor()
   await page.evaluate(()=>{window.__speech.voices=[{lang:'zh-CN',name:'中文'}];window.__voices()})
   assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
   await enable(page);await pad(page,'查找设备').click();await pad(page,'返回首页').click()
   await page.waitForFunction(()=>window.__speech.active?.text.includes('尚未配置'))
   await pad(page,'练习重复事项').click();await page.evaluate(()=>window.__finish())
   await page.waitForFunction(()=>window.__speech.active?.text.includes('重复事项练习'))
  }finally{await context.close()}
  const s=await session({unsupported:true});try{await at(s.page,'/device');await enable(s.page);await s.page.getByText(/当前浏览器不支持网站语音/).first().waitFor()}finally{await s.context.close()}
 })
 await test('Direct feedback stays silent; denied microphone, cancel, late permission and navigation release',async()=>{
  const {context,page}=await session()
  try{
   await at(page,'/feedback')
   assert.equal(await page.locator('input,textarea').count(),0)
   await page.evaluate(()=>{window.calls=0;Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>{window.calls++;throw new DOMException('denied','NotAllowedError')}}})})
   await pad(page,'返回首页').click();await pad(page,'语音反馈').click();await page.getByText(/麦克风权限被拒绝/).first().waitFor()
   assert.equal(await page.evaluate(()=>window.calls),1)
   await page.evaluate(()=>Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>new Promise(resolve=>window.grant=()=>{window.stopped=false;resolve({getTracks:()=>[{stop:()=>window.stopped=true}]})})}}))
   await pad(page,'开始录音').click();await pad(page,'取消开启').click();await page.evaluate(()=>window.grant());await page.waitForFunction(()=>window.stopped)
   await pad(page,'开始录音').click();await pad(page,'返回首页').click();await page.evaluate(()=>window.grant());await page.waitForFunction(()=>window.stopped)
   assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
  }finally{await context.close()}
 })
 await test('Native microphone and MediaRecorder with generated audio: entry, playback, save/share, background stop',async()=>{
  const fake=await chromium.launch({channel,headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
  try{
   const ctx=await fake.newContext({viewport:{width:390,height:844}}),page=await ctx.newPage()
   await page.addInitScript(()=>{const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async constraints=>{window.micArgs=constraints;window.mic=await original(constraints);return window.mic}})
   await at(page,'/feedback');assert.equal(await page.evaluate(()=>!!window.mic),false)
   await pad(page,'返回首页').click();await pad(page,'语音反馈').click()
   await pad(page,'结束录音').waitFor();assert.deepEqual(await page.evaluate(()=>window.micArgs),{audio:true,video:false})
   assert.equal(await page.evaluate(()=>window.mic.getVideoTracks().length),0)
   await shot(page,'voice-recording');await audit(page,'recording')
   await page.waitForTimeout(550);await pad(page,'结束录音').click();await pad(page,'回听原声').waitFor()
   assert.equal(await page.evaluate(()=>window.mic.getTracks().every(t=>t.readyState==='ended')),true)
   await pad(page,'回听原声').click();await page.waitForFunction(()=>document.querySelector('audio').currentTime>0)
   await shot(page,'voice-review');await audit(page,'review')
   await pad(page,'处理录音').click()
   await page.evaluate(()=>{Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false})})
   await page.reload();await pad(page,'开始录音').waitFor();assert.equal(await page.evaluate(()=>!!window.mic),false)
   await pad(page,'开始录音').click();await pad(page,'结束录音').waitFor();await page.waitForTimeout(260)
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await pad(page,'回听原声').waitFor()
   await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}))
   await pad(page,'处理录音').click()
   const downloading=page.waitForEvent('download');await pad(page,'保存音频').click();const download=await downloading
   assert.match(download.suggestedFilename(),/^Ringo-语音反馈\./);assert.ok((await fs.stat(await download.path())).size>0)
   await page.evaluate(()=>{Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.sharedFile=data.files[0]}})})
   await pad(page,'返回上一步').click();await pad(page,'处理录音').click();await pad(page,'分享原声').click()
   assert.ok(await page.evaluate(()=>window.sharedFile.size>0))
   await page.evaluate(()=>Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{throw new DOMException('Cancelled','AbortError')}}))
   await pad(page,'分享原声').click();await page.getByText('分享已取消，录音仍可回听。',{exact:true}).first().waitFor()
   await pad(page,'保存或重录').click()
   const saved=page.waitForEvent('download');await pad(page,'保存音频').click();assert.ok((await fs.stat(await (await saved).path())).size>0)
   await pad(page,'返回上一步').click();await pad(page,'返回上一步').click()
   await pad(page,'返回首页').click();await pad(page,'语音反馈').click();await pad(page,'回听原声').waitFor()
   await ctx.close()
  }finally{await fake.close()}
 })
 await test('Accessibility tree and screenshots at each task depth',async()=>{
  const {context,page}=await session()
  try{
   for(const [i,route] of routes.entries()){
    await at(page,route);await audit(page,route);await shot(page,['home','device','support','contacts','camera','trusted','practice','lesson','step','feedback','welcome'][i])
    assert.equal(await page.locator('.pad-cell').count(),4)
   }
   await pad(page,'位置与语音').click();await audit(page,'position-guide');await shot(page,'position-guide')
  }finally{await context.close()}
 })
 await test('Camera local video only: rear constraints, rendered preview, one stream, Stop releases tracks',async()=>{
  const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');assert.equal(await page.evaluate(()=>window.__camera.calls.length),0);await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头，左上',exact:true}).waitFor();assert.deepEqual(await page.evaluate(()=>window.__camera.calls[0]),{audio:false,video:{facingMode:{exact:'environment'}}});assert.equal(await page.locator('video').evaluate(v=>v.videoWidth>0&&!v.paused&&v.muted&&v.playsInline),true);assert.equal(await page.evaluate(()=>window.__camera.calls.length),1);await shot(page,'camera-live');await page.getByRole('button',{name:'关闭摄像头，左上',exact:true}).click();assert.equal(await page.evaluate(()=>window.__camera.streams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))),true);assert.equal(await page.locator('video').evaluate(v=>v.srcObject),null);assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)}finally{await context.close()}
 })
 await test('Camera delayed permission: cancel / navigation release late streams, prevent duplicate requests',async()=>{
  const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await page.evaluate(()=>window.__camera.pending=true);await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByRole('button',{name:'取消开启，左上',exact:true}).click();assert.equal(await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).isDisabled(),true);await page.evaluate(()=>window.__resolveCamera());await page.waitForFunction(()=>window.__camera.stops===1);assert.equal(await page.evaluate(()=>window.__camera.calls.length),1);await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByRole('link',{name:'返回上一步，左下',exact:true}).click();await page.evaluate(()=>window.__resolveCamera());await page.waitForFunction(()=>window.__camera.stops===2);assert.equal(await page.locator('video').count(),0);await page.getByRole('link',{name:'本机摄像头，右上',exact:true}).click();await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__camera.calls.length),2);assert.equal(await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).count(),1)}finally{await context.close()}
 })
 await test('Camera releases on route leave, pagehide and interrupted track; does not auto-restart',async()=>{
  const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await enable(page);await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头，左上',exact:true}).waitFor();await page.getByRole('link',{name:'返回上一步，左下',exact:true}).click();await page.waitForFunction(()=>window.__camera.stops===1);await page.getByRole('link',{name:'本机摄像头，右上',exact:true}).click();assert.equal(await page.evaluate(()=>window.__camera.calls.length),1);await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头，左上',exact:true}).waitFor();await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__camera.stops),2);await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头，左上',exact:true}).waitFor();await page.evaluate(()=>window.__camera.streams.at(-1).getTracks()[0].dispatchEvent(new Event('ended')));await page.getByText('摄像头预览已中断。需要时请重新开启。',{exact:true}).first().waitFor();assert.equal(await page.evaluate(()=>window.__camera.stops),3)}finally{await context.close()}
 })
 await test('Background visibility stops preview without resuming and stale speech callbacks cannot restart audio',async()=>{
  const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await enable(page);await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头，左上',exact:true}).waitFor();await page.evaluate(()=>{window.__oldEnd=window.__speech.active?.onend;Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__camera.stops),1);assert.equal(await page.evaluate(()=>window.__speech.active),null);await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));window.__oldEnd?.()});assert.equal(await page.evaluate(()=>window.__camera.calls.length),1);assert.equal(await page.evaluate(()=>window.__speech.active),null);await pad(page,'位置与语音').click();await pad(page,'启用 Ringo 语音').waitFor()}finally{await context.close()}
 })
 await test('Camera permission / occupied / absent / playback errors and explicit default-camera fallback',async()=>{
  for(const[name,text]of [['NotAllowedError','摄像头权限未获允许。'],['NotReadableError','摄像头可能被占用'],['UnknownError','预览未能启动']]){
   const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await page.evaluate(name=>window.__camera.reject=name,name);await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByText(text,{exact:false}).first().waitFor();assert.equal(await page.evaluate(()=>window.__camera.calls.length),1)}finally{await context.close()}
  }
  const s=await session({camera:true});try{await at(s.page,'/support?view=camera');await s.page.evaluate(()=>window.__camera.reject='OverconstrainedError');await s.page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await s.page.getByRole('button',{name:'使用默认摄像头，左上',exact:true}).waitFor();assert.equal(await s.page.evaluate(()=>window.__camera.calls.length),1);await shot(s.page,'camera-fallback');await s.page.evaluate(()=>{window.__camera.reject=null;window.__camera.facing='user'});await s.page.getByRole('button',{name:'使用默认摄像头，左上',exact:true}).click();await s.page.getByRole('button',{name:'关闭摄像头，左上',exact:true}).waitFor();assert.deepEqual(await s.page.evaluate(()=>window.__camera.calls[1]),{audio:false,video:true});assert.match(await s.page.locator('.pad-cell').first().innerText(),/系统选择/);await s.page.getByRole('button',{name:'关闭摄像头，左上',exact:true}).click();await s.page.evaluate(()=>window.__camera.rejectPlay=true);await s.page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await s.page.getByText('预览未能启动，请重新开启摄像头。',{exact:true}).first().waitFor();assert.equal(await s.page.evaluate(()=>window.__camera.stops),2)}finally{await s.context.close()}
 })
 await test('Camera insecure-origin and unsupported API feedback before any permission request',async()=>{
  for(const kind of ['insecure','unsupported']){const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await page.evaluate(kind=>{if(kind==='insecure')Object.defineProperty(window,'isSecureContext',{value:false,configurable:true});else Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true})},kind);await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByText(kind==='insecure'?'当前地址不支持摄像头，请使用受信任的安全连接打开。':'当前浏览器不支持摄像头预览。',{exact:true}).first().waitFor();assert.equal(await page.evaluate(()=>window.__camera.calls.length),0)}finally{await context.close()}}
 })
 await test('Chromium native getUserMedia integration with generated camera (no physical camera)',async()=>{
  const fake=await chromium.launch({channel,headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});try{const ctx=await fake.newContext({viewport:{width:390,height:844}}),page=await ctx.newPage();await at(page,'/support?view=camera');await page.getByRole('button',{name:'开启摄像头，左上',exact:true}).click();await page.getByRole('button',{name:'使用默认摄像头，左上',exact:true}).or(page.getByRole('button',{name:'关闭摄像头，左上',exact:true})).waitFor();if(await page.getByRole('button',{name:'使用默认摄像头，左上',exact:true}).isVisible())await page.getByRole('button',{name:'使用默认摄像头，左上',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头，左上',exact:true}).waitFor();assert.equal(await page.locator('video').evaluate(v=>v.srcObject.getAudioTracks().length),0);assert.equal(await page.locator('video').evaluate(v=>v.videoWidth>0&&!v.paused),true);await shot(page,'native-generated-camera');await page.locator('video').evaluate(v=>window.__qaNativeStream=v.srcObject);await page.getByRole('link',{name:'返回上一步，左下',exact:true}).click();await page.waitForFunction(()=>window.__qaNativeStream.getTracks().every(t=>t.readyState==='ended'));await ctx.close()}finally{await fake.close()}
 })
 await browser.close();report.passed=report.tests.every(t=>t.status==='passed')&&report.runtimeErrors.length===0;await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,tests:report.tests.length,axe:report.axe.length,layouts:report.layouts.length,runtimeErrors:report.runtimeErrors}));if(!report.passed)process.exitCode=1
}
main().catch(async error=>{report.fatal=error.stack;await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));await browser?.close();console.error(error);process.exitCode=1})
