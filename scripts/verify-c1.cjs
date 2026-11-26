// C1 browser regression. Speech and permission errors are mocked; native camera integration uses a generated device only.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const modules=process.env.RINGO_QA_MODULES||path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const {chromium,webkit,firefox}=require(path.join(modules,'playwright'))
const channel=process.env.RINGO_QA_BROWSER||'chrome',url=process.env.RINGO_QA_URL||'http://127.0.0.1:5181'
const project=path.resolve(__dirname,'..'),output=path.join(project,'artifacts/reference-ui',channel)
const VK='ringo.voice-guidance.v1',AK='ringo.activities.v1',OLD='ringo.demo.memories.v1',DK='ringo.presentation.device.v1',LK='ringo.language.v1'
const report={generatedAt:new Date().toISOString(),tests:[],layouts:[],axe:[],runtimeErrors:[],browsers:{},limits:['Web Speech and permission-error scenarios mocked; audible speech not verified','No iPhone, iOS Safari, VoiceOver or TalkBack device testing']};let browser
async function test(name,fn){if(process.env.RINGO_QA_TEST&&!name.includes(process.env.RINGO_QA_TEST))return;try{await fn();report.tests.push({name,status:'passed'});console.log('PASS',name)}catch(e){report.tests.push({name,status:'failed',error:e.stack});console.error('FAIL',name,e.message)}}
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

const button=(page,name)=>page.getByRole('button',{name,exact:true})
async function choose(page,identity='user'){
 await page.getByRole('radio',{name:identity==='trusted'?'我是亲友协助者':'我是 Ringo 用户',exact:true}).check()
 await button(page,'继续').click();await page.waitForURL(identity==='trusted'?'**/trusted':'**/home')
}
async function at(page,route='/home',identity='user'){
 await page.goto(url+route);await button(page,'朗读本页').waitFor()
 if(new URL(page.url()).pathname==='/welcome'&&route!=='/'&&route!=='/welcome'){
  await choose(page,identity)
  if(new URL(page.url()).pathname+new URL(page.url()).search!==route)await page.goto(url+route)
 }
}
async function shot(page,name){await page.screenshot({path:path.join(output,'screenshots',name+'.png'),fullPage:true})}
async function audit(page,label){
 await page.addScriptTag({path:path.join(project,'artifacts/refinement/tools/axe.min.js')})
 const r=await page.evaluate(async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return {violations:r.violations.map(v=>({id:v.id,impact:v.impact,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))}))}})
 report.axe.push({label,...r});assert.deepEqual(r.violations,[],label+' accessibility violations')
}
async function openCamera(page,name='呼叫杰米'){
 await at(page,'/home');await button(page,'远程协助').click();await button(page,name).click()
 await page.getByRole('dialog',{name:'是否开启摄像头？',exact:true}).waitFor()
}
async function main(){
 await fs.mkdir(path.join(output,'screenshots'),{recursive:true});browser=await chromium.launch({channel,headless:true});report.browsers[channel]=await browser.version()
 await test('Identity radio selection does not navigate until Continue; every page has the read control',async()=>{
  const {context,page}=await session();try{
   await at(page,'/');assert.equal(new URL(page.url()).pathname,'/welcome');await shot(page,'identity')
   await page.getByRole('radio',{name:'我是亲友协助者'}).check();assert.equal(new URL(page.url()).pathname,'/welcome')
   await button(page,'继续').click();await page.waitForURL('**/trusted');assert.equal(await button(page,'朗读本页').count(),1)
   await button(page,'设置').click();await button(page,'选择身份').click();await choose(page)
   assert.equal(await page.getByRole('switch').count(),0);assert.equal(await button(page,'语音设置').count(),0)
   await page.reload();await button(page,'查找设备').waitFor()
  }finally{await context.close()}
 })
 await test('Inline device search: empty ring, found battery/model, re-search, persistence and old 85% migration',async()=>{
  const {context,page}=await session();try{
   await at(page);assert.equal(await page.getByText('未连接',{exact:true}).count(),1)
   assert.equal(await page.locator('.battery-percent').count(),0);await shot(page,'home-unconnected')
   await button(page,'查找设备').click();await button(page,'正在查找').waitFor();assert.equal(new URL(page.url()).pathname,'/home')
   await button(page,'重新查找').waitFor();assert.match(await page.locator('.battery-ring').innerText(),/82%[\s\S]*设备就绪[\s\S]*Ringo0374/)
   await shot(page,'home-connected');await button(page,'重新查找').click();await button(page,'正在查找').waitFor();await button(page,'重新查找').waitFor()
   await page.reload();await button(page,'重新查找').waitFor();assert.match(await page.locator('.battery-ring').getAttribute('aria-label'),/Ringo0374/)
   await at(page,'/device');await page.waitForURL('**/home')
  }finally{await context.close()}
  const old=await session({seed:{[DK]:{name:'Ringo0374',battery:85,connected:true,source:'preset',version:1}}});try{await at(old.page);assert.equal(await old.page.locator('.battery-percent').innerText(),'82%')}finally{await old.context.close()}
 })
 await test('Friend reference cards, white call icon and non-reactive permission entry',async()=>{
  const {context,page}=await session({seed:{[DK]:{name:'Ringo0374',battery:82,connected:true,source:'preset',version:1}}});try{
   await at(page,'/trusted','trusted');await page.getByText('已与杰米建立连接',{exact:true}).waitFor()
   assert.match(await page.getByRole('region',{name:'联系人与设备'}).innerText(),/82%/)
   const before=await page.locator('main').innerText();await button(page,'查看授权').click();assert.equal(await page.locator('main').innerText(),before)
   await shot(page,'friend');await audit(page,'friend');await button(page,'请求').click();assert.equal(await button(page,'请求').getAttribute('aria-current'),'page')
   await button(page,'设置').click();await button(page,'选择身份').waitFor()
  }finally{await context.close()}
 })
 await test('Camera consent is one rounded dialog; no recipient icon, secondary title or ready-copy',async()=>{
  const {context,page}=await session({camera:true});try{
   for(const name of ['呼叫杰米','请求志愿者']){
    await openCamera(page,name);const dialog=page.getByRole('dialog');const id=await dialog.evaluate(e=>{window.__dialog=e;return true});assert.equal(id,true)
    assert.deepEqual(await dialog.getByRole('button').allTextContents(),['开启摄像头','返回']);assert.equal(await page.evaluate(()=>window.__camera.calls.length),0)
    await shot(page,name==='呼叫杰米'?'camera-confirm':'volunteer-confirm');await audit(page,'camera-confirm')
    await button(page,'开启摄像头').click();await page.waitForFunction(()=>document.querySelector('video').videoWidth>0)
    assert.equal(await dialog.evaluate(e=>e===window.__dialog),true);assert.equal(await page.getByRole('dialog').count(),1)
    assert.equal(await dialog.locator('h2').count(),0)
    assert.doesNotMatch(await dialog.innerText(),/杰米|摄像头画面|仅在本机|可随时返回|已使用系统/)
    assert.deepEqual(await page.evaluate(()=>window.__camera.calls.at(-1)),{audio:false,video:{facingMode:{ideal:'environment'}}})
    await shot(page,'camera-preview');await audit(page,'camera-preview');await button(page,'返回').click()
    assert.equal(await page.evaluate(()=>window.__camera.streams.every(s=>s.getTracks().every(t=>t.readyState==='ended'))),true)
    assert.equal(await page.getByRole('dialog').count(),0);assert.equal(await page.locator('.result-notice').count(),0)
   }
  }finally{await context.close()}
 })
 await test('Cancel camera permission, Escape focus and late stream cleanup',async()=>{
  const {context,page}=await session({camera:true});try{
   await openCamera(page);await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'呼叫杰米')
   assert.equal(await page.evaluate(()=>window.__camera.calls.length),0)
   await button(page,'请求志愿者').click();await page.evaluate(()=>window.__camera.pending=true);await button(page,'开启摄像头').click();await button(page,'返回').click()
   await page.evaluate(()=>window.__resolveCamera());await page.waitForFunction(()=>window.__camera.stops===1);assert.equal(await page.getByRole('dialog').count(),0)
  }finally{await context.close()}
 })
 await test('Camera releases on background, browser return, pagehide and ended tracks',async()=>{
  const {context,page}=await session({camera:true});try{
   await openCamera(page);await button(page,'开启摄像头').click();await page.waitForFunction(()=>document.querySelector('video').srcObject)
   await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))});await button(page,'重新开启摄像头').waitFor()
   assert.equal(await page.evaluate(()=>window.__camera.stops),1);await page.evaluate(()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))})
   assert.equal(await page.evaluate(()=>window.__camera.calls.length),1)
   await button(page,'重新开启摄像头').click();await page.waitForFunction(()=>document.querySelector('video').srcObject)
   await page.evaluate(()=>window.__camera.streams.at(-1).getTracks()[0].dispatchEvent(new Event('ended')));await page.getByRole('dialog').getByRole('status').filter({hasText:'预览已中断'}).waitFor()
   await button(page,'重新开启摄像头').click();await page.waitForFunction(()=>document.querySelector('video').srcObject)
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await button(page,'重新开启摄像头').waitFor()
   await button(page,'重新开启摄像头').click();await page.waitForFunction(()=>document.querySelector('video').srcObject)
   await page.goBack();await page.waitForURL('**/home');await page.waitForFunction(()=>window.__camera.streams.every(s=>s.getTracks().every(t=>t.readyState==='ended')))
  }finally{await context.close()}
 })
 await test('Camera failures are actionable; no insecure or unsupported media requests',async()=>{
  for(const [name,text]of [['NotAllowedError','摄像头权限未获允许'],['NotReadableError','摄像头可能被占用'],['UnknownError','预览未能启动']]){
   const {context,page}=await session({camera:true});try{await openCamera(page);await page.evaluate(n=>window.__camera.reject=n,name);await button(page,'开启摄像头').click();await page.getByRole('dialog').getByText(text,{exact:false}).waitFor()}finally{await context.close()}
  }
  for(const kind of ['insecure','unsupported']){
   const {context,page}=await session({camera:true});try{await openCamera(page);await page.evaluate(k=>{if(k==='insecure')Object.defineProperty(window,'isSecureContext',{value:false});else Object.defineProperty(navigator,'mediaDevices',{value:undefined})},kind);await button(page,'开启摄像头').click();await page.getByRole('dialog').getByText(kind==='insecure'?'当前地址不支持摄像头':'当前浏览器不支持摄像头',{exact:false}).waitFor();assert.equal(await page.evaluate(()=>window.__camera.calls.length),0)}finally{await context.close()}
  }
 })
 await test('Native getUserMedia starts directly on desktop and releases video; no microphone/upload',async()=>{
  const fake=await chromium.launch({channel,headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});try{
   const {context,page}=await session({},fake);await openCamera(page);const requests=[];page.on('request',r=>requests.push(r.url()))
   await button(page,'开启摄像头').click();await page.waitForFunction(()=>document.querySelector('video').videoWidth>0)
   assert.equal(await page.locator('video').evaluate(v=>v.srcObject.getAudioTracks().length),0);await page.locator('video').evaluate(v=>window.__stream=v.srcObject)
   await button(page,'返回').click();assert.equal(await page.evaluate(()=>window.__stream.getTracks().every(t=>t.readyState==='ended')),true);assert.deepEqual(requests,[]);await context.close()
  }finally{await fake.close()}
 })
 await test('Feedback opens without microphone access; history and upload entries do not claim submission',async()=>{
  const {context,page}=await session();try{
   await at(page);await page.evaluate(()=>{window.micCalls=0;navigator.mediaDevices.getUserMedia=async()=>{window.micCalls++;throw new DOMException('Denied','NotAllowedError')}})
   await button(page,'语音反馈').click();assert.equal(await page.evaluate(()=>window.micCalls),0)
   const before=await page.locator('main').innerText();await page.getByRole('button',{name:/2026年11月19日/}).click();assert.equal(await page.locator('main').innerText(),before)
   await shot(page,'feedback');await audit(page,'feedback');await button(page,'点击录音').click();await page.getByText(/麦克风权限被拒绝/).waitFor();assert.equal(await page.evaluate(()=>window.micCalls),1)
  }finally{await context.close()}
 })
 await test('Microphone cancel and late permission release, insecure-origin guard',async()=>{
  const {context,page}=await session();try{
   await at(page,'/feedback');await page.evaluate(()=>{window.stops=0;navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>window.grant=()=>resolve({getTracks:()=>[{stop:()=>window.stops++}]}))})
   await button(page,'点击录音').click();await button(page,'取消开启').click();await page.evaluate(()=>window.grant());await page.waitForFunction(()=>window.stops>0)
   assert.equal(await page.getByRole('dialog').count(),0)
   await page.evaluate(()=>Object.defineProperty(window,'isSecureContext',{value:false}));await button(page,'点击录音').click();await page.getByText(/当前地址不能使用麦克风/).waitFor()
  }finally{await context.close()}
 })
 await test('Real MediaRecorder API: record, three-button review, replay, upload no-op and return',async()=>{
  const fake=await chromium.launch({channel,headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});try{
   const {context,page}=await session({},fake);await page.addInitScript(()=>{const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async args=>{window.args=args;window.mic=await original(args);return window.mic}})
   await at(page,'/feedback');assert.equal(await page.evaluate(()=>!!window.mic),false)
   await button(page,'点击录音').click();await button(page,'结束录音').waitFor();assert.deepEqual(await page.evaluate(()=>window.args),{audio:true,video:false})
   await page.waitForTimeout(400);await button(page,'结束录音').click();const dialog=page.getByRole('dialog',{name:'我的录音'});await dialog.waitFor()
   assert.deepEqual(await dialog.getByRole('button').allTextContents(),['回听我的录音','上传我的反馈','返回'])
   assert.equal(await page.evaluate(()=>window.mic.getTracks().every(t=>t.readyState==='ended')),true)
   await shot(page,'feedback-review');await audit(page,'feedback-review')
   await button(page,'回听我的录音').click();await page.waitForFunction(()=>document.querySelector('audio').currentTime>0)
   const requests=[];page.on('request',r=>requests.push(r.url()));await button(page,'上传我的反馈').click();assert.deepEqual(requests,[]);assert.equal(await dialog.isVisible(),true)
   await button(page,'返回').click();assert.equal(await page.locator('audio').evaluate(a=>a.paused),true);assert.equal(await page.getByRole('dialog').count(),0)
   await page.reload();await button(page,'点击录音').waitFor();assert.equal(await page.evaluate(()=>!!window.mic),false)
   await context.close()
  }finally{await fake.close()}
 })
 await test('Recording stops on background and route leave; no resumed microphone or stale review',async()=>{
  const fake=await chromium.launch({channel,headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});try{
   const {context,page}=await session({},fake);await page.addInitScript(()=>{const get=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=async c=>(window.mic=await get(c))})
   await at(page);await button(page,'语音反馈').click();await button(page,'点击录音').click();await button(page,'结束录音').waitFor();await page.waitForTimeout(300)
   await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));await page.getByRole('dialog',{name:'我的录音'}).waitFor();assert.equal(await page.evaluate(()=>window.mic.getTracks().every(t=>t.readyState==='ended')),true)
   await button(page,'返回').click();await button(page,'点击录音').click();await button(page,'结束录音').waitFor();await page.goBack();await page.waitForURL('**/home')
   assert.equal(await page.evaluate(()=>window.mic.getTracks().every(t=>t.readyState==='ended')),true)
   await button(page,'语音反馈').click();assert.equal(await page.getByRole('dialog').count(),0);await context.close()
  }finally{await fake.close()}
 })
 await test('Existing activities remain usable and persist across reload',async()=>{
  const {context,page}=await session();try{
   await at(page);await button(page,'日常练习').click();await button(page,'练习衣物辨认').click();await button(page,'加入常用').click()
   await page.reload();await button(page,'练习衣物辨认').click();await button(page,'移出常用').waitFor()
   await button(page,'返回首页').click();await page.waitForFunction(()=>document.activeElement.textContent==='日常练习')
  }finally{await context.close()}
 })
 await test('Responsive pages at 320/390/844/1200 widths, landscape and 200% text; readable controls and no clipping',async()=>{
  const {context,page}=await session({context:{isMobile:true,hasTouch:true}});try{
   for(const [width,height,scale]of [[320,568,1],[390,844,1],[844,390,1],[320,568,2],[844,390,2],[1200,800,1]]){
    await page.setViewportSize({width,height})
    for(const [route,identity]of [['/welcome','user'],['/home','user'],['/support','user'],['/trusted','trusted'],['/feedback','user'],['/memories','user']]){
     await at(page,route,identity);await page.evaluate(s=>document.documentElement.style.fontSize=s*100+'%',scale)
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),route+' overflow '+width+'/'+scale)
     const bad=await page.locator('main button, .identity-option').evaluateAll(es=>es.filter(e=>{const r=e.getBoundingClientRect();if(!r.width&&!r.height)return false;return r.width<48||r.height<48||e.scrollWidth>e.clientWidth+1||e.scrollHeight>e.clientHeight+1}).map(e=>({text:e.textContent,rect:[e.clientWidth,e.clientHeight,e.scrollWidth,e.scrollHeight]})))
     assert.deepEqual(bad,[],route+' clipped control '+width+'/'+scale);assert.equal(await button(page,'朗读本页').count(),1);report.layouts.push({width,height,scale,route})
    }
   }
  }finally{await context.close()}
 })
 await test('Accessibility audits and screenshots for all reference screens',async()=>{
  const {context,page}=await session();try{
   for(const [route,identity,name]of [['/welcome','user','identity'],['/home','user','home-unconnected'],['/support','user','remote-assistance'],['/trusted','trusted','friend-unconnected'],['/feedback','user','feedback'],['/memories','user','practice'],['/settings','user','settings']]){
    await at(page,route,identity);await audit(page,name);await shot(page,name)
   }
  }finally{await context.close()}
 })
 await browser.close();report.passed=report.tests.every(t=>t.status==='passed')&&report.runtimeErrors.length===0;await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,tests:report.tests.length,axe:report.axe.length,layouts:report.layouts.length,runtimeErrors:report.runtimeErrors}));if(!report.passed)process.exitCode=1
}
main().catch(async error=>{report.fatal=error.stack;await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));await browser?.close();console.error(error);process.exitCode=1})
