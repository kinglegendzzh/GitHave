<script setup>
/**
 * McSheetImport — 从 GitHave 导入索引 section
 * spec-008 C6 填充。C5 阶段占位（无假按钮：仅说明 + 取消）。
 */
import { useMemoryCard } from '../../../composables/useMemoryCard.js'
defineOptions({ name: 'McSheetImport' })
const store = useMemoryCard()
</script>

<template>
  <div class="mc-sheet-stub">
    <p>从 GitHave 社区导入开源项目索引（C6 接入中）。</p>
    <button type="button" class="mc-sheet-stub__btn" @click="store.closeSheet()">关闭</button>
  </div>
</template>

<style scoped>
.mc-sheet-stub {
  display: flex;
  flex-direction: column;
  gap: var(--gh-space-3, 12px);
  align-items: flex-start;
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm, 13px);
}
.mc-sheet-stub__btn {
  height: 32px;
  padding: 0 var(--gh-space-4, 16px);
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md, 6px);
  background: transparent;
  color: var(--gh-text-1);
  cursor: pointer;
}
</style>
