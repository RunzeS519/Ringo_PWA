const path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict')
const modules = process.env.RINGO_QA_MODULES || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')
const { chromium } = require(path.join(modules, 'playwright'))

;(async () => {
  const browser = await chromium.launch({ channel: process.env.RINGO_QA_BROWSER || 'chrome', headless: true })
  try {
    const page = await browser.newPage(), errors = []
    page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
    const url = process.env.RINGO_QA_URL || 'http://127.0.0.1:5181'
    await page.goto(url + '/scripts/fixtures/shadcn.html')
    const button = page.getByRole('button', { name: '接入检查', exact: true })
    await button.waitFor()
    const style = await button.evaluate(node => {
      const css = getComputedStyle(node)
      return { display: css.display, height: node.getBoundingClientRect().height, background: css.backgroundColor, color: css.color }
    })
    assert.equal(style.display, 'inline-flex'); assert.ok(style.height >= 48)
    assert.notEqual(style.background, 'rgba(0, 0, 0, 0)'); assert.notEqual(style.background, style.color)
    await button.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Space')
    assert.equal(await page.locator('#fixture').getAttribute('data-clicks'), '2')
    assert.notEqual(await button.evaluate(node => getComputedStyle(node).boxShadow), 'none')
    assert.ok(await page.getByRole('button', { name: '不可用', exact: true }).isDisabled())
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement.textContent), '组件链接')
    assert.equal(await page.getByRole('link', { name: '组件链接', exact: true }).evaluate(node => node.tagName), 'A')
    await page.addScriptTag({ path: path.join(__dirname, '../artifacts/refinement/tools/axe.min.js') })
    const violations = await page.evaluate(async () => (await axe.run(document.getElementById('shadcn-check'), {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] },
    })).violations.map(({ id, impact }) => ({ id, impact })))
    assert.deepEqual(violations, []); assert.deepEqual(errors, [])
    console.log('PASS shadcn: imports, CSS, class merging, keyboard, disabled, link semantics and axe')
  } finally { await browser.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
