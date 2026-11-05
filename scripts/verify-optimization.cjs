const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict')
const root=process.env.RINGO_QA_MODULES||path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const {chromium,firefox,webkit}=require(path.join(root,'playwright')),sharp=require(path.join(root,'sharp'))
const channel=process.env.RINGO_QA_BROWSER||'chrome',url=process.env.RINGO_QA_URL||'http://127.0.0.1:5181'
const output=path.resolve(__dirname,'../artifacts/optimization',channel),LK='ringo.language.v1',VK='ringo.voice-guidance.v1',AK='ringo.activities.v1',OLD='ringo.demo.memories.v1'
const report={generatedAt:new Date().toISOString(),tests:[],layout:[],runtimeErrors:[],browser:{}};let browser
async function test(name,fn){try{await fn();report.tests.push({name,status:'passed'});console.log('PASS',name)}catch(e){report.tests.push({name,status:'failed',error:e.stack});console.error('FAIL',name,e.message)}}
async function session(options={}){
 const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',...options.context})
 await context.addInitScript(({locale,legacy,voice,block})=>{
  if(!/^https?:$/.test(location.protocol))return
  if(!localStorage.getItem('qa.seeded')){if(locale)localStorage.setItem('ringo.language.v1',locale);if(legacy)localStorage.setItem('ringo.demo.memories.v1',JSON.stringify(legacy));if(voice)localStorage.setItem('ringo.voice-guidance.v1','on');localStorage.setItem('qa.seeded','1')}
  if(block){const set=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='ringo.activities.v1')throw new DOMException('Full','QuotaExceededError');return set.call(this,k,v)}}
  window.__speech={calls:[],active:null,cancels:0,reject:false,noStart:false,voices:[{name:'English Natural',lang:'en-US',localService:true},{name:'Chinese Natural',lang:'zh-CN',localService:true}]}
  const listeners=new Set()
  Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}})
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{getVoices:()=>window.__speech.voices,addEventListener:(e,fn)=>listeners.add(fn),removeEventListener:(e,fn)=>listeners.delete(fn),cancel:()=>{window.__speech.active=null;window.__speech.cancels++},speak:u=>{const s=window.__speech;if(s.active)throw new Error('overlapping speech');s.active=u;s.calls.push({text:u.text,lang:u.lang,voice:u.voice?.lang});if(s.reject)u.onerror?.({error:'not-allowed'});else if(!s.noStart)u.onstart?.()}}})
  window.__finish=()=>{const s=window.__speech,u=s.active;s.active=null;u?.onend?.()}
  window.__voices=()=>{for(const fn of listeners)fn()}
 },options)
 context.on('page',p=>p.on('pageerror',e=>report.runtimeErrors.push(e.message)))
 const page=await context.newPage();page.setDefaultTimeout(10000);return {page,context}
}
async function at(page,route,locale){await page.goto(url+route);await page.waitForFunction(locale=>document.documentElement.lang===locale&&!!document.querySelector('h1'),locale)}
async function measure(page,locale){return page.evaluate(locale=>{
 const issues=[],width=document.documentElement.clientWidth,visible=e=>!!e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('.sr-only')
 if(document.documentElement.scrollWidth>width+1)issues.push('page-overflow')
 if(document.documentElement.lang!==locale)issues.push('wrong-lang')
 if(document.querySelectorAll('h1').length!==1)issues.push('heading-count')
 if(document.querySelectorAll('.voice-control').length!==1)issues.push('voice-control-count')
 for(const e of document.querySelectorAll('button,a:not(.skip-link),select')){if(!visible(e))continue;const r=e.getBoundingClientRect();if(r.width<43.5||r.height<43.5)issues.push('small-target:'+e.textContent);if(r.left<-.5||r.right>width+.5||e.scrollWidth>e.clientWidth+1)issues.push('control-overflow:'+e.textContent);if(!e.textContent.trim()&&!e.getAttribute('aria-label'))issues.push('missing-name')}
 for(const e of document.querySelectorAll('h1,h2,h3,p'))if(visible(e)&&!e.classList.contains('sr-only')&&e.scrollWidth>e.clientWidth+1)issues.push('text-overflow:'+e.textContent)
 const walker=document.createTreeWalker(document.querySelector('.app-shell'),NodeFilter.SHOW_TEXT);let n
 while(n=walker.nextNode()){const e=n.parentElement,lang=e.closest('[lang]')?.lang||locale,text=n.textContent.trim();if(!text||!visible(e)||e.closest('script,style,svg'))continue;if(/Demo|Simulation|演示|模拟/.test(text))issues.push('developer-copy:'+text);if(locale==='zh-CN'&&lang!=='en-US'&&/[a-zA-Z]{2,}/.test(text.replaceAll('Ringo','')))issues.push('untranslated:'+text);if(locale==='en-US'&&lang!=='zh-CN'&&/[\u4e00-\u9fff]/.test(text))issues.push('untranslated:'+text)}
 return issues
},locale)}
async function main(){
 await fs.mkdir(path.join(output,'screenshots'),{recursive:true});browser=await chromium.launch({channel,headless:true});report.browser[channel]=await browser.version()
 for(const[name,type]of Object.entries({webkit,firefox})){try{const b=await type.launch({headless:true});report.browser[name]='available';await b.close()}catch{report.browser[name]='not installed; not tested'}}
 await test('Logo sampling, brand/ink contrast and complete bilingual dictionary',async()=>{
  const{data}=await sharp(path.resolve(__dirname,'../public/assets/ringo-logo.png')).ensureAlpha().raw().toBuffer({resolveWithObject:true});const counts={};for(let i=0;i<data.length;i+=4){const[r,g,b,a]=data.subarray(i,i+4);if(a>240&&b>r*1.5&&b>g){const hex='#'+[r,g,b].map(x=>x.toString(16).padStart(2,'0')).join('');counts[hex]=(counts[hex]||0)+1}}
  report.brand={dominantBlue:Object.entries(counts).sort((a,b)=>b[1]-a[1])[0]};assert.equal(report.brand.dominantBlue[0],'#01a6eb')
  const luminance=hex=>{const c=hex.match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722};const a=luminance('01a6eb'),b=luminance('20262d');report.brand.contrast=(a+.05)/(b+.05);assert.ok(report.brand.contrast>=4.5)
  const{context,page}=await session({locale:'zh-CN'});try{await at(page,'/','zh-CN');report.dictionary=await page.evaluate(async()=>{const en=(await import('/src/i18n/en-US.ts')).default,zh=(await import('/src/i18n/zh-CN.ts')).default;return {count:Object.keys(en).length,missing:Object.keys(en).filter(k=>!zh[k]),mismatched:Object.keys(en).filter(k=>JSON.stringify(en[k].match(/\{\w+\}/g))!==JSON.stringify(zh[k].match(/\{\w+\}/g)))}});assert.deepEqual(report.dictionary.missing,[]);assert.deepEqual(report.dictionary.mismatched,[]);assert.equal(await page.locator('.primary-button').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(1, 166, 235)')}finally{await context.close()}
 })
 await test('First visit, language persistence, explicit voice consent, role flow',async()=>{
  for(const locale of ['zh-CN','en-US']){const{context,page}=await session();try{await page.goto(url+'/');await page.waitForURL('**/language');await page.getByRole('radio',{name:/简体中文/}).waitFor();assert.equal(await page.getByRole('radio',{name:/简体中文/}).isChecked(),true);assert.equal(await page.evaluate(()=>window.__speech.calls.length),0);if(locale==='en-US')await page.getByRole('radio',{name:/^English English$/}).check();await page.getByRole('button',{name:locale==='zh-CN'?'继续':'Continue',exact:true}).click();await page.getByRole('heading',{name:locale==='zh-CN'?'欢迎使用 Ringo':'Welcome to Ringo'}).waitFor();assert.equal(await page.evaluate(k=>localStorage.getItem(k),LK),locale);await page.getByRole('button',{name:locale==='zh-CN'?'开启语音引导':'Enable voice guidance',exact:true}).click();assert.match(await page.evaluate(()=>window.__speech.calls.at(-1).text),locale==='zh-CN'?/请选择使用身份/:/Choose your role/);await page.getByRole('button',{name:locale==='zh-CN'?'继续':'Continue',exact:true}).click();await page.getByRole('heading',{name:locale==='zh-CN'?'首页':'Home',exact:true}).waitFor();assert.equal(await page.locator('.voice-control').getAttribute('aria-pressed'),'true');await page.reload();await page.getByRole('heading',{name:locale==='zh-CN'?'首页':'Home',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__speech.calls.length),0);await page.getByRole('button',{name:locale==='zh-CN'?'点击启用已保存的语音引导偏好':'Activate your saved voice guidance preference'}).waitFor()}finally{await context.close()}}
 })
 await test('Seven routes, both languages, narrow/desktop/landscape/200% text; exactly one voice control',async()=>{
  const routes=['/','/home','/device','/support','/trusted','/memories','/language']
  for(const locale of ['zh-CN','en-US']){const{context,page}=await session({locale});try{
   for(const width of [320,360,390,412,480,1024])for(const route of routes){await page.setViewportSize({width,height:844});await at(page,route,locale);const issues=await measure(page,locale);report.layout.push({locale,width,route,scale:'100%',issues});if(width===390)await page.screenshot({path:path.join(output,'screenshots',locale+'-'+(route==='/'?'welcome':route.slice(1))+'.png'),fullPage:true})}
   for(const width of [320,390])for(const route of routes){await page.setViewportSize({width,height:844});await at(page,route,locale);await page.evaluate(()=>document.documentElement.style.fontSize='200%');report.layout.push({locale,width,route,scale:'200% root font; not real browser zoom',issues:await measure(page,locale)})}
   await page.setViewportSize({width:844,height:390});for(const route of routes){await at(page,route,locale);report.layout.push({locale,width:844,route,scale:'landscape',issues:await measure(page,locale)})}
  }finally{await context.close()}}
  assert.deepEqual(report.layout.filter(r=>r.issues.length),[])
 })
 await test('Device UI truthful and simple; cross-page voice persists; result outranks new page',async()=>{
  for(const locale of ['zh-CN','en-US']){const{context,page}=await session({locale});try{
   await at(page,'/home',locale);await page.locator('.voice-control').click();await page.getByRole('link',{name:locale==='zh-CN'?'查找设备':'Find Device',exact:true}).click();await page.getByRole('heading',{name:locale==='zh-CN'?'设备':'Device',exact:true}).waitFor();assert.equal(await page.locator('.voice-control').getAttribute('aria-pressed'),'true');assert.match(await page.evaluate(()=>window.__speech.calls.at(-1).text),locale==='zh-CN'?/设备页面/:/on Device/)
   assert.equal(await page.locator('select').count(),0);assert.equal(await page.getByText('82%',{exact:true}).count(),0);assert.ok(await page.locator('.find-primary').evaluate(e=>{const r=e.getBoundingClientRect();return r.width>270&&r.height>=72}))
   await page.locator('.find-primary').click();await page.getByRole('button',{name:locale==='zh-CN'?'重新查找':'Search again',exact:true}).waitFor();assert.match(await page.locator('#find-status').innerText(),locale==='zh-CN'?/暂不可用/:/unavailable/);const result=await page.evaluate(()=>window.__speech.active.text);assert.match(result,locale==='zh-CN'?/暂不可用/:/unavailable/)
   await page.getByRole('link',{name:locale==='zh-CN'?'首页':'Home',exact:true}).click();await page.getByRole('heading',{name:locale==='zh-CN'?'首页':'Home',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__speech.active.text),result,'page guidance must not interrupt important result');await page.evaluate(()=>window.__finish());assert.match(await page.evaluate(()=>window.__speech.active.text),locale==='zh-CN'?/首页/:/on Home/)
   await page.getByRole('link',{name:locale==='zh-CN'?'进入协助':'Get support',exact:true}).click();await page.getByRole('heading',{name:locale==='zh-CN'?'协助':'Support',exact:true}).waitFor();assert.match(await page.evaluate(()=>window.__speech.calls.at(-1).text),locale==='zh-CN'?/协助页面/:/on Support/)
   await page.getByRole('button',{name:locale==='zh-CN'?'亲友协助':'Trusted helper',exact:true}).click();assert.match(await page.evaluate(()=>window.__speech.active.text),locale==='zh-CN'?/尚未发起呼叫/:/No call was made/);await page.getByRole('button',{name:locale==='zh-CN'?'志愿者帮助':'Volunteer help',exact:true}).click();await page.getByRole('button',{name:locale==='zh-CN'?'志愿者帮助':'Volunteer help',exact:true}).click();await page.evaluate(()=>window.__finish());assert.match(await page.evaluate(()=>window.__speech.active.text),locale==='zh-CN'?/尚未发送请求/:/No request was sent/);await page.evaluate(()=>window.__finish());assert.equal(await page.evaluate(()=>window.__speech.active),null)
   await page.locator('.voice-control').click();assert.equal(await page.evaluate(()=>window.__speech.active),null);assert.equal(await page.evaluate(k=>localStorage.getItem(k),VK),'off')
   assert.equal(await page.locator('video,audio').count(),0)
  }finally{await context.close()}}
 })
 await test('Device adapter state machine: cancellation, retries, failure, late results, result after unsubscribe',async()=>{
  const{context,page}=await session({locale:'en-US'});try{await at(page,'/device','en-US');report.deviceContract=await page.evaluate(async()=>{
   const{DeviceSearchController}=await import('/src/services/deviceFinder.ts');const events=[];let resolve,reject,signal
   const service={available:true,find:s=>{signal=s;return new Promise((yes,no)=>{resolve=yes;reject=no})}}
   const c=new DeviceSearchController(service,(state,id)=>events.push({state,id}));const off=c.subscribe(()=>{});const first=c.start();if(c.state!=='searching')throw Error('not searching');c.cancel();if(!signal.aborted||c.state!=='cancelled')throw Error('not cancelled');resolve('found');await first;if(c.state!=='cancelled')throw Error('late found won')
   const second=c.start();resolve('not-found');await second;if(c.state!=='not-found')throw Error('not-found missing')
   const third=c.start();off();resolve('found');await third;if(c.state!=='found'||events.at(-1).state!=='found')throw Error('unmount dropped result')
   const fourth=c.start();reject(Error('connection'));await fourth;if(c.state!=='error')throw Error('error missing')
   const fifth=c.start();resolve('invalid');await fifth;if(c.state!=='error')throw Error('invalid response accepted');c.dispose();return events
  })}finally{await context.close()}
 })
 await test('Activities add/remove/re-add, preferences, refresh and no fake practice',async()=>{
  for(const locale of ['zh-CN','en-US']){const{context,page}=await session({locale});try{
   await at(page,'/memories',locale);assert.equal(await page.evaluate(k=>localStorage.getItem(k),AK),null);const name=locale==='zh-CN'?'倒水':'Pour water';await page.getByRole('button',{name:locale==='zh-CN'?'添加倒水到常用操作':'Add Pour water to My Activities',exact:true}).click();assert.equal(await page.evaluate(()=>document.activeElement.id),'saved-activities');let store=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),AK);assert.equal(store.items[0].id,'pour-water');assert.equal(store.items[0].source,'user');assert.equal(JSON.stringify(store).includes('position'),false)
   await page.getByRole('radio',{name:locale==='zh-CN'?'详细说明':'Detailed descriptions',exact:true}).check();await page.reload();await page.getByRole('radio',{name:locale==='zh-CN'?'详细说明':'Detailed descriptions',exact:true}).waitFor();assert.equal(await page.getByRole('radio',{name:locale==='zh-CN'?'详细说明':'Detailed descriptions',exact:true}).isChecked(),true)
   await page.getByRole('button',{name:locale==='zh-CN'?'了解倒水操作':'Learn about Pour water',exact:true}).first().click();await page.getByRole('dialog',{name}).waitFor();assert.equal(await page.getByRole('button',{name:/开始练习|Start practice/}).count(),0);await page.keyboard.press('Escape')
   await page.getByRole('button',{name:locale==='zh-CN'?'移除常用操作：倒水':'Remove activity: Pour water',exact:true}).click();assert.equal(await page.evaluate(()=>document.activeElement.id),'saved-activities');store=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),AK);assert.equal(store.items.length,0);await page.getByRole('button',{name:locale==='zh-CN'?'添加倒水到常用操作':'Add Pour water to My Activities',exact:true}).click()
  }finally{await context.close()}}
 })
 await test('Legacy v1/v2 migration preserves originals and removes fixed instructions from active model',async()=>{
  for(const legacy of [[{id:'metro-elevator',name:'Old English',description:'Fixed floor',content:'Turn 60 degrees at old position',icon:'elevator',savedAt:'2026-11-03T00:00:00Z'}],[{id:'metro-elevator',templateId:'metro-elevator',schemaVersion:2,savedAt:'2026-11-03T00:00:00Z'}]]){
   const{context,page}=await session({locale:'zh-CN',legacy});try{await at(page,'/memories','zh-CN');const original=await page.evaluate(k=>localStorage.getItem(k),OLD);await page.getByRole('button',{name:'移除常用操作：电梯按钮辨认'}).waitFor();assert.equal(await page.evaluate(k=>localStorage.getItem(k),AK),null);assert.equal(await page.getByText('Turn 60 degrees at old position',{exact:true}).count(),0);await page.getByRole('radio',{name:'详细说明',exact:true}).check();const data=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),AK);assert.equal(data.items[0].source,'legacy');assert.equal(data.items[0].id,'elevator');assert.equal(data.items[0].addedAt,'2026-11-03T00:00:00Z');assert.equal(JSON.stringify(data).includes('degrees'),false);assert.equal(await page.evaluate(k=>localStorage.getItem(k),OLD),original);await page.getByRole('button',{name:'移除常用操作：电梯按钮辨认'}).click();await page.reload();assert.equal(await page.getByRole('button',{name:'移除常用操作：电梯按钮辨认'}).count(),0)}finally{await context.close()}
  }
 })
 await test('Storage corruption and quota errors preserve data and never claim success',async()=>{
  const{context,page}=await session({locale:'en-US',block:true});try{await at(page,'/memories','en-US');await page.getByRole('button',{name:'Add Pour water to My Activities',exact:true}).click();await page.locator('.action-notice').filter({hasText:'Changes could not be saved'}).waitFor();assert.equal(await page.evaluate(k=>localStorage.getItem(k),AK),null)}finally{await context.close()}
  const s=await session({locale:'zh-CN'});try{await at(s.page,'/memories','zh-CN');await s.page.evaluate(k=>localStorage.setItem(k,'broken'),AK);await s.page.reload();await s.page.getByText('无法读取常用操作。原有数据已保留，请检查浏览器存储后重试。').first().waitFor();await s.page.getByRole('radio',{name:'详细说明',exact:true}).click();assert.equal(await s.page.getByRole('radio',{name:'简明说明',exact:true}).isChecked(),true);assert.equal(await s.page.evaluate(k=>localStorage.getItem(k),AK),'broken')}finally{await s.context.close()}
 })
 await test('Voice rejection, missing voices, delayed voices, timeout and retry require user activation',async()=>{
  const{context,page}=await session({locale:'en-US'});try{
   await at(page,'/support','en-US');await page.evaluate(()=>window.__speech.reject=true);await page.locator('.voice-control').click();await page.getByText('Speech could not play.',{exact:false}).first().waitFor();const calls=await page.evaluate(()=>window.__speech.calls.length);await page.waitForTimeout(300);assert.equal(await page.evaluate(()=>window.__speech.calls.length),calls);assert.equal(await page.locator('.voice-control').getAttribute('aria-pressed'),'false')
   await page.evaluate(()=>{window.__speech.reject=false;window.__speech.voices=[{name:'French',lang:'fr-FR'}]});await page.locator('.voice-control').click();await page.getByText('No voice is available for this language.',{exact:false}).first().waitFor();await page.evaluate(()=>{window.__speech.voices=[{name:'English',lang:'en-US'}];window.__voices()});assert.equal(await page.evaluate(()=>window.__speech.calls.length),calls)
   await page.locator('.voice-control').click();assert.equal(await page.locator('.voice-control').getAttribute('aria-pressed'),'true');await page.locator('.voice-control').click();await page.evaluate(()=>window.__speech.noStart=true);await page.locator('.voice-control').click();await page.waitForTimeout(10200);await page.getByText('Speech could not play.',{exact:false}).first().waitFor();assert.equal(await page.evaluate(()=>window.__speech.active),null)
  }finally{await context.close()}
 })
 await test('Language switch, persisted mode, keyboard/dialog focus, active translation and touch sizing',async()=>{
  const{context,page}=await session({locale:'zh-CN',context:{viewport:{width:320,height:640},isMobile:true,hasTouch:true}});try{
   await at(page,'/device','zh-CN');await page.locator('.voice-control').tap();await page.getByRole('button',{name:'语言与语音',exact:true}).tap();const dialog=page.getByRole('dialog');await dialog.waitFor();await dialog.getByRole('radio',{name:/^English English$/}).check();await page.waitForFunction(()=>document.documentElement.lang==='en-US');assert.equal(await dialog.getByRole('radio',{name:/^English English$/}).isChecked(),true);assert.equal(await page.evaluate(()=>document.activeElement.value),'en-US');assert.equal(await page.locator('.voice-control').getAttribute('aria-pressed'),'true');assert.equal(await page.evaluate(()=>window.__speech.calls.at(-1).lang),'en-US')
   await page.evaluate(()=>document.documentElement.style.fontSize='200%');assert.deepEqual(await measure(page,'en-US'),[]);await page.screenshot({path:path.join(output,'screenshots','language-dialog-large.png'),fullPage:false});await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Language & voice')
   await page.getByRole('link',{name:'My Activities',exact:true}).click();await page.getByRole('heading',{name:'My Activities',exact:true}).waitFor();assert.equal(await page.evaluate(()=>document.activeElement.tagName),'H1');await page.getByRole('button',{name:'Learn about Pour water',exact:true}).click();await page.getByRole('dialog').waitFor();for(let i=0;i<4;i++){await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>!!document.activeElement.closest('dialog')),true)}await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Learn about Pour water')
  }finally{await context.close()}
 })
 await test('Transport fixture only in test browser: visible Loading/Cancel/Retry and async result after route change',async()=>{
  const{context,page}=await session({locale:'en-US'});try{
   await page.route('**/src/services/deviceFinder.ts*',async route=>{
    const response=await route.fetch(),body=await response.text()
    await route.fulfill({response,body:body+'\nunavailableDeviceService.find = signal => new Promise(resolve => { window.__completeDevice = resolve; });\n'})
   })
   await at(page,'/device','en-US');await page.locator('.voice-control').click();await page.locator('.find-primary').click();await page.getByRole('button',{name:'Cancel search',exact:true}).waitFor();assert.match(await page.locator('#find-status').innerText(),/Searching/);await page.getByRole('button',{name:'Cancel search',exact:true}).click();await page.evaluate(()=>window.__completeDevice('found'));assert.match(await page.locator('#find-status').innerText(),/cancelled/)
   await page.getByRole('button',{name:'Search again',exact:true}).click();await page.getByRole('link',{name:'Home',exact:true}).click();await page.getByRole('heading',{name:'Home',exact:true}).waitFor();await page.evaluate(()=>window.__completeDevice('not-found'));await page.locator('.action-notice').filter({hasText:'Device not found'}).waitFor();await page.evaluate(()=>window.__finish());assert.match(await page.evaluate(()=>window.__speech.active.text),/Device not found/)
   await page.getByRole('link',{name:'Find Device',exact:true}).click();await page.getByRole('heading',{name:'Device',exact:true}).waitFor();assert.match(await page.locator('#find-status').innerText(),/Device not found/)
  }finally{await context.close()}
 })
 await test('Unsupported speech and stale callbacks retain text/SR access without autoplay retries',async()=>{
  const{context,page}=await session({locale:'en-US'});try{
   await at(page,'/home','en-US');await page.locator('.voice-control').click();await page.evaluate(()=>window.__oldEnd=window.__speech.active.onend);await page.locator('.voice-control').click();const count=await page.evaluate(()=>window.__speech.calls.length);await page.evaluate(()=>window.__oldEnd());assert.equal(await page.evaluate(()=>window.__speech.calls.length),count)
   await context.addInitScript(()=>{delete window.speechSynthesis;delete window.SpeechSynthesisUtterance});await page.reload();await page.locator('.voice-control').click();await page.getByText('This browser does not support website speech.',{exact:false}).waitFor();assert.equal(await page.locator('.voice-control').getAttribute('aria-pressed'),'false');await page.getByRole('link',{name:'Get support',exact:true}).click();await page.getByRole('heading',{name:'Support',exact:true}).waitFor()
  }finally{await context.close()}
 })
 assert.deepEqual(report.runtimeErrors,[])
}
main().catch(e=>{report.fatal=e.stack;console.error(e);process.exitCode=1}).finally(async()=>{if(browser)await browser.close();await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2));if(report.fatal||report.tests.some(t=>t.status==='failed')||report.runtimeErrors.length)process.exitCode=1;console.log('Report:',path.join(output,'report.json'))})



