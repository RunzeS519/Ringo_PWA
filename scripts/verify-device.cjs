const assert = require('node:assert/strict')
const path = require('node:path')
const os = require('node:os')
const http = require('node:http')
const { spawn } = require('node:child_process')
const modules = process.env.RINGO_QA_MODULES || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const { chromium } = require(path.join(modules, 'playwright'))

const origin = 'http://127.0.0.1:5183'
const deviceUrl = 'http://192.168.43.17/'
const project = path.resolve(__dirname, '..')

async function main() {
  let online = false
  let address = deviceUrl
  let delayed = false
  let completeProbe
  let probes = 0
  const bridge = http.createServer((request, response) => {
    if (request.url !== '/device') { response.writeHead(404).end(); return }
    probes++
    const reply = () => {
      if (response.destroyed) return
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify(online ? { online: true, name: 'Ringo-0374', url: address } : { online: false }))
    }
    if (delayed) completeProbe = reply
    else reply()
  })
  await new Promise(resolve => bridge.listen(0, '127.0.0.1', resolve))
  const api = `http://127.0.0.1:${bridge.address().port}`
  const server = spawn(process.execPath, [path.join(project, 'node_modules/vite/bin/vite.js'), '--host', '127.0.0.1', '--port', '5183', '--strictPort'],
    { cwd: project, env: { ...process.env, VITE_DEVICE_API_URL: '/device-api', RINGO_DEVICE_BRIDGE_URL: api }, stdio: 'ignore' })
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
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    await page.route(deviceUrl, route => route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>ESP camera</h1>' }))
    await page.goto(`${origin}/device`)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.getByRole('button', { name: '查找设备，左上' }).click()
    await page.getByText('未找到设备。请检查 ESP 与电脑网络，然后重新查找。').first().waitFor()
    assert.equal(page.url(), `${origin}/device`)

    online = true
    address = 'https://example.com/'
    await page.getByRole('button', { name: '重新查找，左上' }).click()
    await page.getByText('无法访问电脑端设备接口。请检查服务与安全连接后重试。').first().waitFor()
    assert.equal(page.url(), `${origin}/device`)

    address = deviceUrl
    delayed = true
    await page.getByRole('button', { name: '重新查找，左上' }).click()
    for (let attempt = 0; !completeProbe && attempt < 50; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(typeof completeProbe, 'function')
    await page.getByRole('button', { name: '取消查找，左上' }).click()
    completeProbe()
    delayed = false
    await page.getByText('已取消查找。你可以重新查找。').first().waitFor()
    assert.equal(page.url(), `${origin}/device`)

    await page.getByRole('button', { name: '重新查找，左上' }).click()
    await page.waitForURL(deviceUrl)
    await page.getByRole('heading', { name: 'ESP camera' }).waitFor()
    assert.equal(probes, 4)
    console.log('PASS local proxy, offline, invalid address, cancellation and ESP navigation')
  } finally {
    await browser?.close()
    server.kill()
    if (server.exitCode === null) await new Promise(resolve => server.once('exit', resolve))
    await new Promise(resolve => bridge.close(resolve))
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
