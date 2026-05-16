<script setup>
/**
 * Reader 路由壳：按 file.type 分发到具体子 reader
 * spec-003 T09 实现。
 *
 * 使用 KeepAlive 保留每个 tab 的 reader 状态（滚动 / 搜索 / lightbox）。
 */
import { computed } from 'vue'
import FpMdReader from './FpMdReader.vue'
import FpCsvReader from './FpCsvReader.vue'
import FpImageReader from './FpImageReader.vue'
import FpDocxReader from './FpDocxReader.vue'
import FpEmptyState from './FpEmptyState.vue'

defineOptions({ name: 'FpReader' })

const props = defineProps({
  tab: { type: Object, default: null }, // ReaderTab | null
  fileContent: { default: null }, // 内容（md html / csv / base64 image / docx Uint8Array）
  loading: { type: Boolean, default: false },
  // md
  displayedMarkdown: { type: String, default: '' },
  mdLoading: { type: Boolean, default: false },
  mdSearchText: { type: String, default: '' },
  mdSearchResults: { type: Array, default: () => [] },
  mdCurrentSearchIndex: { type: Number, default: 0 },
  mdCurrentChunk: { type: Number, default: 0 },
  mdTotalChunks: { type: Number, default: 0 },
  isLargeFile: { type: Boolean, default: false },
  // csv
  csvHeaders: { type: Array, default: () => [] },
  csvData: { type: Array, default: () => [] }
})

defineEmits([
  'open-external',
  'update:mdSearchText',
  'md-search-next',
  'md-search-prev',
  'update:mdCurrentChunk',
  'toc-extracted',
  'toc-active'
])

const file = computed(() => props.tab?.file || null)
const fileType = computed(() => file.value?.type || '')

const isImage = computed(() => ['png', 'jpg', 'jpeg'].includes(fileType.value))
const isMarkdown = computed(() => fileType.value === 'md')
const isCsv = computed(() => fileType.value === 'csv')
const isDocx = computed(() => fileType.value === 'docx' || fileType.value === 'doc')
</script>

<template>
  <div class="fp-reader" :data-tab-id="tab?.id || 'empty'">
    <!-- 空状态 -->
    <FpEmptyState v-if="!tab" />

    <!-- markdown -->
    <FpMdReader
      v-else-if="isMarkdown"
      :file="file"
      :html="displayedMarkdown"
      :loading="mdLoading"
      :md-search-text="mdSearchText"
      :md-search-results="mdSearchResults"
      :md-current-search-index="mdCurrentSearchIndex"
      :md-current-chunk="mdCurrentChunk"
      :md-total-chunks="mdTotalChunks"
      :is-large-file="isLargeFile"
      @update:md-search-text="$emit('update:mdSearchText', $event)"
      @md-search-next="$emit('md-search-next')"
      @md-search-prev="$emit('md-search-prev')"
      @update:md-current-chunk="$emit('update:mdCurrentChunk', $event)"
      @toc-extracted="$emit('toc-extracted', $event)"
      @toc-active="$emit('toc-active', $event)"
    />

    <!-- csv -->
    <FpCsvReader v-else-if="isCsv" :file="file" :headers="csvHeaders" :rows="csvData" />

    <!-- image -->
    <FpImageReader
      v-else-if="isImage"
      :file="file"
      :src="typeof fileContent === 'string' ? fileContent : ''"
      @open-external="$emit('open-external', file)"
    />

    <!-- docx：fileContent 在父组件中由 readFile(path, {encoding:null}) 拿到 Uint8Array -->
    <FpDocxReader
      v-else-if="isDocx"
      :file="file"
      :buffer="fileContent"
      :loading="loading"
      @open-external="$emit('open-external', file)"
    />

    <!-- 未知类型 -->
    <div v-else class="fp-reader__unsupported">
      <p>暂不支持预览「{{ fileType }}」类型</p>
      <button type="button" class="fp-reader__action" @click="$emit('open-external', file)">
        在外部打开
      </button>
    </div>
  </div>
</template>

<style scoped>
.fp-reader {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  background: var(--gh-bg-0);
  overflow: hidden;
}

.fp-reader__unsupported {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: var(--gh-space-4);
  color: var(--gh-text-3);
  font-size: var(--gh-text-sm);
}

.fp-reader__action {
  padding: var(--gh-space-2) var(--gh-space-5);
  background: transparent;
  border: 1px solid var(--gh-border);
  border-radius: var(--gh-radius-md);
  font-family: var(--gh-font-sans);
  font-size: var(--gh-text-sm);
  color: var(--gh-text-1);
  cursor: pointer;
}
.fp-reader__action:hover {
  border-color: var(--gh-border-strong);
}
</style>
