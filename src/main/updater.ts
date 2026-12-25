import { noDiagnostics, type DiagnosticLog } from './diagnostics'
import { ipcMain, type BrowserWindow } from 'electron'
import { type AppUpdater, autoUpdater as defaultUpdater, CancellationToken } from 'electron-updater'
import { assertTrustedSender } from './ipcPolicy'

type DownloadResult = { status: 'downloaded' | 'cancelled' }
interface DownloadTask {
  id: number
  version: string
  token: CancellationToken
  promise?: Promise<DownloadResult>
  error?: Error
}

// MacUpdater 6.8.9 uses a persistent listener for each quitAndInstall attempt.
// Limit access to its private Squirrel bridge to the exact shape we need.
interface MacInstall {
  nativeUpdater: Pick<Electron.AutoUpdater, 'once' | 'removeListener' | 'checkForUpdates'>
  squirrelDownloadedUpdate: boolean
  handleUpdateDownloaded(): void
}

function isMacInstall(updater: AppUpdater): updater is AppUpdater & MacInstall {
  const mac = updater as Partial<MacInstall>
  return (
    updater.autoInstallOnAppQuit === false &&
    typeof mac.nativeUpdater?.once === 'function' &&
    typeof mac.nativeUpdater.removeListener === 'function' &&
    typeof mac.nativeUpdater.checkForUpdates === 'function' &&
    typeof mac.handleUpdateDownloaded === 'function'
  )
}

function normalizeVersion(version: unknown): string | undefined {
  return typeof version === 'string' ? version.trim() || undefined : undefined
}

export function registerUpdater(
  getWindow: () => BrowserWindow | null,
  beforeInstall: () => void,
  log: DiagnosticLog = noDiagnostics,
  onInstallFailed: () => void = () => {},
  autoUpdater = defaultUpdater
): void {
  const send = (channel: string, data: unknown): void => {
    const window = getWindow()
    if (window && !window.isDestroyed()) window.webContents.send(channel, data)
  }
  let availableVersion: string | undefined
  let downloadedVersion: string | undefined
  let activeDownload: DownloadTask | undefined
  let generation = 0
  let cancelWait: (() => void) | undefined
  let installing = false
  let macReadyVersion: string | undefined
  let macNativePending = false

  function resetInstall() {
    installing = false
    downloadedVersion = undefined
    onInstallFailed()
  }

  function cancelDownload() {
    // Revoke permission to install, but keep listening until Squirrel settles.
    if (macNativePending && installing) resetInstall()
    if (!cancelWait && (!activeDownload || activeDownload.token.cancelled)) return
    generation++
    cancelWait?.()
    cancelWait = undefined
    downloadedVersion = undefined
    if (activeDownload && !activeDownload.token.cancelled) activeDownload.token.cancel()
    log('info', 'updater.download-cancelled')
  }
  function setAvailableVersion(version: string | undefined) {
    if (availableVersion !== version) cancelDownload()
    availableVersion = version
    if (downloadedVersion !== version) downloadedVersion = undefined
    if (macReadyVersion !== version) macReadyVersion = undefined
  }

  function handleUpdaterError(error: Error) {
    if (activeDownload?.token.cancelled) return
    if (activeDownload) activeDownload.error = error
    // The native installer can report failure after quitAndInstall has returned.
    if (installing) {
      resetInstall()
      log('error', 'updater.install-failed', { code: 'UPDATE_FAILED' })
    } else log('error', 'updater.error', { code: 'UPDATE_FAILED' })
    send('updater:message', { action: 'error', errorInfo: { message: error.message } })
  }

  function handleInstallThrow(error: unknown) {
    // A synchronous error event may already have rolled back this request.
    if (installing) handleUpdaterError(error instanceof Error ? error : new Error(String(error)))
  }

  function installMac(mac: MacInstall, version: string) {
    // Squirrel events carry no request ID, and its ready flag survives feed changes.
    if (macNativePending) throw new Error('Previous macOS update check is still pending')
    if (macReadyVersion === version && mac.squirrelDownloadedUpdate === true)
      return mac.handleUpdateDownloaded()

    const native = mac.nativeUpdater
    let settled = false
    function settle() {
      if (settled) return false
      settled = true
      macNativePending = false
      native.removeListener('update-downloaded', downloaded)
      native.removeListener('error', settle)
      return true
    }
    function downloaded() {
      if (!settle() || !installing || downloadedVersion !== version) return
      macReadyVersion = version
      try {
        mac.handleUpdateDownloaded()
      } catch (error) {
        handleInstallThrow(error)
      }
    }
    macReadyVersion = undefined
    macNativePending = true
    try {
      native.once('update-downloaded', downloaded)
      // MacUpdater already forwards the error to handleUpdaterError.
      native.once('error', settle)
      native.checkForUpdates()
    } catch (error) {
      settle()
      throw error
    }
  }

  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.on('error', handleUpdaterError)
  autoUpdater.on('checking-for-update', () => send('updater:message', { action: 'checking' }))
  autoUpdater.on('update-available', info => {
    setAvailableVersion(normalizeVersion(info?.version))
    send('updater:message', { action: 'updateAva', updateInfo: info })
  })
  autoUpdater.on('update-not-available', info => {
    setAvailableVersion(undefined)
    send('updater:message', { action: 'updateNotAva', updateInfo: info })
  })
  autoUpdater.on('download-progress', progress => {
    if (activeDownload && !activeDownload.token.cancelled && !activeDownload.error)
      send('updater:progress', progress)
  })
  autoUpdater.on('update-downloaded', info => {
    if (!activeDownload || activeDownload.token.cancelled || activeDownload.error) return
    if (info?.version !== undefined && normalizeVersion(info.version) !== activeDownload.version)
      return
    // Provisional until downloadUpdate resolves. Installation is blocked while active.
    downloadedVersion = activeDownload.version
    send('updater:progress', { percent: 100 })
  })
  ipcMain.handle('updater:check', async event => {
    assertTrustedSender(event, getWindow())
    log('info', 'updater.check')
    try {
      await autoUpdater.checkForUpdates()
    } catch (error) {
      log('error', 'updater.check-failed', { code: 'UPDATE_FAILED' })
      throw error
    }
  })

  async function runDownload(task: DownloadTask): Promise<DownloadResult> {
    log('info', 'updater.download')
    try {
      await autoUpdater.downloadUpdate(task.token)
      if (task.token.cancelled) {
        downloadedVersion = undefined
        return { status: 'cancelled' }
      }
      if (task.error) throw task.error
      downloadedVersion = task.version
      return { status: 'downloaded' }
    } catch (error) {
      downloadedVersion = undefined
      if (task.token.cancelled) return { status: 'cancelled' }
      log('error', 'updater.download-failed', { code: 'UPDATE_FAILED' })
      throw error
    } finally {
      if (activeDownload?.id === task.id) activeDownload = undefined
    }
  }
  ipcMain.handle('updater:download', async event => {
    assertTrustedSender(event, getWindow())
    if (installing) throw new Error('Update installation already requested')
    const version = availableVersion
    if (!version) throw new Error('No update available')
    if (!activeDownload && downloadedVersion === version) {
      send('updater:progress', { percent: 100 })
      return { status: 'downloaded' }
    }
    if (activeDownload && !activeDownload.token.cancelled) return activeDownload.promise

    const id = ++generation
    if (activeDownload) {
      // electron-updater reuses its in-flight promise. Keep routing events to the
      // cancelled task until it settles, and allow a queued retry to be cancelled.
      cancelWait?.()
      const cancelled = new Promise<void>(resolve => {
        cancelWait = resolve
      })
      await Promise.race([activeDownload.promise, cancelled])
      if (id !== generation) return { status: 'cancelled' }
      cancelWait = undefined
    }
    const task: DownloadTask = { id, version, token: new CancellationToken() }
    activeDownload = task
    task.promise = runDownload(task)
    return task.promise
  })
  ipcMain.handle('updater:cancel', event => {
    assertTrustedSender(event, getWindow())
    if (installing) throw new Error('Update installation already requested')
    cancelDownload()
  })
  ipcMain.handle('updater:install', event => {
    assertTrustedSender(event, getWindow())
    if (installing) throw new Error('Update installation already requested')
    if (activeDownload || !downloadedVersion || downloadedVersion !== availableVersion)
      throw new Error('Update is not downloaded')
    installing = true
    log('info', 'updater.install')
    try {
      beforeInstall()
      if (isMacInstall(autoUpdater)) installMac(autoUpdater, downloadedVersion)
      else autoUpdater.quitAndInstall()
    } catch (error) {
      handleInstallThrow(error)
      throw error
    }
  })
}
