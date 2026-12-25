import { onUnmounted, reactive } from 'vue'
import constants from '../../common/constants'
import { operationError } from './operationError'
import { useDeviceOperation, type DeviceOperation } from './useDeviceOperation'
import { useDeviceStore } from '../store'
import { useDeviceRecovery } from './useDeviceRecovery'
import { refreshDeviceIdentity } from './deviceIdentity'

interface SecureCheckOptions {
  scope?: DeviceOperation
  confirming?: () => boolean
  ready?: () => boolean
  beforeRetry?: () => Promise<boolean>
}

export function useSecureCheck(options: SecureCheckOptions = {}) {
  const scope = options.scope || useDeviceOperation()
  const call = scope.call
  const device = useDeviceStore()
  const recovery = useDeviceRecovery(scope)
  let ownedRevision: number | undefined
  // Keep the last result in the session, but never attribute it to an unconfirmed device.
  const confirming = () => device.identityChecking || (options.confirming?.() ?? false)
  const ready = () => !confirming() && (options.ready?.() ?? true)
  const state = reactive({
    get confirming() {
      return confirming()
    },
    get status() {
      return ready() ? device.verification.status : 'idle'
    },
    get errorInfo() {
      return device.verification.errorInfo
    },
    get activationStatus() {
      return ready() ? device.verification.activationStatus : null
    },
    get activatedAt() {
      return ready() ? device.verification.activatedAt : null
    },
    get identityChecking() {
      return device.identityChecking
    }
  })

  async function retry() {
    if (options.beforeRetry && !(await options.beforeRetry())) return
    return check()
  }

  function fail(error: unknown) {
    if (!scope.active()) return
    device.clearVerification()
    device.verification.errorInfo = operationError(error)
    const result = typeof error === 'string' ? error : (error as { result?: unknown })?.result
    recovery.offer(error, retry, {
      reconnectOnly: result === 'device_session_changed' || result === 'device_bind_check_failed'
    })
  }

  function check() {
    if (!scope.active() || !ready() || device.verification.status === 'checking') return
    device.clearVerification()
    ownedRevision = device.verificationRevision
    const revision = ownedRevision
    const current = () => scope.active() && device.verificationRevision === revision
    device.verification.status = 'checking'
    return scope.run(async () => {
      // A background identity check ahead of this click can invalidate its session.
      if (!current()) return
      try {
        const connected = await refreshDeviceIdentity(call, device, scope.active, {
          hideCachedData: false
        })
        if (!connected.isSuccess) {
          if (connected.code !== 'OPERATION_CANCELLED') fail(connected)
          return
        }
        if (!current()) return
        const checked = await call('checkDevice')
        if (!current()) return
        if (!checked.isSuccess || checked.result !== constants.RESULT_STATUS_SUCCESS)
          return fail(checked)
        const metadata = await call('deviceSnCheck')
        if (!current()) return
        if (!metadata.isSuccess) return fail(metadata)
        if (!metadata.result.snCheckResult) return fail('imkey_tsm_device_sn_check_fail')
        // Do not publish a result if the device was replaced during the server checks.
        const confirmed = await refreshDeviceIdentity(call, device, scope.active, {
          hideCachedData: false
        })
        if (!confirmed.isSuccess) {
          if (confirmed.code !== 'OPERATION_CANCELLED') fail(confirmed)
          return
        }
        if (!current()) return
        device.verification = {
          status: 'success',
          activationStatus: metadata.result.isActivate,
          activatedAt: metadata.result.activateTime || null,
          errorInfo: ''
        }
      } catch (error) {
        if (current()) fail(error)
      } finally {
        if (current() && device.verification.status === 'checking') device.clearVerification()
      }
    }, 'secureCheck')
  }

  onUnmounted(() => {
    if (ownedRevision === device.verificationRevision && device.verification.status === 'checking')
      device.clearVerification()
  })
  return { state, check }
}
