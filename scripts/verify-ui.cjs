// Local browser acceptance check. Uses the Codex-bundled tools, not a runtime app dependency.
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
const moduleRoot = process.env.RINGO_QA_MODULES || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const { chromium } = require(path.join(moduleRoot, 'playwright'))
const sharp = require(path.join(moduleRoot, 'sharp'))
const root = path.resolve(__dirname, '..')
const artifacts = path.join(root, 'artifacts')
const url = process.env.RINGO_QA_URL || 'http://127.0.0.1:5173'
const pages = [['01_Welcome','/'], ['02_Home','/home'], ['03_Device','/device'], ['04_Support','/support'], ['05_TrustedConnection','/trusted'], ['06_MyMemories','/memories']]

async function main() {
  await fs.mkdir(path.join(artifacts, 'screenshots'), {recursive:true})
  await fs.mkdir(path.join(artifacts, 'comparisons'), {recursive:true})
  const browser = await chromium.launch({channel:'chrome', headless:true})
  const context = await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:3})
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const reports=[]
  try {
    for(const [name,route] of pages) {
      const response=await page.goto(url+route)
      assert.equal(response.status(),200)
      await page.evaluate(()=>document.fonts.ready)
      const check=await measure(page)
      const screenshot=path.join(artifacts,'screenshots',name+'.png')
      await page.screenshot({path:screenshot,fullPage:false})
      const original=path.join(root,'design-reference',name+'.png')
      const web=await sharp(screenshot).removeAlpha().raw().toBuffer()
      const design=await sharp(original).removeAlpha().raw().toBuffer()
      let distance=0,close=0
      for(let i=0;i<web.length;i+=3){
        const d=(Math.abs(web[i]-design[i])+Math.abs(web[i+1]-design[i+1])+Math.abs(web[i+2]-design[i+2]))/3
        distance+=d
        if(d<24)close++
      }
      const agreement=Math.round(close/(web.length/3)*1000)/10
      const mae=Math.round(distance/(web.length/3)*100)/100
      const pair=await sharp({create:{width:780,height:844,channels:3,background:'#e2e8ec'}}).composite([
        {input:await sharp(original).resize(390,844).toBuffer(),left:0,top:0},
        {input:await sharp(screenshot).resize(390,844).toBuffer(),left:390,top:0},
      ]).png().toFile(path.join(artifacts,'comparisons',name+'.png'))
      void pair
      reports.push({name,route,...check,pixelAgreementWithin24:agreement,meanAbsolutePixelDifference:mae})
    }
    const responsive=[]
    for(const width of [320,360,412,480]){
      await page.setViewportSize({width,height:844})
      for(const [name,route]of pages){
        await page.goto(url+route)
        responsive.push({width,name,...await measure(page)})
      }
    }
    await page.setViewportSize({width:390,height:844})
    await page.goto(url+'/')
    await page.getByLabel('我是亲友协助者').check()
    await page.getByRole('button',{name:'继续',exact:true}).click()
    await page.waitForURL('**/trusted')
    await page.goto(url+'/home')
    await page.getByRole('link',{name:'设备',exact:true}).click()
    await page.waitForURL('**/device')
    await page.getByRole('link',{name:'我的记忆',exact:true}).click()
    await page.waitForURL('**/memories')
    await page.getByRole('link',{name:'返回',exact:true}).click()
    await page.waitForURL('**/device')
    await page.getByRole('link',{name:'协助',exact:true}).click()
    await page.waitForURL('**/support')
    await page.getByRole('button',{name:'开启预览',exact:true}).click()
    assert.match(await page.getByRole('status').innerText(),/演示占位/)
    assert.equal(await page.evaluate(()=>document.querySelectorAll('video').length),0)
    assert.equal(errors.length,0,'Runtime errors: '+errors.join(';'))
    const report={viewport:{width:390,height:844},exportScale:3,pages:reports,responsive,routeAndPlaceholderChecks:'passed',runtimeErrors:errors}
    await fs.writeFile(path.join(artifacts,'ui-report.json'),JSON.stringify(report,null,2))
    console.log(JSON.stringify(report,null,2))
    assert.equal([...reports,...responsive].flatMap(r=>r.issues).length,0,'Layout issues found; see artifacts/ui-report.json')
  } finally {await browser.close()}
}
async function measure(page){return page.evaluate(()=>{
  const issues=[]
  const view=document.documentElement.clientWidth
  if(document.documentElement.scrollWidth>view)issues.push('horizontal-page-scroll')
  const nav=document.querySelector('.bottom-nav')?.getBoundingClientRect()
  for(const e of document.querySelectorAll('button,a:not(.skip-link)')){
    const r=e.getBoundingClientRect()
    if(r.width<44||r.height<44)issues.push({type:'small-action',text:e.textContent.trim(),width:r.width,height:r.height})
    if(r.left<-.5||r.right>view+.5)issues.push({type:'action-outside-width',text:e.textContent.trim()})
    if(e.scrollWidth>e.clientWidth+1)issues.push({type:'overflow-in-action',text:e.textContent.trim()})
    if(nav&&e.closest('main')&&r.bottom>nav.top+.5)issues.push({type:'navigation-overlap',text:e.textContent.trim()})
  }
  for(const e of document.querySelectorAll('h1:not(.sr-only),h2,h3,.memory-copy,.profile-copy')){
    if(e.scrollWidth>e.clientWidth+1)issues.push({type:'text-overflow',text:e.textContent.trim()})
  }
  const wholePageImage=[...document.querySelectorAll('main img')].some(e=>{
    const r=e.getBoundingClientRect();return r.width*r.height>innerWidth*innerHeight*.6
  })
  const backgroundImage=[...document.querySelectorAll('main,main *')].some(e=>getComputedStyle(e).backgroundImage.includes('url('))
  if(wholePageImage||backgroundImage)issues.push('page-image-background')
  if(document.querySelector('main')&&getComputedStyle(document.querySelector('main')).userSelect==='none')issues.push('text-not-selectable')
  return {issues,documentHeight:document.documentElement.scrollHeight,navTop:nav?.top??null,mainImageBackground:wholePageImage||backgroundImage}
})}
main().catch(e=>{console.error(e);process.exitCode=1})
