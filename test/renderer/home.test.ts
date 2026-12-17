import { effectScope, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSoftwareUpdate } from '../../src/renderer/composables/useSoftwareUpdate'
const lifecycle = vi.hoisted(() => ({ unmounted: [] as (() => void)[] }))
vi.mock('vue', async original => ({
  ...(await original<typeof import('vue')>()),
  onMounted: vi.fn(),
  onUnmounted: (callback: () => void) => lifecycle.unmounted.push(callback)
}))
function createHome() {
  const updater = {
    onMessage: vi.fn<(callback: (message: unknown) => void) => () => void>(() => vi.fn()),
    onProgress: vi.fn<(callback: (progress: { percent: number }) => void) => () => void>(() =>
      vi.fn()
    ),
    check: vi.fn().mockResolvedValue(undefined),
    download: vi.fn().mockResolvedValue(undefined),
    cancelDownload: vi.fn().mockResolvedValue(undefined),
    quitAndInstall: vi.fn().mockResolvedValue(undefined)
  }
  vi.stubGlobal('window', { imkey: { updater, app: { getVersion: async () => '2.2.0' } } })
  const status = ref(1)
  const home = useSoftwareUpdate(status, { installDelayMs: 5000 })
  return {
    home,
    status,
    updater,
    unmount: () => lifecycle.unmounted.forEach(callback => callback())
  }
}
async function createAvailableHome() {
  const context = createHome()
  await context.home.checkSoftUpdate()
  context.updater.onMessage.mock.calls[0][0]({
    action: 'updateAva',
    updateInfo: { version: '2.2.1', releaseNotes: '[{info:"Release note"}]' }
  })
  return context
}
beforeEach(() => {
  lifecycle.unmounted.length = 0
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('home updater lifecycle', () => {
  it('does not invent an update when navigation dismisses an updater with no result', async () => {
    const { home, status, updater } = createHome()
    await home.checkSoftUpdate()
    home.later()
    expect(status.value).toBe(1)
    home.updateNowTip()
    expect(status.value).toBe(1)
    await home.updateNow()
    expect(updater.download).not.toHaveBeenCalled()
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
  })
  it('preserves an actual update when dismissed and clears it after a no-update response', async () => {
    const { home, status, updater } = await createAvailableHome()
    home.updateNowTip()
    expect(status.value).toBe(4)
    home.later()
    expect(status.value).toBe(6)
    expect(home.state.softNewVersionData).toBe('2.2.1')
    expect(home.state.softUpdateInfo).toEqual([{ id: 0, info: 'Release note' }])
    updater.onMessage.mock.calls[0][0]({ action: 'updateNotAva' })
    expect(home.state.softNewVersionData).toBe('')
    expect(home.state.softUpdateInfo).toEqual([])
    home.later()
    home.updateNowTip()
    await home.updateNow()
    expect(status.value).toBe(1)
    expect(updater.download).not.toHaveBeenCalled()
  })
  it.each([undefined, {}, { version: '' }, { version: '  ' }, { version: 2 }])(
    'does not offer or download an update without a target version: %j',
    async updateInfo => {
      const { home, status, updater } = await createAvailableHome()
      updater.onMessage.mock.calls[0][0]({ action: 'updateAva', updateInfo })
      home.updateNowTip()
      await home.updateNow()
      expect(status.value).toBe(1)
      expect(home.state.softNewVersionData).toBe('')
      expect(home.state.softUpdateInfo).toEqual([])
      expect(updater.download).not.toHaveBeenCalled()
    }
  )
  it('parses legacy object-literal release notes as data without running expressions', async () => {
    const { home, updater } = createHome()
    await home.checkSoftUpdate()
    const callback = updater.onMessage.mock.calls[0][0]
    callback({
      action: 'updateAva',
      updateInfo: { version: '3.0', releaseNotes: '[{id:1,info:"已有升级说明"}]' }
    })
    expect(home.state.softUpdateInfo).toEqual([{ id: 1, info: '已有升级说明' }])
    vi.stubGlobal('executed', false)
    const expression = '[{id:1,info:(globalThis.executed = true)}]'
    callback({ action: 'updateAva', updateInfo: { version: '3.0', releaseNotes: expression } })
    expect(home.state.softUpdateInfo).toEqual([{ id: 0, info: expression }])
    expect((globalThis as unknown as { executed: boolean }).executed).toBe(false)
  })
  it('subscribes before checking and removes each subscription on unmount', async () => {
    const { home, updater, unmount } = await createAvailableHome()
    await home.updateNow()
    expect(updater.onMessage.mock.invocationCallOrder[0]).toBeLessThan(
      updater.check.mock.invocationCallOrder[0]
    )
    expect(updater.onProgress.mock.invocationCallOrder[0]).toBeLessThan(
      updater.download.mock.invocationCallOrder[0]
    )
    const removeMessage = updater.onMessage.mock.results[0].value
    const removeProgress = updater.onProgress.mock.results[0].value
    unmount()
    expect(removeMessage).toHaveBeenCalledOnce()
    expect(removeProgress).toHaveBeenCalledOnce()
  })
  it('waits for the download promise before scheduling installation despite 100 percent progress', async () => {
    vi.useFakeTimers()
    const { home, updater } = await createAvailableHome()
    let finishDownload!: () => void
    updater.download.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finishDownload = resolve
        })
    )
    const downloading = home.updateNow()
    const callback = updater.onProgress.mock.calls[0][0]
    callback({ percent: 45.5 })
    expect(home.state.progress).toBe(46)
    callback({ percent: 100 })
    callback({ percent: 100 })
    await vi.advanceTimersByTimeAsync(10000)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    finishDownload()
    await downloading
    await vi.advanceTimersByTimeAsync(4999)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
  })
  it('cancels a pending install on unmount', async () => {
    vi.useFakeTimers()
    const { home, updater, unmount } = await createAvailableHome()
    await home.updateNow()
    unmount()
    await vi.advanceTimersByTimeAsync(5000)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
  })
  it('does not schedule installation if unmounted while download is pending', async () => {
    vi.useFakeTimers()
    const { home, updater, unmount } = await createAvailableHome()
    let finishDownload!: () => void
    updater.download.mockImplementationOnce(
      () =>
        new Promise<void>(resolve => {
          finishDownload = resolve
        })
    )
    const downloading = home.updateNow()
    unmount()
    expect(updater.cancelDownload).toHaveBeenCalledOnce()
    finishDownload()
    await downloading
    await vi.advanceTimersByTimeAsync(5000)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
  })
  it('handles rejected updater calls without leaving a downloading screen', async () => {
    const { home, status, updater } = await createAvailableHome()
    updater.download.mockRejectedValueOnce(new Error('download unavailable'))
    await home.updateNow()
    expect(home.state.errorInfo).toBe('download unavailable')
    expect(status.value).toBe(4)
  })
  it('cancels only the countdown and can install after a fresh confirmation', async () => {
    vi.useFakeTimers()
    const { home, status, updater } = await createAvailableHome()
    await home.updateNow()
    await vi.advanceTimersByTimeAsync(4000)
    home.later()
    expect(status.value).toBe(6)
    expect(updater.cancelDownload).not.toHaveBeenCalled()
    home.updateNowTip()
    await home.updateNow()
    await vi.advanceTimersByTimeAsync(4999)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
  })
  it('keeps one subscription and the initiating delay across child view lifetimes', async () => {
    vi.useFakeTimers()
    const { home, status, updater } = await createAvailableHome()
    await home.checkSoftUpdate()
    expect(updater.onMessage).toHaveBeenCalledOnce()
    expect(home.status).toBe(status)
    await home.updateNow()
    await vi.advanceTimersByTimeAsync(3000)
    const settings = effectScope()
    settings.run(() => home.guardFirmware(ref(false)))
    updater.onMessage.mock.calls[0][0]({ action: 'updateAva', updateInfo: { version: '2.2.1' } })
    expect(status.value).toBe(5)
    await vi.advanceTimersByTimeAsync(1999)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
    settings.stop()
  })
  it('lets a device-initiated download install immediately after the device view unmounts', async () => {
    vi.useFakeTimers()
    const { home, updater } = await createAvailableHome()
    const settings = effectScope()
    settings.run(() => home.guardFirmware(ref(false)))
    const download = home.updateNow(0)
    settings.stop()
    await download
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
    expect(updater.cancelDownload).not.toHaveBeenCalled()
  })
  it('revokes pending installation as soon as firmware work starts and requires confirmation again', async () => {
    vi.useFakeTimers()
    const { home, status, updater } = await createAvailableHome()
    const busy = ref(false)
    const child = effectScope()
    child.run(() => home.guardFirmware(busy))
    await home.updateNow()
    busy.value = true
    expect(status.value).toBe(6)
    home.updateNowTip()
    await home.updateNow(0)
    expect(status.value).toBe(6)
    expect(updater.download).toHaveBeenCalledOnce()
    busy.value = false
    await vi.advanceTimersByTimeAsync(6000)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    home.updateNowTip()
    await home.updateNow(0)
    expect(updater.quitAndInstall).toHaveBeenCalledOnce()
    child.stop()
  })
  it('drops the installation intent when the target version changes', async () => {
    vi.useFakeTimers()
    const { home, status, updater } = await createAvailableHome()
    await home.updateNow()
    updater.onMessage.mock.calls[0][0]({ action: 'updateAva', updateInfo: { version: '2.3' } })
    await vi.advanceTimersByTimeAsync(5000)
    expect(updater.quitAndInstall).not.toHaveBeenCalled()
    expect(status.value).toBe(6)
    expect(home.state.softNewVersionData).toBe('2.3')
  })
})
