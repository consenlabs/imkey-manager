import { beforeEach, describe, expect, it, vi } from 'vitest'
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
