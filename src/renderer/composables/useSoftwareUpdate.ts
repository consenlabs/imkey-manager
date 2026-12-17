import {
  onMounted,
  onScopeDispose,
  onUnmounted,
  reactive,
  watch,
  type InjectionKey,
  type Ref
} from 'vue'
import JSON5 from 'json5'
import { operationError } from './operationError'

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
interface UpdateOptions {
  installDelayMs?: number
  isEnabled?: () => boolean
}
function releaseNotes(value: unknown): { id: number | string; info: string }[] {
  let parsed = value
  if (typeof value === 'string') {
    try {
      parsed = JSON5.parse(value)
    } catch {
      return value.trim() ? [{ id: 0, info: value }] : []
    }
  }
  if (!Array.isArray(parsed)) return []
  return parsed.flatMap((note, id) => {
    if (!record(note)) return []
    const info = note.info ?? note.note
    const noteId = typeof note.id === 'number' || typeof note.id === 'string' ? note.id : id
    return typeof info === 'string' && info.trim() ? [{ id: noteId, info }] : []
  })
}
export const softwareUpdateKey: InjectionKey<ReturnType<typeof useSoftwareUpdate>> =
  Symbol('softwareUpdate')

export function useSoftwareUpdate(status: Ref<number>, options: UpdateOptions = {}) {
  const state = reactive({
    progress: 0,
    softOldVersionData: '',
    softNewVersionData: '',
    softUpdateInfo: [] as { id: number | string; info: string }[],
    errorInfo: '',
    errorStage: '',
    busy: false,
    installing: false,
    firmwareBusy: false
  })
  let active = true
  let generation = 0
  let unsubscribeMessage: (() => void) | undefined
  let unsubscribeProgress: (() => void) | undefined
  let installTimer: ReturnType<typeof setTimeout> | undefined
  const enabled = () => active && (options.isEnabled?.() ?? true)
  const hasUpdate = () => state.softNewVersionData.length > 0
  function clearError() {
    state.errorInfo = ''
    state.errorStage = ''
  }
  function stopProgress() {
    unsubscribeProgress?.()
    unsubscribeProgress = undefined
  }
  function invalidate() {
    generation++
    clearTimeout(installTimer)
    installTimer = undefined
    state.busy = false
    state.installing = false
    // Only a pending download owns a progress subscription. Keep a completed
    // download available in the main process when dismissing the countdown.
    if (unsubscribeProgress) {
      stopProgress()
      void window.imkey.updater.cancelDownload().catch(() => {})
    }
  }
  function later() {
    invalidate()
    clearError()
    status.value = hasUpdate() ? 6 : 1
  }
  function guardFirmware(busy: Ref<boolean>) {
    // Called in the child view's scope, so changing tabs releases its guard.
    watch(
      busy,
      value => {
        state.firmwareBusy = value
        if (value && status.value === 5 && !state.installing) later()
      },
      { immediate: true, flush: 'sync' }
    )
    onScopeDispose(() => {
      state.firmwareBusy = false
    })
  }
  function fail(error: unknown, download: boolean) {
    if (!enabled()) return
    clearTimeout(installTimer)
    installTimer = undefined
    state.installing = false
    state.errorInfo = operationError(error)
    state.errorStage = download ? 'download' : 'check'
    status.value = download ? 4 : 2
  }
  function updateNowTip() {
    if (!enabled() || !hasUpdate() || state.firmwareBusy || status.value === 5) return
    status.value = 4
    state.progress = 0
    clearError()
  }
  async function updateNow(overrideInstallDelayMs?: number) {
    if (state.busy || state.firmwareBusy || status.value === 5 || !enabled() || !hasUpdate()) return
    const delay = overrideInstallDelayMs ?? options.installDelayMs ?? 0
    const attempt = ++generation
    const current = () =>
      attempt === generation && enabled() && !state.errorInfo && !state.firmwareBusy
    state.busy = true
    state.progress = 0
    clearError()
    status.value = 5
    unsubscribeProgress = window.imkey.updater.onProgress(value => {
      if (
        current() &&
        unsubscribeProgress &&
        record(value) &&
        typeof value.percent === 'number' &&
        Number.isFinite(value.percent)
      )
        state.progress = Math.max(0, Math.min(100, Math.round(value.percent)))
    })
    async function install() {
      if (!current()) return
      state.installing = true
      try {
        await window.imkey.updater.quitAndInstall()
      } catch (error) {
        if (current()) fail(error, true)
      }
    }
    try {
      const result = await window.imkey.updater.download()
      if (!current()) return
      stopProgress()
      if (record(result) && result.status === 'cancelled') {
        later()
        return
      }
      if (delay > 0) installTimer = setTimeout(install, delay)
      else await install()
    } catch (error) {
      if (current()) fail(error, true)
    } finally {
      if (attempt === generation) {
        stopProgress()
        state.busy = false
      }
    }
  }
  function clearUpdate() {
    state.softNewVersionData = ''
    state.softUpdateInfo = []
    state.progress = 0
    later()
  }
  function subscribe() {
    if (unsubscribeMessage) return
    unsubscribeMessage = window.imkey.updater.onMessage(value => {
      if (!enabled() || !record(value)) return
      if (value.action === 'error') {
        fail(value.errorInfo, status.value === 5)
      } else if (value.action === 'updateAva') {
        if (
          !record(value.updateInfo) ||
          typeof value.updateInfo.version !== 'string' ||
          !value.updateInfo.version.trim()
        ) {
          clearUpdate()
          return
        }
        const version = value.updateInfo.version.trim()
        const sameVersion = state.softNewVersionData === version
        state.softNewVersionData = version
        state.softUpdateInfo = releaseNotes(value.updateInfo.releaseNotes)
        if (sameVersion && (status.value === 4 || status.value === 5)) return
        if (status.value === 5) invalidate()
        clearError()
        status.value = 6
      } else if (value.action === 'updateNotAva') clearUpdate()
    })
  }
  async function checkSoftUpdate() {
    if (state.busy || status.value === 5 || !enabled()) return
    const attempt = ++generation
    state.busy = true
    clearError()
    subscribe()
    try {
      await window.imkey.updater.check()
    } catch (error) {
      if (attempt === generation) fail(error, false)
    } finally {
      if (attempt === generation) state.busy = false
    }
  }
  function retry() {
    return state.errorStage === 'download' ? updateNow() : checkSoftUpdate()
  }
  onMounted(() => {
    subscribe()
    void window.imkey.app
      .getVersion()
      .then(version => {
        if (active) state.softOldVersionData = version
      })
      .catch(error => fail(error, false))
  })
  onUnmounted(() => {
    active = false
    invalidate()
    unsubscribeMessage?.()
  })
  return {
    status,
    state,
    guardFirmware,
    later,
    cancelDownload: later,
    updateNowTip,
    updateNow,
    checkSoftUpdate,
    retry
  }
}
