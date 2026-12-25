import {
  test,
  expect,
  _electron as electron,
  type ElectronApplication,
  type Page
} from '@playwright/test'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

interface Control {
  seid?: string
  sn?: string
  binding?: 'bound_this' | 'unbound' | 'bound_other'
  firmware?: string
  ble?: string
  update?: boolean
  latestFirmware?: string
  latestBle?: string
  snValid?: boolean
  activated?: boolean
  activatedAt?: string
  gate?: boolean
  gateMethod?: string
  fault?: { id: string; method: string; error?: string }
}
let application: ElectronApplication
let page: Page
let directory: string
let control: Control

async function configure(update: Partial<Control>): Promise<void> {
  control = { ...control, ...update }
  const file = path.join(directory, 'control.json')
  await writeFile(file + '.tmp', JSON.stringify(control))
  await rename(file + '.tmp', file)
}
async function calls(): Promise<string[]> {
  return (await readFile(path.join(directory, 'calls.log'), 'utf8')).split('\n').filter(Boolean)
}
async function count(method: string): Promise<number> {
  return (await calls()).filter(call => call === method).length
}
async function launch(options: Control = {}): Promise<void> {
  directory = await mkdtemp(path.join(os.tmpdir(), 'imkey-device-pages-'))
  control = {}
  await configure(options)
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  )
  delete env.ELECTRON_RUN_AS_NODE
  delete env.IMKEY_E2E_LOG
  Object.assign(env, {
    IMKEY_CONNECTOR_MOCK: path.resolve('test/fixtures/device-pages-connector.cjs'),
    IMKEY_TEST_USER_DATA: directory,
    IMKEY_E2E_SCENARIO: 'ready',
    IMKEY_DEVICE_PAGES_CONTROL: path.join(directory, 'control.json'),
    IMKEY_DEVICE_PAGES_LOG: path.join(directory, 'calls.log')
  })
  application = await electron.launch({ args: [path.resolve('.'), '--lang=en-US'], env })
  page = await application.firstWindow()
  await application.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1440, 863)
  })
  await expect(page.locator('.appStart')).toBeVisible()
  await page.evaluate(() => window.imkey.device.call('importBindCode', 'A2345678'))
  await page.locator('.appStart button').click()
  await page.locator('.connectDevice button').first().click()
  await expect(page.getByTestId('device-verification-card')).toBeVisible()
  await expect(page.getByTestId('secure-check-button')).toBeEnabled()
}
async function tab(index: number): Promise<void> {
  await page.locator('.routerBar li').nth(index).click()
}
// Wait for the home identity read before changing the fixture for the next visit.
async function returnHome(): Promise<void> {
  const bindings = await count('bind_check')
  await tab(0)
  await expect.poll(() => count('bind_check')).toBe(bindings + 1)
  await expect(page.getByTestId('secure-check-button')).toBeEnabled()
}
async function devicePage(): Promise<void> {
  await tab(2)
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(
    page.locator('[data-testid="firmware-check-button"], [data-testid="firmware-upgrade-button"]')
  ).toBeEnabled()
}
async function verify(): Promise<void> {
  await page.getByTestId('secure-check-button').click()
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
}
async function expectVerificationHidden(): Promise<void> {
  const card = page.getByTestId('device-verification-card')
  await expect(card).toHaveAttribute('data-status', 'idle')
  await expect(card.getByTestId('secure-check-button')).toBeDisabled()
  await expect(card.locator('.verification-passed, .authenticity-row img')).toHaveCount(0)
  await expect(card.getByText('Verified', { exact: true })).toHaveCount(0)
  await expect(card.getByText('Activated', { exact: true })).toHaveCount(0)
  await expect(card).not.toContainText('2026-10-18')
}
async function expectConfirmingDevice(): Promise<void> {
  const card = page.getByTestId('device-verification-card')
  const status = card.getByRole('status')
  await expect(status).toBeVisible()
  await expect(status).toHaveText('Confirming device…')
  await expectVerificationHidden()
  await expect(card.getByTestId('device-details-link')).toHaveCount(0)
  await expect(card.locator('.activation-row dd')).toHaveText('—')
  await expect(card.locator('.activation-date-row dd')).toHaveText('—')
}
async function expectVerificationRestored(): Promise<void> {
  const card = page.getByTestId('device-verification-card')
  await expect(card).toHaveAttribute('data-status', 'success')
  await expect(card.getByRole('status')).toHaveCount(0)
  await expect(card.locator('.verification-passed img')).toBeVisible()
  await expect(card.locator('.activation-row dd')).toHaveText('Activated')
  await expect(card.locator('.activation-date-row dd')).toHaveText('2026-10-18')
  await expect(card.getByTestId('secure-check-button')).toBeEnabled()
}
async function checkFirmware(): Promise<void> {
  await page.getByTestId('firmware-check-button').click()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
}
async function closeError(): Promise<void> {
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('.el-message-box__headerbtn').click()
  await expect(dialog).not.toBeVisible()
}

async function enterBindingCode(code = 'A2345678'): Promise<void> {
  for (const [index, character] of [...code].entries()) {
    const input = page.locator('.tip5 input').nth(index)
    await input.fill('')
    await input.press(character)
  }
}

async function expectChangedNotice(): Promise<void> {
  await expect(page.locator('.connectDevice')).toHaveCount(0)
  await expect(page.locator('.homeBox')).toBeVisible()
  const dialog = page.locator('.device-recovery-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Device changed')
  await expect(dialog).toContainText(
    'The device or its binding has changed. Please reconnect the device.'
  )
  await expect(dialog.getByRole('button')).toHaveCount(1)
  await expect(dialog.getByRole('button', { name: 'Confirm', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: /continue|retry|cancel|close/i })).toHaveCount(0)
  await expect(dialog.locator('.el-message-box__headerbtn')).toHaveCount(0)
}

async function expectInitialLoading(): Promise<void> {
  await expect(page.getByTestId('device-page')).toBeVisible()
  await expect(page.locator('.status3')).toHaveCount(0)
  await expect(page.getByTestId('firmware-check-button')).toBeDisabled()
  await expect(page.getByTestId('firmware-check-button')).toHaveText('Check for updates')
  await expect(page.getByTestId('firmware-check-button')).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByTestId('firmware-check-button').locator('.fa-spin')).toHaveCount(0)
  await expect(page.getByTestId('firmware-check-result')).toHaveCount(0)
  await expect(page.getByTestId('firmware-upgrade-button')).toHaveCount(0)
  await expect(page.locator('.serial-number-row dd > span')).toHaveText('—')
  await expect(page.locator('.device-info-primary > div').last().locator('dd')).toHaveText('—')
  await expect(page.locator('.device-info-secondary > div').last().locator('dd')).toHaveText('—')
  await expect(page.locator('.exportBindCode')).toBeDisabled()
  await expectConfirmingDevice()
  await expect(page.getByTestId('secure-check-button')).toHaveText('Verify device')
  await expect(page.getByTestId('secure-check-button').locator('.fa-spin')).toHaveCount(0)
  expect(await count('device_secure_check')).toBe(0)
  expect(await count('device_sn_check')).toBe(0)
}

test.afterEach(async () => {
  await application?.close()
  if (directory) await rm(directory, { recursive: true, force: true })
})

for (const gateMethod of ['device_connect', 'get_firmware_version']) {
  test(`initial device loading keeps the page visible with placeholders while ${gateMethod} is pending`, async () => {
    await launch()
    const before = await count(gateMethod)
    const firmwareChecks = await count('cos_check_update')
    await configure({ gate: true, gateMethod, update: true })
    await tab(2)
    await expect.poll(() => count(gateMethod)).toBe(before + 1)
    await expectInitialLoading()
    await page.screenshot({ path: `/private/tmp/imkey-initial-device-${gateMethod}.png` })
    await page.getByTestId('firmware-check-button').evaluate(button => {
      ;(button as HTMLButtonElement).click()
    })
    expect(await count(gateMethod)).toBe(before + 1)
    await configure({ gate: false })
    await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
    await expect(page.locator('.device-info-primary > div').last()).toContainText('1.9.05')
    await expect(page.locator('.device-info-secondary > div').last()).toContainText('3.0.03')
    await expect(page.getByTestId('firmware-check-result')).toHaveAttribute(
      'data-status',
      'available'
    )
    await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
    expect(await count('cos_check_update')).toBe(firmwareChecks + 1)
    await expect(page.locator('.exportBindCode')).toBeEnabled()
    await expect(page.getByTestId('secure-check-button')).toBeEnabled()
    expect(await count('device_secure_check')).toBe(0)
    expect(await count('device_sn_check')).toBe(0)
    expect(await count('cos_update')).toBe(0)
  })
}

test('freshly authorized Home reuses the final connection check until an operation starts', async () => {
  await launch()
  expect(await count('device_connect')).toBe(1)
  await verify()
  expect(await count('device_connect')).toBe(3)
})

test('Device keeps cached firmware but withholds verification until binding is confirmed', async () => {
  await launch()
  await devicePage()
  await checkFirmware()
  await verify()
  await returnHome()
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
  const connections = await count('device_connect')
  const bindings = await count('bind_check')
  const firmwareChecks = await count('cos_check_update')
  const secureChecks = await count('device_secure_check')
  const snChecks = await count('device_sn_check')
  await configure({ gate: true, gateMethod: 'device_connect' })
  await tab(2)
  await expect.poll(() => count('device_connect')).toBe(connections + 1)
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.locator('.device-page-info [role="status"]')).toContainText(
    'Showing previous results'
  )
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
  await expect(page.locator('.exportBindCode')).toBeEnabled()
  await expectConfirmingDevice()
  await configure({ gateMethod: 'bind_check' })
  await expect.poll(() => count('bind_check')).toBe(bindings + 1)
  await expectConfirmingDevice()
  await configure({ gate: false })
  await expect(page.locator('.device-page-info .identity-refresh')).toHaveCount(0)
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
  await expect(page.locator('.exportBindCode')).toBeEnabled()
  await expectVerificationRestored()
  expect(await count('cos_check_update')).toBe(firmwareChecks)
  expect(await count('device_secure_check')).toBe(secureChecks)
  expect(await count('device_sn_check')).toBe(snChecks)
})

test('leaving initial loading discards its late response before a fresh device page opens', async () => {
  await launch()
  const checksBeforeEntry = await count('cos_check_update')
  const readsBeforeEntry = await count('get_firmware_version')
  await configure({ gate: true, gateMethod: 'get_firmware_version' })
  await tab(2)
  await expect.poll(() => count('get_firmware_version')).toBe(readsBeforeEntry + 1)
  await expectInitialLoading()
  await tab(0)
  await expectConfirmingDevice()
  await configure({ gate: false, sn: 'PAGE-SN-REFRESHED', firmware: '2.0.0' })
  await tab(2)
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-REFRESHED')
  await expect(page.getByTestId('device-info-card')).not.toContainText('PAGE-SN-A')
  await expect(page.locator('.device-info-primary > div').last()).toContainText('2.0.0')
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
  expect(await count('get_firmware_version')).toBe(readsBeforeEntry + 2)
  expect(await count('cos_check_update')).toBe(checksBeforeEntry + 1)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('same-device page visits recheck identity and reuse firmware and verification results', async () => {
  await launch()
  await verify()
  await devicePage()
  const serialReads = await count('get_sn')
  const firmwareChecks = await count('cos_check_update')
  const secureChecks = await count('device_secure_check')
  const snChecks = await count('device_sn_check')
  const connections = await count('device_connect')
  const bindings = await count('bind_check')
  await configure({ gate: true, gateMethod: 'device_connect' })
  await tab(0)
  await expect.poll(() => count('device_connect')).toBe(connections + 1)
  await expectConfirmingDevice()
  await configure({ gateMethod: 'bind_check' })
  await expect.poll(() => count('bind_check')).toBe(bindings + 1)
  await expectConfirmingDevice()
  await configure({ gate: false })
  await expectVerificationRestored()
  await devicePage()
  await expect.poll(() => count('bind_check')).toBe(bindings + 2)
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
  expect(await count('device_connect')).toBe(connections + 2)
  expect(await count('get_sn')).toBe(serialReads)
  expect(await count('cos_check_update')).toBe(firmwareChecks)
  expect(await count('device_secure_check')).toBe(secureChecks)
  expect(await count('device_sn_check')).toBe(snChecks)
  const before = await calls()
  await page.clock.install()
  await page.clock.fastForward(60000)
  expect(await calls()).toEqual(before)
})

test('fast navigation while a Home identity check is pending preserves the authorized session', async () => {
  await launch()
  await verify()
  await devicePage()
  const firmwareChecks = await count('cos_check_update')
  const secureChecks = await count('device_secure_check')
  const connections = await count('device_connect')
  const bindings = await count('bind_check')
  await configure({ gate: true, gateMethod: 'device_connect' })
  await tab(0)
  await expect.poll(() => count('device_connect')).toBe(connections + 1)
  await expectConfirmingDevice()
  await tab(2)
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expectConfirmingDevice()
  await configure({ gate: false })
  await expect.poll(() => count('bind_check')).toBe(bindings + 1)
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expectVerificationRestored()
  expect(await count('device_connect')).toBeGreaterThanOrEqual(connections + 2)
  expect(await count('cos_check_update')).toBe(firmwareChecks)
  expect(await count('device_secure_check')).toBe(secureChecks)
})

test('rapid Home, Apps and Device navigation stays authorized during the first device identity check', async () => {
  await launch()
  await tab(1)
  await expect(page.locator('.appItem')).toHaveCount(1)
  const connections = await count('device_connect')
  // Keep the first Device visit in flight through the next navigation cycle.
  await configure({ gate: true, gateMethod: 'device_connect' })
  try {
    await tab(2)
    await expect.poll(() => count('device_connect')).toBe(connections + 1)
    await tab(0)
    await expect(page).toHaveURL(/#\/home\/welcomeHome$/)
    await tab(1)
    await expect(page).toHaveURL(/#\/home\/manager$/)
    await tab(2)
    await expect(page).toHaveURL(/#\/home\/setting$/)
    await expect(page.locator('.serial-number-row dd > span')).toHaveText('—')
    await expect(page.getByTestId('secure-check-button')).toBeDisabled()
  } finally {
    await configure({ gate: false })
  }
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('secure-check-button')).toBeEnabled()
  await expect(page.locator('.connectDevice')).toHaveCount(0)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('home verification shares activation and genuine results with the device page', async () => {
  await launch()
  await verify()
  await expect(page.getByTestId('secure-check-result')).toContainText('2026-10-18')
  const activationLabel = await page.locator('.activation-row dt').boundingBox()
  const activationValue = await page.locator('.activation-row dd').boundingBox()
  expect(activationValue!.x - (activationLabel!.x + activationLabel!.width)).toBeGreaterThanOrEqual(
    8
  )
  await page.screenshot({ path: '/private/tmp/imkey-home-verified.png' })
  await page.getByTestId('device-details-link').click()
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
  await expect(page.getByTestId('secure-check-result')).toContainText('2026-10-18')
  await page.screenshot({ path: '/private/tmp/imkey-device-verified.png' })
  const firmwareChecksBeforeHome = await count('cos_check_update')
  await tab(0)
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
  expect(await count('device_secure_check')).toBe(1)
  expect(await count('device_sn_check')).toBe(1)
  expect(await count('cos_check_update')).toBe(firmwareChecksBeforeHome)
})

test('device-page verification is reused when returning home without checking firmware', async () => {
  await launch()
  await devicePage()
  const firmwareChecks = await count('cos_check_update')
  await verify()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  expect(await count('cos_check_update')).toBe(firmwareChecks)
  const firmwareChecksBeforeHome = await count('cos_check_update')
  await tab(0)
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
  expect(await count('device_secure_check')).toBe(1)
  expect(await count('device_sn_check')).toBe(1)
  expect(await count('cos_check_update')).toBe(firmwareChecksBeforeHome)
})

test('the first automatic firmware check is pending without a result until the response arrives', async () => {
  await launch()
  const firmwareChecks = await count('cos_check_update')
  await configure({ gate: true, gateMethod: 'cos_check_update' })
  await tab(2)
  await expect.poll(() => count('cos_check_update')).toBe(firmwareChecks + 1)
  await expect(page.getByTestId('firmware-check-button')).toBeDisabled()
  await expect(page.getByTestId('firmware-check-button')).toHaveText('Check for updates')
  await expect(page.getByTestId('firmware-check-button').locator('.fa-spin')).toHaveCount(0)
  await expect(page.getByTestId('firmware-check-button')).toHaveAttribute('aria-busy', 'true')
  await expect(page.getByTestId('firmware-check-result')).toHaveCount(0)
  await expect(page.getByTestId('firmware-upgrade-button')).toHaveCount(0)
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('secure-check-button')).toBeDisabled()
  await expect(page.locator('.exportBindCode')).toBeDisabled()
  await expect(page.locator('.copy-sn')).toBeDisabled()
  await configure({ gate: false })
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
  await expect(page.getByTestId('secure-check-button')).toBeEnabled()
  await expect(page.locator('.exportBindCode')).toBeEnabled()
  await expect(page.locator('.copy-sn')).toBeEnabled()
  expect(await count('device_secure_check')).toBe(0)
  expect(await count('device_sn_check')).toBe(0)
})

test('initial metadata failure retries device reads and then checks firmware', async () => {
  await launch()
  const firmwareChecks = await count('cos_check_update')
  await configure({
    fault: { id: 'serial-failure', method: 'get_sn', error: 'serial_read_failed' }
  })
  await tab(2)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('serial_read_failed')
  await expect(page.getByTestId('device-page')).toBeVisible()
  await expect(page.getByTestId('firmware-check-result')).toHaveCount(0)
  expect(await count('cos_check_update')).toBe(firmwareChecks)
  await dialog.getByRole('button', { name: 'Retry', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  expect(await count('cos_check_update')).toBe(firmwareChecks + 1)
})

test('device connection failure keeps placeholders and allows an explicit retry', async () => {
  await launch()
  await verify()
  await configure({
    fault: { id: 'initial-disconnect', method: 'device_connect', error: 'device_not_connected' }
  })
  await tab(2)
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await closeError()

  const card = page.getByTestId('device-info-card')
  await expect(card).toBeVisible()
  await expect(card).not.toContainText('PAGE-SN-A')
  await expect(page.locator('.device-info-primary > div').first().locator('dd span')).toHaveText(
    '—'
  )
  await expect(page.locator('.device-info-primary > div').last().locator('dd')).toHaveText('—')
  await expect(page.locator('.device-info-secondary > div').last().locator('dd')).toHaveText('—')
  await expect(page.getByTestId('firmware-check-button')).toBeDisabled()
  await expect(page.locator('.exportBindCode')).toBeDisabled()
  await expect(page.getByTestId('secure-check-button')).toBeDisabled()
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute('data-status', 'idle')
  await expect(page.locator('.activation-row dd')).toHaveText('—')
  await expect(page.locator('.activation-date-row dd')).toHaveText('—')
  await expect(page.getByTestId('secure-check-result')).not.toContainText('2026-10-18')
  await expect(page.getByTestId('device-page-error')).toBeVisible()

  // A background Manager software update result must not clear a device error.
  for (const available of [true, false]) {
    await application.evaluate(({ app }, updateAvailable) => {
      const require = process
        .getBuiltinModule('module')
        .createRequire(app.getAppPath() + '/package.json')
      const updater = require('electron-updater').autoUpdater
      updater.emit(updateAvailable ? 'update-available' : 'update-not-available', {
        version: '2.2.1',
        releaseNotes: ''
      })
    }, available)
    await expect(page.locator('.tip6')).toHaveCount(available ? 1 : 0)
    await expect(page.getByTestId('device-page-error')).toBeVisible()
    await expect(page.locator('.serial-number-row dd > span')).toHaveText('—')
    await expect(page.getByTestId('firmware-check-button')).toBeDisabled()
    await expect(page.getByTestId('secure-check-button')).toBeDisabled()
  }

  await page.getByTestId('device-page-retry').click()
  await expect(page.getByTestId('device-page-error')).toHaveCount(0)
  await expect(card).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
  await expect(page.getByTestId('secure-check-button')).toBeEnabled()
})

for (const gateMethod of ['device_connect', 'cos_check_update']) {
  test(`firmware refresh keeps the current page and verification visible while ${gateMethod} is pending`, async () => {
    await launch()
    await devicePage()
    await checkFirmware()
    await verify()
    const firmwareText = await page.getByTestId('firmware-check-result').innerText()
    const firmwareChecks = await count('cos_check_update')
    const serialReads = await count('get_sn')
    const gatedCalls = await count(gateMethod)
    await configure({ gate: true, gateMethod })
    await page.getByTestId('firmware-check-button').evaluate(button => {
      const target = button as HTMLButtonElement
      target.click()
      target.click()
    })
    await expect.poll(() => count(gateMethod)).toBe(gatedCalls + 1)
    await expect(page.getByTestId('firmware-check-button')).toBeDisabled()
    await expect(page.getByTestId('firmware-check-button')).toHaveAttribute('aria-busy', 'true')
    await expect(page.getByTestId('firmware-check-button').locator('.fa-spin')).toBeVisible()
    await expect(page.getByTestId('firmware-check-button')).toHaveText('Checking for updates…')
    await expect(page.getByTestId('firmware-check-result')).toHaveText(firmwareText)
    await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
    await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
    await expect(page.locator('.device-info-primary > div').last()).toContainText('1.9.05')
    await expect(page.locator('.device-info-secondary > div').last()).toContainText('3.0.03')
    await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
      'data-status',
      'success'
    )
    await expect(page.getByTestId('secure-check-result')).toContainText('2026-10-18')
    await expect(page.locator('.status3')).toHaveCount(0)
    await configure({ gate: false })
    await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
    await expect(page.getByTestId('firmware-check-button')).toHaveAttribute('aria-busy', 'false')
    await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
    expect(await count('cos_check_update')).toBe(firmwareChecks + 1)
    expect(await count('get_sn')).toBe(serialReads)
  })
}

test('device verification preserves firmware information during its connection and server checks', async () => {
  await launch()
  await devicePage()
  await checkFirmware()
  const firmwareChecks = await count('cos_check_update')
  const firmwareText = await page.getByTestId('firmware-check-result').innerText()
  const connections = await count('device_connect')
  const snChecks = await count('device_sn_check')
  await configure({ gate: true, gateMethod: 'device_connect' })
  await page.getByTestId('secure-check-button').click()
  await expect.poll(() => count('device_connect')).toBe(connections + 1)
  await expect(page.getByTestId('secure-check-button')).toBeDisabled()
  await expect(page.getByTestId('secure-check-button')).toHaveText('Verifying…')
  await expect(page.getByTestId('secure-check-button').locator('.fa-spin')).toBeVisible()
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('firmware-check-result')).toHaveText(firmwareText)
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  await configure({ gate: true, gateMethod: 'device_sn_check' })
  await expect.poll(() => count('device_sn_check')).toBe(snChecks + 1)
  await expect(page.getByTestId('firmware-check-result')).toHaveText(firmwareText)
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await configure({ gate: false })
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
  await expect(page.getByTestId('firmware-check-result')).toHaveText(firmwareText)
  expect(await count('cos_check_update')).toBe(firmwareChecks)
})

test('a failed explicit firmware refresh preserves device and verification data and can retry', async () => {
  await launch()
  await devicePage()
  await verify()
  const serialReads = await count('get_sn')
  await configure({
    fault: { id: 'refresh-failure', method: 'cos_check_update', error: 'firmware_check_failed' }
  })
  await page.getByTestId('firmware-check-button').click()
  await expect(page.locator('.alert3')).toContainText('firmware_check_failed')
  await page.locator('.alert3 button').click()
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
  await expect(page.getByTestId('secure-check-result')).toContainText('2026-10-18')
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'failed')
  expect(await count('get_sn')).toBe(serialReads)
  const checksBeforeReturn = await count('cos_check_update')
  await tab(0)
  await devicePage()
  expect(await count('cos_check_update')).toBe(checksBeforeReturn)
  await expect(page.getByTestId('firmware-check-result')).toHaveCount(0)
  await page.getByTestId('firmware-check-button').click()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
  // Failed update checks keep the confirmed metadata available for later retries.
  expect(await count('get_sn')).toBe(serialReads)
})

async function disconnectDuringVerification(target: 'home' | 'device') {
  await launch()
  if (target === 'device') await devicePage()
  await configure({
    fault: {
      id: 'verification-disconnect',
      method: 'device_connect',
      error: 'device_not_connected'
    }
  })
  const before = (await calls()).length
  await page.getByTestId('secure-check-button').click()
  const retry = page.getByRole('dialog').getByRole('button', { name: 'Retry', exact: true })
  await expect(retry).toBeVisible()
  expect((await calls()).slice(before)).toEqual(['device_connect'])
  await expectVerificationHidden()
  await expect(page.getByTestId('device-verification-card')).not.toContainText('Confirming device…')
  if (target === 'device') await expect(page.getByTestId('device-page-error')).toBeVisible()
  return retry
}

test('closing the home verification recovery dialog leaves the disconnected card idle', async () => {
  await disconnectDuringVerification('home')
  const before = (await calls()).length
  await closeError()
  await expectVerificationHidden()
  const card = page.getByTestId('device-verification-card')
  await expect(card.getByRole('status')).toHaveCount(0)
  await expect(card).toHaveAttribute('aria-busy', 'false')
  expect((await calls()).slice(before)).toEqual([])
})

for (const target of ['home', 'device'] as const) {
  test(`${target} verification recovery confirms binding before resuming on the same device`, async () => {
    const retry = await disconnectDuringVerification(target)
    const before = (await calls()).length
    await configure({ gate: true, gateMethod: 'bind_check' })
    try {
      await retry.click()
      await expect
        .poll(async () => (await calls()).slice(before))
        .toEqual(['device_connect', 'get_seid', 'bind_check'])
      await expectConfirmingDevice()
    } finally {
      await configure({ gate: false })
    }
    await expectVerificationRestored()
    expect(await count('device_secure_check')).toBe(1)
    expect(await count('device_sn_check')).toBe(1)
    if (target === 'device') {
      await expect(page.getByTestId('device-page-error')).toHaveCount(0)
      await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
      await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
      await expect(page.locator('.exportBindCode')).toBeEnabled()
    }
  })

  test(`${target} verification recovery redirects a replacement device without verifying it`, async () => {
    const retry = await disconnectDuringVerification(target)
    await configure({ seid: 'DEVICE-B', sn: 'PAGE-SN-B' })
    const before = (await calls()).length
    await retry.click()
    await expect(page.locator('.device-recovery-dialog:not(.device-changed-dialog)')).toHaveCount(0)
    await expectChangedNotice()
    await expectVerificationHidden()
    expect((await calls()).slice(before)).toEqual(['device_connect', 'get_seid'])
    await reconnectWithClearedVerification()
    expect(await count('device_secure_check')).toBe(0)
    expect(await count('device_sn_check')).toBe(0)
  })

  test(`${target} verification recovery skips extra connection checks after a device verdict`, async () => {
    await launch()
    if (target === 'device') await devicePage()
    await configure({
      fault: { id: 'illegal', method: 'device_secure_check', error: 'imkey_tsm_device_illegal' }
    })
    await page.getByTestId('secure-check-button').click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toContainText('device illegal')
    const before = (await calls()).length
    await dialog.getByRole('button', { name: 'Retry', exact: true }).click()
    await expectVerificationRestored()
    const identity = ['device_connect', 'get_seid', 'bind_check']
    expect((await calls()).slice(before)).toEqual([
      ...identity,
      'device_secure_check',
      'device_sn_check',
      ...identity
    ])
  })
}

test('a device replacement while verification is in progress cannot publish the old result', async () => {
  await launch({ gate: true, gateMethod: 'device_sn_check' })
  await page.getByTestId('secure-check-button').click()
  await expect.poll(() => count('device_sn_check')).toBe(1)
  await expect(page.getByTestId('secure-check-button')).toBeDisabled()
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'checking'
  )
  await configure({ gate: false, seid: 'DEVICE-B', sn: 'PAGE-SN-B' })
  await expectChangedNotice()
  await reconnectWithClearedVerification()
})

for (const method of ['device_secure_check', 'device_sn_check']) {
  test(`failed reverification at ${method} clears the previous success across pages`, async () => {
    await launch()
    await verify()
    await configure({ fault: { id: method, method, error: 'verification_test_failed' } })
    await page.getByTestId('secure-check-button').click()
    await expect(page.getByRole('dialog')).toContainText('verification_test_failed')
    await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
      'data-status',
      'idle'
    )
    await expect(page.getByTestId('secure-check-result')).not.toContainText('2026-10-18')
    await closeError()
    await devicePage()
    await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
      'data-status',
      'idle'
    )
    await expect(page.getByTestId('secure-check-result')).not.toContainText('2026-10-18')
  })
}

test('a missing first-activation date stays unknown instead of using verification time', async () => {
  await launch({ activatedAt: '' })
  await verify()
  await page.getByTestId('device-details-link').click()
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('secure-check-result')).toContainText('—')
  await expect(page.getByTestId('secure-check-result')).not.toContainText('2026-10-18')
})

test('an unrecognized SN cannot produce a successful verification result', async () => {
  await launch({ snValid: false })
  await page.getByTestId('secure-check-button').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute('data-status', 'idle')
  await expect(page.getByTestId('device-details-link')).toHaveCount(0)
  expect(await count('device_secure_check')).toBe(1)
  expect(await count('device_sn_check')).toBe(1)
})

test('a genuine device with an inactive SN displays its actual activation status', async () => {
  await launch({ activated: false, activatedAt: '' })
  await verify()
  await expect(page.getByTestId('secure-check-result')).toContainText(/not activated/i)
  await expect(page.getByTestId('secure-check-result')).toContainText('—')
})

test('cached COS upgrade accepts a click on return and waits for identity before preflight', async () => {
  await launch()
  await devicePage()
  const checked = await count('cos_check_update')
  const serialReads = await count('get_sn')
  await configure({ update: true })
  await page.getByTestId('firmware-check-button').click()
  await expect(page.getByTestId('firmware-upgrade-button')).toBeVisible()
  expect(await count('cos_check_update')).toBe(checked + 1)
  expect(await count('get_sn')).toBe(serialReads)
  await page.screenshot({ path: '/private/tmp/imkey-device-update-available.png' })
  await returnHome()
  const beforeUpgrade = (await calls()).length
  await configure({ gate: true, gateMethod: 'device_connect' })
  try {
    await devicePage()
    await expect(page.getByTestId('firmware-check-result')).toHaveAttribute(
      'data-status',
      'available'
    )
    await expect(page.getByTestId('firmware-check-button')).toHaveCount(0)
    await page.getByTestId('firmware-upgrade-button').click()
    await expect.poll(async () => (await calls()).slice(beforeUpgrade)).toEqual(['device_connect'])
    await expect(page.locator('dialog.firmware-progress-dialog')).not.toBeVisible()
    expect(await count('cos_check_update')).toBe(checked + 1)
    expect(await count('cos_update')).toBe(0)
  } finally {
    await configure({ gate: false })
  }
  await expect(page.locator('.alert2')).toContainText('Update completed')
  const upgradeCalls = (await calls()).slice(beforeUpgrade)
  const preflight = upgradeCalls.slice(0, upgradeCalls.indexOf('cos_update'))
  expect(preflight).toEqual([
    // The queued click cannot replace the preflight's own identity check.
    'device_connect',
    'get_seid',
    'bind_check',
    'device_connect',
    'get_seid',
    'bind_check',
    'bind_check',
    'btc_get_xpub',
    'get_seid',
    'get_seid',
    'device_connect',
    'get_seid',
    'bind_check',
    'get_upgrade_seid'
  ])
  expect(await count('cos_update')).toBe(1)
  expect(await count('bind_acquire')).toBe(1)
})

test('device replacement during reentry drops a queued COS upgrade before any preflight', async () => {
  await launch({ update: true })
  await devicePage()
  await returnHome()
  const before = (await calls()).length
  await configure({ gate: true, gateMethod: 'get_seid' })
  try {
    await devicePage()
    await expect
      .poll(async () => (await calls()).slice(before))
      .toEqual(['device_connect', 'get_seid'])
    await page.getByTestId('firmware-upgrade-button').click()
    await expect(page.locator('dialog.firmware-progress-dialog')).not.toBeVisible()
  } finally {
    await configure({ gate: false, seid: 'DEVICE-B', sn: 'PAGE-SN-B' })
  }
  await expectChangedNotice()
  await expect(page.getByTestId('firmware-upgrade-button')).toHaveCount(0)
  await expect(page.getByTestId('firmware-check-result')).toHaveCount(0)
  await expect(page.getByTestId('device-info-card')).not.toContainText('PAGE-SN-A')
  expect((await calls()).slice(before)).toEqual(['device_connect', 'get_seid'])
  await reconnectWithClearedVerification()
})

test('an explicit firmware check clicked on reentry updates the cached action once', async () => {
  await launch()
  await devicePage()
  await returnHome()
  const checks = await count('cos_check_update')
  const bindings = await count('bind_check')
  await configure({ gate: true, gateMethod: 'bind_check', update: true })
  try {
    await devicePage()
    await expect.poll(() => count('bind_check')).toBe(bindings + 1)
    await page.getByTestId('firmware-check-button').click()
    expect(await count('cos_check_update')).toBe(checks)
  } finally {
    await configure({ gate: false })
  }
  await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute(
    'data-status',
    'available'
  )
  expect(await count('cos_check_update')).toBe(checks + 1)
  expect(await count('cos_update')).toBe(0)
})

test('a cached upgrade including Bluetooth still waits for confirmation after reentry', async () => {
  await launch({ update: true, latestBle: '3.0.04' })
  await devicePage()
  await returnHome()
  const checks = await count('cos_check_update')
  await configure({ gate: true, gateMethod: 'bind_check' })
  try {
    await devicePage()
    await page.getByTestId('firmware-upgrade-button').click()
    await expect(page.locator('.alert2')).not.toBeVisible()
  } finally {
    await configure({ gate: false })
  }
  await expect(page.locator('.alert2 button')).toBeVisible()
  expect(await count('cos_check_update')).toBe(checks)
  expect(await count('cos_update')).toBe(0)
})

test('a failed firmware check stays incomplete until a successful explicit retry is cached', async () => {
  await launch()
  await devicePage()
  await configure({
    fault: { id: 'firmware-failure', method: 'cos_check_update', error: 'firmware_check_failed' }
  })
  await page.getByTestId('firmware-check-button').click()
  await expect(page.locator('.alert3')).toContainText('firmware_check_failed')
  await page.locator('.alert3 button').click()
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.locator('.device-info-primary > div').last()).toContainText('1.9.05')
  await expect(page.locator('.device-info-secondary > div').last()).toContainText('3.0.03')
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'failed')
  await expect(page.getByTestId('firmware-check-result')).toContainText(/incomplete/i)
  await expect(page.getByTestId('firmware-upgrade-button')).toHaveCount(0)
  const before = await count('cos_check_update')
  await page.getByTestId('firmware-check-button').click()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  expect(await count('cos_check_update')).toBe(before + 1)
  await tab(0)
  await expect(page.getByTestId('secure-check-button')).toBeEnabled()
  await devicePage()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  expect(await count('cos_check_update')).toBe(before + 1)
})

test('firmware checking only reads device identity and versions without binding or authenticity checks', async () => {
  await launch()
  await devicePage()
  await configure({ binding: 'unbound' })
  const before = (await calls()).length
  await checkFirmware()
  expect((await calls()).slice(before)).toEqual([
    'device_connect',
    'get_seid',
    'get_ble_version',
    'get_firmware_version',
    'cos_check_update',
    'device_connect',
    'get_seid'
  ])
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute('data-status', 'idle')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

for (const target of ['home', 'device'] as const) {
  for (const changed of ['identity', 'binding', 'disconnected', 'read-failure'] as const) {
    test(
      changed +
        ' on ' +
        target +
        ' reentry never exposes verification while connecting or after failure',
      async () => {
        await launch()
        await verify()
        await devicePage()
        await expectVerificationRestored()
        if (target === 'device') {
          await returnHome()
          await expectVerificationRestored()
        }
        const firmwareChecks = await count('cos_check_update')
        const secureChecks = await count('device_secure_check')
        const snChecks = await count('device_sn_check')
        const connections = await count('device_connect')
        const change: Control = {
          identity: { seid: 'DEVICE-B', sn: 'PAGE-SN-B' },
          binding: { binding: 'unbound' as const },
          disconnected: {
            fault: {
              id: 'disconnected-reentry',
              method: 'device_connect',
              error: 'device_not_connected'
            }
          },
          'read-failure': {
            fault: { id: 'identity-reentry', method: 'get_seid', error: 'identity_read_failed' }
          }
        }[changed]
        await configure({ gate: true, gateMethod: 'device_connect' })
        try {
          await tab(target === 'home' ? 0 : 2)
          await expect.poll(() => count('device_connect')).toBe(connections + 1)
          await expectConfirmingDevice()
          // Replace A with B while connection is still pending, before get_seid.
          await configure(change)
          if (target === 'device') {
            await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
            await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
          }
          await expectConfirmingDevice()
        } finally {
          await configure({ gate: false })
        }
        await expect(page.getByRole('dialog')).toBeVisible()
        await expect(page.locator('body')).not.toContainText('PAGE-SN-A')
        await expectVerificationHidden()
        expect(await count('device_connect')).toBe(connections + 1)
        expect(await count('cos_check_update')).toBe(firmwareChecks)
        expect(await count('device_secure_check')).toBe(secureChecks)
        expect(await count('device_sn_check')).toBe(snChecks)
        if (changed === 'identity' || changed === 'binding')
          await reconnectWithClearedVerification()
      }
    )
  }
}

async function reconnectWithClearedVerification(): Promise<void> {
  await expectChangedNotice()
  await page.locator('.device-recovery-dialog').getByRole('button', { name: 'Confirm' }).click()
  await expect(page.locator('.device-recovery-dialog')).not.toBeVisible()
  await expect(page.locator('.connectDevice')).toBeVisible()
  await expect(page.locator('.homeBox')).toHaveCount(0)
  // Seed the now-connected device's binding file so this checks the direct home-entry path.
  await configure({ binding: 'bound_this' })
  await page.evaluate(() => window.imkey.device.call('importBindCode', 'A2345678'))
  const methods = ['device_secure_check', 'device_sn_check', 'get_sn']
  const before = await Promise.all(methods.map(count))
  await page.locator('.connectDevice button').first().click()
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute('data-status', 'idle')
  await expect(page.getByTestId('device-details-link')).toHaveCount(0)
  await expect(page.getByTestId('secure-check-result')).not.toContainText('2026-10-18')
  await expect(page.locator('body')).not.toContainText('PAGE-SN-A')
  expect(await Promise.all(methods.map(count))).toEqual(before)
}

for (const changed of ['identity', 'binding'] as const) {
  const replacement: Control =
    changed === 'identity' ? { seid: 'DEVICE-B', sn: 'PAGE-SN-B' } : { binding: 'unbound' }

  test(`${changed} change on Apps entry cancels a queued installation and prompts for reconnection`, async () => {
    await launch()
    await verify()
    await devicePage()
    await checkFirmware()
    await returnHome()
    const appReads = await count('check_update')
    const firmwareChecks = await count('cos_check_update')
    const connections = await count('device_connect')
    await configure({ gate: true, gateMethod: 'device_connect' })
    try {
      await tab(1)
      await expect.poll(() => count('device_connect')).toBe(connections + 1)
      await page.locator('.appItem a').last().click()
      expect(await count('app_download')).toBe(0)
    } finally {
      await configure({ gate: false, ...replacement })
    }
    await expectChangedNotice()
    await expect(page.locator('.appItem')).toHaveCount(0)
    expect(await count('check_update')).toBe(appReads)
    expect(await count('cos_check_update')).toBe(firmwareChecks)
    expect(await count('app_download')).toBe(0)
    expect(await count('app_update')).toBe(0)
    if (changed === 'identity') {
      await page.keyboard.press('Escape')
      await page
        .locator('.el-overlay')
        .last()
        .click({ position: { x: 8, y: 8 } })
      await expectChangedNotice()
      await page.screenshot({
        path: '/private/tmp/imkey-device-changed-notice.png',
        animations: 'disabled'
      })
    }
    expect(await count('device_connect')).toBe(connections + 1)
    await reconnectWithClearedVerification()
  })

  test(`${changed} change blocks a cached firmware upgrade and clears the previous device state`, async () => {
    await launch({ update: true })
    await verify()
    await devicePage()
    await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
    await returnHome()
    const bindings = await count('bind_check')
    await devicePage()
    await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
    await expect.poll(() => count('bind_check')).toBe(bindings + 1)
    const upgrades = await count('cos_update')
    await configure(replacement)
    await page.getByTestId('firmware-upgrade-button').click()
    await expectChangedNotice()
    expect(await count('cos_update')).toBe(upgrades)
    await expect(page.getByTestId('firmware-upgrade-button')).toHaveCount(0)
    await expect(page.getByTestId('firmware-check-result')).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('PAGE-SN-A')
    await reconnectWithClearedVerification()
  })

  test(`${changed} change blocks exporting the previous device binding code`, async () => {
    await launch()
    await verify()
    await devicePage()
    await expect(page.locator('.exportBindCode')).toBeEnabled()
    await configure(replacement)
    await page.locator('.exportBindCode').click()
    await expectChangedNotice()
    await expect(page.locator('.alert4')).toHaveCount(0)
    await expect(page.locator('.codeBox')).toHaveCount(0)
    await expect(page.locator('body')).not.toContainText('A2345678')
    await reconnectWithClearedVerification()
  })
}

test('binding code export remains available for the same bound device', async () => {
  await launch()
  await verify()
  await devicePage()
  const connections = await count('device_connect')
  await page.locator('.exportBindCode').click()
  await expect(page.locator('.alert4 .codeBox')).toHaveText('A2345678')
  expect(await count('device_connect')).toBeGreaterThan(connections)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.locator('.alert4 button').click()
  await expect(page.getByTestId('device-verification-card')).toHaveAttribute(
    'data-status',
    'success'
  )
})

for (const replaced of [false, true]) {
  test(`firmware retry after a failed rebind ${replaced ? 'rejects a replacement device' : 'requires reconnection before resuming the same unbound device'}`, async () => {
    await launch({ update: true })
    await devicePage()
    await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
    await configure({
      fault: { id: 'upgrade-rebind', method: 'bind_acquire', error: 'upgrade_rebind_failed' }
    })
    await page.getByTestId('firmware-upgrade-button').click()
    await expect(page.locator('.alert3')).toContainText('upgrade_rebind_failed')
    expect(await count('cos_update')).toBe(1)
    await page.locator('.alert3 button').click()
    if (!replaced) {
      await tab(0)
      await expect(page.locator('.connectDevice')).toBeVisible()
      await expect(page.locator('.homeBox')).toHaveCount(0)
      expect(await count('cos_update')).toBe(1)
    }
    const beforeRetry = (await calls()).length
    await configure({
      ...(replaced ? { seid: 'DEVICE-B' } : {}),
      fault: undefined
    })
    if (replaced) await page.getByTestId('firmware-upgrade-button').click()
    else await page.locator('.connectDevice button').first().click()
    if (replaced) {
      await expectChangedNotice()
      expect(await count('cos_update')).toBe(1)
      expect(await count('bind_acquire')).toBe(1)
      await expect(page.getByTestId('firmware-upgrade-button')).toHaveCount(0)
    } else {
      await expect(page.locator('.tip5 input')).toHaveCount(8)
      expect(await count('bind_acquire')).toBe(1)
      expect(await count('register_address')).toBe(0)
      const checkpoint = JSON.parse(
        await readFile(path.join(directory, 'firmware-recovery/E2ESEID.json'), 'utf8')
      )
      expect(checkpoint.phase).toBe('bind')
      await enterBindingCode()
      await expect(page.getByTestId('device-verification-card')).toBeVisible()
      await expect(page.locator('.homeBox')).toBeVisible()
      await expect(page.getByTestId('secure-check-button')).toBeEnabled()
      expect(await count('cos_update')).toBe(1)
      expect(await count('bind_acquire')).toBe(2)
      expect(await count('register_address')).toBeGreaterThan(0)
    }
    const retryCalls = (await calls()).slice(beforeRetry)
    expect(retryCalls).not.toContain('cos_update')
    if (replaced) expect(retryCalls).toEqual(['device_connect', 'get_upgrade_seid'])
    else {
      expect(retryCalls.slice(0, 4)).toEqual([
        'device_connect',
        'is_bl_status',
        'get_seid',
        'get_upgrade_seid'
      ])
      expect(retryCalls.indexOf('cos_check_update')).toBeGreaterThanOrEqual(0)
      expect(retryCalls.indexOf('bind_acquire')).toBeGreaterThanOrEqual(0)
      expect(retryCalls.indexOf('cos_check_update')).toBeLessThan(
        retryCalls.indexOf('bind_acquire')
      )
      expect(retryCalls.join(',')).toContain('btc_get_xpub,get_seid')
    }
  })
}

test('a temporary connection failure preserves the firmware upgrade action for a successful retry', async () => {
  await launch({ update: true })
  await devicePage()
  await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
  await configure({
    fault: { id: 'upgrade-connect', method: 'device_connect', error: 'device_not_connected' }
  })
  await page.getByTestId('firmware-upgrade-button').click()
  await expect(page.locator('.alert3')).toBeVisible()
  expect(await count('cos_update')).toBe(0)
  await page.locator('.alert3 button').click()
  await expect(page.getByTestId('device-info-card')).toContainText('PAGE-SN-A')
  await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
  await page.getByTestId('firmware-upgrade-button').click()
  await expect(page.locator('.alert2')).toContainText('Update completed')
  expect(await count('cos_update')).toBe(1)
  expect(await count('bind_acquire')).toBe(1)
})

test('upgrade immediately opens a modal during preflight and blocks dismissal and background actions', async () => {
  await launch({ update: true })
  await devicePage()
  const button = page.getByTestId('firmware-upgrade-button')
  await expect(button).toBeEnabled()
  const connections = await count('device_connect')
  const originalUrl = page.url()
  const appsTab = await page.locator('.routerBar li').nth(1).boundingBox()
  await configure({ gate: true, gateMethod: 'device_connect' })
  await button.click()
  const progress = page.locator('dialog.firmware-progress-dialog')
  await expect(progress).toBeVisible({ timeout: 1000 })
  await expect(progress).toHaveAttribute('data-phase', 'preparing')
  await expect(progress).toHaveAttribute('aria-busy', 'true')
  await expect(button).toBeDisabled()
  await expect(button).toHaveAttribute('aria-busy', 'true')
  await expect.poll(() => count('device_connect')).toBe(connections + 1)
  expect(await count('cos_update')).toBe(0)
  await page.keyboard.press('Escape')
  await expect(progress).toBeVisible()
  await page.mouse.click(appsTab!.x + appsTab!.width / 2, appsTab!.y + appsTab!.height / 2)
  await expect(page).toHaveURL(originalUrl)
  await expect(progress).toBeVisible()
  await button.evaluate(element => (element as HTMLButtonElement).click())
  expect(await count('device_connect')).toBe(connections + 1)
  await page.screenshot({ path: '/private/tmp/imkey-optimized-upgrade-preparing.png' })
  await configure({ gate: true, gateMethod: 'cos_update' })
  await expect.poll(() => count('cos_update')).toBe(1)
  await expect(progress).toHaveAttribute('data-phase', 'update')
  await page.screenshot({ path: '/private/tmp/imkey-optimized-upgrade-running.png' })
  await configure({ gate: false })
  await expect(page.locator('.alert2')).toContainText('Update completed')
  await page.locator('.alert2 button').click()
  await expect(page.locator('.device-info-primary > div').last()).toContainText('2.0.0')
  const checks = await count('cos_check_update')
  await checkFirmware()
  expect(await count('cos_check_update')).toBe(checks + 1)
  expect(await count('cos_update')).toBe(1)
})

test('Apps reuses the displayed firmware check but does not start an available upgrade', async () => {
  await launch({ update: true })
  const checks = await count('cos_check_update')
  await tab(1)
  await expect(page.locator('.appItem')).toHaveCount(1)
  await expect.poll(() => count('cos_check_update')).toBe(checks + 1)
  await expect.poll(async () => (await calls()).at(-1)).toBe('get_seid')
  await devicePage()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute(
    'data-status',
    'available'
  )
  await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
  await expect(page.getByTestId('firmware-check-button')).toHaveCount(0)
  expect(await count('cos_check_update')).toBe(checks + 1)
  const reads = await count('get_firmware_version')
  await tab(1)
  await expect(page.locator('.appItem')).toHaveCount(1)
  await configure({
    fault: { id: 'cached-app-upgrade', method: 'cos_update', error: 'cached_upgrade_started' }
  })
  await page.locator('.appItem a').last().click()
  await expect(page.locator('.appItem .col')).toBeVisible()
  expect(await count('app_download')).toBe(1)
  expect(await count('cos_update')).toBe(0)
  expect(await count('cos_check_update')).toBe(checks + 2)
  expect(await count('get_firmware_version')).toBe(reads)
  await devicePage()
  await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
  await expect(page.getByTestId('firmware-check-button')).toHaveCount(0)
  await expect(page.locator('.device-page-info .identity-refresh')).toHaveCount(0)
  await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
  expect(await count('cos_check_update')).toBe(checks + 2)
  expect(await count('cos_update')).toBe(0)
})

test('a Device firmware check is reused by Apps and remains current after installation', async () => {
  await launch()
  await devicePage()
  await checkFirmware()
  const checks = await count('cos_check_update')
  const versions = await count('get_firmware_version')
  await tab(1)
  await expect(page.locator('.appItem')).toHaveCount(1)
  await page.locator('.appItem a').last().click()
  await expect(page.locator('.appItem .col')).toBeVisible()
  expect(await count('cos_check_update')).toBe(checks + 1)
  expect(await count('get_firmware_version')).toBe(versions)
  expect(await count('cos_update')).toBe(0)
  await devicePage()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  expect(await count('cos_check_update')).toBe(checks + 1)
  expect(await count('get_firmware_version')).toBe(versions)
})

test('opening Apps after a failed rebind requires connection recovery before home access', async () => {
  await launch({ update: true })
  await devicePage()
  await configure({
    fault: { id: 'app-entry-rebind', method: 'bind_acquire', error: 'upgrade_rebind_failed' }
  })
  await page.getByTestId('firmware-upgrade-button').click()
  await expect(page.locator('.alert3')).toContainText('upgrade_rebind_failed')
  expect(await count('cos_update')).toBe(1)
  await page.locator('.alert3 button').click()
  await tab(1)
  await expect(page.locator('.connectDevice')).toBeVisible()
  await expect(page.locator('.homeBox')).toHaveCount(0)
  await page.screenshot({ path: '/private/tmp/imkey-optimized-apps-recovery-entry.png' })
  const beforeRetry = (await calls()).length
  await page.locator('.connectDevice button').first().click()
  await expect(page.locator('.tip5 input')).toHaveCount(8)
  expect(await count('bind_acquire')).toBe(1)
  expect(await count('register_address')).toBe(0)
  const checkpoint = JSON.parse(
    await readFile(path.join(directory, 'firmware-recovery/E2ESEID.json'), 'utf8')
  )
  expect(checkpoint.phase).toBe('bind')
  await enterBindingCode()
  await expect(page.getByTestId('device-verification-card')).toBeVisible()
  expect(await count('cos_update')).toBe(1)
  expect(await count('bind_acquire')).toBe(2)
  expect(await count('register_address')).toBeGreaterThan(0)
  const resumed = (await calls()).slice(beforeRetry)
  expect(resumed).not.toContain('cos_update')
  expect(resumed.indexOf('cos_check_update')).toBeGreaterThanOrEqual(0)
  expect(resumed.indexOf('bind_acquire')).toBeGreaterThanOrEqual(0)
  expect(resumed.indexOf('register_address')).toBeGreaterThanOrEqual(0)
  expect(resumed.indexOf('cos_check_update')).toBeLessThan(resumed.indexOf('bind_acquire'))
  expect(resumed.indexOf('bind_acquire')).toBeLessThan(resumed.indexOf('register_address'))
  await devicePage()
  await checkFirmware()
  expect(await count('cos_update')).toBe(1)
})

test('returning after firmware cache expiry reads the current device version before checking', async () => {
  await launch()
  await devicePage()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
  const checks = await count('cos_check_update')
  const reads = await count('get_firmware_version')
  await page.clock.install()
  await page.clock.fastForward(5 * 60 * 1000 + 1000)
  await configure({ firmware: '2.0.0', latestFirmware: '3.0.0' })
  await tab(0)
  await devicePage()
  await expect(page.locator('.device-info-primary > div').last()).toContainText('2.0.0')
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute(
    'data-status',
    'available'
  )
  await expect(page.getByTestId('firmware-upgrade-button')).toBeEnabled()
  expect(await count('cos_check_update')).toBe(checks + 1)
  expect(await count('get_firmware_version')).toBe(reads + 1)
  expect(await count('cos_update')).toBe(0)
})

test('a failed automatic check releases the controls and allows a retry', async () => {
  await launch()
  await configure({
    fault: {
      id: 'initial-firmware-error',
      method: 'cos_check_update',
      error: 'firmware_check_failed'
    }
  })
  await tab(2)
  await expect(page.locator('.alert3')).toContainText('firmware_check_failed')
  await page.locator('.alert3 button').click()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'failed')
  await expect(page.getByTestId('firmware-check-button')).toBeEnabled()
  await expect(page.getByTestId('secure-check-button')).toBeEnabled()
  await expect(page.locator('.exportBindCode')).toBeEnabled()
  await page.getByTestId('firmware-check-button').click()
  await expect(page.getByTestId('firmware-check-result')).toHaveAttribute('data-status', 'latest')
})
