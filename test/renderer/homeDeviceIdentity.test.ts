import { beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { DeviceResult } from '../../src/shared/deviceContract'
import { useHomeDeviceIdentity } from '../../src/renderer/composables/useHomeDeviceIdentity'
import { createDeviceOperation } from '../../src/renderer/composables/useDeviceOperation'
import { useDeviceStore } from '../../src/renderer/store/device'

const mocks = vi.hoisted(() => ({
  call: vi.fn<(method: string) => Promise<DeviceResult>>(),
  offer: vi.fn(),
  mounted: [] as (() => unknown)[],
  unmounted: [] as (() => void)[]
}))
vi.mock('../../src/renderer/device', () => ({ callDevice: mocks.call }))
vi.mock('../../src/renderer/composables/useDeviceRecovery', () => ({
  useDeviceRecovery: () => ({ offer: mocks.offer })
}))
vi.mock('vue', async original => ({
  ...(await original<typeof import('vue')>()),
  getCurrentInstance: () => ({}),
  onMounted: (callback: () => unknown) => mocks.mounted.push(callback),
  onUnmounted: (callback: () => void) => mocks.unmounted.push(callback)
}))

let seid: string
let binding: string
beforeEach(() => {
  setActivePinia(createPinia())
  const device = useDeviceStore()
  device.connectedSeid = 'SEID-A'
  device.bindStatus = 'bound_this'
  device.identityReady = true
  device.verification = {
    status: 'success',
    activationStatus: true,
    activatedAt: '2024-02-29',
    errorInfo: ''
  }
  seid = 'SEID-A'
  binding = 'bound_this'
  mocks.call.mockReset().mockImplementation(async method => {
    if (method === 'getSeid') return { isSuccess: true, result: seid }
    if (method === 'deviceBindCheck') return { isSuccess: true, result: binding }
    if (method === 'deviceSnCheck')
      return {
        isSuccess: true,
        result: { snCheckResult: true, isActivate: true, activateTime: '2026-01-01' }
      }
    return { isSuccess: true, result: 'success' }
  })
  mocks.offer.mockReset()
  mocks.mounted.length = mocks.unmounted.length = 0
})

function authorizeHome() {
  const device = useDeviceStore()
  expect(
    device.authorizeHome(device.sessionId, device.connectedSeid, {
      isSuccess: true,
      result: 'xpub-ready'
    })
  ).toBe(true)
}

function mountHome() {
  const identity = useHomeDeviceIdentity()
  mocks.mounted.splice(0).forEach(callback => callback())
  return identity
}

it('reuses the wallet identity on first home entry only, even after in-session reauthorization', async () => {
  authorizeHome()
  const first = mountHome()
  expect(first.ready.value).toBe(true)
  expect(first.checking.value).toBe(false)
  await Promise.resolve()
  expect(mocks.call).not.toHaveBeenCalled()
  mocks.unmounted.splice(0).forEach(callback => callback())

  authorizeHome()
  const second = mountHome()
  const card = second.secureCheck
  expect(second.ready.value).toBe(false)
  expect(second.checking.value).toBe(true)
  expect(card.state).toMatchObject({
    confirming: true,
    status: 'idle',
    activationStatus: null,
    activatedAt: null
  })
  expect(card.check()).toBeUndefined()
  await vi.waitFor(() => expect(second.checking.value).toBe(false))
  expect(mocks.call.mock.calls.map(([method]) => method)).toEqual([
    'connectDevice',
    'getSeid',
    'deviceBindCheck'
  ])
  expect(second.ready.value).toBe(true)
  expect(card.state).toMatchObject({
    confirming: false,
    status: 'success',
    activationStatus: true,
    activatedAt: '2024-02-29'
  })
})

it('reuses the connection check again only after a new session has been authorized', () => {
  const device = useDeviceStore()
  authorizeHome()
  mountHome()
  mocks.unmounted.splice(0).forEach(callback => callback())
  device.invalidateDeviceData()
  device.identityReady = true
  authorizeHome()
  const next = mountHome()
  expect(next.ready.value).toBe(true)
  expect(next.checking.value).toBe(false)
  expect(device.verification.status).toBe('idle')
})

it('withholds the Home result throughout a delayed connection to a replacement device', async () => {
  authorizeHome()
  mountHome()
  mocks.unmounted.splice(0).forEach(callback => callback())
  let finish!: (value: DeviceResult) => void
  mocks.call.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)))
  const home = mountHome()
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(home.ready.value).toBe(false)
  expect(home.checking.value).toBe(true)
  const check = home.secureCheck
  expect(check.state).toMatchObject({
    confirming: true,
    status: 'idle',
    activationStatus: null,
    activatedAt: null
  })
  expect(check.check()).toBeUndefined()
  seid = 'SEID-B'
  finish({ isSuccess: true, result: 'success' })
  await vi.waitFor(() => expect(home.checking.value).toBe(false))
  expect(home.ready.value).toBe(false)
  expect(check.state.status).toBe('idle')
  expect(useDeviceStore().verification.status).toBe('idle')
  expect(useDeviceStore().canEnterHome).toBe(false)
  expect(mocks.call.mock.calls.map(([method]) => method)).toEqual(['connectDevice', 'getSeid'])
  expect(mocks.offer).toHaveBeenCalledOnce()
})

it('hides cached results without authorization until the connected device is confirmed', async () => {
  let finish!: (value: DeviceResult) => void
  mocks.call.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)))
  const identity = useHomeDeviceIdentity()
  expect(identity.ready.value).toBe(false)
  expect(identity.checking.value).toBe(true)
  mocks.mounted.forEach(callback => callback())
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  expect(identity.ready.value).toBe(false)
  finish({ isSuccess: true, result: 'success' })
  await vi.waitFor(() => expect(identity.ready.value).toBe(true))
  expect(identity.checking.value).toBe(false)
  expect(mocks.call.mock.calls.map(([method]) => method)).toEqual([
    'connectDevice',
    'getSeid',
    'deviceBindCheck'
  ])
  expect(useDeviceStore().verification.status).toBe('success')
})

it.each(['different device', 'unbound', 'disconnected'])(
  'does not expose a previous pass after %s',
  async scenario => {
    if (scenario === 'different device') seid = 'SEID-B'
    if (scenario === 'unbound') binding = 'unbound'
    if (scenario === 'disconnected')
      mocks.call.mockResolvedValueOnce({ isSuccess: false, result: 'device_not_connected' })
    const identity = useHomeDeviceIdentity()
    await identity.confirm()
    expect(identity.ready.value).toBe(false)
    expect(identity.checking.value).toBe(false)
    expect(useDeviceStore().verification.status).toBe('idle')
    expect(mocks.offer).toHaveBeenCalledOnce()
    expect(mocks.call.mock.calls.map(([method]) => method)).not.toContain('checkDevice')
  }
)

it('can retry a failed identity check without automatically checking authenticity', async () => {
  mocks.call.mockResolvedValueOnce({ isSuccess: false, result: 'device_not_connected' })
  const identity = useHomeDeviceIdentity()
  await identity.confirm()
  expect(identity.ready.value).toBe(false)
  await identity.confirm()
  expect(identity.ready.value).toBe(true)
  expect(mocks.call.mock.calls.map(([method]) => method)).not.toContain('checkDevice')
})

const identityCalls = ['connectDevice', 'getSeid', 'deviceBindCheck']
const verificationCalls = [...identityCalls, 'checkDevice', 'deviceSnCheck', ...identityCalls]

async function disconnectDuringVerification() {
  authorizeHome()
  const home = mountHome()
  mocks.call.mockResolvedValueOnce({ isSuccess: false, result: 'device_not_connected' })
  await home.secureCheck.check()
  expect(mocks.call.mock.calls).toEqual([['connectDevice', undefined, expect.any(Object)]])
  expect(home.ready.value).toBe(false)
  expect(home.secureCheck.state).toMatchObject({
    confirming: false,
    status: 'idle',
    activationStatus: null,
    activatedAt: null
  })
  expect(home.secureCheck.check()).toBeUndefined()
  expect(mocks.offer).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ result: 'device_not_connected' }),
    expect.any(Function),
    { reconnectOnly: false }
  )
  mocks.call.mockClear()
  return { home, retry: mocks.offer.mock.calls[0][1] as () => Promise<void> }
}

it('reconnects and confirms binding before resuming explicit Home verification on retry', async () => {
  const { home, retry } = await disconnectDuringVerification()
  const pending = retry()
  expect(home.secureCheck.state.confirming).toBe(true)
  await pending
  expect(mocks.call.mock.calls.map(([method]) => method)).toEqual([
    ...identityCalls,
    ...verificationCalls
  ])
  expect(home.ready.value).toBe(true)
  expect(home.secureCheck.state).toMatchObject({
    confirming: false,
    status: 'success',
    activationStatus: true,
    activatedAt: '2026-01-01'
  })
  expect(useDeviceStore().canEnterHome).toBe(false)
})

it.each(['replacement', 'unbound'])('stops a Home verification retry on %s', async change => {
  const { home, retry } = await disconnectDuringVerification()
  if (change === 'replacement') seid = 'SEID-B'
  else binding = 'unbound'
  await retry()
  expect(home.ready.value).toBe(false)
  expect(home.secureCheck.state.confirming).toBe(false)
  expect(mocks.call.mock.calls.map(([method]) => method)).toEqual(
    change === 'replacement' ? ['connectDevice', 'getSeid'] : identityCalls
  )
  expect(mocks.offer).toHaveBeenLastCalledWith(
    expect.objectContaining({ result: 'device_session_changed' }),
    expect.any(Function)
  )
})

it('retries a failed authenticity result without an extra identity round trip', async () => {
  authorizeHome()
  const home = mountHome()
  const normal = mocks.call.getMockImplementation()!
  mocks.call.mockImplementation(async method =>
    method === 'checkDevice'
      ? { isSuccess: false, result: 'imkey_tsm_device_illegal' }
      : normal(method)
  )
  await home.secureCheck.check()
  expect(home.ready.value).toBe(true)
  mocks.call.mockClear().mockImplementation(normal)
  await mocks.offer.mock.calls[0][1]()
  expect(mocks.call.mock.calls.map(([method]) => method)).toEqual(verificationCalls)
  expect(home.secureCheck.state.status).toBe('success')
})

it('does not perform a queued check or leave global checking state on unmount', async () => {
  let release!: () => void
  const operation = createDeviceOperation()
  const queued = operation.run(() => new Promise<void>(resolve => (release = resolve)))
  await Promise.resolve()
  const identity = useHomeDeviceIdentity()
  const pending = identity.confirm()
  mocks.unmounted.forEach(callback => callback())
  release()
  await queued
  await pending
  expect(mocks.call).not.toHaveBeenCalled()
  expect(useDeviceStore().identityChecking).toBe(false)
  expect(identity.ready.value).toBe(false)
})

it('ignores a late connection response after the page is unmounted', async () => {
  let finish!: (value: DeviceResult) => void
  mocks.call.mockImplementationOnce(() => new Promise(resolve => (finish = resolve)))
  const identity = useHomeDeviceIdentity()
  const pending = identity.confirm()
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'))
  mocks.unmounted.forEach(callback => callback())
  finish({ isSuccess: true, result: 'success' })
  await pending
  expect(mocks.call).toHaveBeenCalledOnce()
  expect(identity.ready.value).toBe(false)
  expect(useDeviceStore().identityChecking).toBe(false)
  expect(mocks.offer).not.toHaveBeenCalled()
})
