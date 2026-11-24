const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const { spawn } = require('node:child_process')
const modules = process.env.RINGO_QA_MODULES || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const { chromium } = require(path.join(modules, 'playwright'))

const origin = 'http://127.0.0.1:5183'
const api = 'http://127.0.0.1:2702'
const project = path.resolve(__dirname, '..')

async function main() {
  const server = spawn(process.execPath, [path.join(project, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5183', '--strictPort'],
    { cwd: project, env: { ...process.env, VITE_DEVICE_API_URL: api }, stdio: 'ignore' })
  let browser
  try {
    let ready = false
    for (let attempt = 0; attempt < 50; attempt++) {
      if (server.exitCode !== null) throw new Error('Preview server exited')
      try {
        const response = await fetch(origin)
        if (response.ok) { ready = true; break }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    if (!ready) throw new Error('Preview server did not start')
    browser = await chromium.launch({ channel: process.env.RINGO_QA_BROWSER || 'chrome', headless: true })
    const page = await browser.newPage()
    let online = true
    await page.route(`${api}/device`, route => route.fulfill({
      status: 200, contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': origin },
      body: JSON.stringify(online ? { online: true, name: 'Ringo-0374' } : { online: false }),
    }))
    await page.goto(`${origin}/device`)
    await page.getByRole('button', { name: '查找设备，左上' }).click()
    await page.getByText('Ringo-0374 · 设备在线，尚未验证语音或识别服务').waitFor()
    await page.getByRole('link', { name: '返回首页，左下' }).click()
    await page.getByText('Ringo-0374 · 在线').waitFor()
    online = false
    await page.getByText('查找 Ringo 设备').waitFor({ timeout: 10000 })
    await page.reload()
    assert.equal(await page.getByText('Ringo-0374 · 在线').count(), 0)
    console.log('PASS live device, home status, lost device, no stale status after reload')
  } finally {
    await browser?.close()
    server.kill()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
