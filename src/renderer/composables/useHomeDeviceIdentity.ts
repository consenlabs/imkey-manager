import { computed, onMounted, ref } from 'vue'
import { useDeviceStore } from '../store'
import { refreshDeviceIdentity } from './deviceIdentity'
import { useDeviceOperation } from './useDeviceOperation'
import { useDeviceRecovery } from './useDeviceRecovery'
import { useSecureCheck } from './useSecureCheck'

export function useHomeDeviceIdentity() {
  const scope = useDeviceOperation()
  const device = useDeviceStore()
  const recovery = useDeviceRecovery(scope)
  const confirmedSession = ref<number>()
  // Connection and setup already verified binding, wallet and SEID just before
  // routing here. A later firmware reauthorization is still the same session.
  const firstEntry = !device.homeVisited && device.canEnterHome && !device.identityChecking
  const checking = ref(!firstEntry)
  const ready = computed(
    () =>
      !checking.value &&
      !device.identityChecking &&
      (device.canEnterHome || (confirmedSession.value === device.sessionId && device.identityReady))
  )
  let pending = false

  async function confirm(): Promise<void> {
    if (!scope.active() || pending) return
    pending = true
    checking.value = true
    confirmedSession.value = undefined
    const sessionId = device.sessionId
    const authorized = device.canEnterHome
    try {
      await scope.run(async () => {
        if (device.sessionId !== sessionId) return
        const result = await refreshDeviceIdentity(scope.call, device, scope.active, {
          hideCachedData: false
        })
        if (!scope.active()) return
        if (!result.isSuccess) {
          if (result.code !== 'OPERATION_CANCELLED') recovery.offer(result, confirm)
          return
        }
        // A successful reconnect retry can restore this view without granting route access.
        if (!authorized) confirmedSession.value = sessionId
      }, 'homeIdentity')
    } finally {
      pending = false
      if (scope.active()) checking.value = false
    }
  }

  onMounted(() => {
    device.homeVisited = true
    if (!firstEntry || !ready.value) void confirm()
  })
  // Losing readiness disables verification, but only a running check shows progress.
  const secureCheck = useSecureCheck({
    scope,
    confirming: () => checking.value,
    ready: () => ready.value,
    beforeRetry: async () => {
      if (!ready.value) await confirm()
      return ready.value
    }
  })
  return { ready, checking, confirm, secureCheck }
}
