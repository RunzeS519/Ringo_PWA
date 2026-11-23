// C1 browser regression. Speech and permission errors are mocked; native camera integration uses a generated device only.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const modules=process.env.RINGO_QA_MODULES||path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const {chromium,webkit,firefox}=require(path.join(modules,'playwright'))
const channel=process.env.RINGO_QA_BROWSER||'chrome',url=process.env.RINGO_QA_URL||'http://127.0.0.1:5181'
const project=path.resolve(__dirname,'..'),output=path.join(project,'artifacts/simple-reader',channel)
const VK='ringo.voice-guidance.v1',AK='ringo.activities.v1',OLD='ringo.demo.memories.v1',DK='ringo.presentation.device.v1',LK='ringo.language.v1'
const report={generatedAt:new Date().toISOString(),tests:[],layouts:[],axe:[],runtimeErrors:[],browsers:{},limits:['Web Speech and permission-error scenarios mocked; audible speech not verified','No iPhone, iOS Safari, VoiceOver or TalkBack device testing']};let browser
async function test(name,fn){try{await fn();report.tests.push({name,status:'passed'});console.log('PASS',name)}catch(e){report.tests.push({name,status:'failed',error:e.stack});console.error('FAIL',name,e.message)}}
async function session(options={}, driver=browser){
 const context=await driver.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',...options.context})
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
const action=(page,name)=>page.getByRole('button',{name,exact:true})
async function enable(page){
 const route=new URL(page.url()).pathname+new URL(page.url()).search
 if(route.includes('camera'))await action(page,'返回请求协助').click()
 if(new URL(page.url()).pathname!=='/home')await action(page,'返回首页').click()
 await action(page,'语音设置').click();await action(page,'启用 Ringo 语音').click();await action(page,'返回首页').click()
 if(route.startsWith('/device'))await action(page,'连接设备').click()
 if(route.startsWith('/support')){await action(page,'请求协助').click();if(route.includes('camera'))await action(page,'本机摄像头').click()}
}
async function main(){
 await fs.mkdir(path.join(output,'screenshots'),{recursive:true});browser=await chromium.launch({channel,headless:true});report.browsers[channel]=await browser.version()
 for(const[name,type]of Object.entries({webkit,firefox})){try{const b=await type.launch({headless:true});report.browsers[name]='available, not tested in this run';await b.close()}catch{report.browsers[name]='not installed; not tested'}}
 const routes = ['/home','/device','/support','/support?view=contacts','/support?view=camera','/trusted','/memories','/memories?item=clothes&stage=lesson','/memories?item=clothes&stage=1','/feedback','/welcome','/settings']
 await test('Readable button list: comfortable targets, no clipping, 200% text and landscape',async()=>{
  const {context,page}=await session({context:{isMobile:true,hasTouch:true}})
  try {
   for(const [width,height,scale] of [[320,568,1],[390,844,1],[844,390,1],[320,568,2],[844,390,2],[1200,800,1]]){
    await page.setViewportSize({width,height})
    for(const route of routes){
     await at(page,route); await page.evaluate(scale=>document.documentElement.style.fontSize=scale*100+'%',scale)
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+' horizontal overflow')
     const problems=await page.locator('main button').evaluateAll(nodes=>nodes.flatMap(n=>{
      const r=n.getBoundingClientRect(), issues=[]
      if(r.height<48||r.width<48)issues.push(n.textContent+' target too small')
      if(n.scrollWidth>n.clientWidth+1||n.scrollHeight>n.clientHeight+1)issues.push(n.textContent+' clipped')
      return issues
     }))
     assert.deepEqual(problems,[],route)
     const orphanText=await page.locator('main').evaluate(main=>{
      const walker=document.createTreeWalker(main,NodeFilter.SHOW_TEXT),missing=[];let node
      while(node=walker.nextNode())if(node.textContent.trim()&&!node.parentElement.closest('button,[aria-hidden="true"],.sr-only'))missing.push(node.textContent)
      return missing
     })
     assert.deepEqual(orphanText,[],route+' visible copy outside a button')
     assert.doesNotMatch(await page.locator('main').innerText(),/左上|右上|左下|右下|第[一二12]步/)
     report.layouts.push({width,height,scale,route})
    }
   }
  }finally{await context.close()}
 })
 await test('Native focus, keyboard activation, direct assistance and one-selection practice',async()=>{
  const {context,page}=await session({context:{isMobile:true,hasTouch:true}})
  try {
   await at(page,'/');await page.waitForURL('**/home')
   for(const name of ['连接设备','请求协助','日常练习','语音反馈','语音设置']){
    await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),name)
    assert.equal(new URL(page.url()).pathname,'/home')
   }
   await action(page,'连接设备').focus();await page.keyboard.press('Enter');await page.waitForURL('**/device')
   await page.waitForFunction(()=>document.activeElement.textContent==='设备连接')
   await page.keyboard.press('Tab')
   assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'返回首页')
   await action(page,'查找设备').click();await action(page,'取消查找').click()
   await action(page,'重新查找').click();await page.getByText('已找到设备，Ringo0374。你可以重新查找。',{exact:true}).first().waitFor()
   await page.getByRole('button',{name:/设备状态.*85%/}).click();assert.match(await page.locator('.task-announcements').innerText(),/85%/)
   await action(page,'返回首页').click();await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='连接设备')
   await action(page,'请求协助').click();await action(page,'请求志愿者').click()
   assert.match(await page.locator('.task-announcements').innerText(),/志愿者/)
   await action(page,'呼叫杰米').click();await page.getByText('杰米联系界面已就绪，尚未发起实际通话。',{exact:true}).first().waitFor()
   const result=page.locator('.result-notice button');await result.click();await result.waitFor()
   assert.ok(await result.evaluate(node=>node===document.activeElement))
   await at(page,'/memories')
   for(const name of ['倒水','衣物辨认','桌面寻物','电梯按钮辨认','洗衣机操作']){
    const item=action(page,'练习'+name);await item.focus();await page.keyboard.press('Space')
    await item.and(page.locator('[aria-pressed="true"]')).waitFor()
    assert.equal(await item.getAttribute('aria-pressed'),'true')
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'练习'+name)
    assert.ok((await page.locator('.task-announcements').innerText()).length>20)
    assert.equal(await page.getByRole('button',{name:/^(下一步|开始练习|完成练习)$/}).count(),0)
   }
   await action(page,'练习衣物辨认').click();await action(page,'加入常用').click()
   assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).items[0].id,AK),'clothes')
   await action(page,'返回首页').click()
   assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
  }finally{await context.close()}
 })
 await test('Page return moves focus directly to the originating button',async()=>{
  const {context,page}=await session()
  try {
   await at(page,'/home')
   await action(page,'请求协助').click()
   await action(page,'本机摄像头').click()
   const back=action(page,'返回请求协助')
   await back.focus()
   await page.evaluate(()=>{
    window.returnFocus=[]
    document.addEventListener('focusin',event=>window.returnFocus.push(event.target.getAttribute('aria-label')||event.target.textContent))
   })
   await page.keyboard.press('Enter')
   await page.waitForFunction(()=>document.activeElement.getAttribute('aria-label')==='本机摄像头')
   assert.deepEqual(await page.evaluate(()=>window.returnFocus),['本机摄像头'])
   await page.goBack()
   await page.waitForURL('**/home')
   await page.waitForFunction(()=>document.activeElement.getAttribute('aria-label')==='请求协助')
   await page.goForward()
   await page.waitForURL('**/support')
   await page.waitForFunction(()=>document.activeElement.textContent==='请求协助')
   await action(page,'返回首页').click()
   await action(page,'语音设置').click()
   await action(page,'选择身份').click()
   await action(page,'亲友协助者').click()
   await action(page,'返回选择身份').click()
   await page.waitForFunction(()=>document.activeElement.getAttribute('aria-label')==='亲友协助者')
   await action(page,'返回语音设置').click()
   await page.waitForFunction(()=>document.activeElement.getAttribute('aria-label')==='选择身份')
   await at(page,'/support?view=camera')
   await action(page,'返回请求协助').click()
   await page.waitForURL('**/support')
   await page.goBack()
   await page.waitForURL('**/settings')
   await at(page,'/home')
   await action(page,'日常练习').click();await action(page,'练习倒水').click()
   await action(page,'返回首页').click();await page.waitForURL('**/home')
   await page.goBack();await page.waitForURL('**/settings')
  }finally{await context.close()}
 })
 await test('Optional web speech opt-in, readable instructions and cross-tab opt-out',async()=>{
  const {context,page}=await session()
  try{
   await at(page,'/device');await enable(page);await page.waitForFunction(()=>window.__speech.active?.text.includes('设备连接'))
   await page.getByRole('button',{name:/设备状态/}).click()
   assert.doesNotMatch(await page.evaluate(()=>window.__speech.active?.text),/左上|右上|左下|右下/)
   const other=await context.newPage();await at(other,'/home');await other.evaluate(()=>localStorage.setItem('ringo.speech-mode.v1','reader'))
   await page.waitForFunction(()=>window.__speech.active===null)
   await action(page,'返回首页').click();await action(page,'语音设置').click()
   await action(page,'启用 Ringo 语音').waitFor()
  }finally{await context.close()}
 })
 await test('Legacy saved activities and connection persist; storage errors remain readable',async()=>{
  const {context,page}=await session({seed:{[LK]:'en-US',[OLD]:[{id:'metro-elevator',templateId:'metro-elevator',schemaVersion:2,savedAt:'2026-11-03T00:00:00Z'}]}})
  try{
   await at(page,'/memories');assert.equal(await page.locator('.screen-content .action-button').first().getAttribute('aria-label'),'练习电梯按钮辨认')
   await action(page,'练习电梯按钮辨认').click();await action(page,'移出常用').waitFor()
   await action(page,'练习倒水').click();await action(page,'加入常用').click()
   assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).items[0].source,AK),'legacy')
   await page.reload();await action(page,'移出常用').click()
   await at(page,'/device');await action(page,'查找设备').click();await page.getByText(/电量 85%/).first().waitFor()
   await page.reload();await page.getByRole('button',{name:/设备状态.*85%/}).click();assert.match(await page.locator('.task-announcements').innerText(),/85%/)
   assert.equal(await page.evaluate(k=>localStorage.getItem(k),LK),'en-US');assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN')
  }finally{await context.close()}
  const blocked=await session({block:AK});try{await at(blocked.page,'/memories?item=clothes&stage=lesson');await action(blocked.page,'加入常用').click();await blocked.page.getByRole('button',{name:/未能保存更改/}).first().waitFor();assert.equal(await blocked.page.evaluate(k=>localStorage.getItem(k),AK),null)}finally{await blocked.context.close()}
 })
 await test('Saved web speech requires activation; missing and unsupported voices give a readable result',async()=>{
  const {context,page}=await session({seed:{[VK]:'on'}})
  try{
   await at(page,'/settings');assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
   await page.evaluate(()=>window.__speech.voices=[]);await action(page,'启用 Ringo 语音').click()
   await page.getByText(/没有可用的当前语言语音/).first().waitFor()
   await page.evaluate(()=>{window.__speech.voices=[{lang:'zh-CN',name:'中文'}];window.__voices()})
   assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
   await action(page,'启用 Ringo 语音').click();await action(page,'返回首页').click();await action(page,'连接设备').click()
   await action(page,'查找设备').click();await action(page,'返回首页').click()
   await page.waitForFunction(()=>window.__speech.active?.text.includes('已找到设备'))
   await action(page,'日常练习').click();await page.evaluate(()=>window.__finish())
   await page.waitForFunction(()=>window.__speech.active?.text.includes('日常练习'))
  }finally{await context.close()}
  const s=await session({unsupported:true});try{await at(s.page,'/settings');await action(s.page,'启用 Ringo 语音').click();await s.page.getByRole('button',{name:/当前浏览器不支持网站语音/}).waitFor()}finally{await s.context.close()}
 })
 await test('Direct feedback stays silent; denied microphone, cancel, late permission and navigation release',async()=>{
  const {context,page}=await session()
  try{
   await at(page,'/feedback')
   assert.equal(await page.locator('input,textarea').count(),0)
   await page.evaluate(()=>{window.calls=0;Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>{window.calls++;throw new DOMException('denied','NotAllowedError')}}})})
   await action(page,'返回首页').click();await action(page,'语音反馈').focus();assert.equal(await page.evaluate(()=>window.calls),0)
   await action(page,'语音反馈').click();await page.getByText(/麦克风权限被拒绝/).first().waitFor()
   assert.equal(await page.evaluate(()=>window.calls),1)
   await page.evaluate(()=>Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:()=>new Promise(resolve=>window.grant=()=>{window.stopped=false;resolve({getTracks:()=>[{stop:()=>window.stopped=true}]})})}}))
   await action(page,'开始录音').click();await action(page,'取消开启').click();await page.evaluate(()=>window.grant());await page.waitForFunction(()=>window.stopped)
   await action(page,'开始录音').click();await action(page,'返回首页').click();await page.evaluate(()=>window.grant());await page.waitForFunction(()=>window.stopped)
   assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
  }finally{await context.close()}
 })
 await test('Native microphone and MediaRecorder with generated audio: entry, playback, save/share, background stop',async()=>{
  const fake=await chromium.launch({channel,headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
  try{
   const {context:ctx,page}=await session({},fake)
   await page.addInitScript(()=>{const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async constraints=>{window.micArgs=constraints;window.mic=await original(constraints);return window.mic}})
   await at(page,'/feedback');assert.equal(await page.evaluate(()=>!!window.mic),false)
   await action(page,'返回首页').click();await action(page,'语音反馈').click()
   await action(page,'结束录音').waitFor();assert.deepEqual(await page.evaluate(()=>window.micArgs),{audio:true,video:false})
   assert.equal(await page.evaluate(()=>window.mic.getVideoTracks().length),0)
   await shot(page,'voice-recording');await audit(page,'recording')
   await page.waitForTimeout(550);await action(page,'结束录音').click();await action(page,'回听原声').waitFor()
   assert.equal(await page.evaluate(()=>window.mic.getTracks().every(t=>t.readyState==='ended')),true)
   await action(page,'回听原声').click();await page.waitForFunction(()=>document.querySelector('audio').currentTime>0)
   await shot(page,'voice-review');await audit(page,'review')
   await action(page,'回听原声').waitFor()
   await page.evaluate(()=>{Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false})})
   await page.reload();await action(page,'开始录音').waitFor();assert.equal(await page.evaluate(()=>!!window.mic),false)
   await action(page,'开始录音').click();await action(page,'结束录音').waitFor();await page.waitForTimeout(260)
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await action(page,'回听原声').waitFor()
   await page.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}))
   await action(page,'回听原声').waitFor()
   const downloading=page.waitForEvent('download');await action(page,'保存音频').click();const download=await downloading
   assert.match(download.suggestedFilename(),/^Ringo-语音反馈\./);assert.ok((await fs.stat(await download.path())).size>0)
   await page.evaluate(()=>{Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>true});Object.defineProperty(navigator,'share',{configurable:true,value:async data=>{window.sharedFile=data.files[0]}})})
   await action(page,'返回首页').click();await action(page,'语音反馈').click();await action(page,'分享原声').click()
   assert.ok(await page.evaluate(()=>window.sharedFile.size>0))
   await page.evaluate(()=>Object.defineProperty(navigator,'share',{configurable:true,value:async()=>{throw new DOMException('Cancelled','AbortError')}}))
   await action(page,'分享原声').click();await page.getByText('分享已取消，录音仍可回听。',{exact:true}).first().waitFor()
   await action(page,'重新录音').waitFor()
   const saved=page.waitForEvent('download');await action(page,'保存音频').click();assert.ok((await fs.stat(await (await saved).path())).size>0)
   const previousClip=await page.locator('audio').getAttribute('src')
   await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError')};document.querySelector('audio').loop=true})
   await action(page,'回听原声').click();await action(page,'停止回听').waitFor()
   await page.locator('.is-primary').evaluate(button=>{
    window.primaryFocus=[]
    button.addEventListener('focus',()=>window.primaryFocus.push(button.getAttribute('aria-label')))
   })
   await action(page,'重新录音').click();await page.getByText(/麦克风权限被拒绝/).first().waitFor()
   assert.equal(await page.locator('audio').evaluate(audio=>audio.paused),true)
   assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'开始录音')
   const recordFocus=await page.evaluate(()=>window.primaryFocus.splice(0))
   assert.equal(recordFocus.length,1)
   assert.ok(['取消开启','开始录音'].includes(recordFocus[0]))
   await action(page,'回听上一段').click();await action(page,'停止回听').waitFor()
   assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'停止回听')
   assert.deepEqual(await page.evaluate(()=>window.primaryFocus),['停止回听'])
   assert.equal(await page.locator('audio').getAttribute('src'),previousClip)
   await action(page,'返回首页').click();await action(page,'语音设置').click();await action(page,'启用 Ringo 语音').click()
   await action(page,'返回首页').click();await action(page,'语音反馈').click()
   await page.locator('audio').evaluate(audio=>{audio.loop=true})
   await action(page,'回听原声').click();await action(page,'停止回听').waitFor()
   await action(page,'返回首页').click()
   await page.waitForFunction(()=>window.__speech.active?.text==='Ringo。')
   await ctx.close()
  }finally{await fake.close()}
 })
 await test('Leaving during recording releases the microphone before optional home guidance',async()=>{
  const fake=await chromium.launch({channel,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
  try {
   const {context,page}=await session({},fake)
   await at(page,'/home');await enable(page)
   await page.waitForFunction(()=>window.__speech.active?.text==='Ringo。')
   await page.evaluate(()=>{
    const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia=async constraints=>(window.mic=await get(constraints))
    const speak=window.speechSynthesis.speak
    window.homeTrackStates=[]
    window.speechSynthesis.speak=utterance=>{
     if(utterance.text==='Ringo。')window.homeTrackStates.push(window.mic.getAudioTracks()[0].readyState)
     speak(utterance)
    }
   })
   await action(page,'语音反馈').click();await action(page,'结束录音').waitFor()
   await action(page,'返回首页').click()
   await page.waitForFunction(()=>window.__speech.active?.text==='Ringo。')
   assert.deepEqual(await page.evaluate(()=>window.homeTrackStates),['ended'])
   await context.close()
  }finally{await fake.close()}
 })
 await test('Accessibility tree and screenshots at each task depth',async()=>{
  const {context,page}=await session()
  try{
   for(const [i,route] of routes.entries()){
    await at(page,route);await audit(page,route);await shot(page,['home','device','support','contacts','camera','trusted','practice','practice-legacy','practice-selected','feedback','welcome','settings'][i])
    assert.ok(await page.getByRole('button').count()>=3)
   }
  }finally{await context.close()}
 })
 await test('Camera local video only: rear constraints, rendered preview, one stream, Stop releases tracks',async()=>{
  const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');assert.equal(await page.evaluate(()=>window.__camera.calls.length),0);await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头',exact:true}).waitFor();assert.deepEqual(await page.evaluate(()=>window.__camera.calls[0]),{audio:false,video:{facingMode:{exact:'environment'}}});assert.equal(await page.locator('video').evaluate(v=>v.videoWidth>0&&!v.paused&&v.muted&&v.playsInline),true);assert.equal(await page.evaluate(()=>window.__camera.calls.length),1);await shot(page,'camera-live');await page.getByRole('button',{name:'关闭摄像头',exact:true}).click();assert.equal(await page.evaluate(()=>window.__camera.streams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))),true);assert.equal(await page.locator('video').evaluate(v=>v.srcObject),null);assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)}finally{await context.close()}
 })
 await test('Camera delayed permission: cancel / navigation release late streams, prevent duplicate requests',async()=>{
  const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await page.evaluate(()=>window.__camera.pending=true);await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByRole('button',{name:'取消开启',exact:true}).click();assert.equal(await page.getByRole('button',{name:'开启摄像头',exact:true}).isDisabled(),true);await page.evaluate(()=>window.__resolveCamera());await page.waitForFunction(()=>window.__camera.stops===1);assert.equal(await page.evaluate(()=>window.__camera.calls.length),1);await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByRole('button',{name:'返回请求协助',exact:true}).click();await page.evaluate(()=>window.__resolveCamera());await page.waitForFunction(()=>window.__camera.stops===2);assert.equal(await page.locator('video').count(),0);await page.getByRole('button',{name:'本机摄像头',exact:true}).click();await page.getByRole('button',{name:'开启摄像头',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__camera.calls.length),2);assert.equal(await page.getByRole('button',{name:'开启摄像头',exact:true}).count(),1)}finally{await context.close()}
 })
 await test('Camera releases on route leave, pagehide and interrupted track; does not auto-restart',async()=>{
  const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await enable(page);await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头',exact:true}).waitFor();await page.getByRole('button',{name:'返回请求协助',exact:true}).click();await page.waitForFunction(()=>window.__camera.stops===1);await page.getByRole('button',{name:'本机摄像头',exact:true}).click();assert.equal(await page.evaluate(()=>window.__camera.calls.length),1);await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头',exact:true}).waitFor();await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await page.getByRole('button',{name:'开启摄像头',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__camera.stops),2);await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头',exact:true}).waitFor();await page.evaluate(()=>window.__camera.streams.at(-1).getTracks()[0].dispatchEvent(new Event('ended')));await page.getByText('摄像头预览已中断。需要时请重新开启。',{exact:true}).first().waitFor();assert.equal(await page.evaluate(()=>window.__camera.stops),3)}finally{await context.close()}
 })
 await test('Background visibility stops preview without resuming and stale speech callbacks cannot restart audio',async()=>{
  const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await enable(page);await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头',exact:true}).waitFor();await page.evaluate(()=>{window.__oldEnd=window.__speech.active?.onend;Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});await page.getByRole('button',{name:'开启摄像头',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__camera.stops),1);assert.equal(await page.evaluate(()=>window.__speech.active),null);await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'));window.__oldEnd?.()});assert.equal(await page.evaluate(()=>window.__camera.calls.length),1);assert.equal(await page.evaluate(()=>window.__speech.active),null);await action(page,'返回请求协助').click();await action(page,'返回首页').click();await action(page,'语音设置').click();await action(page,'启用 Ringo 语音').waitFor()}finally{await context.close()}
 })
 await test('Camera permission / occupied / absent / playback errors and explicit default-camera fallback',async()=>{
  for(const[name,text]of [['NotAllowedError','摄像头权限未获允许。'],['NotReadableError','摄像头可能被占用'],['UnknownError','预览未能启动']]){
   const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await page.evaluate(name=>window.__camera.reject=name,name);await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByText(text,{exact:false}).first().waitFor();assert.equal(await page.evaluate(()=>window.__camera.calls.length),1)}finally{await context.close()}
  }
  const s=await session({camera:true});try{await at(s.page,'/support?view=camera');await s.page.evaluate(()=>window.__camera.reject='OverconstrainedError');await s.page.getByRole('button',{name:'开启摄像头',exact:true}).click();await s.page.getByRole('button',{name:'使用默认摄像头',exact:true}).waitFor();assert.equal(await s.page.evaluate(()=>window.__camera.calls.length),1);await shot(s.page,'camera-fallback');await s.page.evaluate(()=>{window.__camera.reject=null;window.__camera.facing='user'});await s.page.getByRole('button',{name:'使用默认摄像头',exact:true}).click();await s.page.getByRole('button',{name:'关闭摄像头',exact:true}).waitFor();assert.deepEqual(await s.page.evaluate(()=>window.__camera.calls[1]),{audio:false,video:true});assert.match(await s.page.locator('.read-button').first().innerText(),/系统选择/);await s.page.getByRole('button',{name:'关闭摄像头',exact:true}).click();await s.page.evaluate(()=>window.__camera.rejectPlay=true);await s.page.getByRole('button',{name:'开启摄像头',exact:true}).click();await s.page.getByText('预览未能启动，请重新开启摄像头。',{exact:true}).first().waitFor();assert.equal(await s.page.evaluate(()=>window.__camera.stops),2)}finally{await s.context.close()}
 })
 await test('Camera insecure-origin and unsupported API feedback before any permission request',async()=>{
  for(const kind of ['insecure','unsupported']){const{context,page}=await session({camera:true});try{await at(page,'/support?view=camera');await page.evaluate(kind=>{if(kind==='insecure')Object.defineProperty(window,'isSecureContext',{value:false,configurable:true});else Object.defineProperty(navigator,'mediaDevices',{value:undefined,configurable:true})},kind);await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByText(kind==='insecure'?'当前地址不支持摄像头，请使用受信任的安全连接打开。':'当前浏览器不支持摄像头预览。',{exact:true}).first().waitFor();assert.equal(await page.evaluate(()=>window.__camera.calls.length),0)}finally{await context.close()}}
 })
 await test('Chromium native getUserMedia integration with generated camera (no physical camera)',async()=>{
  const fake=await chromium.launch({channel,headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});try{const ctx=await fake.newContext({viewport:{width:390,height:844}}),page=await ctx.newPage();await at(page,'/support?view=camera');await page.getByRole('button',{name:'开启摄像头',exact:true}).click();await page.getByRole('button',{name:'使用默认摄像头',exact:true}).or(page.getByRole('button',{name:'关闭摄像头',exact:true})).waitFor();if(await page.getByRole('button',{name:'使用默认摄像头',exact:true}).isVisible())await page.getByRole('button',{name:'使用默认摄像头',exact:true}).click();await page.getByRole('button',{name:'关闭摄像头',exact:true}).waitFor();assert.equal(await page.locator('video').evaluate(v=>v.srcObject.getAudioTracks().length),0);assert.equal(await page.locator('video').evaluate(v=>v.videoWidth>0&&!v.paused),true);await shot(page,'native-generated-camera');await page.locator('video').evaluate(v=>window.__qaNativeStream=v.srcObject);await page.getByRole('button',{name:'返回请求协助',exact:true}).click();await page.waitForFunction(()=>window.__qaNativeStream.getTracks().every(t=>t.readyState==='ended'));await ctx.close()}finally{await fake.close()}
 })
 await browser.close();report.passed=report.tests.every(t=>t.status==='passed')&&report.runtimeErrors.length===0;await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,tests:report.tests.length,axe:report.axe.length,layouts:report.layouts.length,runtimeErrors:report.runtimeErrors}));if(!report.passed)process.exitCode=1
}
main().catch(async error=>{report.fatal=error.stack;await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));await browser?.close();console.error(error);process.exitCode=1})
