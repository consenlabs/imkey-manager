<script setup lang="ts">
import ErrorDetail from './ErrorDetail.vue'
defineProps<{ message: string; stage: string }>()
const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="home-update-error">
    <ErrorDetail :message="message" :stage="stage" />
    <button type="button" class="retry-button" @click="emit('retry')">
      {{ $t('m.imKeyManager.retry') }}
    </button>
  </div>
</template>

<style scoped>
.home-update-error {
  position: fixed;
  bottom: 23px;
  left: 30px;
  box-sizing: border-box;
  width: 240px;
  padding: 16px;
  background: #fafbfc;
  border-radius: 12px;
}
.home-update-error :deep(.operation-error) {
  max-height: 140px;
  overflow-y: auto;
  color: #8189a7;
  font-size: 13px;
  line-height: 20px;
}
</style>
<style scoped src="../styles/retry.css"></style>
