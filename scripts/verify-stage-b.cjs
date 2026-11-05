const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const modules = process.env.RINGO_QA_MODULES || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const { chromium, firefox, webkit } = require(path.join(modules, 'playwright'))
const url = process.env.RINGO_QA_URL || 'http://127.0.0.1:5181'
const channel = process.env.RINGO_QA_BROWSER || 'chrome'
const output = path.resolve(__dirname, '../artifacts/stage-b-plus/regression', channel === 'chrome' ? '' : channel)
const routes = ['/', '/home', '/device', '/support', '/trusted', '/memories']
const report = { generatedAt: new Date().toISOString(), browserAvailability: {}, tests: [], layout: [], contrast: [], runtimeErrors: [] }
const key = 'ringo.demo.memories.v1'
let browser

async function test(name, fn) {
  try { await fn(); report.tests.push({ name, status: 'passed' }); console.log('PASS', name) }
  catch (e) { report.tests.push({ name, status: 'failed', error: e.message }); console.error('FAIL', name, e.message) }
}
function speechMock() {
  if (!/^https?:$/.test(location.protocol)) return
  localStorage.setItem('ringo.language.v1', 'en-US')
  window.__speech = { calls: [], cancels: 0, active: null, voices: [{name:'English US',lang:'en-US',localService:true}], maxActive: 0 }
  const listeners = new Set()
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: class { constructor(text) { this.text = text; this.lang = ''; } } })
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
    getVoices: () => window.__speech.voices,
    addEventListener: (name, cb) => { if (name === 'voiceschanged') listeners.add(cb) },
    removeEventListener: (name, cb) => listeners.delete(cb),
    speak: u => { const s = window.__speech; if (s.active) throw new Error('overlapping speech'); s.calls.push({ text: u.text, lang: u.lang, voice: u.voice?.name }); s.active = u; s.maxActive = Math.max(s.maxActive, 1); if (!s.noStart) u.onstart?.() },
    cancel: () => { window.__speech.cancels++; window.__speech.active = null },
  } })
  window.__loadVoices = () => { window.__speech.voices = [
    { name: 'Other', lang: 'fr-FR', localService: true },
    { name: 'English UK Natural', lang: 'en-GB', localService: true },
    { name: 'English US', lang: 'en-US', localService: true },
    { name: 'English US Natural', lang: 'en-US', localService: true },
  ]; for (const cb of listeners) cb() }
}
async function newPage(init = speechMock) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  await context.addInitScript(() => { try { localStorage.setItem('ringo.language.v1', 'en-US') } catch {} })
  if (init) await context.addInitScript(init)
  const page = await context.newPage()
  page.on('pageerror', e => report.runtimeErrors.push(e.message))
  return { context, page }
}
async function visibleText(page, selector, pattern) { await page.locator(selector).filter({ hasText: pattern }).first().waitFor() }
async function layoutCheck(page) {
  return page.evaluate(() => {
    const issues = [], width = document.documentElement.clientWidth
    if (document.documentElement.scrollWidth > width + 1) issues.push('horizontal document overflow')
    const visible = e => {const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'&&e.getClientRects().length&&!e.closest('.sr-only')}
    for (const e of document.querySelectorAll('button,a:not(.skip-link),select')) {
      if(!visible(e))continue
      const r=e.getBoundingClientRect()
      if(r.width<43.5||r.height<43.5)issues.push(`small target: ${e.textContent.trim()} (${r.width}x${r.height})`)
      if(r.left<-.5||r.right>width+.5)issues.push(`outside viewport: ${e.textContent.trim()}`)
      if(e.scrollWidth>e.clientWidth+1)issues.push(`control overflow: ${e.textContent.trim()}`)
    }
    for (const e of document.querySelectorAll('h1,h2,h3,p,.profile-copy,.memory-copy')) {
      if(!visible(e)||e.classList.contains('sr-only'))continue
      if(e.scrollWidth>e.clientWidth+1)issues.push(`text overflow: ${e.textContent.trim()}`)
    }
    if(document.querySelectorAll('h1').length!==1)issues.push('expected one h1')
    if(document.documentElement.lang!=='en-US')issues.push('language is not en')
    const text=document.querySelector('.app-shell').textContent
    if(/[\u4e00-\u9fff]/.test(text))issues.push('non-English UI')
    return issues
  })
}
async function main() {
  await fs.mkdir(path.join(output, 'screenshots'), { recursive: true })
  browser = await chromium.launch({ channel, headless: true })
  report.browserAvailability[channel] = await browser.version()
  for (const [name, type] of Object.entries({ firefox, webkit })) {
    try {const b=await type.launch({headless:true});report.browserAvailability[name]='available';await b.close()}
    catch(e){report.browserAvailability[name]='not installed: '+e.message.split('\n')[0]}
  }
  const { page, context } = await newPage()
  await test('Six routes, 320–480px and desktop, plus 200% text at 320/390px', async () => {
    for (const width of [320,360,390,412,480,1024]) {
      await page.setViewportSize({ width, height: 844 })
      for (const route of routes) {
        const response=await page.goto(url+route);assert.equal(response.status(),200)
        await page.evaluate(()=>document.fonts.ready)
        const issues=await layoutCheck(page)
        report.layout.push({width,textScale:'100%',route,issues})
        if(width===390)await page.screenshot({path:path.join(output,'screenshots',(route==='/'?'welcome':route.slice(1))+'.png'),fullPage:true})
      }
    }
    for (const width of [320,390]) {
      await page.setViewportSize({width,height:844})
      for(const route of routes){
        await page.goto(url+route)
        await page.evaluate(()=>document.documentElement.style.fontSize='200%')
        report.layout.push({width,textScale:'200% root text (not physical browser zoom)',route,issues:await layoutCheck(page)})
        if(width===320)await page.screenshot({path:path.join(output,'screenshots','large-text-'+(route==='/'?'welcome':route.slice(1))+'.png'),fullPage:true})
      }
    }
    assert.deepEqual(report.layout.filter(r=>r.issues.length),[])
  })
  await page.setViewportSize({width:390,height:844})
  await test('Role selection, six-page navigation and route title/focus', async () => {
    await page.goto(url+'/')
    await page.getByRole('radio',{name:'I am a trusted helper'}).check()
    await page.getByRole('button',{name:'Continue',exact:true}).click()
    await page.waitForURL('**/trusted')
    await page.waitForFunction(()=>document.title.includes('Trusted connection') && document.activeElement.textContent==='Trusted connection')
    assert.match(await page.title(),/Trusted connection/)
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Trusted connection')
    await page.goto(url+'/home')
    await page.getByRole('link',{name:'Device',exact:true}).click()
    await page.getByRole('link',{name:'My Memories',exact:true}).click()
    await page.getByRole('link',{name:'Back',exact:true}).click()
    await page.getByRole('link',{name:'Support',exact:true}).click()
    await page.waitForFunction(()=>document.title.includes('Support') && document.activeElement.textContent==='Support')
    assert.match(await page.title(),/Support/)
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Support')
  })
  await test('Device search loading, cancel, success, failure and retry; manual reading of status', async () => {
    await page.goto(url+'/device')
    await page.getByRole('button',{name:'Find Device',exact:true}).click()
    await visibleText(page,'.search-panel [role=status]',/in progress/)
    await page.getByRole('button',{name:'Read device search status in English'}).click()
    assert.match(await page.evaluate(()=>window.__speech.calls.at(-1).text),/in progress/)
    await page.getByRole('button',{name:'Stop reading device search status'}).click()
    await page.getByRole('button',{name:'Cancel search',exact:true}).click()
    await visibleText(page,'.search-panel [role=status]',/Search cancelled/)
    await page.waitForTimeout(2900)
    await visibleText(page,'.search-panel [role=status]',/Search cancelled/)
    await page.getByRole('button',{name:'Try again',exact:true}).click()
    await visibleText(page,'.search-panel [role=status]',/Device found in the demo/)
    assert.match(await page.locator('.connected-label').innerText(),/Found/)
    await page.getByLabel('Demo search outcome').selectOption('error')
    await page.getByRole('button',{name:'Try again',exact:true}).click()
    await visibleText(page,'.search-panel [role=status]',/Device not found/)
    await page.getByRole('button',{name:'Read device search status in English'}).click()
    assert.match(await page.evaluate(()=>window.__speech.calls.at(-1).text),/Device not found/)
    await page.getByRole('link',{name:'Home',exact:true}).click()
    await page.getByRole('link',{name:'Find Device',exact:true}).click()
    await visibleText(page,'.search-panel [role=status]',/in progress/)
    await page.getByRole('link',{name:'Support',exact:true}).click()
    await page.waitForTimeout(2900)
    assert.equal(await page.locator('.search-panel').count(),0)
    assert.equal(await page.evaluate(()=>window.__speech.active),null)
  })
  await test('Memory suggestion confirmation, keyboard dialog, cancel, save, persistence, details, deduplication', async () => {
    await page.goto(url+'/memories')
    assert.notEqual(await page.locator('main [role=status]').evaluate(e=>getComputedStyle(e).display),'none','empty live region must already be exposed')
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null)
    await page.getByText('No saved memories yet.',{exact:false}).waitFor()
    const trigger=page.getByRole('button',{name:'Review suggestion',exact:true})
    await trigger.click()
    const dialog=page.getByRole('dialog')
    await dialog.waitFor()
    assert.equal(await page.evaluate(()=>document.activeElement.tagName),'H2')
    await page.keyboard.press('Shift+Tab')
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Cancel memory suggestion')
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Read memory suggestion in English')
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'detached'})
    assert.equal(await trigger.evaluate(e=>document.activeElement===e),true)
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),null)
    await trigger.click()
    await page.getByRole('button',{name:'Read memory suggestion in English'}).click()
    assert.match(await page.evaluate(()=>window.__speech.calls.at(-1).text),/3 times/)
    await page.getByRole('button',{name:'Cancel memory suggestion'}).click()
    assert.equal(await page.evaluate(()=>window.__speech.active),null)
    await trigger.click()
    await page.getByRole('button',{name:'Save suggested memory'}).click()
    await visibleText(page,'main [role=status]',/Memory saved on this browser/)
    assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).length,key),1)
    assert.equal(await trigger.evaluate(e=>document.activeElement===e),true)
    await page.getByRole('button',{name:'Read memory result in English'}).click()
    assert.match(await page.evaluate(()=>window.__speech.calls.at(-1).text),/Memory saved/)
    await page.reload()
    await page.getByRole('button',{name:'View memory: Metro accessible elevator'}).click()
    await page.getByRole('dialog').getByText('Locate the accessible elevator call button',{exact:false}).waitFor()
    await page.getByRole('button',{name:'Close',exact:true}).click()
    await page.getByRole('button',{name:'Run repeated-task demo'}).click()
    await visibleText(page,'main [role=status]',/Three successful demo tasks/)
    assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).length,key),1)
    await trigger.click();await page.getByRole('button',{name:'Save suggested memory'}).click()
    await visibleText(page,'main [role=status]',/already saved/)
    assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).length,key),1)
  })
  await test('Storage denied, full, malformed; no false save success; retry retains focus and cancel works', async () => {
    const blocked=await newPage(()=>{ Storage.prototype.getItem=(key)=>{if(key==='ringo.language.v1')return 'en-US';throw new DOMException('Blocked','SecurityError')};Storage.prototype.setItem=()=>{throw new DOMException('Full','QuotaExceededError')} })
    try {
      await blocked.page.goto(url+'/memories')
      await visibleText(blocked.page,'main [role=status]',/could not be read/)
      await blocked.page.getByRole('button',{name:'Review suggestion'}).click()
      await blocked.page.getByRole('button',{name:'Save suggested memory'}).click()
      await visibleText(blocked.page,'dialog [role=status]',/could not be saved/)
      assert.equal(await blocked.page.getByRole('dialog').count(),1)
      await blocked.page.getByRole('button',{name:'Cancel memory suggestion'}).click()
      await visibleText(blocked.page,'main [role=status]',/cancelled/)
    } finally {await blocked.context.close()}
    await page.goto(url+'/memories')
    await page.evaluate(key=>localStorage.setItem(key,'not JSON'),key);await page.reload()
    await visibleText(page,'main [role=status]',/could not be read/)
    await page.getByRole('button',{name:'Review suggestion'}).click();await page.getByRole('button',{name:'Save suggested memory'}).click()
    await visibleText(page,'dialog [role=status]',/could not be saved/)
    assert.equal(await page.evaluate(key=>localStorage.getItem(key),key),'not JSON')
    await page.getByRole('button',{name:'Cancel memory suggestion'}).click()
    await page.evaluate(key=>localStorage.removeItem(key),key);await page.reload()
    await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('Full','QuotaExceededError')}})
    await page.getByRole('button',{name:'Review suggestion'}).click();await page.getByRole('button',{name:'Save suggested memory'}).click()
    await visibleText(page,'dialog [role=status]',/could not be saved/)
  })
  await test('Speech: English default, asynchronous voices, stop, no overlap, end/error, route and dialog cleanup', async () => {
    await page.goto(url+'/device')
    assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
    await page.getByRole('button',{name:'Read page summary in English'}).click()
    assert.equal(await page.evaluate(()=>window.__speech.calls.at(-1).lang),'en-US')
    await page.getByRole('button',{name:'Stop reading page summary'}).click()
    assert.equal(await page.evaluate(()=>window.__speech.active),null)
    await page.evaluate(()=>window.__loadVoices())
    await page.getByRole('button',{name:'Read page summary in English'}).click()
    assert.equal(await page.evaluate(()=>window.__speech.calls.at(-1).voice),'English US Natural')
    await page.getByRole('button',{name:'Read device search status in English'}).click()
    assert.match(await page.evaluate(()=>window.__speech.active.text),/Demo mode/)
    assert.equal(await page.getByRole('button',{name:/^Stop reading/}).count(),1)
    await page.evaluate(()=>{const u=window.__speech.active;window.__speech.active=null;u.onend()})
    await page.getByRole('button',{name:'Read page summary in English'}).waitFor()
    await page.getByRole('button',{name:'Read page summary in English'}).click()
    await page.evaluate(()=>window.__speech.active.onerror({error:'synthesis-failed'}))
    await visibleText(page,'.speech-feedback [role=status]',/could not start/)
    await page.getByRole('button',{name:'Read page summary in English'}).click()
    await page.getByRole('link',{name:'My Memories',exact:true}).click()
    await page.waitForFunction(()=>document.activeElement.tagName==='H1' && document.activeElement.textContent==='My Memories')
    assert.equal(await page.evaluate(()=>window.__speech.active),null)
    await page.getByRole('button',{name:'Read page summary in English'}).click()
    await page.getByRole('button',{name:'Review suggestion'}).click()
    assert.equal(await page.evaluate(()=>window.__speech.active),null)
    await page.getByRole('button',{name:'Read memory suggestion in English'}).click()
    await page.keyboard.press('Escape')
    assert.equal(await page.evaluate(()=>window.__speech.active),null)
    await page.getByRole('button',{name:'Read page summary in English'}).click()
    await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
    assert.equal(await page.evaluate(()=>window.__speech.active),null)
    assert.equal(await page.evaluate(()=>window.__speech.maxActive),1)
  })
  await test('Unsupported speech exposes text fallback, including inside modal', async () => {
    const unsupported=await newPage(()=>{delete window.speechSynthesis;delete window.SpeechSynthesisUtterance})
    try {
      await unsupported.page.goto(url+'/memories')
      await unsupported.page.getByRole('button',{name:'Read page summary in English'}).click()
      await visibleText(unsupported.page,'.speech-feedback [role=status]',/not available in this browser/)
      await unsupported.page.getByRole('button',{name:'Review suggestion'}).click()
      await unsupported.page.getByRole('button',{name:'Read memory suggestion in English'}).click()
      await visibleText(unsupported.page,'dialog [role=status]',/not available in this browser/)
      await unsupported.page.keyboard.press('Escape')
    } finally {await unsupported.context.close()}
  })
  await test('Speech start timeout clears pending state; can retry', async () => {
    await page.goto(url+'/home');await page.evaluate(()=>window.__speech.noStart=true)
    await page.getByRole('button',{name:'Read page summary in English'}).click()
    await page.getByRole('button',{name:'Stop reading page summary'}).waitFor()
    await page.waitForTimeout(12200)
    await visibleText(page,'.speech-feedback [role=status]',/could not start/)
    await page.getByRole('button',{name:'Read page summary in English'}).waitFor()
    assert.equal(await page.evaluate(()=>window.__speech.active),null)
  })
  await test('Placeholder feedback is truthful, readable and never captures media; request empty/reset', async () => {
    await page.goto(url+'/support')
    for(const name of ['Start preview','Microphone off. Demo control','Trusted helper','Volunteer']){
      await page.getByRole('button',{name,exact:true}).click()
      await visibleText(page,'.demo-notice [role=status]',/Demo only/)
      assert.equal(await page.evaluate(()=>window.__speech.calls.length),0)
    }
    assert.equal(await page.locator('video,audio').count(),0)
    await page.getByRole('button',{name:'Read action feedback in English'}).click()
    await page.getByRole('button',{name:'Stop reading action feedback'}).click()
    await page.goto(url+'/trusted')
    await page.getByRole('button',{name:'Decline',exact:true}).click()
    await page.getByText('No pending requests.',{exact:true}).waitFor()
    await page.getByRole('button',{name:'Reset demo request'}).click()
    await page.getByRole('button',{name:'Respond',exact:true}).waitFor()
  })
  await test('Keyboard-only primary flow, visible focus and native modal isolation', async () => {
    await page.goto(url+'/device')
    await page.waitForFunction(()=>document.activeElement.textContent==='Device')
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Read page summary in English')
    for(let i=0;i<20;i++){
      if(await page.evaluate(()=>document.activeElement.textContent.includes('My Memories')))break
      await page.keyboard.press('Tab')
    }
    await page.keyboard.press('Enter');await page.waitForURL('**/memories')
    await page.waitForFunction(()=>document.activeElement.tagName==='H1' && document.activeElement.textContent==='My Memories')
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Review suggestion')
    await page.keyboard.press('Enter')
    await page.getByRole('dialog').waitFor()
    assert.equal(await page.evaluate(()=>document.querySelector('dialog').matches(':modal')),true)
    // Playwright role locators/ariaSnapshot include native-inert background nodes.
    // Inspect Chrome/Edge's actual platform accessibility tree instead.
    const cdp=await context.newCDPSession(page)
    const {nodes}=await cdp.send('Accessibility.getFullAXTree')
    assert.equal(nodes.filter(n=>!n.ignored&&n.name?.value==='Review suggestion').length,0,'background must be absent from platform accessibility tree')
    await cdp.detach()
    for(let i=0;i<8;i++){await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>!!document.activeElement.closest('dialog')),true)}
    assert.notEqual(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'none')
    await page.keyboard.press('Escape')
    assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Review suggestion')
  })
  await test('Core text color token contrast >= 4.5:1 (limited computed check)', async () => {
    await page.goto(url+'/device')
    report.contrast=await page.evaluate(()=>{
      const luminance=hex=>{const c=hex.replace('#','').match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return c[0]*.2126+c[1]*.7152+c[2]*.0722}
      return [['Primary button','#ffffff','#0079ad'],['Body','#20262d','#ffffff'],['Muted text','#5b6570','#f6f7f9'],['Read button','#006c98','#eaf7fd'],['Demo badge','#4a5c68','#f3f6f8']].map(([name,fg,bg])=>{const a=luminance(fg),b=luminance(bg);return{name,fg,bg,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)}})
    })
    for(const entry of report.contrast)assert.ok(entry.ratio>=4.5,entry.name)
  })
  await test('Touch emulation, landscape and enlarged dialog reflow; labels and decorative icons', async () => {
    const mobileContext=await browser.newContext({viewport:{width:320,height:640},isMobile:true,hasTouch:true})
    await mobileContext.addInitScript(speechMock)
    const mobile=await mobileContext.newPage()
    try{
      for(const route of routes){
        await mobile.goto(url+route)
        assert.deepEqual(await layoutCheck(mobile),[])
        assert.equal(await mobile.evaluate(()=>[...document.querySelectorAll('button')].filter(b=>!b.getAttribute('aria-label')&&!b.textContent.trim()).length),0)
        assert.equal(await mobile.evaluate(()=>[...document.querySelectorAll('svg')].filter(s=>s.getAttribute('aria-hidden')!=='true').length),0)
      }
      await mobile.evaluate(()=>document.documentElement.style.fontSize='200%')
      await mobile.getByRole('button',{name:'Review suggestion'}).tap()
      await mobile.getByRole('dialog').waitFor()
      assert.deepEqual(await layoutCheck(mobile),[])
      await mobile.screenshot({path:path.join(output,'screenshots','dialog-large-text.png'),fullPage:false})
      await mobile.getByRole('button',{name:'Cancel memory suggestion'}).tap()
      await mobile.setViewportSize({width:844,height:390})
      for(const route of routes){await mobile.goto(url+route);assert.deepEqual(await layoutCheck(mobile),[])}
    }finally{await mobileContext.close()}
  })
  await test('Native speech API smoke check (no acoustic validation)', async () => {
    const real=await newPage(null)
    try{
      await real.page.goto(url+'/home')
      report.realSpeech=await real.page.evaluate(()=>({supported:'speechSynthesis'in window,voices:window.speechSynthesis?.getVoices().map(v=>({lang:v.lang,name:v.name}))}))
      await real.page.getByRole('button',{name:'Read page summary in English'}).click()
      await real.page.waitForTimeout(500)
      report.realSpeech.afterClick=await real.page.evaluate(()=>({message:document.querySelector('.speech-feedback')?.textContent,voices:window.speechSynthesis?.getVoices().map(v=>({lang:v.lang,name:v.name}))}))
      const stop=real.page.getByRole('button',{name:'Stop reading page summary'})
      if(await stop.count())await stop.click()
    }finally{await real.context.close()}
  })
  await context.close()
  await browser.close()
  assert.equal(report.runtimeErrors.length,0)
}
main().catch(e=>{report.fatal=e.stack;console.error(e);process.exitCode=1}).finally(async()=>{
  if(browser)await browser.close()
  await fs.mkdir(output,{recursive:true})
  await fs.writeFile(path.join(output,'report.json'),JSON.stringify(report,null,2))
  if(report.tests.some(t=>t.status==='failed')||report.fatal||report.runtimeErrors.length)process.exitCode=1
  console.log('Report:',path.join(output,'report.json'))
})

