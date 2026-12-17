<script setup lang="ts">
import ErrorDetail from '../components/ErrorDetail.vue'
import { computed, inject, ref, toRefs, watch } from 'vue'
import DeviceInfo from '../components/settings/DeviceInfo.vue'
import DeviceVerificationCard from '../components/device/DeviceVerificationCard.vue'
import SettingsDialogs from '../components/settings/SettingsDialogs.vue'
import UpdateStatus from '../components/settings/UpdateStatus.vue'
import { useSettings } from '../composables/useSettings'
import { softwareUpdateKey, useSoftwareUpdate } from '../composables/useSoftwareUpdate'
import { useFirmwareConfirmation } from '../composables/useFirmwareConfirmation'
import { useDeviceStore } from '../store'
const settings = useSettings()
const device = useDeviceStore()
const firmwareConfirmation = useFirmwareConfirmation(() => device.connectedSeid)
const confirmationError = ref(false)
watch(
  () => device.connectedSeid,
  () => {
    confirmationError.value = false
  }
)
function confirmFirmwareVersions(): void {
  confirmationError.value = !firmwareConfirmation.confirm().isSuccess
}
const { SN, copyTooltipDisabled, checkingUpdate, initializing, autoChecking } = toRefs(
  settings.state
)
const verification = settings.secureCheck
const {
  supportCode,
  busy,
  phase,
  errorInfo,
  errorStage,
  bindCode,
  bleOldVersionData,
  cosOldVersionData,
  isCosUpdate
} = toRefs(settings.firmware.state)
const updater = inject(softwareUpdateKey, null) ?? useSoftwareUpdate(ref(1))
updater.guardFirmware(busy)
const { status, later, updateNow, updateNowTip, checkSoftUpdate } = updater
const showUpdateStatus = computed(
  () =>
    !busy.value &&
    (status.value === 4 ||
      status.value === 5 ||
      (status.value === 2 && !settings.state.deviceUnavailable && supportCode.value === 0))
)
const { progress, softOldVersionData, softNewVersionData, softUpdateInfo } = toRefs(updater.state)
const { copyText, exportBindCode } = settings
const { changeCode, updateFirmware } = settings.firmware
defineExpose({ checkSoftUpdate })
</script>
<template>
  <div
    v-if="!showUpdateStatus || settings.state.deviceUnavailable"
    class="container device-page"
    data-testid="device-page"
  >
    <DeviceInfo
      :SN="settings.state.recoveryIdentityUnbound ? '' : SN"
      :ble-old-version-data="settings.state.recoveryIdentityUnbound ? '' : bleOldVersionData"
      :cos-old-version-data="settings.state.recoveryIdentityUnbound ? '' : cosOldVersionData"
      :is-cos-update="isCosUpdate"
      :firmware-check-failed="settings.firmware.state.cosUpdateStatus === '2'"
      :copy-tooltip-disabled="copyTooltipDisabled"
      :checking-update="checkingUpdate"
      :firmware-checked="settings.state.firmwareChecked"
      :initializing="initializing"
      :auto-checking="autoChecking || settings.state.awaitingIdentity"
      :refreshing="settings.state.refreshing"
      :awaiting-identity="settings.state.awaitingIdentity"
      :upgrading="busy"
      :identity-checking="verification.state.identityChecking"
      :unavailable="settings.state.deviceUnavailable"
      :confirmation-status="
        initializing ||
        verification.state.identityChecking ||
        settings.state.deviceUnavailable ||
        settings.state.recoveryIdentityUnbound
          ? 'none'
          : firmwareConfirmation.status.value
      "
      :confirmation-error="confirmationError"
      @is-showalert="!busy && !autoChecking && settings.requestUpgrade()"
      @copy-text="copyText"
      @export-bind-code="!busy && !autoChecking && exportBindCode()"
      @check-update="!busy && !autoChecking && settings.checkUpdate()"
      @confirm-firmware-versions="confirmFirmwareVersions"
    />
    <div
      v-if="settings.state.deviceUnavailable"
      class="device-page-error"
      data-testid="device-page-error"
    >
      <p>{{ $t('m.imKeyManager.access_error_please_check_your_network_connection') }}</p>
      <ErrorDetail :message="settings.state.errorInfo" :stage="settings.state.errorStage" />
      <button
        type="button"
        class="retry-button"
        data-testid="device-page-retry"
        :disabled="initializing || autoChecking || busy"
        @click="settings.init()"
      >
        {{ $t('m.imKeyManager.retry') }}
      </button>
    </div>
    <DeviceVerificationCard
      variant="device"
      :refreshing="initializing && device.canEnterHome"
      :status="
        settings.state.deviceUnavailable ||
        settings.state.recoveryIdentityUnbound ||
        (initializing && !device.canEnterHome) ||
        verification.state.identityChecking
          ? 'idle'
          : verification.state.status
      "
      :activation-status="verification.state.activationStatus"
      :activated-at="verification.state.activatedAt"
      :disabled="
        settings.state.deviceUnavailable ||
        settings.state.recoveryIdentityUnbound ||
        initializing ||
        autoChecking ||
        settings.state.awaitingIdentity ||
        verification.state.identityChecking ||
        busy
      "
      @verify="!busy && !autoChecking && verification.check()"
    />
    <ErrorDetail
      :message="settings.state.deviceUnavailable ? '' : settings.state.errorInfo"
      :stage="settings.state.errorStage"
    />
    <SettingsDialogs
      v-if="!settings.state.deviceUnavailable"
      :support-code="supportCode"
      :phase="phase"
      :reconciled="settings.firmware.state.reconciled"
      :error-info="errorInfo"
      :error-stage="errorStage"
      :bind-code="bindCode"
      @change-code="changeCode"
      @update-firmware="updateFirmware"
    />
    <div class="tip6" v-if="supportCode != 6 && status == 6">
      <p>{{ $t('m.imKeyManager.found_imKey_manager_new_version') }}</p>
      <button :disabled="busy" @click="!busy && updateNowTip()">
        {{ $t('m.imKeyManager.update') }}
      </button>
    </div>
  </div>
  <UpdateStatus
    v-if="showUpdateStatus"
    :status="status"
    :disabled="busy"
    :installing="updater.state.installing"
    :error-info="updater.state.errorInfo"
    :error-stage="updater.state.errorStage"
    @retry="checkSoftUpdate"
    :progress="progress"
    :soft-old-version-data="softOldVersionData"
    :soft-new-version-data="softNewVersionData"
    :soft-update-info="softUpdateInfo"
    @later="later"
    @update-now="!busy && updateNow(0)"
  />
</template>
<style src="../styles/setting.css"></style>
<style scoped src="../styles/retry.css"></style>
<style scoped>
.device-page-error {
  max-width: 800px;
  margin-top: 20px;
  color: #8189a7;
}
.device-page-error p {
  margin: 0;
}
.device-page-error :deep(.operation-error) {
  margin-top: 8px;
}
</style>
