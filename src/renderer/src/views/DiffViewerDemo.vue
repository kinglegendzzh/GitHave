<script setup>
import { ref } from 'vue'
import DiffViewer from '../views3/DiffViewer.vue'

defineOptions({ name: 'DiffViewerDemo' })

const visible = ref(true)

const commitRecord = {
  Hash: '8f31c7b29a6c40c6bf8234e0dd989ac2eb82aa41',
  AuthorName: 'Lin Chen',
  AuthorEmail: 'lin@example.com',
  Message: 'refactor: consolidate review state and preserve pagination',
  Time: '2026-08-10T09:18:00+08:00',
  CommitCount: 1,
  CodeMap: null,
  FileDiffs: [
    {
      Filename: 'src/renderer/src/views3/CommitHistory.vue',
      Additions: 18,
      Deletions: 7,
      Evaluation:
        '分页状态现在由服务端总数驱动，并在页大小变化时回到第一页。建议继续为筛选失败状态补充持久化的重试入口。',
      FullContent: `async function fetchCommits() {
  const params = {
    repoID: String(filter.repoID),
    page: 1,
    size: 20
  }
  const response = await filterCommits(params)
  commits.value = response.data.data
}`,
      Hunks: [
        {
          OldStart: 4,
          OldLines: 2,
          NewStart: 4,
          NewLines: 2,
          Diff: '    page: filter.page,\n    size: filter.pageSize'
        }
      ]
    },
    {
      Filename: 'src/renderer/src/components/CodeReview/CrDiffPane.vue',
      Additions: 42,
      Deletions: 0,
      Evaluation: '',
      FullContent: `const lines = computed(() => buildDiffLines(props.content, props.hunks))`,
      Hunks: []
    },
    {
      Filename: 'tests/smoke/codeReviewUi.test.mjs',
      Additions: 31,
      Deletions: 0,
      Evaluation: '覆盖了组件编译、分页连接、路由收敛与假操作回归。',
      FullContent: `test('review workspace compiles', () => {
  assert.equal(errors.length, 0)
})`,
      Hunks: []
    }
  ]
}
</script>

<template>
  <main class="review-demo">
    <DiffViewer v-model:visible="visible" :commit-record="commitRecord" can-next embedded />
    <button v-if="!visible" type="button" class="review-demo__reopen" @click="visible = true">
      <i class="mdi mdi-code-braces" aria-hidden="true"></i>
      重新打开代码审查预览
    </button>
  </main>
</template>

<style scoped>
.review-demo {
  min-height: 100dvh;
  padding: var(--gh-space-6);
  color: var(--gh-text-2);
  background: var(--gh-bg-0);
  font-family: var(--gh-font-sans);
}

.review-demo__reopen {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  gap: var(--gh-space-2);
  padding: 0 var(--gh-space-4);
  color: var(--gh-bg-0);
  background: var(--gh-brand);
  border: 1px solid var(--gh-brand);
  border-radius: var(--gh-radius-md);
  font: inherit;
  cursor: pointer;
}

.review-demo__reopen:focus-visible {
  outline: 2px solid var(--gh-brand);
  outline-offset: 2px;
}
</style>
