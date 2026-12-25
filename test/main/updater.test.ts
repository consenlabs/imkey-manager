import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import { createRequire, Module } from 'node:module'
import type { BrowserWindow } from 'electron'
import { autoUpdater, CancellationToken } from 'electron-updater'
import { registerUpdater } from '../../src/main/updater'

type Handler = (event: { sender: unknown }) => unknown
const handlers = vi.hoisted(() => new Map<string, Handler>())
vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) }
}))
vi.mock('electron-updater', async importOriginal => {
  const { CancellationToken } = await importOriginal<typeof import('electron-updater')>()
  const { EventEmitter } = await import('node:events')
  return {
    CancellationToken,
    autoUpdater: Object.assign(new EventEmitter(), {
      checkForUpdates: vi.fn(),
      downloadUpdate: vi.fn(),
      quitAndInstall: vi.fn()
    })
  }
})

const send = vi.fn()
const beforeInstall = vi.fn()
const onInstallFailed = vi.fn()
const log = vi.fn()
const sender = { send }
const window = { isDestroyed: () => false, webContents: sender } as unknown as BrowserWindow
const download = vi.mocked(autoUpdater.downloadUpdate)
const updateInfo = { version: '2.2.1', files: [], releaseDate: '', path: 'update.zip', sha512: '' }
async function invoke(method: string, source: unknown = sender) {
  return handlers.get('updater:' + method)!({ sender: source })
}
function available(version = '2.2.1') {
  autoUpdater.emit('update-available', { ...updateInfo, version })
}
function pendingDownload() {
  let resolve!: (value: string[]) => void
  let reject!: (error: Error) => void
  download.mockReturnValueOnce(
    new Promise<string[]>((ok, fail) => {
      resolve = ok
      reject = fail
    })
  )
  return { resolve: () => resolve([]), reject }
}
function completed() {
  autoUpdater.emit('update-downloaded', {
    ...updateInfo,
    downloadedFile: 'update.zip'
  })
}
function progress() {
  autoUpdater.emit('download-progress', {
    percent: 40,
    transferred: 4,
    total: 10,
    delta: 4,
    bytesPerSecond: 1
  })
}

function registerMacUpdater() {
  const native = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(),
    quitAndInstall: vi.fn()
  })
  // MacUpdater's constructor loads Electron via CommonJS, outside Vitest's vi.mock.
  const require = createRequire(import.meta.url)
  const { MacUpdater }: typeof import('electron-updater') = require('electron-updater')
  const id = require.resolve('electron')
  const previous = require.cache[id]
  const electron = new Module(id)
  electron.exports = { autoUpdater: native, app: { getVersion: () => '2.2.0' } }
  electron.loaded = true
  require.cache[id] = electron
  try {
    const mac = new MacUpdater()
    mac.logger = null
    const download = vi.spyOn(mac, 'downloadUpdate').mockResolvedValue([])
    registerUpdater(() => window, beforeInstall, log, onInstallFailed, mac)
    mac.emit('update-available', updateInfo)
    // Keep MacUpdater's own permanent listener that tracks Squirrel readiness.
    const baseline = native.listeners('update-downloaded')
    const errorBaseline = native.listeners('error')
    function expectSettled() {
      expect(native.listeners('update-downloaded')).toEqual(baseline)
      expect(native.listeners('error')).toEqual(errorBaseline)
    }
    return { mac, native, download, baseline, expectSettled }
  } finally {
    if (previous) require.cache[id] = previous
    else delete require.cache[id]
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  handlers.clear()
  autoUpdater.removeAllListeners()
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  download.mockResolvedValue([])
  registerUpdater(() => window, beforeInstall, log, onInstallFailed)
})

describe('software updater IPC', () => {
  it('requires explicit downloads and installation, and rejects every untrusted sender', async () => {
    expect(autoUpdater.autoDownload).toBe(false)
    expect(autoUpdater.autoInstallOnAppQuit).toBe(false)
    for (const method of ['check', 'download', 'cancel', 'install'])
      await expect(invoke(method, {})).rejects.toThrow('Untrusted IPC sender')
    expect(log).not.toHaveBeenCalled()
    expect(autoUpdater.checkForUpdates).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
    expect(beforeInstall).not.toHaveBeenCalled()
    expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled()
    await invoke('check')
    expect(autoUpdater.checkForUpdates).toHaveBeenCalledOnce()
  })

  it.each(['resolve', 'reject'])(
    'ignores cancelled progress, completion and late %s',
    async outcome => {
      available()
      const pending = pendingDownload()
      const result = invoke('download')
      const token = download.mock.calls[0][0]!
      expect(token).toBeInstanceOf(CancellationToken)
      progress()
      expect(send).toHaveBeenLastCalledWith(
        'updater:progress',
        expect.objectContaining({ percent: 40 })
      )
      completed()
      expect(send).toHaveBeenLastCalledWith('updater:progress', { percent: 100 })
      await expect(invoke('install')).rejects.toThrow('not downloaded')
      await invoke('cancel')
      expect(token.cancelled).toBe(true)
      expect(log).toHaveBeenCalledWith('info', 'updater.download-cancelled')
      send.mockClear()
      progress()
      completed()
      autoUpdater.emit('error', new Error('cancelled'))
      if (outcome === 'resolve') pending.resolve()
      else pending.reject(new Error('cancelled'))
      await expect(result).resolves.toEqual({ status: 'cancelled' })
      completed()
      progress()
      expect(send).not.toHaveBeenCalled()
      expect(log.mock.calls.flat()).not.toContainEqual({ code: 'UPDATE_FAILED' })
      await expect(invoke('install')).rejects.toThrow('not downloaded')
      expect(beforeInstall).not.toHaveBeenCalled()
      expect(autoUpdater.quitAndInstall).not.toHaveBeenCalled()
      await expect(invoke('download')).resolves.toEqual({ status: 'downloaded' })
      expect(download).toHaveBeenCalledTimes(2)
    }
  )

  it('waits for a cancelled download before retrying with a fresh token', async () => {
    available()
    const first = pendingDownload()
    const second = pendingDownload()
    const result = invoke('download')
    await invoke('cancel')
    const retry = invoke('download')
    send.mockClear()
    progress()
    completed()
    autoUpdater.emit('error', new Error('late cancellation'))
    expect(send).not.toHaveBeenCalled()
    expect(download).toHaveBeenCalledOnce()
    await expect(invoke('install')).rejects.toThrow('not downloaded')
    first.reject(new Error('aborted'))
    await expect(result).resolves.toEqual({ status: 'cancelled' })
    expect(download).toHaveBeenCalledTimes(2)
    expect(download.mock.calls[1][0]).not.toBe(download.mock.calls[0][0])
    expect(download.mock.calls[1][0]?.cancelled).toBe(false)
    const duplicate = invoke('download')
    second.resolve()
    await expect(retry).resolves.toEqual({ status: 'downloaded' })
    await expect(duplicate).resolves.toEqual({ status: 'downloaded' })
    expect(download).toHaveBeenCalledTimes(2)
    expect(log.mock.calls.flat()).not.toContainEqual({ code: 'UPDATE_FAILED' })
  })

  it('cancels a waiting retry without starting it, even if the original resolves', async () => {
    available()
    const first = pendingDownload()
    const result = invoke('download')
    await invoke('cancel')
    const retry = invoke('download')
    await invoke('cancel')
    await expect(retry).resolves.toEqual({ status: 'cancelled' })
    first.resolve()
    await expect(result).resolves.toEqual({ status: 'cancelled' })
    expect(download).toHaveBeenCalledOnce()
    await expect(invoke('install')).rejects.toThrow('not downloaded')
  })

  it('reuses a successful download for the same version and submits installation only once', async () => {
    available(' 2.2.1 ')
    await invoke('download')
    await invoke('cancel')
    available()
    await expect(invoke('download')).resolves.toEqual({ status: 'downloaded' })
    expect(send).toHaveBeenLastCalledWith('updater:progress', { percent: 100 })
    expect(download).toHaveBeenCalledOnce()
    await invoke('install')
    await expect(invoke('install')).rejects.toThrow('already requested')
    await expect(invoke('cancel')).rejects.toThrow('already requested')
    await expect(invoke('download')).rejects.toThrow('already requested')
    expect(beforeInstall).toHaveBeenCalledOnce()
    expect(onInstallFailed).not.toHaveBeenCalled()
    expect(autoUpdater.quitAndInstall).toHaveBeenCalledOnce()
    expect(beforeInstall).toHaveBeenCalledBefore(vi.mocked(autoUpdater.quitAndInstall))
  })

  it.each(['async error', 'throw', 'emit and throw'])(
    'restores quit policy and requires a fresh download after installation failure (%s)',
    async failure => {
      available()
      await invoke('download')
      send.mockClear()
      const error = new Error('native installer unavailable')
      if (failure === 'async error') {
        await invoke('install')
        for (const method of ['install', 'cancel', 'download'])
          await expect(invoke(method)).rejects.toThrow('already requested')
        expect(onInstallFailed).not.toHaveBeenCalled()
        autoUpdater.emit('error', error)
      } else {
        vi.mocked(autoUpdater.quitAndInstall).mockImplementationOnce(() => {
          if (failure === 'emit and throw') autoUpdater.emit('error', error)
          throw error
        })
        await expect(invoke('install')).rejects.toThrow(error.message)
      }
      expect(beforeInstall).toHaveBeenCalledBefore(onInstallFailed)
      expect(onInstallFailed).toHaveBeenCalledOnce()
      expect(log).toHaveBeenCalledWith('error', 'updater.install-failed', { code: 'UPDATE_FAILED' })
      expect(send).toHaveBeenCalledExactlyOnceWith('updater:message', {
        action: 'error',
        errorInfo: { message: error.message }
      })
      await expect(invoke('install')).rejects.toThrow('not downloaded')
      await invoke('cancel')
      await expect(invoke('download')).resolves.toEqual({ status: 'downloaded' })
      expect(download).toHaveBeenCalledTimes(2)
      await invoke('install')
      expect(beforeInstall).toHaveBeenCalledTimes(2)
      expect(autoUpdater.quitAndInstall).toHaveBeenCalledTimes(2)
      await expect(invoke('install')).rejects.toThrow('already requested')
      expect(onInstallFailed).toHaveBeenCalledOnce()
    }
  )

  it.each(['different', 'unavailable', 'blank'])(
    'invalidates cached versions on %s update',
    async change => {
      available()
      await invoke('download')
      if (change === 'unavailable')
        autoUpdater.emit('update-not-available', { ...updateInfo, version: '2.2.0' })
      else available(change === 'different' ? '2.2.2' : '   ')
      await expect(invoke('install')).rejects.toThrow('not downloaded')
      if (change !== 'different')
        await expect(invoke('download')).rejects.toThrow('No update available')
      available()
      await expect(invoke('install')).rejects.toThrow('not downloaded')
      await invoke('download')
      expect(download).toHaveBeenCalledTimes(2)
    }
  )

  it('invalidates in-flight and queued work when the update target changes', async () => {
    available()
    const first = pendingDownload()
    const result = invoke('download')
    available('2.2.2')
    expect(download.mock.calls[0][0]?.cancelled).toBe(true)
    const retry = invoke('download')
    available()
    first.resolve()
    await expect(result).resolves.toEqual({ status: 'cancelled' })
    await expect(retry).resolves.toEqual({ status: 'cancelled' })
    expect(download).toHaveBeenCalledOnce()
    await expect(invoke('install')).rejects.toThrow('not downloaded')
  })

  it.each(['reject', 'resolve'])(
    'revokes provisional completion on error even with a late %s',
    async outcome => {
      available()
      const pending = pendingDownload()
      const result = invoke('download')
      completed()
      const error = new Error('checksum mismatch')
      autoUpdater.emit('error', error)
      if (outcome === 'reject') pending.reject(error)
      else pending.resolve()
      await expect(result).rejects.toThrow(error.message)
      expect(send).toHaveBeenLastCalledWith('updater:message', {
        action: 'error',
        errorInfo: { message: error.message }
      })
      expect(log).toHaveBeenCalledWith('error', 'updater.error', { code: 'UPDATE_FAILED' })
      expect(onInstallFailed).not.toHaveBeenCalled()
      await expect(invoke('install')).rejects.toThrow('not downloaded')
    }
  )
})

describe('MacUpdater native installation', () => {
  async function expectFreshNativeCheck(
    { native, expectSettled }: ReturnType<typeof registerMacUpdater>,
    previousInstalls: number
  ) {
    await invoke('download')
    await invoke('install')
    expect(native.checkForUpdates).toHaveBeenCalledTimes(2)
    expect(native.quitAndInstall).toHaveBeenCalledTimes(previousInstalls)
    native.emit('update-downloaded')
    expect(native.quitAndInstall).toHaveBeenCalledTimes(previousInstalls + 1)
    expectSettled()
  }

  it('removes a failed attempt and lets only the retry install the native download', async () => {
    const { native, download, baseline, expectSettled } = registerMacUpdater()
    await invoke('download')
    await invoke('install')
    expect(native.checkForUpdates).toHaveBeenCalledOnce()
    expect(native.listenerCount('update-downloaded')).toBe(baseline.length + 1)
    const stale = native.listeners('update-downloaded').at(-1)!
    await expect(invoke('cancel')).rejects.toThrow('already requested')
    native.emit('error', new Error('Squirrel check failed'))
    expectSettled()
    expect(onInstallFailed).toHaveBeenCalledOnce()
    await expect(invoke('install')).rejects.toThrow('not downloaded')

    await invoke('download')
    await invoke('install')
    expect(download).toHaveBeenCalledTimes(2)
    expect(beforeInstall).toHaveBeenCalledTimes(2)
    expect(native.checkForUpdates).toHaveBeenCalledTimes(2)
    expect(native.listenerCount('update-downloaded')).toBe(baseline.length + 1)
    stale()
    expect(native.quitAndInstall).not.toHaveBeenCalled()
    native.emit('update-downloaded')
    expect(native.quitAndInstall).toHaveBeenCalledOnce()
    expectSettled()
    await expect(invoke('install')).rejects.toThrow('already requested')
  })

  it('disposes the listener when the native check throws synchronously', async () => {
    const fixture = registerMacUpdater()
    const { native, expectSettled } = fixture
    native.checkForUpdates.mockImplementationOnce(() => {
      throw new Error('no feed')
    })
    await invoke('download')
    await expect(invoke('install')).rejects.toThrow('no feed')
    expectSettled()
    expect(onInstallFailed).toHaveBeenCalledOnce()
    native.emit('update-downloaded')
    expect(native.quitAndInstall).not.toHaveBeenCalled()
    await expectFreshNativeCheck(fixture, 0)
  })

  it('ignores a revoked native completion and waits for the new feed before installing', async () => {
    const fixture = registerMacUpdater()
    const { mac, native, expectSettled } = fixture
    await invoke('download')
    await invoke('install')
    mac.emit('update-available', { ...updateInfo, version: '2.2.2' })
    expect(onInstallFailed).toHaveBeenCalledOnce()
    await expect(invoke('install')).rejects.toThrow('not downloaded')
    native.emit('update-downloaded')
    expect(native.quitAndInstall).not.toHaveBeenCalled()
    expectSettled()
    await expectFreshNativeCheck(fixture, 0)
  })

  it.each(['update-downloaded', 'error'])(
    'blocks a new feed until the revoked native check settles with %s',
    async event => {
      const fixture = registerMacUpdater()
      const { mac, native, download, expectSettled } = fixture
      await invoke('download')
      await invoke('install')
      mac.emit('update-available', { ...updateInfo, version: '2.2.2' })
      await invoke('download')
      await expect(invoke('install')).rejects.toThrow(
        'Previous macOS update check is still pending'
      )
      expect(native.checkForUpdates).toHaveBeenCalledOnce()
      expect(native.quitAndInstall).not.toHaveBeenCalled()
      expect(beforeInstall).toHaveBeenCalledTimes(2)
      expect(onInstallFailed).toHaveBeenCalledTimes(2)
      await expect(invoke('install')).rejects.toThrow('not downloaded')

      if (event === 'error') native.emit('error', new Error('previous feed failed'))
      else native.emit('update-downloaded')
      expect(native.quitAndInstall).not.toHaveBeenCalled()
      expectSettled()
      await expectFreshNativeCheck(fixture, 0)
      expect(download).toHaveBeenCalledTimes(3)
    }
  )

  it.each(['throw', 'async error'])(
    'does not reuse a previous version after native installation failure (%s)',
    async failure => {
      const fixture = registerMacUpdater()
      const { mac, native, expectSettled } = fixture
      const error = new Error('cannot install')
      if (failure === 'throw')
        native.quitAndInstall.mockImplementationOnce(() => {
          throw error
        })
      await invoke('download')
      await invoke('install')
      native.emit('update-downloaded')
      if (failure === 'async error') native.emit('error', error)
      expect(onInstallFailed).toHaveBeenCalledOnce()
      expect(native.quitAndInstall).toHaveBeenCalledOnce()
      expectSettled()

      mac.emit('update-available', { ...updateInfo, version: '2.2.2' })
      await expectFreshNativeCheck(fixture, 1)
    }
  )

  it('forgets native readiness even if a withdrawn version becomes available again', async () => {
    const fixture = registerMacUpdater()
    const { mac, native } = fixture
    await invoke('download')
    await invoke('install')
    native.emit('update-downloaded')
    native.emit('error', new Error('cannot install'))
    mac.emit('update-not-available', updateInfo)
    mac.emit('update-available', updateInfo)
    await expectFreshNativeCheck(fixture, 1)
  })

  it('recovers from a native install throw and installs an already fetched update directly', async () => {
    const { native, expectSettled } = registerMacUpdater()
    native.quitAndInstall.mockImplementationOnce(() => {
      throw new Error('cannot install')
    })
    await invoke('download')
    await invoke('install')
    native.emit('update-downloaded')
    expectSettled()
    expect(onInstallFailed).toHaveBeenCalledOnce()
    await invoke('download')
    await invoke('install')
    expect(native.checkForUpdates).toHaveBeenCalledOnce()
    expect(native.quitAndInstall).toHaveBeenCalledTimes(2)
    expectSettled()
  })
})
