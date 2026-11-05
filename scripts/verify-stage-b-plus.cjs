const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const moduleRoot = process.env.RINGO_QA_MODULES || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const { chromium, firefox, webkit } = require(path.join(moduleRoot, 'playwright'))
const url = process.env.RINGO_QA_URL || 'http://127.0.0.1:5181'
const channel = process.env.RINGO_QA_BROWSER || 'chrome'
const output = path.resolve(__dirname, '../artifacts/stage-b-plus', channel)
const languageKey = 'ringo.language.v1', memoryKey = 'ringo.demo.memories.v1'
const routes = ['/', '/home', '/device', '/support', '/trusted', '/memories', '/language']
const report = { generatedAt: new Date().toISOString(), channel, tests: [], layout: [], runtimeErrors: [], browsers: {} }
let browser
async function test(name, fn) {
  try { await fn(); report.tests.push({ name, status: 'passed' }); console.log('PASS', name) }
  catch (error) { report.tests.push({ name, status: 'failed', error: error.stack }); console.error('FAIL', name, error.message) }
}
async function session(options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', ...options.context })
  await context.addInitScript(({locale, legacy, blockLanguageRead, blockLanguageWrite, blockMemory}) => {
    if (!/^https?:$/.test(location.protocol)) return
    const originalGet=Storage.prototype.getItem, originalSet=Storage.prototype.setItem
    if(!originalGet.call(localStorage,'ringo.qa.seeded')) {
      if(locale!==undefined)originalSet.call(localStorage,'ringo.language.v1',locale)
      if(legacy)originalSet.call(localStorage,'ringo.demo.memories.v1',JSON.stringify(legacy))
      originalSet.call(localStorage,'ringo.qa.seeded','1')
    }
    Storage.prototype.getItem=function(key){if((key==='ringo.language.v1'&&blockLanguageRead)||(key==='ringo.demo.memories.v1'&&blockMemory))throw new DOMException('Blocked','SecurityError');return originalGet.call(this,key)}
    Storage.prototype.setItem=function(key,value){if((key==='ringo.language.v1'&&blockLanguageWrite)||(key==='ringo.demo.memories.v1'&&blockMemory))throw new DOMException('Full','QuotaExceededError');return originalSet.call(this,key,value)}
    window.__speech={calls:[],active:null,cancels:0,noStart:false,voices:[
      {name:'English US',lang:'en-US',localService:true},{name:'English US Natural',lang:'en-US',localService:true},
      {name:'Chinese Natural',lang:'zh-CN',localService:true},{name:'French',lang:'fr-FR',localService:true},
    ]}
    const listeners=new Set()
    Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{constructor(text){this.text=text}}})
    Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
      getVoices:()=>window.__speech.voices,
      addEventListener:(event,fn)=>{if(event==='voiceschanged')listeners.add(fn)},
      removeEventListener:(event,fn)=>listeners.delete(fn),
      cancel:()=>{window.__speech.active=null;window.__speech.cancels++},
      speak:u=>{if(window.__speech.active)throw new Error('Overlapping speech');window.__speech.active=u;window.__speech.calls.push({text:u.text,lang:u.lang,voice:u.voice?.name,voiceLang:u.voice?.lang});if(!window.__speech.noStart)u.onstart?.()},
    }})
    window.__voicesChanged=()=>{for(const fn of listeners)fn()}
  }, options)
  context.on('page', page=>page.on('pageerror',error=>report.runtimeErrors.push(error.message)))
  const page=await context.newPage()
  page.setDefaultTimeout(10000)
  return {context,page}
}
async function at(page, route, locale) {
  await page.goto(url+route)
  await page.waitForFunction(expected=>document.documentElement.lang===expected&&!!document.querySelector('h1'),locale)
}
async function setLanguage(page, locale) {
  await page.getByRole('button',{name:/^(其他设置|Other settings)$/}).click()
  const radio=page.getByRole('dialog').getByRole('radio',{name:locale==='zh-CN'?/简体中文/:/^English English$/})
  await radio.check()
  await page.waitForFunction(expected=>document.documentElement.lang===expected,locale)
  assert.equal(await radio.isChecked(),true)
  assert.equal(await radio.evaluate(e=>document.activeElement===e),true)
  await page.getByRole('dialog').getByRole('button',{name:/^(关闭|Close)$/}).click()
}
async function measure(page, locale) {
  return page.evaluate(locale=>{
    const issues=[],width=document.documentElement.clientWidth
    if(document.documentElement.scrollWidth>width+1)issues.push('horizontal overflow')
    if(document.documentElement.lang!==locale)issues.push('wrong document language')
    if(document.querySelectorAll('h1').length!==1)issues.push('expected one page heading')
    const visible=e=>e.getClientRects().length&&getComputedStyle(e).visibility!=='hidden'&&!e.closest('.sr-only')
    for(const e of document.querySelectorAll('button,a:not(.skip-link),select')){
      if(!visible(e))continue
      const r=e.getBoundingClientRect()
      if(r.width<43.5||r.height<43.5)issues.push('small control: '+e.textContent.trim())
      if(r.left<-.5||r.right>width+.5||e.scrollWidth>e.clientWidth+1)issues.push('control overflow: '+e.textContent.trim())
      if(!e.getAttribute('aria-label')&&!e.textContent.trim())issues.push('unnamed control')
    }
    for(const e of document.querySelectorAll('h1,h2,h3,p,.profile-copy,.memory-copy')){
      if(visible(e)&&!e.classList.contains('sr-only')&&e.scrollWidth>e.clientWidth+1)issues.push('text overflow: '+e.textContent.trim())
    }
    const walker=document.createTreeWalker(document.querySelector('.app-shell'),NodeFilter.SHOW_TEXT)
    let node
    while(node=walker.nextNode()){
      const e=node.parentElement,text=node.textContent.trim(),lang=e.closest('[lang]')?.lang||locale
      if(!text||e.closest('script,style,svg')||!visible(e))continue
      if(locale==='zh-CN'&&lang!=='en-US'&&/[A-Za-z]{2,}/.test(text.replaceAll('Ringo','')))issues.push('English text in Chinese UI: '+text)
      if(locale==='en-US'&&lang!=='zh-CN'&&/[\u4e00-\u9fff]/.test(text))issues.push('Chinese text in English UI: '+text)
    }
    if(locale==='zh-CN')for(const e of document.querySelectorAll('[aria-label]')){
      if(/[A-Za-z]{2,}/.test(e.getAttribute('aria-label').replaceAll('Ringo','')))issues.push('untranslated accessible name: '+e.getAttribute('aria-label'))
    }
    return issues
  },locale)
}
async function main(){
  await fs.mkdir(path.join(output,'screenshots'),{recursive:true})
  browser=await chromium.launch({channel,headless:true})
  report.browsers[channel]=await browser.version()
  for(const [name,type]of Object.entries({firefox,webkit})){
    try{const b=await type.launch({headless:true});report.browsers[name]='available';await b.close()}catch{report.browsers[name]='not installed; not tested'}
  }
  await test('First visit chooses Chinese by default; Chinese and English Continue; returning language preselection',async()=>{
    for(const locale of ['zh-CN','en-US']){
      const {context,page}=await session()
      try{
        await page.goto(url+'/')
        await page.waitForURL('**/language')
        await page.getByRole('radio',{name:/简体中文/}).waitFor()
        assert.equal(await page.getByRole('radio',{name:/简体中文/}).isChecked(),true)
        assert.equal(await page.getByRole('button',{name:'继续',exact:true}).count(),1)
        if(locale==='en-US')await page.getByRole('radio',{name:/^English English$/}).check()
        await page.getByRole('button',{name:locale==='zh-CN'?'继续':'Continue',exact:true}).click()
        await page.waitForFunction(locale=>document.documentElement.lang===locale&&document.querySelector('h1')?.textContent===(locale==='zh-CN'?'欢迎使用 Ringo':'Welcome to Ringo'),locale)
        assert.equal(await page.evaluate(key=>localStorage.getItem(key),languageKey),locale)
        await page.reload();await page.getByRole('heading',{name:locale==='zh-CN'?'欢迎使用 Ringo':'Welcome to Ringo',exact:true}).waitFor()
        assert.equal(new URL(page.url()).pathname,'/')
        const other=await context.newPage();await other.goto(url+'/');await other.getByRole('heading',{name:locale==='zh-CN'?'欢迎使用 Ringo':'Welcome to Ringo',exact:true}).waitFor();await other.close()
        await at(page,'/language',locale)
        assert.equal(await page.getByRole('radio',{name:locale==='zh-CN'?/简体中文/:/^English English$/}).isChecked(),true)
        await page.getByRole('button',{name:locale==='zh-CN'?'继续':'Continue',exact:true}).click()
        await page.getByRole('radio',{name:locale==='zh-CN'?'我是亲友协助者':'I am a trusted helper'}).check()
        await page.getByRole('button',{name:locale==='zh-CN'?'继续':'Continue',exact:true}).click()
        await page.getByRole('button',{name:locale==='zh-CN'?'设置':'Settings',exact:true}).click()
        const next=locale==='zh-CN'?'en-US':'zh-CN'
        await page.getByRole('dialog').getByRole('radio',{name:next==='zh-CN'?/简体中文/:/^English English$/}).check()
        await page.getByRole('dialog').getByRole('button',{name:next==='zh-CN'?'关闭':'Close',exact:true}).click()
        await page.goBack()
        await page.getByRole('heading',{name:next==='zh-CN'?'欢迎使用 Ringo':'Welcome to Ringo'}).waitFor()
        assert.equal(await page.getByRole('radio',{name:next==='zh-CN'?'我是亲友协助者':'I am a trusted helper'}).isChecked(),true)
      }finally{await context.close()}
    }
  })
  await test('Both dictionaries cover all keys and placeholders; runtime fallback works',async()=>{
    const {context,page}=await session({locale:'zh-CN'})
    try{
      await at(page,'/','zh-CN')
      report.dictionary=await page.evaluate(async()=>{
        const en=(await import('/src/i18n/en-US.ts')).default,zh=(await import('/src/i18n/zh-CN.ts')).default
        const keys=Object.keys(en),missing=keys.filter(k=>!zh[k]),extra=Object.keys(zh).filter(k=>!en[k])
        const placeholders=text=>[...text.matchAll(/\{(\w+)\}/g)].map(m=>m[1]).sort().join(',')
        const mismatch=keys.filter(k=>placeholders(en[k])!==placeholders(zh[k]))
        const {translate}=await import('/src/i18n/index.tsx')
        const fallback=translate('missing-locale','common.close')
        return {keys:keys.length,missing,extra,mismatch,fallback,unknownKey:translate('zh-CN','missing.test.key')}
      })
      assert.deepEqual(report.dictionary.missing,[]);assert.deepEqual(report.dictionary.extra,[]);assert.deepEqual(report.dictionary.mismatch,[])
      assert.equal(report.dictionary.fallback,'Close');assert.equal(report.dictionary.unknownKey,'missing.test.key')
    }finally{await context.close()}
  })
  await test('Seven pages in both languages; narrow, desktop, landscape and 200% text reflow; no untranslated text or labels',async()=>{
    for(const locale of ['zh-CN','en-US']){
      const {context,page}=await session({locale})
      try{
        for(const width of [320,360,390,412,480,1024])for(const route of routes){
          await page.setViewportSize({width,height:844});await at(page,route,locale)
          const issues=await measure(page,locale);report.layout.push({locale,width,route,textScale:'100%',issues})
          if(width===390)await page.screenshot({path:path.join(output,'screenshots',locale+'-'+(route==='/'?'welcome':route.slice(1))+'.png'),fullPage:true})
        }
        for(const width of [320,390])for(const route of routes){
          await page.setViewportSize({width,height:844});await at(page,route,locale);await page.evaluate(()=>document.documentElement.style.fontSize='200%')
          report.layout.push({locale,width,route,textScale:'200% root font, not physical browser zoom',issues:await measure(page,locale)})
        }
        await page.setViewportSize({width:844,height:390})
        for(const route of routes){await at(page,route,locale);report.layout.push({locale,width:844,route,textScale:'100% landscape',issues:await measure(page,locale)})}
      }finally{await context.close()}
    }
    assert.deepEqual(report.layout.filter(row=>row.issues.length),[])
  })
  await test('Changing language in settings preserves search result, outcome, progress and focus without reload',async()=>{
    const {context,page}=await session({locale:'zh-CN'})
    try{
      await at(page,'/device','zh-CN');await page.evaluate(()=>window.__documentMarker='same document')
      await page.getByLabel('选择演示查找结果').selectOption('error');await page.getByRole('button',{name:'查找设备',exact:true}).click()
      await page.locator('.search-panel [role=status]').filter({hasText:'未找到演示设备'}).waitFor()
      await setLanguage(page,'en-US')
      assert.equal(await page.getByLabel('Demo search outcome').inputValue(),'error')
      assert.match(await page.locator('.search-panel [role=status]').innerText(),/Device not found/)
      assert.equal(await page.evaluate(()=>window.__documentMarker),'same document')
      assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Other settings')
      await page.getByLabel('Demo search outcome').selectOption('success');await page.getByRole('button',{name:'Try again',exact:true}).click()
      await setLanguage(page,'zh-CN')
      await page.locator('.search-panel [role=status]').filter({hasText:'已找到演示设备'}).waitFor()
      assert.equal(await page.getByLabel('选择演示查找结果').inputValue(),'success')
      await page.getByRole('button',{name:'重新查找',exact:true}).click();await page.getByRole('button',{name:'取消查找',exact:true}).click()
      await setLanguage(page,'en-US');assert.match(await page.locator('.search-panel [role=status]').innerText(),/Search cancelled/)
    }finally{await context.close()}
  })
  await test('Legacy Stage B memory localizes without overwriting; new saves are neutral and survive refresh',async()=>{
    const legacy=[{id:'metro-elevator',name:'Metro accessible elevator',description:'Elevator button layout · Guided action',content:'Legacy English routine',icon:'elevator',savedAt:'2026-11-03T00:00:00.000Z'}]
    const {context,page}=await session({locale:'zh-CN',legacy})
    try{
      await at(page,'/memories','zh-CN')
      const original=await page.evaluate(key=>localStorage.getItem(key),memoryKey)
      await page.getByRole('button',{name:'查看记忆：地铁无障碍电梯'}).click()
      assert.equal(await page.getByRole('dialog').getByText('Legacy English routine').count(),0)
      await page.keyboard.press('Escape')
      const switcher=await context.newPage();await switcher.goto(url+'/device');await setLanguage(switcher,'en-US')
      await page.getByRole('button',{name:'View memory: Metro accessible elevator'}).waitFor()
      assert.equal(await page.evaluate(key=>localStorage.getItem(key),memoryKey),original)
      await page.getByRole('button',{name:'Review suggestion'}).click();await page.getByRole('button',{name:'Save suggested memory'}).click()
      await page.locator('main [role=status]').filter({hasText:'already saved'}).waitFor()
      assert.equal(await page.evaluate(key=>localStorage.getItem(key),memoryKey),original)
      await switcher.close()
      await page.evaluate(key=>localStorage.removeItem(key),memoryKey);await page.reload()
      await page.getByRole('button',{name:'Review suggestion'}).click();await page.keyboard.press('Escape')
      assert.equal(await page.evaluate(key=>localStorage.getItem(key),memoryKey),null)
      await page.getByRole('button',{name:'Run repeated-task demo'}).click();await page.locator('main [role=status]').filter({hasText:'Three successful'}).waitFor()
      await page.getByRole('button',{name:'Review suggestion'}).click();await page.getByRole('button',{name:'Save suggested memory'}).click()
      const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),memoryKey)
      assert.equal(saved.length,1);assert.equal(saved[0].schemaVersion,2);assert.equal(saved[0].name,undefined);assert.equal(saved[0].content,undefined)
      await page.reload();await page.getByRole('button',{name:'View memory: Metro accessible elevator'}).waitFor()
    }finally{await context.close()}
  })
  await test('Cross-tab language switch updates open modal, role, request empty state and existing toast',async()=>{
    const {context,page}=await session({locale:'zh-CN'})
    try{
      await at(page,'/','zh-CN');await page.getByRole('radio',{name:'我是亲友协助者'}).check()
      const switcher=await context.newPage();await switcher.goto(url+'/device');await setLanguage(switcher,'en-US')
      assert.equal(await page.getByRole('radio',{name:'I am a trusted helper'}).isChecked(),true)
      await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Decline',exact:true}).click()
      await page.getByRole('button',{name:'Settings',exact:true}).click();await page.getByRole('dialog').getByRole('radio',{name:/简体中文/}).check();await page.getByRole('dialog').getByRole('button',{name:'关闭',exact:true}).click()
      await page.getByText('暂无待处理的请求。',{exact:true}).waitFor()
      await page.getByRole('button',{name:'呼叫杰米，仅为演示'}).click()
      await setLanguage(switcher,'en-US');await page.locator('.demo-notice [role=status]').filter({hasText:'Calling Jamie'}).waitFor()
      await at(page,'/memories','en-US');await page.getByRole('button',{name:'Review suggestion'}).click()
      await page.getByRole('button',{name:'Read memory suggestion in English'}).click()
      await setLanguage(switcher,'zh-CN')
      await page.getByRole('dialog',{name:'保存这条记忆？'}).waitFor()
      assert.equal(await page.evaluate(()=>window.__speech.active),null)
      assert.equal(await page.getByRole('button',{name:'保存这条记忆建议'}).count(),1)
      await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'查看并确认')
      await switcher.close()
    }finally{await context.close()}
  })
  await test('Speech uses the selected language, same-language voices, stop/no overlap; missing voice and asynchronous list recover',async()=>{
    for(const locale of ['zh-CN','en-US']){
      const {context,page}=await session({locale})
      try{
        await at(page,'/device',locale)
        const read=()=>page.getByRole('button',{name:locale==='zh-CN'?'朗读页面摘要，使用中文':'Read page summary in English'})
        await read().click()
        let call=await page.evaluate(()=>window.__speech.calls.at(-1))
        assert.equal(call.lang,locale);assert.equal(call.voiceLang,locale);assert.match(call.text,locale==='zh-CN'?/设备页/:/Demo profile/)
        await page.getByRole('button',{name:locale==='zh-CN'?'停止朗读页面摘要':'Stop reading page summary'}).click();assert.equal(await page.evaluate(()=>window.__speech.active),null)
        const searchRead=page.getByRole('button',{name:locale==='zh-CN'?'朗读设备查找状态，使用中文':'Read device search status in English'})
        await read().click();await searchRead.click();assert.equal(await page.getByRole('button',{name:locale==='zh-CN'?/^停止朗读/:/^Stop reading/}).count(),1)
        await page.evaluate(()=>{window.__speech.voices=[{name:'French',lang:'fr-FR'}]})
        await read().click()
        await page.locator('.speech-feedback [role=status]').filter({hasText:locale==='zh-CN'?'没有可用的中文语音':'English voice is not available'}).waitFor()
        assert.equal(await page.evaluate(()=>window.__speech.active),null)
        const count=await page.evaluate(()=>window.__speech.calls.length)
        await page.evaluate(locale=>{window.__speech.voices=[{name:'Loaded',lang:locale,localService:true}];window.__voicesChanged()},locale)
        assert.equal(await page.evaluate(()=>window.__speech.calls.length),count,'voiceschanged must not automatically start speech')
        await read().click();assert.equal(await page.evaluate(()=>window.__speech.calls.at(-1).voice),'Loaded')
        await page.getByRole('link',{name:locale==='zh-CN'?'协助':'Support',exact:true}).click();await page.getByRole('heading',{name:locale==='zh-CN'?'协助':'Support',exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__speech.active),null)
      }finally{await context.close()}
    }
  })
  await test('Chinese/English storage errors, speech errors and placeholder feedback are fully translated',async()=>{
    for(const locale of ['zh-CN','en-US']){
      const {context,page}=await session({locale,blockMemory:true})
      try{
        await at(page,'/memories',locale)
        await page.locator('main [role=status]').filter({hasText:locale==='zh-CN'?'无法读取':'could not be read'}).waitFor()
        await page.getByRole('button',{name:locale==='zh-CN'?'查看并确认':'Review suggestion'}).click()
        await page.getByRole('button',{name:locale==='zh-CN'?'保存这条记忆建议':'Save suggested memory'}).click()
        await page.locator('dialog .inline-status').filter({hasText:locale==='zh-CN'?'记忆未能保存':'could not be saved'}).waitFor()
        assert.deepEqual(await measure(page,locale),[])
        await page.getByRole('button',{name:locale==='zh-CN'?'取消保存记忆建议':'Cancel memory suggestion'}).click()
        await at(page,'/support',locale)
        for(const name of locale==='zh-CN'?['开启预览','麦克风关闭，当前为演示控件','亲友协助','志愿者协助']:['Start preview','Microphone off. Demo control','Trusted helper','Volunteer']){
          await page.getByRole('button',{name,exact:true}).click();assert.deepEqual(await measure(page,locale),[])
          assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
        }
        await page.getByRole('button',{name:locale==='zh-CN'?'朗读页面摘要，使用中文':'Read page summary in English'}).click()
        await page.evaluate(()=>window.__speech.active.onerror({error:'synthesis-failed'}))
        await page.locator('.speech-feedback [role=status]').filter({hasText:locale==='zh-CN'?'朗读未能启动':'could not start'}).waitFor()
      }finally{await context.close()}
    }
  })
  await test('Invalid or blocked language storage degrades without losing current language or touching memories',async()=>{
    const {context,page}=await session({locale:'invalid',blockLanguageWrite:true})
    try{
      await page.goto(url+'/');await page.waitForURL('**/language')
      await page.locator('.language-storage-status').filter({hasText:'无法读取'}).waitFor()
      await page.getByRole('radio',{name:/^English English$/}).check();await page.getByRole('button',{name:'Continue',exact:true}).click()
      await page.getByRole('heading',{name:'Welcome to Ringo'}).waitFor()
      await page.locator('.language-storage-status').filter({hasText:'could not be saved'}).waitFor()
      assert.equal(await page.evaluate(()=>document.documentElement.lang),'en-US')
      await page.reload();await page.waitForURL('**/language')
    }finally{await context.close()}
    const blocked=await session({blockLanguageRead:true})
    try{await blocked.page.goto(url+'/');await blocked.page.waitForURL('**/language');await blocked.page.getByRole('radio',{name:/简体中文/}).waitFor()}finally{await blocked.context.close()}
  })
  await test('Language selection/settings support keyboard, touch, focus restoration and accessible checked state',async()=>{
    const {context,page}=await session({context:{viewport:{width:320,height:640},isMobile:true,hasTouch:true}})
    try{
      await page.goto(url+'/');await page.waitForURL('**/language');await page.waitForFunction(()=>document.activeElement.tagName==='H1')
      await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.value),'zh-CN')
      await page.keyboard.press('ArrowDown');assert.equal(await page.getByRole('radio',{name:/^English English$/}).isChecked(),true)
      await page.keyboard.press('Tab');await page.keyboard.press('Enter');await page.getByRole('heading',{name:'Welcome to Ringo'}).waitFor()
      await at(page,'/device','en-US');await page.getByRole('button',{name:'Other settings'}).tap()
      const dialog=page.getByRole('dialog');await dialog.waitFor()
      await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Close')
      await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.value),'en-US')
      await page.keyboard.press('ArrowUp');await page.waitForFunction(()=>document.documentElement.lang==='zh-CN')
      assert.equal(await page.evaluate(()=>document.activeElement.value),'zh-CN')
      await page.evaluate(()=>document.documentElement.style.fontSize='200%')
      assert.deepEqual(await measure(page,'zh-CN'),[])
      await page.screenshot({path:path.join(output,'screenshots','language-settings-large-text.png'),fullPage:false})
      await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>document.activeElement.textContent),'其他设置')
    }finally{await context.close()}
  })
  await test('Native bilingual speech API smoke check; no acoustic or real phone validation',async()=>{
    const context=await browser.newContext();const page=await context.newPage()
    try{
      await page.goto(url+'/');report.nativeSpeech=[]
      for(const locale of ['zh-CN','en-US']){
        await page.evaluate(({key,locale})=>localStorage.setItem(key,locale),{key:languageKey,locale});await at(page,'/home',locale)
        await page.getByRole('button',{name:locale==='zh-CN'?'朗读页面摘要，使用中文':'Read page summary in English'}).click();await page.waitForTimeout(400)
        report.nativeSpeech.push(await page.evaluate(locale=>({locale,supported:'speechSynthesis'in window,voices:window.speechSynthesis?.getVoices().map(v=>({name:v.name,lang:v.lang})),feedback:document.querySelector('.speech-feedback').textContent}),locale))
        const stop=page.getByRole('button',{name:locale==='zh-CN'?'停止朗读页面摘要':'Stop reading page summary'});if(await stop.count())await stop.click()
      }
    }finally{await context.close()}
  })
  assert.deepEqual(report.runtimeErrors,[])
}
main().catch(error=>{report.fatal=error.stack;console.error(error);process.exitCode=1}).finally(async()=>{
  if(browser)await browser.close()
  await fs.mkdir(output,{recursive:true});await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2))
  if(report.fatal||report.runtimeErrors.length||report.tests.some(row=>row.status==='failed'))process.exitCode=1
  console.log('Report:',path.join(output,'report.json'))
})
