<script setup lang="ts">
import ErrorDetail from '../ErrorDetail.vue'
import UpdateReleaseNotes from '../UpdateReleaseNotes.vue'
defineProps<{
  errorInfo?: string
  errorStage?: string
  disabled?: boolean
  installing?: boolean
  status: number
  progress: number
  softOldVersionData: string
  softNewVersionData: string
  softUpdateInfo: { id: number | string; info: string }[]
}>()
const emit = defineEmits<{ later: []; updateNow: [] }>()
</script>
<template>
  <div class="statusBox status4" v-if="status == 4">
    <div class="status4Alert">
      <div class="status4AlertBox" :class="{ 'update-error-dialog': errorInfo }">
        <h4>{{ $t('m.imKeyManager.found_new_soft_version') }}</h4>
        <ErrorDetail :message="errorInfo" :stage="errorStage" />
        <p>
          {{ $t('m.imKeyManager.new_version_is') }}V{{ softNewVersionData
          }}{{ $t('m.imKeyManager.current_version_is') }}V{{ softOldVersionData }}
        </p>
        <UpdateReleaseNotes :notes="softUpdateInfo" />
        <div class="update-actions">
          <button class="later" @click.prevent="emit('later')">
            {{ $t('m.imKeyManager.update_later') }}
          </button>
          <button
            class="updateNow"
            :disabled="disabled"
            :class="errorInfo ? 'retry-button retry-inline' : ''"
            @click="emit('updateNow')"
          >
            {{ $t('m.imKeyManager.update_now') }}
          </button>
        </div>
      </div>
    </div>
  </div>
  <div class="statusBox status5" v-else-if="status == 5">
    <div class="status5Alert">
      <div class="status5AlertBox">
        <h4>{{ $t('m.imKeyManager.found_new_soft_version') }}</h4>
        <ErrorDetail :message="errorInfo" :stage="errorStage" />
        <p>
          {{ $t('m.imKeyManager.new_version_is') }}V{{ softNewVersionData
          }}{{ $t('m.imKeyManager.current_version_is') }}V{{ softOldVersionData }}
        </p>
        <UpdateReleaseNotes :notes="softUpdateInfo" />
        <div>
          <el-progress color="#000" :percentage="progress"></el-progress>
          <a v-if="!installing" href="#" @click.prevent="emit('later')">{{
            $t('m.imKeyManager.cancel')
          }}</a>
        </div>
      </div>
    </div>
  </div>
</template>
<style scoped>
.update-actions {
  margin-top: 30px;
}
</style>
<style scoped src="../../styles/retry.css"></style>
