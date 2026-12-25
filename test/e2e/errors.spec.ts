import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page,
  type Locator
} from '@playwright/test'
import { mkdtemp, rm, readFile, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
let application: ElectronApplication
let page: Page
let directory: string
async function configureDevice(options: Record<string, unknown>) {
  const file = path.join(directory, 'control.json')
  await writeFile(file + '.tmp', JSON.stringify({ sn: 'SN123', ...options }))
  await rename(file + '.tmp', file)
}
async function launch(scenario = 'ready', language = 'en-US') {
  directory = await mkdtemp(path.join(os.tmpdir(), 'imkey-error-'))
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  )
  delete env.ELECTRON_RUN_AS_NODE
  Object.assign(env, {
    IMKEY_CONNECTOR_MOCK: path.resolve('test/fixtures/e2e-connector.cjs'),
    IMKEY_TEST_USER_DATA: directory,
    IMKEY_E2E_SCENARIO: scenario
  })
  if (scenario === 'controlled') {
    await configureDevice({})
    Object.assign(env, {
      IMKEY_CONNECTOR_MOCK: path.resolve('test/fixtures/device-pages-connector.cjs'),
      IMKEY_DEVICE_PAGES_CONTROL: path.join(directory, 'control.json'),
      IMKEY_DEVICE_PAGES_LOG: path.join(directory, 'calls.log')
    })
  }
  application = await electron.launch({ args: [path.resolve('.'), `--lang=${language}`], env })
  page = await application.firstWindow()
  await expect(page.locator('.appStart')).toBeVisible()
}
async function connect() {
  await page.evaluate(() => window.imkey.device.call('importBindCode', 'A2345678'))
  await page.locator('.appStart button').click()
  await page.locator('.connectDevice button').first().click()
}
async function settings() {
  await expect(page.locator('.homeBox')).toBeVisible()
  await page.locator('.routerBar li').nth(2).click()
  await expect(page.locator('.equipmentBox')).toContainText('SN123')
}
async function checkUpdate(method = 'checkSoftUpdate') {
  await page.evaluate(name => {
    type Node = {
      component?: { exposed?: Record<string, () => void>; subTree: Node }
      children?: Node[]
    }
    const root = (document.querySelector('#app') as unknown as { _vnode: Node })._vnode
    function invoke(node: Node): boolean {
      if (node.component?.exposed?.[name]) {
        node.component.exposed[name]()
        return true
      }
      if (node.component && invoke(node.component.subTree)) return true
      return Array.isArray(node.children) && node.children.some(invoke)
    }
    if (!invoke(root)) throw new Error(`Component method ${name} is not exposed`)
  }, method)
}
async function backgroundCheck(result: 'update-available' | 'update-not-available' | 'error') {
  await application.evaluate(({ app }, event) => {
    const require = process
      .getBuiltinModule('module')
      .createRequire(app.getAppPath() + '/package.json')
    const updater = require('electron-updater').autoUpdater
    updater.checkForUpdates = async () => {
      if (event === 'error') updater.emit('error', new Error('E2E background check failed'))
      else updater.emit(event, { version: '2.2.1', releaseNotes: 'Cross-page update' })
      return null
    }
  }, result)
  await page.evaluate(() => window.imkey.updater.check())
}
async function expectButtonsInside(box: Locator) {
  await expect(box).toBeVisible()
  const buttons = box.locator('button')
  expect(await buttons.count()).toBeGreaterThan(0)
  for (const button of await buttons.all()) {
    await button.scrollIntoViewIfNeeded()
    const bounds = await button.evaluate(element => {
      const buttonRect = element.getBoundingClientRect()
      const boxRect = element
        .parentElement!.closest('.box, .alertBox, .tipBox, .tipBox3, .status4AlertBox')!
        .getBoundingClientRect()
      return {
        inside:
          buttonRect.top >= boxRect.top &&
          buttonRect.bottom <= boxRect.bottom &&
          buttonRect.left >= boxRect.left &&
          buttonRect.right <= boxRect.right,
        inViewport:
          buttonRect.top >= 0 &&
          buttonRect.left >= 0 &&
          buttonRect.bottom <= window.innerHeight &&
          buttonRect.right <= window.innerWidth
      }
    })
    expect(bounds).toEqual({ inside: true, inViewport: true })
  }
}
test.afterEach(async () => {
  await application?.close()
  if (directory) await rm(directory, { recursive: true, force: true })
})
test('macOS plain native errors reach the connection dialog', async () => {
  await launch('disconnected-plain')
  await connect()
  await expect(page.locator('.tip1')).toContainText(/get seid error|get_seid_error/)
  await expectButtonsInside(page.locator('.tip1 .tipBox'))
  const message = await page.locator('.tip1').innerText()
  const operationId = message.match(/\[([a-z0-9-]{1,64})\]/)?.[1]
  expect(operationId).toBeTruthy()
  await expect
    .poll(async () => {
      const lines = await readFile(path.join(directory, 'logs/manager.jsonl'), 'utf8')
      expect(lines).not.toContain('A2345678')
      return lines
        .trim()
        .split('\n')
        .map(line => JSON.parse(line) as { event: string; code?: string; operationId?: string })
        .some(
          entry =>
            entry.event === 'device.call-finished' &&
            entry.code === 'GET_SEID_ERROR' &&
            entry.operationId === operationId
        )
    })
    .toBe(true)
  await page.screenshot({ path: 'test-results/error-native-connection.png', fullPage: true })
})
test('address restoration displays its stage and plain native cause', async () => {
  await launch('cos-address-plain')
  await connect()
  await settings()
  await expect(page.getByTestId('firmware-upgrade-button')).toBeVisible()
  await page.getByTestId('firmware-upgrade-button').click()
  await expect(page.locator('.alert3 .operation-error')).toContainText('Restore addresses')
  await expect(page.locator('.alert3 .operation-error')).toContainText(
    /get seid error|get_seid_error/
  )
  await expectButtonsInside(page.locator('.alert3'))
  await page.screenshot({ path: 'test-results/error-native-restoration.png', fullPage: true })
})
test('visiting the device page does not create an update notification without update data', async () => {
  await launch()
  await connect()
  await expect(page.locator('.homeBox')).toBeVisible()
  await expect(page.locator('.tip6')).toHaveCount(0)
  for (let visit = 0; visit < 2; visit++) {
    await settings()
    await page.locator('.routerBar li').first().click()
    await expect(page.locator('.manager-home')).toBeVisible()
    await expect(page.locator('.tip6')).toHaveCount(0)
    await expect(page.locator('.status4AlertBox')).toHaveCount(0)
  }
  await application.evaluate(({ app }) => {
    const require = process
      .getBuiltinModule('module')
      .createRequire(app.getAppPath() + '/package.json')
    const updater = require('electron-updater').autoUpdater
    updater.emit('update-available', { version: '  ', releaseNotes: '' })
  })
  await expect(page.locator('.tip6')).toHaveCount(0)
  await expect(page.locator('.status4AlertBox')).toHaveCount(0)
})

test('updater errors are visible and retry reaches the normal update UI', async () => {
  await launch()
  await connect()
  await settings()
  await application.evaluate(({ app }) => {
    const require = process
      .getBuiltinModule('module')
      .createRequire(app.getAppPath() + '/package.json')
    const updater = require('electron-updater').autoUpdater
    let checks = 0
    updater.checkForUpdates = async () => {
      if (++checks === 1) {
        const error = new Error('E2E update server unavailable')
        updater.emit('error', error)
        throw error
      }
      updater.emit('update-available', { version: '2.2.1', releaseNotes: '' })
      return null
    }
    updater.downloadUpdate = async () => {
      throw new Error('E2E download unavailable')
    }
  })
  await checkUpdate()
  await expect(page.locator('.home-update-error .operation-error')).toContainText(
    'E2E update server unavailable'
  )
  await expect(page.getByTestId('device-page')).toBeVisible()
  await expect(page.locator('.status2')).toHaveCount(0)
  await page.locator('.home-update-error button').click()
  await expect(page.locator('.home-update-error')).toHaveCount(0)
  await expect(page.locator('.tip6')).toHaveCount(1)
  await expect(page.locator('.tip6')).toBeVisible()
  await page.locator('.tip6 button').click()
  await expect(page.locator('.status4AlertBox')).toHaveCount(1)
  await expect(page.locator('.status4AlertBox')).toContainText('V2.2.1')
  await expectButtonsInside(page.locator('.status4AlertBox'))
  await expect(page.locator('.release-notes-empty')).toContainText(
    'Release notes are not available.'
  )
  await page.locator('.updateNow').click()
  await expect(page.locator('.status4AlertBox .operation-error')).toContainText(
    'E2E download unavailable'
  )
  await expect(page.locator('.updateNow')).toBeVisible()
  await expectButtonsInside(page.locator('.status4AlertBox'))
  await page.screenshot({ path: 'test-results/error-updater-retry.png', fullPage: true })
})

test('a persistent background update failure leaves device controls usable across tabs', async () => {
  await launch('controlled')
  // Intercept the automatic check before Home mounts, including every offline retry.
  const source = await application.evaluateHandle(({ app }) => {
    const require = process
      .getBuiltinModule('module')
      .createRequire(app.getAppPath() + '/package.json')
    const updater = require('electron-updater').autoUpdater
    let offline = true
    let checks = 0
    updater.checkForUpdates = async () => {
      checks++
      if (offline) throw new Error(`E2E update source offline ${checks}`)
      updater.emit('update-available', { version: '2.2.1', releaseNotes: 'Back online' })
      return null
    }
    return { restore: () => (offline = false) }
  })
  await connect()
  const error = page.locator('.home-update-error')
  const retry = error.getByRole('button', { name: 'Retry' })
  const device = page.getByTestId('device-page')
  const info = page.getByTestId('device-info-card')
  const tabs = page.locator('.routerBar li')
  for (let visit = 1; visit <= 2; visit++) {
    await expect(page.locator('.manager-home')).toBeVisible()
    await expect(error).toContainText(`E2E update source offline ${visit}`)
    await tabs.nth(1).click()
    await expect(page.locator('.appItem li').first()).toBeVisible()
    await expect(error).toHaveCount(1)
    await expect(retry).toBeVisible()
    await settings()
    await expect(device).toBeVisible()
    await expect(info).toContainText('1.9.05')
    await expect(info).toContainText('3.0.03')
    await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
    await expect(error).toHaveCount(1)
    await expect(retry).toBeVisible()
    await expect(page.locator('.status2, .tip6, .status4AlertBox, .status5AlertBox')).toHaveCount(0)
    const bounds = await error.evaluate(node => {
      const rect = node.getBoundingClientRect()
      const content = document.querySelector('[data-testid="device-page"]')!.getBoundingClientRect()
      return {
        fixed: getComputedStyle(node).position === 'fixed',
        lowerLeft:
          rect.left >= 0 &&
          rect.right <= content.left &&
          rect.bottom > innerHeight / 2 &&
          rect.bottom <= innerHeight
      }
    })
    expect(bounds).toEqual({ fixed: true, lowerLeft: true })
    await page.locator('.exportBindCode').click()
    await expect(page.locator('.alert4 .codeBox')).toBeVisible()
    await expect(error).toHaveCount(0)
    await page.locator('.alert4 button').click()
    await expect(retry).toBeVisible()
    if (visit === 1) {
      await retry.click()
      await expect(error).toContainText('E2E update source offline 2')
      await expect(device).toBeVisible()
      await tabs.first().click()
    }
  }
  await source.evaluate(mock => mock.restore())
  await retry.click()
  await expect(error).toHaveCount(0)
  await expect(device).toBeVisible()
  await expect(page.locator('.tip6')).toHaveCount(1)
  await page.locator('.tip6 button').click()
  await expect(page.locator('.status4AlertBox')).toContainText('Back online')
  await page.locator('.later').click()
  await expect(info).toContainText('SN123')
})

test('home updater errors remain visible and settings owns exactly one update UI', async () => {
  await launch()
  await connect()
  await expect(page.locator('.homeBox')).toBeVisible()
  await application.evaluate(({ app }) => {
    const require = process
      .getBuiltinModule('module')
      .createRequire(app.getAppPath() + '/package.json')
    const updater = require('electron-updater').autoUpdater
    let checks = 0
    updater.checkForUpdates = async () => {
      if (++checks === 1) {
        const error = new Error('E2E home check unavailable')
        updater.emit('error', error)
        throw error
      }
      updater.emit('update-available', {
        version: '2.2.1',
        releaseNotes: '[{info:"E2E release note"}]'
      })
      return null
    }
  })
  await checkUpdate('checkHomeUpdate')
  await expect(page.locator('.home-update-error .operation-error')).toContainText(
    'E2E home check unavailable'
  )
  await page.locator('.home-update-error button').click()
  await expect(page.locator('.tip6')).toHaveCount(1)
  await page.locator('.tip6 button').click()
  await expect(page.locator('.status4AlertBox')).toHaveCount(1)
  await expect(page.locator('.status4AlertBox')).toContainText('V2.2.1')
  await expectButtonsInside(page.locator('.status4AlertBox'))
  await expect(page.locator('.status4AlertBox')).toContainText('V2.2.0')
  await expect(page.locator('.update-info-scroller')).toContainText('E2E release note')
  await page.locator('.later').click()
  await settings()
  await expect(page.locator('.home-update-error')).toHaveCount(0)
  await expect(page.locator('.tip6')).toHaveCount(1)
  await expect(page.locator('.tip6')).toBeVisible()
  await checkUpdate()
  await expect(page.locator('.tip6')).toHaveCount(1)
  await page.locator('.tip6 button').click()
  await expect(page.locator('.status4AlertBox')).toHaveCount(1)
  await expect(page.locator('.status4AlertBox')).toContainText('V2.2.1')
  await expectButtonsInside(page.locator('.status4AlertBox'))
  await expect(page.locator('.update-info-scroller')).toContainText('E2E release note')
  await expect(page.locator('.status4AlertBox')).not.toContainText('新增暗黑模式')
  await page.screenshot({ path: 'test-results/error-home-updater-owner.png', fullPage: true })
})

test('one update prompt, dialog and download survive tab changes and cancellation allows immediate retry', async () => {
  await launch()
  await connect()
  await expect(page.locator('.manager-home')).toBeVisible()
  await application.evaluate(({ app }) => {
    const require = process
      .getBuiltinModule('module')
      .createRequire(app.getAppPath() + '/package.json')
    const updater = require('electron-updater').autoUpdater
    let attempts = 0
    let cancelled = 0
    updater.downloadUpdate = (token: import('electron-updater').CancellationToken) =>
      token.createPromise((_resolve, _reject, onCancel) => {
        if (++attempts !== cancelled + 1) throw new Error('Previous download still active')
        onCancel(() => {
          cancelled++
        })
        updater.emit('download-progress', { percent: attempts === 1 ? 37 : 63 })
      })
  })
  await backgroundCheck('update-available')
  const ui = page.locator('.tip6, .status4AlertBox, .status5AlertBox')
  const progress = page.locator('.status5AlertBox .el-progress')
  for (const selector of ['.tip6', '.status4AlertBox', '.status5AlertBox']) {
    for (const index of [1, 2, 0]) {
      const tab = page.locator('.routerBar li').nth(index)
      // The modal covers the sidebar. Trigger the same router-link handler beneath it.
      if (selector === '.tip6') await tab.click()
      else await tab.dispatchEvent('click')
      await expect(tab).toHaveClass(/router-link-exact-active/)
      await expect(ui).toHaveCount(1)
      await expect(page.locator(selector)).toBeVisible()
      if (selector !== '.tip6') await expect(ui).toContainText('Cross-page update')
      if (selector === '.status5AlertBox')
        await expect(progress).toHaveAttribute('aria-valuenow', '37')
    }
    if (selector === '.tip6') await page.locator('.tip6 button').click()
    if (selector === '.status4AlertBox') await page.locator('.updateNow').click()
  }
  await page.locator('.routerBar li').nth(2).dispatchEvent('click')
  await expect(page.locator('.routerBar li').nth(2)).toHaveClass(/router-link-exact-active/)
  await page.locator('.status5AlertBox a').click()
  await page.locator('.tip6 button').click()
  await page.locator('.updateNow').click()
  await expect(progress).toHaveAttribute('aria-valuenow', '63')
  await expect(ui).toHaveCount(1)
  await page.locator('.status5AlertBox a').click()
  await expect(page.locator('.tip6')).toBeVisible()
  await expect(page.locator('.operation-error')).toHaveCount(0)
})

for (const start of ['home', 'device']) {
  test(`${start} keeps its install delay after changing tabs`, async () => {
    await launch()
    await connect()
    await expect(page.locator('.manager-home')).toBeVisible()
    if (start === 'device') await settings()
    const download = await application.evaluateHandle(({ app }) => {
      const require = process
        .getBuiltinModule('module')
        .createRequire(app.getAppPath() + '/package.json')
      const updater = require('electron-updater').autoUpdater
      let installs = 0
      let finish: () => void
      updater.downloadUpdate = () =>
        new Promise<void>(resolve => {
          finish = () => {
            updater.emit('update-downloaded', { version: '2.2.1' })
            resolve()
          }
          updater.emit('download-progress', { percent: 25 })
        })
      updater.quitAndInstall = () => installs++
      if (updater.nativeUpdater) {
        const native = updater.nativeUpdater
        native.checkForUpdates = () => native.emit('update-downloaded')
        native.quitAndInstall = updater.quitAndInstall
      }
      return { finish: () => finish(), installs: () => installs }
    })
    const progress = page.locator('.status5AlertBox .el-progress')
    const installs = () => download.evaluate(mock => mock.installs())
    const finish = async () => {
      await download.evaluate(mock => mock.finish())
      await expect(progress).toHaveAttribute('aria-valuenow', '100')
    }
    await backgroundCheck('update-available')
    await page.locator('.tip6 button').click()
    const now = Date.now()
    await page.clock.install({ time: now })
    await page.clock.pauseAt(now + 60000)
    await page.locator('.updateNow').dispatchEvent('click')
    await expect(progress).toHaveAttribute('aria-valuenow', '25')
    if (start === 'home') {
      await finish()
      await page.clock.fastForward(3000)
    }
    const destination = page.locator('.routerBar li').nth(start === 'home' ? 2 : 0)
    await destination.dispatchEvent('click')
    await expect(destination).toHaveClass(/router-link-exact-active/)
    if (start === 'home') {
      await expect(progress).toHaveAttribute('aria-valuenow', '100')
      await page.clock.fastForward(1999)
      expect(await installs()).toBe(0)
      await page.clock.fastForward(1)
    } else {
      await finish()
    }
    await expect.poll(installs).toBe(1)
    await expect(page.locator('.status5AlertBox')).toBeVisible()
    await expect(page.locator('.status5AlertBox a')).toHaveCount(0)
  })
}

test('background update results and errors keep device failure details and controls intact', async () => {
  await launch('controlled')
  await connect()
  await expect(page.getByTestId('secure-check-button')).toBeEnabled()
  await configureDevice({ fault: { id: 'disconnect', method: 'device_connect' } })
  await page.locator('.routerBar li').nth(2).click()
  await page.getByRole('dialog').locator('.el-message-box__headerbtn').click()
  const card = page.getByTestId('device-page-error')
  await expect(card).toBeVisible()
  const message = await card.innerText()
  for (const result of ['update-available', 'update-not-available', 'error'] as const) {
    await backgroundCheck(result)
    await expect(page.locator('.tip6')).toHaveCount(result === 'update-available' ? 1 : 0)
    await expect(card).toBeVisible()
    await expect(card).toHaveText(message, { useInnerText: true })
    await expect(page.locator('.serial-number-row dd > span')).toHaveText('—')
    await expect(page.getByTestId('firmware-check-button')).toBeDisabled()
    await expect(page.getByTestId('secure-check-button')).toBeDisabled()
    await expect(page.locator('.exportBindCode')).toBeDisabled()
    if (result === 'error') {
      await expect(page.locator('.home-update-error')).toContainText('E2E background check failed')
      await expect(page.locator('.status2')).toHaveCount(0)
    }
  }
})

test('Bluetooth confirmation hides the update prompt and firmware work blocks software updates', async () => {
  await launch('controlled')
  await connect()
  await expect(page.getByTestId('secure-check-button')).toBeEnabled()
  const ble = { latestBle: '3.1.0' }
  await configureDevice(ble)
  await settings()
  await backgroundCheck('update-available')
  const update = page.locator('.tip6 button')
  await expect(update).toBeEnabled()
  await page.getByTestId('firmware-upgrade-button').click()
  await expect(page.locator('.alert2 button')).toBeVisible()
  await expect(page.locator('.tip6')).toHaveCount(0)
  await backgroundCheck('error')
  await expect(page.locator('.alert2 button')).toBeVisible()
  await expect(page.locator('.status2, .home-update-error')).toHaveCount(0)
  await backgroundCheck('update-available')
  await expect(page.locator('.tip6')).toHaveCount(0)
  await configureDevice({ ...ble, gate: true, gateMethod: 'cos_update' })
  try {
    await page.locator('.alert2 button').click()
    const progress = page.locator('dialog.firmware-progress-dialog')
    await expect(progress).toHaveAttribute('data-phase', 'update')
    await expect(update).toBeDisabled()
    await backgroundCheck('error')
    await expect(progress).toBeVisible()
    await expect(
      page.locator('.status2, .home-update-error, .status4AlertBox, .status5AlertBox')
    ).toHaveCount(0)
  } finally {
    await configureDevice(ble)
  }
  await expect(page.locator('.alert2')).toContainText('Update completed')
})

for (const language of ['en-US', 'zh-CN']) {
  test(`${language} application failure and binding code dialogs keep buttons inside the card at the minimum window size`, async () => {
    await launch('register-failure', language)
    await application.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(900, 600)
    )
    await connect()
    await expect(page.locator('.homeBox')).toBeVisible()
    await page.locator('.routerBar li').nth(1).click()
    await page.locator('.appItem a').last().click()
    await expectButtonsInside(page.locator('.dioBox .box'))
    await page.locator('.dioBox button').click()
    await settings()
    await page.locator('.exportBindCode').click()
    await expect(page.locator('.alert4 .codeBox')).toBeVisible()
    await expectButtonsInside(page.locator('.alert4'))
  })

  test(`${language} Bluetooth update prompt keeps its confirmation inside the card`, async () => {
    await launch('ble-only', language)
    await application.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(900, 600)
    )
    await connect()
    await settings()
    await page.getByTestId('firmware-upgrade-button').click()
    await expect(page.locator('.alert2 button')).toBeVisible()
    await expectButtonsInside(page.locator('.alert2'))
  })
}

test('a late native install error lets the device page download again and retry', async () => {
  await launch()
  await connect()
  await settings()
  const installer = await application.evaluateHandle(({ app }) => {
    const require = process
      .getBuiltinModule('module')
      .createRequire(app.getAppPath() + '/package.json')
    const updater = require('electron-updater').autoUpdater
    let downloads = 0
    let attempts = 0
    let completed = 0
    updater.downloadUpdate = async () => {
      downloads++
      updater.emit('update-downloaded', { version: '2.2.1' })
    }
    const native = updater.nativeUpdater
    if (native) {
      native.checkForUpdates = () => {
        if (++attempts === 2) native.emit('update-downloaded')
      }
      native.quitAndInstall = () => completed++
    } else {
      updater.quitAndInstall = () => {
        if (++attempts === 2) completed++
      }
    }
    return {
      counts: () => ({ downloads, attempts, completed }),
      fail: () => (native ?? updater).emit('error', new Error('Native installer unavailable'))
    }
  })
  const counts = () => installer.evaluate(mock => mock.counts())
  await backgroundCheck('update-available')
  await page.locator('.tip6 button').click()
  await page.locator('.updateNow').click()
  await expect.poll(counts).toEqual({ downloads: 1, attempts: 1, completed: 0 })
  await installer.evaluate(mock => mock.fail())
  await expect(page.locator('.status4AlertBox .operation-error')).toContainText(
    'Native installer unavailable'
  )
  await page.locator('.updateNow').click()
  await expect.poll(counts).toEqual({ downloads: 2, attempts: 2, completed: 1 })
  await expect(page.locator('.status5AlertBox')).toBeVisible()
  await expect(page.locator('.status5AlertBox a, .operation-error')).toHaveCount(0)
})
