<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import DiffViewer from './DiffViewer.vue'

defineOptions({ name: 'PaperclipReview' })

const props = defineProps({
  resourceSessionId: {
    type: String,
    required: true
  }
})

const reviewDocument = ref(null)
const loading = ref(false)
const errorMessage = ref('')
let sessionClosed = false

const reviewStateCopy = Object.freeze({
  bound: 'bound',
  stale: 'stale — rerun for the current snapshot',
  unbound: 'unbound — evidence does not identify this snapshot',
  failed: 'failed — rerun after fixing the reported failure',
  unknown: 'unknown — rerun to collect a trusted result',
  missing: 'missing — required evidence was not supplied',
  duplicate: 'duplicate — exactly one trusted result is required',
  conflict: 'conflict — evidence results disagree'
})

async function loadReviewDocument() {
  loading.value = true
  errorMessage.value = ''
  try {
    reviewDocument.value = await window.githavePaperclipResources.getReviewDocument({
      resourceSessionId: props.resourceSessionId
    })
  } catch {
    reviewDocument.value = null
    errorMessage.value = 'This read-only review is unavailable. Retry from the current workspace.'
  } finally {
    loading.value = false
  }
}

async function closeReviewSession() {
  if (sessionClosed) return
  sessionClosed = true
  try {
    await window.githavePaperclipResources.closeSession({
      resourceSessionId: props.resourceSessionId
    })
  } catch {
    // Main owns final revocation; this page cannot replace a closed session.
  }
}

function retryReview() {
  void loadReviewDocument()
}

const verifiedSnapshotVisible = computed(() => {
  if (!reviewDocument.value) return false
  if (reviewDocument.value.verificationStatus !== 'verified_snapshot') return false
  if (reviewDocument.value.consistency !== 'managed_snapshot') return false
  const snapshot = reviewDocument.value.snapshot
  if (snapshot?.verificationResult !== 'verified_atomic') return false
  const requirements = reviewDocument.value.verificationPolicy?.requirements || []
  if (requirements.length === 0) return false
  const allEvidence = reviewDocument.value.evidence || []
  return requirements.every((requirement) => {
    const matches = allEvidence.filter((evidence) =>
      evidence.commandId === requirement.commandId &&
      evidence.producer?.producerId === requirement.trustedProducerId &&
      evidence.subjectSnapshotId === snapshot.snapshotId &&
      evidence.subjectContentDigest === snapshot.contentDigest &&
      evidence.subjectWorkspaceRevision === snapshot.workspaceRevision &&
      evidence.binding === 'bound' &&
      evidence.result === 'passed'
    )
    if (matches.length !== 1) return false
    return true
  })
})

const requirementDiagnostics = computed(() => {
  if (!reviewDocument.value) return []
  const requirements = reviewDocument.value.verificationPolicy?.requirements || []
  const allEvidence = reviewDocument.value.evidence || []
  return requirements.map((requirement) => {
    const candidates = allEvidence.filter((evidence) =>
      evidence.commandId === requirement.commandId &&
      evidence.producer?.producerId === requirement.trustedProducerId)
    let state = 'missing'
    if (candidates.length > 1) {
      const outcomes = new Set(candidates.map((evidence) =>
        `${evidence.binding}:${evidence.result}`))
      state = outcomes.size > 1 ? 'conflict' : 'duplicate'
    } else if (candidates.length === 1) {
      const evidence = candidates[0]
      state = evidence.binding !== 'bound' ? evidence.binding : evidence.result
    }
    return {
      requirementId: requirement.requirementId,
      state
    }
  })
})

onMounted(() => {
  void loadReviewDocument()
})

onBeforeUnmount(() => {
  void closeReviewSession()
})
</script>

<template>
  <section class="paperclip-review" aria-label="Read-only workspace review">
    <header class="paperclip-review__header">
      <div>
        <p>Read-only review</p>
        <h2>Workspace changes</h2>
      </div>
      <button type="button" :disabled="loading" @click="retryReview">Run review again</button>
    </header>

    <div v-if="loading" class="paperclip-review__state" role="status">Loading review…</div>
    <div v-else-if="errorMessage" class="paperclip-review__state is-error" role="alert">
      {{ errorMessage }}
    </div>
    <template v-else-if="reviewDocument">
      <div class="paperclip-review__badges">
        <span :data-consistency="reviewDocument.consistency">
          {{ reviewDocument.consistency === 'managed_snapshot' ? 'Stable snapshot' : 'live_unstable' }}
        </span>
        <span v-if="verifiedSnapshotVisible" data-review-status="verified_snapshot">
          Verified snapshot
        </span>
        <span v-else data-review-status="unverified">
          unverified — rerun against a stable snapshot
        </span>
      </div>

      <ul class="paperclip-review__evidence" aria-label="Review evidence">
        <li v-for="evidence in reviewDocument.evidence" :key="evidence.evidenceId">
          <span>{{ evidence.evidenceId }}</span>
          <span :data-binding="evidence.binding">{{ evidence.binding }}</span>
          <span :data-result="evidence.result">{{ evidence.result }}</span>
        </li>
      </ul>
      <ul v-if="requirementDiagnostics.length" class="paperclip-review__diagnostics">
        <li v-for="item in requirementDiagnostics" :key="item.requirementId">
          {{ item.requirementId }}: {{ reviewStateCopy[item.state] || 'unverified' }}
        </li>
      </ul>

      <DiffViewer
        :diff-document="reviewDocument.diffDocument"
        :visible="true"
        embedded
      />
    </template>
  </section>
</template>

<style scoped>
.paperclip-review {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr);
  gap: var(--gh-space-3);
  min-height: 100%;
  padding: var(--gh-space-4);
  color: var(--gh-text-1);
  background: var(--gh-bg-0);
}

.paperclip-review__header,
.paperclip-review__badges,
.paperclip-review__evidence li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--gh-space-3);
}

.paperclip-review__header p,
.paperclip-review__header h2 {
  margin: 0;
}

.paperclip-review__badges span,
.paperclip-review__evidence span,
.paperclip-review__diagnostics li {
  padding: var(--gh-space-1) var(--gh-space-2);
  border: 1px solid var(--gh-border-subtle);
  border-radius: var(--gh-radius-sm);
  font-family: var(--gh-font-mono);
  font-size: var(--gh-text-xs);
}

.paperclip-review__evidence,
.paperclip-review__diagnostics {
  display: grid;
  gap: var(--gh-space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.paperclip-review__state {
  padding: var(--gh-space-6);
  text-align: center;
}

.paperclip-review__state.is-error {
  color: var(--gh-error);
}
</style>
