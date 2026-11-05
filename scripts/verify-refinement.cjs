// Browser checks for the targeted refinement. Web Speech is mocked: this does not test audible output or VoiceOver.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const modules=process.env.RINGO_QA_MODULES||path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const {chromium,webkit,firefox}=require(path.join(modules,'playwright'))
const channel=process.env.RINGO_QA_BROWSER||'chrome',url=process.env.RINGO_QA_URL||'http://127.0.0.1:5181'
const project=path.resolve(__dirname,'..'),output=path.join(project,'artifacts/refinement',channel)
const VK='ringo.voice-guidance.v1',AK='ringo.activities.v1',OLD='ringo.demo.memories.v1',DK='ringo.presentation.device.v1',LK='ringo.language.v1'
const report={generatedAt:new Date().toISOString(),tests:[],layouts:[],axe:[],runtimeErrors:[],browsers:{},limits:['Web Speech mocked; audible speech not verified','No iPhone, iOS Safari, VoiceOver or TalkBack device testing']};let browser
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
 context.on('page',page=>page.on('pageerror',e=>report.runtimeErrors.push(e.message)))
 const page=await context.newPage();page.setDefaultTimeout(8000);return{context,page}
}
async function at(page,route){await page.goto(url+route);await page.waitForFunction(()=>document.documentElement.lang==='zh-CN'&&document.querySelectorAll('h1').length===1);await page.waitForTimeout(70)}
async function shot(page,name){await page.screenshot({path:path.join(output,'screenshots',name+'.png'),fullPage:true})}
async function issues(page){return page.evaluate(()=>{
 const out=[],width=document.documentElement.clientWidth,visible=e=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('.sr-only')
 if(document.documentElement.scrollWidth>width+1)out.push('page-overflow')
 if(document.documentElement.lang!=='zh-CN')out.push('wrong-lang')
 if(document.querySelectorAll('h1').length!==1)out.push('heading-count')
 if(document.querySelectorAll('.voice-control').length!==1)out.push('voice-count')
 const nav=document.querySelector('.bottom-nav');if(nav){const tops=[...nav.children].map(e=>e.getBoundingClientRect().top);if(Math.max(...tops)-Math.min(...tops)>.5)out.push('navigation-wrapped')}
 for(const e of document.querySelectorAll('button,a:not(.skip-link),select')){if(!visible(e))continue;const r=e.getBoundingClientRect();if(r.width<43.5||r.height<43.5)out.push('small-target:'+e.textContent);if(r.left<-.5||r.right>width+.5||e.scrollWidth>e.clientWidth+1)out.push('control-overflow:'+e.textContent);if(!e.textContent.trim()&&!e.getAttribute('aria-label'))out.push('missing-name')}
 for(const e of document.querySelectorAll('h1,h2,h3,p'))if(visible(e)&&!e.classList.contains('sr-only')&&e.scrollWidth>e.clientWidth+1)out.push('text-overflow:'+e.textContent)
 const walker=document.createTreeWalker(document.querySelector('.app-shell'),NodeFilter.SHOW_TEXT);let n
 while(n=walker.nextNode()){const e=n.parentElement,text=n.textContent.trim();if(!text||!visible(e)||e.closest('script,style,svg'))continue;if(/[a-zA-Z]{2,}/.test(text.replaceAll('Ringo','')))out.push('untranslated:'+text)}
 const circle=document.querySelector('.connection-disc');if(circle){const r=circle.getBoundingClientRect();if(Math.abs(r.width-r.height)>.5)out.push('non-circular:'+r.width+'x'+r.height)}
 return out
})}
async function audit(page,label){
 await page.addScriptTag({path:path.join(project,'artifacts/refinement/tools/axe.min.js')})
 const result=await page.evaluate(async()=>{const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});return{version:axe.version,violations:r.violations.map(v=>({id:v.id,impact:v.impact,help:v.help,nodes:v.nodes.map(n=>({target:n.target,summary:n.failureSummary}))})),incomplete:r.incomplete.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)}))}})
 report.axe.push({label,...result});assert.deepEqual(result.violations,[],label+' accessibility violations')
}
async function main(){
 await fs.mkdir(path.join(output,'screenshots'),{recursive:true});browser=await chromium.launch({channel,headless:true});report.browsers[channel]=await browser.version()
 for(const[name,type]of Object.entries({webkit,firefox})){try{const b=await type.launch({headless:true});report.browsers[name]='available, not part of this run';await b.close()}catch{report.browsers[name]='not installed; not tested'}}
 await test('Chinese-only entry, legacy language preference retained, welcome roles and six routes',async()=>{
  const{context,page}=await session({seed:{[LK]:'en-US'}});try{
   await at(page,'/');assert.equal(await page.getByRole('heading',{name:'欢迎使用 Ringo'}).count(),1);assert.equal(await page.getByRole('radio',{name:/English|简体中文/}).count(),0);assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
   assert.equal(await page.locator('.page-intro').count(),0);await page.getByRole('button',{name:'继续',exact:true}).click();await page.waitForURL('**/home');await page.waitForTimeout(80);assert.equal(await page.evaluate(()=>document.activeElement.id),'main-content')
   for(const route of ['/','/home','/device','/support','/trusted','/memories']){await at(page,route);assert.match(await page.title(),/Ringo/);assert.deepEqual(await issues(page),[]);await shot(page,route==='/'?'welcome':route.slice(1))}
   await at(page,'/language');await page.waitForURL(url+'/');assert.equal(await page.evaluate(k=>localStorage.getItem(k),LK),'en-US')
   await page.getByRole('radio',{name:'我是亲友协助者',exact:true}).check();await page.getByRole('button',{name:'继续',exact:true}).click();await page.waitForURL('**/trusted')
  }finally{await context.close()}
 })
 await test('Device search, cancel, retry, shared connected battery and refresh persistence',async()=>{
  const{context,page}=await session();try{
   await at(page,'/device');assert.equal(await page.locator('.activities-entry').count(),0);assert.equal(await page.locator('select').count(),0);assert.equal(await page.locator('.feedback-button').evaluate(e=>e.getBoundingClientRect().height>=72),true)
   await page.getByRole('button',{name:'查找设备',exact:true}).click();await page.getByRole('button',{name:'取消查找',exact:true}).waitFor();assert.match(await page.locator('.task-announcements').innerText(),/正在查找 Ringo/)
   await page.getByRole('button',{name:'取消查找',exact:true}).click();await page.waitForTimeout(1750);assert.match(await page.locator('#find-status').innerText(),/已取消/);assert.equal(await page.evaluate(k=>localStorage.getItem(k),DK),null)
   await page.getByRole('button',{name:'重新查找',exact:true}).click();await page.getByText('已找到设备，Ringo0374。',{exact:true}).first().waitFor();assert.equal(await page.locator('#connection-status').innerText(),'已连接');assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
   const connection=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),DK);assert.equal(connection.battery,85);assert.equal(connection.source,'preset');assert.equal(connection.name,'Ringo0374')
   await shot(page,'device-connected');await page.getByRole('link',{name:'首页',exact:true}).click();await page.locator('.connected-battery').waitFor();assert.equal(await page.locator('.connected-battery').innerText(),'85%');assert.deepEqual(await issues(page),[]);await shot(page,'home-connected')
   const nav=page.getByRole('navigation',{name:'主导航'});assert.deepEqual(await nav.getByRole('link').allTextContents(),['首页','设备','记忆']);await nav.getByRole('link',{name:'记忆',exact:true}).click();await page.waitForURL('**/memories');await page.waitForFunction(()=>document.querySelector('.bottom-nav a[href="/memories"]').getAttribute('aria-current')==='page');assert.equal(await page.getByRole('link',{name:'记忆',exact:true}).getAttribute('aria-current'),'page')
   await page.reload();await page.getByRole('link',{name:'设备',exact:true}).click();assert.equal(await page.locator('#connection-status').innerText(),'已连接');await page.getByRole('button',{name:'重新查找',exact:true}).click();await page.getByRole('button',{name:'取消查找',exact:true}).click();assert.equal(await page.locator('#connection-status').innerText(),'已连接')
  }finally{await context.close()}
 })
 await test('Global task speech priority and continuous Home / Device / Support guidance',async()=>{
  const{context,page}=await session();try{
   await at(page,'/home');await page.locator('.voice-control').click();assert.equal(await page.locator('.voice-control').getAttribute('aria-pressed'),'true');await page.getByRole('link',{name:'查找设备',exact:true}).click();await page.getByRole('heading',{name:'设备',exact:true}).waitFor();assert.match(await page.evaluate(()=>window.__speech.active.text),/设备页面/)
   await page.getByRole('button',{name:'查找设备',exact:true}).click();assert.equal(await page.evaluate(()=>window.__speech.active.text),'正在查找 Ringo 设备。');await page.getByRole('link',{name:'首页',exact:true}).click();await page.locator('.connected-battery').waitFor();assert.equal(await page.evaluate(()=>window.__speech.active.text),'已找到设备，Ringo0374。');assert.equal(await page.locator('.task-announcements').getAttribute('aria-live'),'polite')
   await page.getByRole('link',{name:'进入协助',exact:true}).click();await page.getByRole('heading',{name:'协助',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__speech.active.text),'已找到设备，Ringo0374。');await page.evaluate(()=>window.__finish());assert.match(await page.evaluate(()=>window.__speech.active.text),/协助页面。请选择亲友协助或志愿者协助/)
   await page.getByRole('button',{name:'亲友协助',exact:true}).click();assert.equal(await page.evaluate(()=>window.__speech.active.text),'已选择亲友协助。');await page.evaluate(()=>window.__finish());await page.getByRole('button',{name:'志愿者协助',exact:true}).click();assert.equal(await page.evaluate(()=>window.__speech.active.text),'已选择志愿者协助。')
   assert.equal(await page.evaluate(()=>window.__speech.calls.every(c=>c.lang==='zh-CN'&&c.voice==='zh-CN')),true);await page.locator('.voice-control').click();assert.equal(await page.evaluate(()=>window.__speech.active),null);assert.equal(await page.evaluate(k=>localStorage.getItem(k),VK),'off');await page.getByRole('button',{name:'亲友协助',exact:true}).click();assert.equal(await page.locator('.task-announcements').innerText(),'已选择亲友协助。')
  }finally{await context.close()}
 })
 await test('Support selection semantics, larger camera area and original Jamie connection flow',async()=>{
  const{context,page}=await session({context:{isMobile:true,hasTouch:true}});try{
   await at(page,'/support');assert.equal(await page.locator('.page-intro').count(),0);assert.equal(await page.getByRole('button',{name:/麦克风/}).count(),0);assert.ok(await page.locator('.camera-preview').evaluate(e=>e.getBoundingClientRect().height>=390))
   await page.getByRole('button',{name:'志愿者协助',exact:true}).tap();assert.equal(await page.getByRole('button',{name:'志愿者协助',exact:true}).getAttribute('aria-pressed'),'true');assert.equal(await page.getByRole('button',{name:'亲友协助',exact:true}).getAttribute('aria-pressed'),'false')
   await page.getByRole('button',{name:'亲友协助',exact:true}).tap();await shot(page,'support-selected');await page.getByRole('link',{name:'进入亲友协助',exact:true}).tap();await page.locator('.relationship-card .avatar').waitFor();assert.equal(await page.locator('.avatar').innerText(),'杰');assert.match(await page.locator('.relationship-card').innerText(),/已与杰米建立连接/);assert.equal(await page.locator('video,audio').count(),0)
   await page.getByRole('button',{name:'呼叫杰米',exact:true}).tap();assert.equal(await page.getByRole('button',{name:'呼叫杰米',exact:true}).getAttribute('aria-disabled'),'true');await page.getByText('正在连接杰米。',{exact:true}).first().waitFor();await page.waitForTimeout(1350);assert.match(await page.locator('.relationship-card').innerText(),/已与杰米建立连接/);assert.equal(await page.locator('.task-announcements').innerText(),'已连接杰米。');await shot(page,'jamie-connected')
   await page.getByRole('link',{name:'返回',exact:true}).tap();assert.equal(await page.getByRole('button',{name:'亲友协助',exact:true}).getAttribute('aria-pressed'),'true')
  }finally{await context.close()}
 })
 await test('Compact Memory cards, add/remove persistence and legacy records without fixed coordinates',async()=>{
  const{context,page}=await session({seed:{[LK]:'en-US',[AK]:{version:1,items:[],promptStyle:'detailed'}}});try{
   await at(page,'/memories');assert.equal(await page.getByRole('heading',{name:'记忆',exact:true}).count(),1);assert.equal(await page.getByRole('heading',{name:'引导偏好'}).count(),0);assert.equal(await page.locator('.activity-card p,.page-intro').count(),0)
   await page.getByRole('button',{name:'添加倒水到常用操作',exact:true}).click();assert.equal(await page.evaluate(()=>document.activeElement.id),'saved-activities');await page.getByRole('button',{name:'移除常用操作：倒水',exact:true}).waitFor();let data=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),AK);assert.equal(data.items[0].id,'pour-water');assert.equal(data.promptStyle,'detailed');assert.equal(JSON.stringify(data).includes('position'),false);await shot(page,'memories-saved')
   await page.reload();await page.getByRole('button',{name:'移除常用操作：倒水',exact:true}).click();data=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),AK);assert.equal(data.items.length,0);assert.equal(data.promptStyle,'detailed');assert.equal(await page.evaluate(k=>localStorage.getItem(k),LK),'en-US')
  }finally{await context.close()}
  for(const record of [{id:'metro-elevator',name:'Old title',description:'Old description',content:'Turn 60 degrees at old position',savedAt:'2026-11-03T00:00:00Z'},{id:'metro-elevator',templateId:'metro-elevator',schemaVersion:2,savedAt:'2026-11-03T00:00:00Z'}]){
   const s=await session({seed:{[OLD]:[record]}});try{await at(s.page,'/memories');await s.page.getByRole('button',{name:'移除常用操作：电梯按钮辨认',exact:true}).waitFor();assert.equal(await s.page.getByText('Turn 60 degrees at old position').count(),0);await s.page.getByRole('button',{name:'添加倒水到常用操作',exact:true}).click();const data=await s.page.evaluate(k=>JSON.parse(localStorage.getItem(k)),AK);assert.equal(data.items[0].source,'legacy');assert.equal(data.items[0].id,'elevator');assert.equal(JSON.stringify(data).includes('degrees'),false);assert.deepEqual(await s.page.evaluate(k=>JSON.parse(localStorage.getItem(k)),OLD),[record])}finally{await s.context.close()}
  }
 })
 await test('Learn modal one-shot speech, Stop/Close/Escape, explicit Safari-like return focus and local practice',async()=>{
  const{context,page}=await session();try{
   await at(page,'/memories');const trigger=page.getByRole('button',{name:'了解倒水操作',exact:true}).first();await trigger.evaluate(e=>{document.activeElement?.blur();e.click()});const modal=page.getByRole('dialog',{name:'倒水',exact:true});await modal.waitFor();assert.equal(await page.evaluate(()=>document.activeElement.tagName),'H2');assert.equal(await page.evaluate(()=>window.__speech.calls.at(-1).lang),'zh-CN');assert.match(await page.evaluate(()=>window.__speech.active.text),/^这是倒水操作/);assert.equal(await page.evaluate(k=>localStorage.getItem(k),VK),null);assert.equal(await modal.getByRole('button',{name:'停止讲解',exact:true}).getAttribute('aria-pressed'),'true');await shot(page,'learn-pour-water')
   const cdp=await context.newCDPSession(page),tree=await cdp.send('Accessibility.getFullAXTree');assert.equal(tree.nodes.some(n=>!n.ignored&&n.role?.value==='link'&&n.name?.value==='首页'),false,'background links must be inert in AX tree');await cdp.detach()
   for(let i=0;i<5;i++){await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>!!document.activeElement.closest('dialog')),true)}
   await modal.getByRole('button',{name:'停止讲解',exact:true}).click();assert.equal(await page.evaluate(()=>window.__speech.active),null);await modal.getByRole('button',{name:'语音讲解',exact:true}).click();await modal.getByRole('button',{name:'关闭',exact:true}).click();await page.waitForTimeout(70);assert.equal(await page.evaluate(()=>window.__speech.active),null);assert.equal(await trigger.evaluate(e=>e===document.activeElement),true)
   await trigger.click();await page.getByRole('button',{name:'开始练习',exact:true}).click();assert.match(await modal.locator('.practice-step').innerText(),/^本地引导：请准备/);await page.getByRole('button',{name:'下一步',exact:true}).click();assert.match(await modal.locator('.practice-step').innerText(),/实时提示/);await page.getByRole('button',{name:'下一步',exact:true}).click();assert.match(await modal.locator('.practice-step').innerText(),/未启动设备或检测实际操作/);await shot(page,'practice-end');await page.getByRole('button',{name:'结束引导',exact:true}).click();assert.equal(await page.evaluate(k=>localStorage.getItem(k),AK),null)
   await trigger.click();await page.keyboard.press('Escape');await page.waitForTimeout(70);assert.equal(await trigger.evaluate(e=>e===document.activeElement),true);assert.equal(await page.evaluate(()=>window.__speech.active),null)
  }finally{await context.close()}
 })
 await test('Reader-first settings keep live announcements, stable focus and persisted speech opt-in',async()=>{
  const{context,page}=await session({seed:{[VK]:'on'}});try{
   await at(page,'/device');assert.equal(await page.locator('.voice-control').getAttribute('aria-pressed'),'false');assert.equal(await page.evaluate(()=>window.__speech.calls.length),0);await page.locator('.voice-control').click();await page.getByRole('button',{name:'语音设置',exact:true}).click();const modal=page.getByRole('dialog',{name:'语音设置',exact:true});await modal.getByRole('radio',{name:'系统读屏优先',exact:true}).check();assert.equal(await page.evaluate(()=>window.__speech.active),null);assert.equal(await modal.locator('.task-announcements').getAttribute('aria-live'),'polite');assert.equal(await page.getByRole('radio',{name:/English|简体中文/}).count(),0);await page.keyboard.press('Escape');await page.waitForTimeout(70);assert.equal(await page.evaluate(()=>document.activeElement.textContent),'语音设置')
   await page.getByRole('button',{name:'查找设备',exact:true}).click();await page.getByRole('button',{name:'取消查找',exact:true}).click();assert.equal(await page.locator('.task-announcements').innerText(),'已取消查找。');await page.getByRole('button',{name:'关闭提示',exact:true}).click();assert.notEqual(await page.evaluate(()=>document.activeElement.tagName),'BODY')
  }finally{await context.close()}
 })
 await test('Speech rejection, Chinese voice absence/delayed voices and unsupported fallback',async()=>{
  const{context,page}=await session();try{
   await at(page,'/support');await page.evaluate(()=>window.__speech.reject=true);await page.locator('.voice-control').click();await page.getByText('语音未能播放。',{exact:false}).first().waitFor();const calls=await page.evaluate(()=>window.__speech.calls.length);await page.waitForTimeout(150);assert.equal(await page.evaluate(()=>window.__speech.calls.length),calls);assert.equal(await page.locator('.voice-control').getAttribute('aria-pressed'),'false')
   await page.evaluate(()=>{window.__speech.reject=false;window.__speech.voices=[{name:'English',lang:'en-US'}]});await page.locator('.voice-control').click();await page.getByText('没有可用的当前语言语音。',{exact:false}).first().waitFor();assert.equal(await page.evaluate(()=>window.__speech.calls.length),calls);await page.evaluate(()=>{window.__speech.voices=[{name:'Chinese',lang:'zh-CN'}];window.__voices()});assert.equal(await page.evaluate(()=>window.__speech.calls.length),calls);await page.locator('.voice-control').click();assert.equal(await page.evaluate(()=>window.__speech.active.lang),'zh-CN')
  }finally{await context.close()}
  const s=await session({unsupported:true});try{await at(s.page,'/device');await s.page.locator('.voice-control').click();await s.page.getByText('当前浏览器不支持网站语音，请使用文字或系统屏幕阅读器。').first().waitFor()}finally{await s.context.close()}
 })
 await test('Storage failures and corrupt records do not destroy saved user data',async()=>{
  const{context,page}=await session({block:AK});try{await at(page,'/memories');await page.getByRole('button',{name:'添加倒水到常用操作',exact:true}).click();await page.getByText('未能保存更改。',{exact:false}).first().waitFor();assert.equal(await page.evaluate(k=>localStorage.getItem(k),AK),null)}finally{await context.close()}
  const s=await session({seed:{[AK]:'broken'}});try{await at(s.page,'/memories');await s.page.getByText('无法读取常用操作。',{exact:false}).first().waitFor();assert.equal(await s.page.evaluate(k=>localStorage.getItem(k),AK),'broken');assert.equal(await s.page.getByRole('button',{name:'添加倒水到常用操作',exact:true}).isDisabled(),true)}finally{await s.context.close()}
  const d=await session({block:DK});try{await at(d.page,'/device');await d.page.getByRole('button',{name:'查找设备',exact:true}).click();await d.page.getByText('连接结果未能保存，刷新后可能需要重新查找。').first().waitFor();assert.equal(await d.page.locator('#connection-status').innerText(),'已连接');await d.page.getByRole('link',{name:'首页',exact:true}).click();assert.equal(await d.page.locator('.connected-battery').innerText(),'85%')}finally{await d.context.close()}
 })
 await test('Device adapter rejects stale results, handles errors and retains async result without page subscriber',async()=>{
  const{context,page}=await session();try{await at(page,'/device');report.deviceContract=await page.evaluate(async()=>{
   const{DeviceSearchController}=await import('/src/services/deviceFinder.ts');const events=[];let resolve,reject,signal
   const c=new DeviceSearchController({available:true,find:s=>{signal=s;return new Promise((yes,no)=>{resolve=yes;reject=no})}},(state,id)=>events.push({state,id}));const off=c.subscribe(()=>{})
   const first=c.start();c.cancel();if(!signal.aborted)throw Error('not aborted');resolve('found');await first;if(c.state!=='cancelled'||c.connection)throw Error('stale result accepted')
   const second=c.start();resolve('not-found');await second;if(c.state!=='not-found')throw Error('missing failure')
   const third=c.start();off();resolve('found');await third;if(c.state!=='found'||!c.connection)throw Error('lost async result')
   const fourth=c.start();reject(Error('transport'));await fourth;if(c.state!=='error')throw Error('missing error')
   const fifth=c.start();resolve('invalid');await fifth;if(c.state!=='error')throw Error('invalid result accepted');c.dispose();return events
  })}finally{await context.close()}
 })
 await test('axe-core WCAG A/AA audit: six routes and modal/selection/connected/practice states',async()=>{
  const{context,page}=await session();try{
   for(const route of ['/','/home','/device','/support','/trusted','/memories']){await at(page,route);await audit(page,route)}
   await page.getByRole('button',{name:'添加倒水到常用操作',exact:true}).click();await audit(page,'memory-saved');await page.getByRole('button',{name:'了解倒水操作',exact:true}).first().click();await audit(page,'learn-modal');await page.getByRole('button',{name:'开始练习',exact:true}).click();await audit(page,'practice-modal');await page.keyboard.press('Escape')
   await at(page,'/support');await page.getByRole('button',{name:'亲友协助',exact:true}).click();await audit(page,'support-selected');await at(page,'/device');await page.getByRole('button',{name:'查找设备',exact:true}).click();await page.getByText('已找到设备，Ringo0374。',{exact:true}).first().waitFor();await audit(page,'device-connected');await at(page,'/home');await audit(page,'home-connected');await page.getByRole('button',{name:'语音设置',exact:true}).click();await audit(page,'voice-settings')
  }finally{await context.close()}
 })
 await test('Mobile widths 320–480, 200% text, landscape, touch targets, circular state and safe-area CSS',async()=>{
  const{context,page}=await session({context:{isMobile:true,hasTouch:true}});try{
   for(const width of [320,360,390,412,480]){await page.setViewportSize({width,height:844});for(const route of ['/','/home','/device','/support','/trusted','/memories']){await at(page,route);const found=await issues(page);report.layouts.push({width,route,font:'100%',issues:found});assert.deepEqual(found,[]);if(width===320)await shot(page,'320-'+(route==='/'?'welcome':route.slice(1)))}}
   for(const width of [320,390]){await page.setViewportSize({width,height:844});for(const route of ['/','/home','/device','/support','/trusted','/memories']){await at(page,route);await page.evaluate(()=>document.documentElement.style.fontSize='200%');const found=await issues(page);report.layouts.push({width,route,font:'200%',issues:found});assert.deepEqual(found,[]);if(route==='/memories'){await page.getByRole('button',{name:'了解倒水操作',exact:true}).first().click();assert.deepEqual(await issues(page),[]);await shot(page,width+'-learn-large');await page.keyboard.press('Escape')}}}
   await page.setViewportSize({width:844,height:390});await at(page,'/support');assert.deepEqual(await issues(page),[]);report.layouts.push({width:844,height:390,route:'/support',issues:[]})
   const css=await fs.readFile(path.join(project,'src/styles.css'),'utf8');assert.match(css,/env\(safe-area-inset-bottom/);assert.match(css,/prefers-reduced-motion/)
  }finally{await context.close()}
 })
 await test('Static semantic/gesture audit and keyboard-only primary navigation',async()=>{
  const files=['src/App.tsx','src/components/UI.tsx','src/components/VoiceSettings.tsx','src/pages/Pages.tsx'];const source=(await Promise.all(files.map(f=>fs.readFile(path.join(project,f),'utf8')))).join('\n');assert.doesNotMatch(source,/<(?:div|span|section)[^>]*onClick/);assert.doesNotMatch(source,/onTouch|onDoubleClick|onPointerDown|inert=|tabIndex=\{[1-9]/)
  const{context,page}=await session();try{
   await at(page,'/');await page.getByRole('button',{name:'继续',exact:true}).focus();await page.keyboard.press('Enter');await page.waitForURL('**/home');await page.waitForTimeout(80);await page.getByRole('link',{name:'设备',exact:true}).focus();await page.keyboard.press('Enter');await page.waitForURL('**/device');await page.waitForTimeout(80);await page.getByRole('button',{name:'查找设备',exact:true}).focus();await page.keyboard.press('Enter');await page.keyboard.press('Enter');assert.match(await page.locator('#find-status').innerText(),/已取消/);await page.getByRole('link',{name:'记忆',exact:true}).focus();await page.keyboard.press('Enter');await page.waitForURL('**/memories');await page.waitForTimeout(80);await page.getByRole('button',{name:'了解倒水操作',exact:true}).first().focus();await page.keyboard.press('Enter');await page.getByRole('dialog').waitFor();await page.keyboard.press('Escape');await page.waitForTimeout(60);assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'了解倒水操作')
  }finally{await context.close()}
 })
 await browser.close();report.passed=report.tests.every(t=>t.status==='passed')&&report.runtimeErrors.length===0;await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,tests:report.tests.length,axe:report.axe.length,layouts:report.layouts.length,runtimeErrors:report.runtimeErrors}));if(!report.passed)process.exitCode=1
}
main().catch(async error=>{report.fatal=error.stack;await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'results.json'),JSON.stringify(report,null,2));await browser?.close();console.error(error);process.exitCode=1})
