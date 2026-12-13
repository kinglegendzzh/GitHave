<template>
  <main class="agent-graph-page" :class="{ 'agent-graph-page--embedded': embedded }">
    <header v-if="!embedded" class="graph-hero">
      <div>
        <p class="eyebrow">{{ t('agent.workflow.eyebrow') }}</p>
        <h1>{{ t('agent.workflow.graph.title') }}</h1>
        <p class="subtitle">{{ t('agent.workflow.graph.subtitle') }}</p>
      </div>
      <div class="hero-actions">
        <span class="health-pill" :class="{ ready: hasReadyRuntime }">
          <i></i
          >{{
            hasReadyRuntime
              ? t('agent.workflow.connectionReady')
              : t('agent.workflow.connectionNeedsRuntime')
          }}
        </span>
        <button
          class="icon-button"
          type="button"
          :title="t('agent.workflow.refresh')"
          @click="load"
        >
          <v-icon size="18">mdi-refresh</v-icon>
        </button>
      </div>
    </header>

    <section v-if="errorCode" class="graph-alert" role="alert">
      <v-icon size="20">mdi-alert-circle-outline</v-icon>
      <div>
        <strong>{{
          t(conflict ? 'agent.workflow.plan.compare.notice' : 'agent.workflow.errors.title')
        }}</strong
        ><span>{{ errorMessage }}</span>
      </div>
      <div v-if="conflict" class="alert-actions">
        <button
          v-if="nodes.length"
          class="backup"
          type="button"
          :disabled="busy"
          @click="openExport"
        >
          {{ t('agent.workflow.plan.compare.backup') }}
        </button>
        <button class="compare" type="button" :disabled="busy" @click="compareLatest">
          {{ t('agent.workflow.plan.compare.open') }}
        </button>
      </div>
      <button
        v-else-if="['AGENT_GRAPH_RUN_FAILED', 'AGENT_GRAPH_RESPONSE_INVALID'].includes(errorCode)"
        type="button"
        @click="openGovernance('tasks')"
      >
        {{ t('agent.workflow.plan.compare.tasks') }}
      </button>
      <button type="button" :disabled="busy" @click="errorCode = ''">
        {{ t('agent.workflow.dismiss') }}
      </button>
    </section>

    <section
      class="graph-workbench"
      :class="{ 'has-repository': selectedRepository }"
      :inert="busy"
      :aria-busy="busy"
    >
      <aside class="graph-sidebar">
        <section class="sidebar-section">
          <div class="section-heading">
            <strong>{{ t('agent.workflow.plan.boundary') }}</strong>
            <button
              type="button"
              class="icon-button"
              :title="t('agent.workflow.refresh')"
              @click="load"
            >
              <v-icon size="18">mdi-refresh</v-icon>
            </button>
          </div>
          <div v-if="loading && repositories.length === 0" class="skeleton-stack"><i></i></div>
          <template v-else>
            <label for="plan-repository">{{ t('agent.workflow.repository.title') }}</label>
            <div class="repo-picker">
              <select id="plan-repository" :value="repoId" @change="changeRepository">
                <option value="" disabled>{{ t('agent.workflow.graph.noRepository') }}</option>
                <option
                  v-for="repository in repositories"
                  :key="repository.repoId"
                  :value="repository.repoId"
                >
                  {{ repository.displayName }}
                </option>
              </select>
              <v-icon size="16">mdi-chevron-down</v-icon>
            </div>
            <p v-if="selectedRepository" :class="'index-' + selectedIndexStatus">
              FlashMemory · {{ indexLabel(selectedIndexStatus) }}
            </p>
            <button
              v-if="!repositories.length"
              class="quiet-action"
              type="button"
              @click="router.push('/repo')"
            >
              {{ t('agent.workflow.plan.repositories') }}
            </button>
            <button
              v-else-if="selectedRepository && selectedIndexStatus !== 'ready'"
              class="quiet-action"
              type="button"
              @click="openIndex"
            >
              <v-icon size="17">mdi-database-plus-outline</v-icon>
              {{ t('agent.workflow.repository.prepareIndex') }}
            </button>
          </template>
        </section>

        <section class="sidebar-section sessions-section">
          <div class="section-heading">
            <strong>{{ t('agent.workflow.graph.dispatch.title') }}</strong>
          </div>
          <div
            class="dispatch-policy"
            role="group"
            :aria-label="t('agent.workflow.graph.dispatch.title')"
          >
            <button
              v-for="mode in executionModes"
              :key="mode.value"
              type="button"
              :class="{ active: executionMode === mode.value }"
              :aria-pressed="executionMode === mode.value"
              :disabled="!canEdit"
              @click="setExecutionMode(mode.value)"
            >
              <v-icon size="16">{{ mode.icon }}</v-icon>
              <span
                ><strong>{{ mode.title }}</strong
                ><small>{{ mode.hint }}</small></span
              >
            </button>
          </div>
          <div class="runtime-readiness">
            <div
              v-for="runtime in assignableRuntimes"
              :key="runtime.toolId"
              class="runtime-row"
              :class="{ unavailable: !runtime.ready }"
            >
              <span class="runtime-icon"
                ><v-icon size="17">{{
                  runtime.toolId === 'codex' ? 'mdi-code-braces' : 'mdi-creation'
                }}</v-icon></span
              >
              <span
                ><strong>{{ runtimeName(runtime) }}</strong
                ><small>{{ runtimeState(runtime) }}</small></span
              >
              <i :class="{ ready: runtime.ready }"></i>
            </div>
          </div>
          <button
            v-if="!hasReadyRuntime || review.blocker === 'runtime'"
            class="quiet-action"
            type="button"
            @click="openRuntimes"
          >
            <v-icon size="17">mdi-download-circle-outline</v-icon
            >{{ t('agent.workflow.runtime.prepare') }}
          </button>
        </section>

        <section class="sidebar-section governance">
          <strong>{{ t('agent.workflow.graph.governanceTitle') }}</strong>
          <p>{{ t('agent.workflow.plan.governanceHint') }}</p>
          <div class="governance-actions">
            <button
              v-for="view in governanceViews"
              :key="view"
              type="button"
              @click="openGovernance(view)"
            >
              {{ t('agent.workflow.plan.views.' + view)
              }}<v-icon size="15">mdi-chevron-right</v-icon>
            </button>
          </div>
        </section>
      </aside>

      <section class="canvas-panel" aria-labelledby="agent-graph-canvas-title">
        <div class="canvas-toolbar">
          <div>
            <p class="eyebrow">{{ t('agent.workflow.plan.title') }}</p>
            <div class="canvas-title-line">
              <h2 id="agent-graph-canvas-title">
                {{ selectedRepository?.displayName ?? t('agent.workflow.graph.noRepository') }}
              </h2>
              <span v-if="graph" class="revision-pill">v{{ graph.revision }}</span>
              <span v-if="dirty" class="unsaved-pill">{{ t('agent.workflow.graph.unsaved') }}</span>
            </div>
          </div>
          <div class="toolbar-actions">
            <button
              class="toolbar-button"
              type="button"
              :title="t('agent.workflow.graph.exchange.import')"
              :disabled="!canEdit"
              @click="openImport"
            >
              <v-icon size="18">mdi-import</v-icon
              ><span>{{ t('agent.workflow.graph.exchange.import') }}</span>
            </button>
            <button
              class="toolbar-button"
              type="button"
              :disabled="nodes.length === 0"
              :title="t('agent.workflow.graph.exchange.export')"
              @click="openExport"
            >
              <v-icon size="18">mdi-export</v-icon
              ><span>{{ t('agent.workflow.graph.exchange.export') }}</span>
            </button>
            <button
              class="toolbar-button danger compact"
              type="button"
              :disabled="!selectedElementId"
              :title="t('agent.workflow.graph.deleteSelection')"
              @click="deleteSelection"
            >
              <v-icon size="18">mdi-delete-outline</v-icon>
            </button>
            <button
              class="toolbar-button"
              type="button"
              :disabled="!selectedNode"
              :title="t('agent.workflow.graph.edit')"
              @click="openEditNode(selectedNode)"
            >
              <v-icon size="18">mdi-pencil-outline</v-icon
              ><span>{{ t('agent.workflow.graph.edit') }}</span>
            </button>
            <button
              class="toolbar-button"
              type="button"
              :disabled="!dirty || !canEdit"
              :title="t('agent.workflow.graph.save')"
              @click="saveGraph"
            >
              <v-icon size="18">mdi-content-save-outline</v-icon
              ><span>{{ t('agent.workflow.graph.save') }}</span>
            </button>
            <button
              v-if="!runReceipt"
              class="run-button"
              type="button"
              :disabled="!canRun"
              @click="reviewDialog = true"
            >
              <v-icon size="19">mdi-play</v-icon
              >{{ running ? t('agent.workflow.graph.starting') : t('agent.workflow.plan.check') }}
            </button>
          </div>
        </div>

        <div class="view-bar">
          <div class="view-options" role="group" :aria-label="t('agent.workflow.plan.view')">
            <button type="button" :aria-pressed="showPlan" @click="showPlan = true">
              <v-icon size="16">mdi-format-list-bulleted</v-icon>{{ t('agent.workflow.plan.list') }}
            </button>
            <button type="button" :aria-pressed="!showPlan" @click="showCanvas">
              <v-icon size="16">mdi-vector-polyline</v-icon>{{ t('agent.workflow.plan.canvas') }}
            </button>
          </div>
          <span v-if="review.blocker" class="plan-blocker" role="status">
            {{ t('agent.workflow.plan.blockers.' + review.blocker) }}
          </span>
          <span v-else-if="goal.trim()" role="status">{{
            t('agent.workflow.plan.pendingGoal')
          }}</span>
          <span v-else-if="!selectedRepository">{{
            t('agent.workflow.task.hints.repository')
          }}</span>
          <span v-else>{{ t('agent.workflow.graph.dispatch.' + executionMode) }}</span>
          <button
            v-if="!showPlan"
            type="button"
            class="toolbar-button"
            :disabled="!canEdit"
            :title="t('agent.workflow.plan.add')"
            @click="openCreateNode()"
          >
            <v-icon size="17">mdi-plus</v-icon><span>{{ t('agent.workflow.plan.add') }}</span>
          </button>
        </div>
        <AgentPlanReview
          v-show="showPlan"
          v-model:goal="goal"
          :reading="reading"
          :proposal="proposal"
          :repo-id="selectedRepository?.repoId ?? ''"
          :rows="review.rows"
          :selected-id="selectedNodeId"
          :cycle="review.blocker === 'cycle'"
          :editable="canEdit"
          :receipt="runReceipt"
          @apply-reuse="applyReusePlan"
          @dismiss-reading="reading = null"
          @select="chooseNode"
          @edit="editPlanNode"
          @add="openCreateNode"
          @issue="openIssue"
        />
        <div v-show="!showPlan" class="canvas-stage">
          <VueFlow
            v-if="canvasOpened"
            id="githave-agent-graph"
            v-model:nodes="nodes"
            v-model:edges="edges"
            :min-zoom="0.2"
            :max-zoom="2.2"
            :default-viewport="graph?.viewport ?? { x: 40, y: 40, zoom: 0.9 }"
            :nodes-draggable="true"
            :nodes-connectable="true"
            :elements-selectable="true"
            :delete-key-code="null"
            fit-view-on-init
            @init="fitGraph"
            @nodes-initialized="fitGraph"
            @connect="connectNodes"
            @node-click="selectNode"
            @node-double-click="({ node }) => openEditNode(node)"
            @edge-click="selectEdge"
            @pane-click="clearSelection"
            @node-drag-stop="markLayoutDirty"
            @viewport-change-end="rememberViewport"
          >
            <template #node-session="{ id, data, selected }">
              <article
                class="session-node"
                :class="[`runtime-${data.toolId}`, { selected: selected || selectedNodeId === id }]"
              >
                <Handle type="target" :position="Position.Left" />
                <div class="node-header">
                  <span class="node-runtime-icon"
                    ><v-icon size="18">{{
                      data.toolId === 'codex' ? 'mdi-code-braces' : 'mdi-creation'
                    }}</v-icon></span
                  >
                  <span class="node-runtime-name">{{ runtimeNameById(data.toolId) }}</span>
                  <span
                    class="node-status-dot"
                    :class="receiptFor(id)?.dependencyState ?? 'draft'"
                  ></span>
                </div>
                <strong class="node-title">{{ data.title }}</strong>
                <div class="node-metadata">
                  <span>{{ nodeTypeLabel(data.nodeType) }}</span>
                  <span>{{ data.stage }}</span>
                  <span v-if="data.skillRefs.length">{{
                    t('agent.workflow.graph.skillCount', { count: data.skillRefs.length })
                  }}</span>
                </div>
                <p>{{ data.instruction }}</p>
                <footer>
                  <span
                    ><v-icon size="14">{{
                      data.contextMode === 'indexed'
                        ? 'mdi-database-search-outline'
                        : 'mdi-folder-code-outline'
                    }}</v-icon
                    >{{ contextLabel(data.contextMode) }}</span
                  >
                  <span v-if="receiptFor(id)">{{ shortIssue(receiptFor(id).issueId) }}</span>
                  <span v-else>{{ t('agent.workflow.graph.independentSession') }}</span>
                </footer>
                <Handle type="source" :position="Position.Right" />
              </article>
            </template>
            <Panel position="top-left" class="canvas-tip"
              ><v-icon size="16">mdi-vector-polyline-plus</v-icon
              >{{ t('agent.workflow.graph.connectHint') }}</Panel
            >
            <Panel position="bottom-right" class="canvas-controls">
              <button type="button" :title="t('agent.workflow.canvas.zoomIn')" @click="zoomIn()">
                <v-icon size="18">mdi-plus</v-icon>
              </button>
              <button type="button" :title="t('agent.workflow.canvas.zoomOut')" @click="zoomOut()">
                <v-icon size="18">mdi-minus</v-icon>
              </button>
              <button type="button" :title="t('agent.workflow.canvas.fit')" @click="fitGraph">
                <v-icon size="18">mdi-fit-to-screen-outline</v-icon>
              </button>
            </Panel>
          </VueFlow>
          <div v-if="!loadingGraph && nodes.length === 0" class="canvas-empty">
            <span><v-icon size="28">mdi-graph-outline</v-icon></span>
            <h3>{{ t('agent.workflow.graph.emptyTitle') }}</h3>
            <p>{{ t('agent.workflow.graph.emptyDescription') }}</p>
            <button type="button" :disabled="!canEdit" @click="openCreateNode()">
              <v-icon size="18">mdi-plus</v-icon>{{ t('agent.workflow.graph.addFirstSession') }}
            </button>
          </div>
        </div>
        <footer class="canvas-footer">
          <span
            ><v-icon size="16">mdi-layers-triple-outline</v-icon
            >{{ t('agent.workflow.graph.nodeCount', { count: nodes.length }) }}</span
          >
          <span
            ><v-icon size="16">mdi-vector-line</v-icon
            >{{ t('agent.workflow.graph.edgeCount', { count: edges.length }) }}</span
          >
          <i></i><span>{{ t('agent.workflow.graph.safetyLimit') }}</span>
        </footer>
      </section>
    </section>

    <section v-if="runReceipt" class="run-receipt" role="status">
      <span class="receipt-icon"><v-icon>mdi-check-decagram-outline</v-icon></span>
      <div>
        <p>{{ t('agent.workflow.graph.receiptEyebrow') }}</p>
        <strong>{{
          t('agent.workflow.graph.receiptTitle', { count: runReceipt.nodes.length })
        }}</strong
        ><span>{{ t(`agent.workflow.graph.receiptHints.${executionMode}`) }}</span>
      </div>
      <button type="button" @click="openGovernance('project')">
        {{ t('agent.workflow.plan.project') }}<v-icon size="17">mdi-arrow-right</v-icon>
      </button>
    </section>

    <AgentPlanComparison
      v-if="comparison"
      :repository="selectedRepository?.displayName"
      :comparison="comparison"
      @close="comparison = null"
      @apply="applyComparison"
    />
    <AgentPlanConfirmation
      :open="reviewDialog"
      :enabled="canRun"
      :repository="selectedRepository?.displayName"
      :rows="review.rows"
      :mode="executionMode"
      @cancel="reviewDialog = false"
      @confirm="runGraph"
    />
    <v-dialog v-model="nodeDialog" max-width="620" persistent>
      <section class="editor-dialog" aria-labelledby="session-editor-title">
        <header>
          <span class="dialog-icon"><v-icon>mdi-console-network-outline</v-icon></span>
          <div>
            <p>{{ t('agent.workflow.graph.dialogEyebrow') }}</p>
            <h2 id="session-editor-title">
              {{
                editingNodeId
                  ? t('agent.workflow.graph.editSession')
                  : t('agent.workflow.graph.createSession')
              }}
            </h2>
          </div>
          <button
            type="button"
            :aria-label="t('agent.workflow.dismiss')"
            @click="nodeDialog = false"
          >
            <v-icon>mdi-close</v-icon>
          </button>
        </header>
        <div class="dialog-body">
          <label>{{ t('agent.workflow.graph.runtimeLabel') }}</label>
          <p v-if="!hasReadyRuntime && executionMode === 'coordinator'">
            {{ t('agent.workflow.plan.blockers.runtime') }}
          </p>
          <div class="choice-grid">
            <button
              v-for="runtime in assignableRuntimes"
              :key="runtime.toolId"
              type="button"
              :class="{ active: editor.toolId === runtime.toolId, unavailable: !runtime.ready }"
              :disabled="executionMode !== 'manual' && !runtime.ready"
              @click="editor.toolId = runtime.toolId"
            >
              <v-icon size="19">{{
                runtime.toolId === 'codex' ? 'mdi-code-braces' : 'mdi-creation'
              }}</v-icon
              ><span
                ><strong>{{ runtimeName(runtime) }}</strong
                ><small>{{ runtimeState(runtime) }}</small></span
              ><v-icon v-if="editor.toolId === runtime.toolId" size="17" color="primary"
                >mdi-check-circle</v-icon
              >
            </button>
          </div>
          <v-text-field
            v-model="editor.title"
            :label="t('agent.workflow.task.titleLabel')"
            :placeholder="t('agent.workflow.graph.sessionTitlePlaceholder')"
            variant="outlined"
            maxlength="512"
            hide-details="auto"
          />
          <v-textarea
            v-model="editor.instruction"
            :label="t('agent.workflow.graph.instructionLabel')"
            :placeholder="t('agent.workflow.graph.instructionPlaceholder')"
            variant="outlined"
            rows="5"
            maxlength="16384"
            hide-details="auto"
          />
          <div class="form-grid">
            <v-select
              v-model="editor.nodeType"
              :items="nodeTypeOptions"
              item-title="title"
              item-value="value"
              :label="t('agent.workflow.graph.nodeTypeLabel')"
              variant="outlined"
              hide-details="auto"
            />
            <v-text-field
              v-model="editor.stage"
              :label="t('agent.workflow.graph.stageLabel')"
              :placeholder="t('agent.workflow.graph.stagePlaceholder')"
              variant="outlined"
              maxlength="128"
              hide-details="auto"
            />
          </div>
          <v-text-field
            v-model="editor.skillRefs"
            :label="t('agent.workflow.graph.skillsLabel')"
            :placeholder="t('agent.workflow.graph.skillsPlaceholder')"
            variant="outlined"
            hide-details="auto"
          />
          <label>{{ t('agent.workflow.context.title') }}</label>
          <div class="choice-grid context-grid">
            <button
              v-for="mode in contextModes"
              :key="mode.value"
              type="button"
              :class="{ active: editor.contextMode === mode.value }"
              :disabled="mode.value === 'indexed' && selectedIndexStatus !== 'ready'"
              @click="editor.contextMode = mode.value"
            >
              <v-icon size="18">{{ mode.icon }}</v-icon
              ><span
                ><strong>{{ mode.title }}</strong
                ><small>{{ mode.hint }}</small></span
              >
            </button>
          </div>
        </div>
        <footer>
          <button class="cancel-button" type="button" @click="nodeDialog = false">
            {{ t('common.actions.cancel') }}</button
          ><button
            class="confirm-button"
            type="button"
            :disabled="!editorValid"
            @click="applyNodeEdit"
          >
            {{
              editingNodeId ? t('agent.workflow.graph.apply') : t('agent.workflow.graph.addSession')
            }}
          </button>
        </footer>
      </section>
    </v-dialog>

    <v-dialog v-model="edgeDialog" max-width="460">
      <section class="editor-dialog">
        <header>
          <span class="dialog-icon violet"><v-icon>mdi-vector-line</v-icon></span>
          <div>
            <p>{{ t('agent.workflow.graph.edgeEyebrow') }}</p>
            <h2>{{ t('agent.workflow.graph.edgeTitle') }}</h2>
          </div>
          <button
            type="button"
            :aria-label="t('agent.workflow.dismiss')"
            @click="edgeDialog = false"
          >
            <v-icon>mdi-close</v-icon>
          </button>
        </header>
        <div class="dialog-body edge-types">
          <button
            v-for="type in edgeTypes"
            :key="type.value"
            type="button"
            :class="{ active: edgeEditorType === type.value }"
            @click="edgeEditorType = type.value"
          >
            <span class="edge-type-icon"
              ><v-icon>{{ type.icon }}</v-icon></span
            ><span
              ><strong>{{ type.title }}</strong
              ><small>{{ type.hint }}</small></span
            ><v-icon v-if="edgeEditorType === type.value" size="17" color="primary"
              >mdi-check-circle</v-icon
            >
          </button>
        </div>
        <footer>
          <button class="cancel-button" type="button" @click="edgeDialog = false">
            {{ t('common.actions.cancel') }}</button
          ><button class="confirm-button" type="button" @click="applyEdgeType">
            {{ t('agent.workflow.graph.apply') }}
          </button>
        </footer>
      </section>
    </v-dialog>

    <v-dialog v-model="exchangeDialog" max-width="760" persistent>
      <section class="editor-dialog exchange-dialog" aria-labelledby="graph-exchange-title">
        <header>
          <span class="dialog-icon violet"><v-icon>mdi-transit-connection-variant</v-icon></span>
          <div>
            <p>{{ t('agent.workflow.graph.exchange.eyebrow') }}</p>
            <h2 id="graph-exchange-title">{{ exchangeTitle }}</h2>
          </div>
          <button
            type="button"
            :aria-label="t('agent.workflow.dismiss')"
            @click="exchangeDialog = false"
          >
            <v-icon>mdi-close</v-icon>
          </button>
        </header>
        <div class="dialog-body">
          <div v-if="exchangeAction === 'import'" class="exchange-tabs">
            <button
              v-for="format in exchangeFormats"
              :key="format.value"
              type="button"
              :class="{ active: exchangeFormat === format.value }"
              @click="exchangeFormat = format.value"
            >
              <strong>{{ format.title }}</strong
              ><small>{{ format.hint }}</small>
            </button>
          </div>
          <p class="exchange-hint">{{ exchangeHint }}</p>
          <v-textarea
            v-model="exchangeText"
            :readonly="exchangeAction === 'export'"
            variant="outlined"
            rows="14"
            :placeholder="exchangePlaceholder"
            hide-details="auto"
          />
        </div>
        <footer>
          <button class="cancel-button" type="button" @click="exchangeDialog = false">
            {{ t('common.actions.cancel') }}
          </button>
          <button
            v-if="exchangeAction === 'import'"
            class="confirm-button"
            type="button"
            :disabled="!exchangeText.trim() || exchanging"
            @click="applyImport"
          >
            {{
              exchanging
                ? t('agent.workflow.graph.exchange.importing')
                : t('agent.workflow.graph.exchange.apply')
            }}
          </button>
          <button v-else class="confirm-button" type="button" @click="copyExchange">
            {{ t('agent.workflow.graph.exchange.copy') }}
          </button>
        </footer>
      </section>
    </v-dialog>
  </main>
</template>

<script setup>
import { computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { Handle, Panel, Position, VueFlow, useVueFlow } from '@vue-flow/core'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import { takeReaderContext } from '../utils/readerPlanContext.js'
import { reusePlanDraft } from '../utils/reusePlanDraft.js'
import { workspaceKey } from './workspace/workspace.js'
import AgentPlanConfirmation from './AgentPlanConfirmation.vue'
import AgentPlanReview from './AgentPlanReview.vue'
import AgentPlanComparison from './AgentPlanComparison.vue'
import { comparePlans } from '../utils/planComparison.js'
import { matchesGraphReceipt, reviewAgentPlan } from '../utils/agentPlanReview.js'
import { getAgentWorkflowSnapshot } from '../service/agentWorkflows.js'
import {
  exportPlanPackage,
  getAgentGraph,
  importPlanPackage,
  importWayfinderTickets,
  runAgentGraph,
  saveAgentGraph
} from '../service/agentGraphs.js'

defineOptions({ name: 'AgentFlowWorkspace' })
const { embedded } = defineProps({ embedded: { type: Boolean, default: false } })
const { t } = useI18n()
const emit = defineEmits(['governance'])
const router = useRouter()
const route = useRoute()
const showPlan = ref(route.query.step === 'plan')
const canvasOpened = ref(!showPlan.value)
const reviewDialog = ref(false)
const comparison = ref(null)
const conflict = computed(() => errorCode.value === 'AGENT_GRAPH_REVISION_CONFLICT')
const goal = ref('')
const editingGoal = ref(false)
const desk = inject(workspaceKey, null)
const reading = ref(null)
const pendingReading = desk?.state.readingReference
onBeforeUnmount(() => {
  if (desk && desk.state.readingReference === pendingReading) desk.state.readingReference = null
})
const governanceViews = ['tasks', 'approvals', 'activity', 'costs']
const { fitView, zoomIn, zoomOut, viewportHelper } = useVueFlow({ id: 'githave-agent-graph' })
const loading = ref(false),
  loadingGraph = ref(false),
  saving = ref(false),
  running = ref(false),
  exchanging = ref(false)
const errorCode = ref(''),
  repoId = ref(''),
  graph = ref(null),
  dirty = ref(false)
const snapshot = ref({ repositories: [], runtimes: [] }),
  nodes = ref([]),
  edges = ref([])
const viewport = ref({ x: 40, y: 40, zoom: 0.9 }),
  runReceipt = ref(null)
const executionMode = ref('coordinator')
const selectedNodeId = ref(''),
  selectedEdgeId = ref('')
const nodeDialog = ref(false),
  edgeDialog = ref(false),
  exchangeDialog = ref(false),
  editingNodeId = ref(''),
  edgeEditorType = ref('task')
const exchangeAction = ref('import'),
  exchangeFormat = ref('planweave'),
  exchangeText = ref('')
const editor = reactive({
  toolId: '',
  title: '',
  instruction: '',
  contextMode: 'repository',
  nodeType: 'implementation',
  stage: 'delivery',
  skillRefs: ''
})

const repositories = computed(() => snapshot.value.repositories ?? [])
const assignableRuntimes = computed(() =>
  (snapshot.value.runtimes ?? []).filter((runtime) => runtime.assignable)
)
const selectedRepository = computed(() =>
  repositories.value.find((repository) => repository.repoId === repoId.value)
)
const selectedIndexStatus = computed(() => selectedRepository.value?.index?.status ?? 'missing')
const hasReadyRuntime = computed(() => assignableRuntimes.value.some((runtime) => runtime.ready))
const selectedNode = computed(() => nodes.value.find((node) => node.id === selectedNodeId.value))
const selectedElementId = computed(() => selectedNodeId.value || selectedEdgeId.value)
const editorValid = computed(
  () =>
    assignableRuntimes.value.some(
      (runtime) =>
        runtime.toolId === editor.toolId && (executionMode.value === 'manual' || runtime.ready)
    ) &&
    editor.title.trim() &&
    editor.title.length <= 512 &&
    editor.instruction.length <= 16384 &&
    editor.instruction.trim() &&
    editor.stage.trim() &&
    (editor.contextMode !== 'indexed' || selectedIndexStatus.value === 'ready')
)
const busy = computed(
  () =>
    loading.value ||
    loadingGraph.value ||
    saving.value ||
    running.value ||
    exchanging.value ||
    Boolean(comparison.value)
)
const canEdit = computed(
  () => Boolean(selectedRepository.value && graph.value?.repoId === repoId.value) && !busy.value
)
const review = computed(() =>
  reviewAgentPlan({
    nodes: nodes.value,
    edges: edges.value,
    executionMode: executionMode.value,
    runtimes: assignableRuntimes.value,
    indexStatus: selectedIndexStatus.value
  })
)
const proposal = computed(() => {
  if (nodes.value.length || runReceipt.value || !canEdit.value) return null
  return reusePlanDraft({
    goal: goal.value,
    runtimes: assignableRuntimes.value,
    executionMode: executionMode.value,
    indexStatus: selectedIndexStatus.value,
    t
  })
})
const canRun = computed(
  () =>
    canEdit.value &&
    nodes.value.length > 0 &&
    !review.value.blocker &&
    !runReceipt.value &&
    !goal.value.trim()
)
const executionModes = computed(() => [
  {
    value: 'manual',
    icon: 'mdi-account-hand-outline',
    title: t('agent.workflow.graph.dispatch.manual'),
    hint: t('agent.workflow.graph.dispatch.manualHint')
  },
  {
    value: 'coordinator',
    icon: 'mdi-robot-industrial-outline',
    title: t('agent.workflow.graph.dispatch.coordinator'),
    hint: t('agent.workflow.graph.dispatch.coordinatorHint')
  }
])
const nodeTypeOptions = computed(() =>
  ['implementation', 'review', 'decision', 'research'].map((value) => ({
    value,
    title: t(`agent.workflow.graph.nodeTypes.${value}`)
  }))
)
const exchangeFormats = computed(() => [
  {
    value: 'planweave',
    title: 'PlanWeave',
    hint: t('agent.workflow.graph.exchange.planweaveHint')
  },
  {
    value: 'wayfinder',
    title: 'Wayfinder Markdown',
    hint: t('agent.workflow.graph.exchange.wayfinderHint')
  }
])
const exchangeTitle = computed(() =>
  exchangeAction.value === 'export'
    ? t('agent.workflow.graph.exchange.exportTitle')
    : t('agent.workflow.graph.exchange.importTitle')
)
const exchangeHint = computed(() =>
  exchangeAction.value === 'export'
    ? t('agent.workflow.graph.exchange.exportHint')
    : t(`agent.workflow.graph.exchange.${exchangeFormat.value}Instructions`)
)
const exchangePlaceholder = computed(() =>
  exchangeFormat.value === 'wayfinder'
    ? '--- 01-research.md ---\n# Research the API\nType: research\nStatus: open\nBlocked by:\nSkills: web-research\n\n## Question\n...'
    : '{\n  "manifest": { "version": "plan-package/v1", ... },\n  "files": { "nodes/task/implementation.md": "..." }\n}'
)
const contextModes = computed(() => [
  {
    value: 'indexed',
    icon: 'mdi-database-search-outline',
    title: t('agent.workflow.context.indexed'),
    hint: t('agent.workflow.context.indexedHint')
  },
  {
    value: 'repository',
    icon: 'mdi-folder-code-outline',
    title: t('agent.workflow.context.repository'),
    hint: t('agent.workflow.context.repositoryHint')
  }
])
const edgeTypes = computed(() => [
  {
    value: 'task',
    icon: 'mdi-clipboard-text-outline',
    title: t('agent.workflow.graph.edgeTypes.task'),
    hint: t('agent.workflow.graph.edgeTypeHints.task')
  },
  {
    value: 'artifact',
    icon: 'mdi-package-variant-closed',
    title: t('agent.workflow.graph.edgeTypes.artifact'),
    hint: t('agent.workflow.graph.edgeTypeHints.artifact')
  },
  {
    value: 'evidence',
    icon: 'mdi-text-box-search-outline',
    title: t('agent.workflow.graph.edgeTypes.evidence'),
    hint: t('agent.workflow.graph.edgeTypeHints.evidence')
  }
])
const errorMessage = computed(() => {
  const key = `agent.workflow.errors.codes.${errorCode.value}`
  const translated = t(key)
  return translated === key
    ? t('agent.workflow.errors.unknown', { code: errorCode.value })
    : translated
})

function runtimeName(runtime) {
  return t(`agent.runtime.tools.${runtime.toolId}.name`)
}
function runtimeNameById(toolId) {
  const runtime = assignableRuntimes.value.find((item) => item.toolId === toolId)
  return runtime ? runtimeName(runtime) : toolId
}
function runtimeState(runtime) {
  return runtime.ready
    ? t('agent.workflow.runtime.ready')
    : t(`agent.runtime.dimensions.authStatus.${runtime.authStatus}`)
}
function indexLabel(status) {
  return t(`agent.workflow.repository.indexStates.${status}`)
}
function contextLabel(mode) {
  return t(`agent.workflow.context.${mode}`)
}
function nodeTypeLabel(nodeType) {
  return t(`agent.workflow.graph.nodeTypes.${nodeType}`)
}
function edgeLabel(type) {
  return t(`agent.workflow.graph.edgeTypes.${type}`)
}
function shortIssue(issueId) {
  return typeof issueId === 'string' && issueId.length > 12 ? `${issueId.slice(0, 8)}…` : issueId
}
function receiptFor(nodeId) {
  return runReceipt.value?.nodes?.find((receipt) => receipt.nodeId === nodeId) ?? null
}

function domainGraph() {
  return {
    schemaVersion: 2,
    graphId: graph.value.graphId,
    repoId: graph.value.repoId,
    revision: graph.value.revision,
    executionMode: executionMode.value,
    nodes: nodes.value.map((node) => ({
      nodeId: node.id,
      kind: 'session',
      toolId: node.data.toolId,
      title: node.data.title,
      instruction: node.data.instruction,
      contextMode: node.data.contextMode,
      nodeType: node.data.nodeType,
      stage: node.data.stage,
      skillRefs: [...node.data.skillRefs],
      position: { x: node.position.x, y: node.position.y }
    })),
    edges: edges.value.map((edge) => ({
      edgeId: edge.id,
      sourceNodeId: edge.source,
      targetNodeId: edge.target,
      type: edge.data.type
    })),
    viewport: { ...viewport.value }
  }
}

function hydrateGraph(value, saved = value) {
  graph.value = saved
  executionMode.value = value.executionMode
  viewport.value = { ...value.viewport }
  nodes.value = value.nodes.map((node) => ({
    id: node.nodeId,
    type: 'session',
    position: { ...node.position },
    data: {
      toolId: node.toolId,
      title: node.title,
      instruction: node.instruction,
      contextMode: node.contextMode,
      nodeType: node.nodeType,
      stage: node.stage,
      skillRefs: node.skillRefs
    }
  }))
  edges.value = value.edges.map((edge) => ({
    id: edge.edgeId,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    type: 'smoothstep',
    label: edgeLabel(edge.type),
    data: { type: edge.type },
    style: { strokeWidth: 1.7 }
  }))
  dirty.value = false
  runReceipt.value = null
  clearSelection()
  if (showPlan.value) selectedNodeId.value = review.value.rows[0]?.id ?? ''
}

function confirmDiscard() {
  if (saving.value || running.value || exchanging.value || comparison.value) return false
  const pending =
    dirty.value ||
    goal.value.trim() ||
    nodeDialog.value ||
    edgeDialog.value ||
    (exchangeDialog.value && exchangeAction.value === 'import' && exchangeText.value.trim())
  return !pending || window.confirm(t('agent.workflow.plan.discard'))
}

onBeforeRouteLeave(confirmDiscard)
onBeforeRouteUpdate(confirmDiscard)

function changeRepository(event) {
  const next = event.target.value
  event.target.value = repoId.value
  if (next === repoId.value || !repositories.value.some((repo) => repo.repoId === next)) return
  if (embedded && route.query.step === 'plan') {
    // MainLayout keys the plan host by fullPath. Keep the tab and repository in sync.
    void router.push({ path: route.path, query: { ...route.query, repoId: next } }).catch(() => {
      errorCode.value = 'AGENT_GRAPH_SERVICE_UNAVAILABLE'
    })
    return
  }
  if (confirmDiscard()) void selectRepository(next)
}

async function load() {
  loading.value = true
  errorCode.value = ''
  try {
    snapshot.value = await getAgentWorkflowSnapshot()
    const requested = repoId.value || route.query.repoId
    if (requested !== undefined && !repositories.value.some((item) => item.repoId === requested)) {
      errorCode.value = 'AGENT_GRAPH_REPOSITORY_MISMATCH'
      return
    }
    if (requested) await selectRepository(requested)
  } catch (error) {
    errorCode.value = error?.code ?? 'AGENT_WORKFLOW_SERVICE_UNAVAILABLE'
  } finally {
    loading.value = false
  }
}

async function selectRepository(nextRepoId) {
  if (loadingGraph.value || (repoId.value === nextRepoId && graph.value)) return
  if (!repositories.value.some((repo) => repo.repoId === nextRepoId)) return
  loadingGraph.value = true
  errorCode.value = ''
  try {
    const value = await getAgentGraph(nextRepoId)
    if (value.repoId !== nextRepoId) {
      errorCode.value = 'AGENT_GRAPH_REPOSITORY_MISMATCH'
      return
    }
    repoId.value = nextRepoId
    reading.value =
      desk && pendingReading && desk.state.readingReference === pendingReading
        ? takeReaderContext(desk.state, nextRepoId)
        : null
    goal.value = ''
    hydrateGraph(value)
    await nextTick()
    fitGraph()
  } catch (error) {
    errorCode.value = error?.code ?? 'AGENT_GRAPH_SERVICE_UNAVAILABLE'
  } finally {
    loadingGraph.value = false
  }
}

function chooseNode(id) {
  selectedNodeId.value = id
  selectedEdgeId.value = ''
}
function editPlanNode(id) {
  chooseNode(id)
  openEditNode(selectedNode.value)
}
function applyReusePlan(preview, tools) {
  // Re-check the exact preview after any repository, draft or tool change.
  if (!preview || preview !== proposal.value || preview.blocker || !canEdit.value) return
  if (
    !Array.isArray(tools) ||
    tools.length !== preview.tasks.length ||
    !preview.tasks.every((_, index) => preview.toolIds.includes(tools[index]))
  )
    return
  const sessions = preview.tasks.map((data, index) => ({
    id: 'session-' + crypto.randomUUID(),
    type: 'session',
    position: { x: 70 + index * 340, y: 130 },
    data: { ...data, toolId: tools[index], skillRefs: [] }
  }))
  nodes.value = sessions
  for (let i = 1; i < sessions.length; i++) {
    connectNodes({ source: sessions[i - 1].id, target: sessions[i].id })
  }
  goal.value = ''
  reading.value = null
  chooseNode(sessions[0].id)
  markDirty()
}
function openCreateNode(draft) {
  if (!canEdit.value) return
  if (nodes.value.length >= 256) {
    errorCode.value = 'AGENT_GRAPH_NODE_LIMIT'
    return
  }
  editingGoal.value = Boolean(draft)
  editingNodeId.value = ''
  const candidates = assignableRuntimes.value
  editor.toolId =
    candidates.find((runtime) => runtime.ready)?.toolId ??
    (executionMode.value === 'manual' ? candidates[0]?.toolId : '') ??
    ''
  editor.title = draft?.title ?? ''
  editor.instruction = draft?.instruction ?? ''
  editor.contextMode = selectedIndexStatus.value === 'ready' ? 'indexed' : 'repository'
  editor.nodeType = 'implementation'
  editor.stage = t('agent.workflow.graph.nodeTypes.implementation')
  editor.skillRefs = ''
  nodeDialog.value = true
}
function openEditNode(node) {
  if (!node || !canEdit.value) return
  editingGoal.value = false
  editingNodeId.value = node.id
  editor.toolId = node.data.toolId
  editor.title = node.data.title
  editor.instruction = node.data.instruction
  editor.contextMode = node.data.contextMode
  editor.nodeType = node.data.nodeType
  editor.stage = node.data.stage
  editor.skillRefs = node.data.skillRefs.join(', ')
  nodeDialog.value = true
}
function applyNodeEdit() {
  if (!canEdit.value || !editorValid.value) return
  const data = {
    toolId: editor.toolId,
    title: editor.title.trim(),
    instruction: editor.instruction.trim(),
    contextMode: editor.contextMode,
    nodeType: editor.nodeType,
    stage: editor.stage.trim(),
    skillRefs: [
      ...new Set(
        editor.skillRefs
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean)
      )
    ].slice(0, 16)
  }
  if (editingNodeId.value)
    nodes.value = nodes.value.map((node) =>
      node.id === editingNodeId.value ? { ...node, data } : node
    )
  else {
    const nodeId = `session-${crypto.randomUUID()}`
    const column = nodes.value.length % 4,
      row = Math.floor(nodes.value.length / 4)
    nodes.value.push({
      id: nodeId,
      type: 'session',
      position: { x: 90 + column * 330, y: 120 + row * 230 },
      data
    })
    chooseNode(nodeId)
    if (editingGoal.value) {
      reading.value = null
      goal.value = ''
    }
    if (!showPlan.value) void nextTick(fitGraph)
  }
  nodeDialog.value = false
  markDirty()
}

function setExecutionMode(mode) {
  if (
    !canEdit.value ||
    mode === executionMode.value ||
    (mode !== 'manual' && mode !== 'coordinator')
  )
    return
  executionMode.value = mode
  markDirty()
}

function graphIdentity() {
  return {
    graphId: graph.value.graphId,
    repoId: graph.value.repoId,
    revision: graph.value.revision
  }
}

function openImport() {
  exchangeAction.value = 'import'
  exchangeFormat.value = 'planweave'
  exchangeText.value = ''
  exchangeDialog.value = true
}

async function openExport() {
  if (!graph.value || nodes.value.length === 0 || busy.value) return
  if (!conflict.value) errorCode.value = ''
  exchanging.value = true
  try {
    const result = await exportPlanPackage(domainGraph())
    exchangeAction.value = 'export'
    exchangeFormat.value = 'planweave'
    exchangeText.value = JSON.stringify({ manifest: result.manifest, files: result.files }, null, 2)
    exchangeDialog.value = true
  } catch (error) {
    errorCode.value = error?.code ?? 'AGENT_GRAPH_EXPORT_INVALID'
  } finally {
    exchanging.value = false
  }
}

function parseWayfinderText(value) {
  const marker = /^---\s+(\d{1,4}-[A-Za-z0-9._-]+\.md)\s+---\s*$/gmu
  const matches = [...value.matchAll(marker)]
  if (matches.length === 0) return [{ fileName: '01-imported.md', markdown: value.trim() }]
  return matches.map((match, index) => ({
    fileName: match[1],
    markdown: value.slice(match.index + match[0].length, matches[index + 1]?.index).trim()
  }))
}

async function applyImport() {
  if (!canEdit.value || !exchangeText.value.trim()) return
  if (nodes.value.length && !window.confirm(t('agent.workflow.plan.replace'))) return
  exchanging.value = true
  errorCode.value = ''
  try {
    const imported =
      exchangeFormat.value === 'planweave'
        ? await importPlanPackage({
            ...JSON.parse(exchangeText.value),
            identity: graphIdentity()
          })
        : await importWayfinderTickets({
            identity: graphIdentity(),
            toolId:
              assignableRuntimes.value.find((runtime) => runtime.ready)?.toolId ??
              assignableRuntimes.value[0]?.toolId ??
              'codex',
            tickets: parseWayfinderText(exchangeText.value)
          })
    if (
      imported.repoId !== repoId.value ||
      imported.graphId !== graph.value.graphId ||
      imported.revision !== graph.value.revision
    ) {
      errorCode.value = 'AGENT_GRAPH_REPOSITORY_MISMATCH'
      return
    }
    hydrateGraph(imported, graph.value)
    dirty.value = true
    exchangeDialog.value = false
    await nextTick()
    fitGraph()
  } catch (error) {
    errorCode.value = error?.code ?? 'AGENT_GRAPH_IMPORT_INVALID'
  } finally {
    exchanging.value = false
  }
}

async function copyExchange() {
  try {
    await navigator.clipboard.writeText(exchangeText.value)
  } catch {
    errorCode.value = 'AGENT_GRAPH_CLIPBOARD_FAILED'
  }
}

function connectNodes(connection) {
  if (
    !canEdit.value ||
    !connection.source ||
    !connection.target ||
    connection.source === connection.target ||
    edges.value.some(
      (edge) => edge.source === connection.source && edge.target === connection.target
    )
  )
    return
  edges.value.push({
    id: `edge-${crypto.randomUUID()}`,
    source: connection.source,
    target: connection.target,
    type: 'smoothstep',
    label: edgeLabel('task'),
    data: { type: 'task' },
    style: { strokeWidth: 1.7 }
  })
  markDirty()
}
function selectNode({ node }) {
  selectedNodeId.value = node.id
  selectedEdgeId.value = ''
}
function selectEdge({ edge }) {
  selectedEdgeId.value = edge.id
  selectedNodeId.value = ''
  edgeEditorType.value = edge.data?.type ?? 'task'
  edgeDialog.value = true
}
function applyEdgeType() {
  edges.value = edges.value.map((edge) =>
    edge.id === selectedEdgeId.value
      ? { ...edge, data: { type: edgeEditorType.value }, label: edgeLabel(edgeEditorType.value) }
      : edge
  )
  edgeDialog.value = false
  markDirty()
}
function clearSelection() {
  selectedNodeId.value = ''
  selectedEdgeId.value = ''
}
function deleteSelection() {
  if (selectedNodeId.value) {
    nodes.value = nodes.value.filter((node) => node.id !== selectedNodeId.value)
    edges.value = edges.value.filter(
      (edge) => edge.source !== selectedNodeId.value && edge.target !== selectedNodeId.value
    )
  } else if (selectedEdgeId.value)
    edges.value = edges.value.filter((edge) => edge.id !== selectedEdgeId.value)
  clearSelection()
  markDirty()
}
function markLayoutDirty() {
  if (!runReceipt.value) dirty.value = true
}
function markDirty() {
  dirty.value = true
  runReceipt.value = null
}
function rememberViewport(value) {
  if (
    value &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y) &&
    Number.isFinite(value.zoom)
  ) {
    viewport.value = { x: value.x, y: value.y, zoom: value.zoom }
  }
}

async function compareLatest() {
  if (!canEdit.value || !conflict.value) return
  loadingGraph.value = true
  try {
    const latest = await getAgentGraph(repoId.value)
    const review = comparePlans(graph.value, domainGraph(), latest)
    if (!review) {
      errorCode.value = 'AGENT_GRAPH_REPOSITORY_MISMATCH'
      return
    }
    comparison.value = review
  } catch (error) {
    errorCode.value = error?.code ?? 'AGENT_GRAPH_SERVICE_UNAVAILABLE'
  } finally {
    loadingGraph.value = false
  }
}

function applyComparison(result) {
  const active = comparison.value
  if (
    !active ||
    !result?.graph ||
    result.blocker ||
    active.latest.repoId !== repoId.value ||
    active.draft.graphId !== graph.value?.graphId ||
    active.draft.revision !== graph.value.revision
  )
    return
  comparison.value = null
  errorCode.value = ''
  hydrateGraph(result.graph, active.latest)
  dirty.value = result.changed
  showPlan.value = true
  selectedNodeId.value = review.value.rows[0]?.id ?? ''
}

async function saveGraph() {
  if (!selectedRepository.value || graph.value?.repoId !== repoId.value || saving.value) return null
  saving.value = true
  errorCode.value = ''
  try {
    const saved = await saveAgentGraph(domainGraph())
    if (
      saved.repoId !== repoId.value ||
      saved.graphId !== graph.value.graphId ||
      saved.revision !== graph.value.revision + 1
    ) {
      errorCode.value = 'AGENT_GRAPH_REPOSITORY_MISMATCH'
      return null
    }
    graph.value = saved
    dirty.value = false
    return saved
  } catch (error) {
    errorCode.value = error?.code ?? 'AGENT_GRAPH_SAVE_FAILED'
    return null
  } finally {
    saving.value = false
  }
}
async function runGraph() {
  if (!reviewDialog.value || !canRun.value) return
  reviewDialog.value = false
  running.value = true
  errorCode.value = ''
  runReceipt.value = null
  try {
    const saved = dirty.value || graph.value.revision === 0 ? await saveGraph() : graph.value
    if (!saved) return
    const receipt = await runAgentGraph(saved.graphId, saved.revision)
    if (!matchesGraphReceipt(saved, receipt)) {
      errorCode.value = 'AGENT_GRAPH_RESPONSE_INVALID'
      return
    }
    runReceipt.value = receipt
    showPlan.value = true
  } catch (error) {
    errorCode.value = error?.code ?? 'AGENT_GRAPH_RUN_FAILED'
  } finally {
    running.value = false
  }
}
async function showCanvas() {
  showPlan.value = false
  if (!canvasOpened.value) {
    canvasOpened.value = true
    return
  }
  await nextTick()
  fitGraph()
}
function fitGraph() {
  if (showPlan.value || !nodes.value.length || !viewportHelper.value.viewportInitialized) return
  const duration = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260
  void fitView({ padding: 0.2, duration, maxZoom: 1.1 })
}
function openIndex() {
  void router.push('/scan')
}
function openRuntimes() {
  void router.push('/agent-runtimes')
}
function openIssue(issueId) {
  if (!runReceipt.value?.nodes.some((item) => item.issueId === issueId)) return
  emit('governance', { view: 'tasks', entityIds: { issueId } })
}
function openGovernance(view) {
  if (view === 'project' && runReceipt.value?.projectId) {
    emit('governance', { view, entityIds: { projectId: runReceipt.value.projectId } })
  } else if (governanceViews.includes(view)) {
    emit('governance', { view, entityIds: {} })
  }
}
onMounted(load)
</script>

<style scoped>
/* Dialogs are teleported outside the plan. Both surfaces follow GitHave's OS and app themes. */
.agent-graph-page,
.editor-dialog {
  color-scheme: light dark;
  --plan-heading: light-dark(#142858, #ecf1fd);
  --plan-action: light-dark(#2451c6, #9ebeff);
  --plan-primary: #2451c6;
  --plan-muted: light-dark(#516587, #b6c4da);
  --plan-success: light-dark(#106844, #65dca8);
  --plan-warning: light-dark(#91550d, #f0bf71);
  --plan-violet: light-dark(#6749ba, #bdaaff);
  --panel: light-dark(#fff, #151e2d);
  --line: light-dark(#dfe5ef, #334359);
}
.v-theme--dark .agent-graph-page,
.v-theme--dark .editor-dialog,
[data-theme='dark'] .agent-graph-page,
[data-theme='dark'] .editor-dialog {
  color-scheme: dark;
}
.agent-graph-page {
  min-height: 100%;
  padding: clamp(18px, 2.4vw, 34px);
  color: var(--gh-text-2, #253142);
  background: var(--gh-bg-0, #f5f7fa);
  container-type: inline-size;
}
button:focus-visible,
select:focus-visible {
  outline: 2px solid var(--plan-action, #2451c6);
  outline-offset: 2px;
}
.agent-graph-page--embedded {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 12px 12px 68px;
  overflow: hidden;
}
.agent-graph-page--embedded .graph-workbench {
  flex: 1;
  width: 100%;
  height: auto;
  min-height: 0;
  margin: 0;
}
.agent-graph-page--embedded .canvas-stage :deep(.vue-flow) {
  min-height: 0;
}
button {
  font: inherit;
}
.eyebrow {
  margin: 0 0 7px;
  color: var(--plan-action, #2451c6);
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.15em;
  text-transform: uppercase;
}
.graph-hero,
.hero-actions,
.graph-alert,
.section-heading,
.canvas-toolbar,
.canvas-title-line,
.toolbar-actions,
.canvas-footer,
.run-receipt,
.editor-dialog header,
.editor-dialog footer {
  display: flex;
  align-items: center;
}
.graph-hero {
  justify-content: space-between;
  gap: 28px;
  max-width: 1800px;
  margin: 0 auto 18px;
}
.graph-hero h1 {
  margin: 0;
  color: var(--plan-heading, var(--gh-text-1, #101828));
  font-size: clamp(27px, 2.7vw, 39px);
  font-weight: 760;
  letter-spacing: -0.035em;
}
.subtitle {
  max-width: 820px;
  margin: 8px 0 0;
  color: var(--plan-muted, #586b8f);
  font-size: 14px;
}
.hero-actions {
  gap: 10px;
}
.health-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 36px;
  padding: 0 13px;
  color: var(--plan-muted, #586b8f);
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 999px;
  font-size: 12px;
  font-weight: 650;
}
.health-pill i {
  width: 7px;
  height: 7px;
  background: #d89019;
  border-radius: 50%;
}
.health-pill.ready i {
  background: #18a66c;
  box-shadow: 0 0 0 4px rgb(24 166 108 / 12%);
}
.icon-button {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  color: inherit;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 11px;
  cursor: pointer;
}
.graph-alert {
  gap: 11px;
  max-width: 1800px;
  margin: 0 auto 14px;
  padding: 12px 14px;
  color: light-dark(#9a301e, #ffb7ae);
  background: color-mix(in srgb, var(--gh-error, #c53e3e) 7%, var(--panel));
  border: 1px solid color-mix(in srgb, var(--gh-error, #c53e3e) 24%, transparent);
  border-radius: 13px;
}
.graph-alert div {
  display: grid;
  flex: 1;
  gap: 2px;
}
.graph-alert strong {
  font-size: 13px;
}
.graph-alert span,
.graph-alert button {
  font-size: 12px;
}
.graph-alert button {
  color: inherit;
  background: none;
  border: 0;
  cursor: pointer;
  font-weight: 700;
}
.graph-alert .alert-actions {
  display: flex;
  flex: 0 0 auto;
  gap: 12px;
  align-items: center;
}
.graph-alert .compare {
  background: var(--plan-primary);
  color: #fff;
  padding: 8px 14px;
  border-radius: 7px;
}
.graph-alert .backup {
  color: var(--plan-action);
}
.graph-alert button:disabled {
  opacity: 0.65;
  cursor: wait;
}
@container (max-width: 700px) {
  .graph-alert {
    flex-wrap: wrap;
    padding: 10px;
    gap: 8px;
  }
  .graph-alert > div:first-of-type {
    min-width: calc(100% - 32px);
  }
  .graph-alert .alert-actions {
    flex: 1 1 auto;
    flex-wrap: wrap;
    gap: 10px;
  }
}
.graph-workbench {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 292px;
  gap: 14px;
  max-width: 1800px;
  min-height: 710px;
  height: calc(100vh - 162px);
  margin: 0 auto;
}
.graph-sidebar,
.canvas-panel {
  min-height: 0;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 12px;
}
.graph-sidebar {
  order: 2;
  min-width: 0;
  overflow: auto;
  color: var(--plan-heading);
  font-size: 13px;
}
.sidebar-section {
  padding: 16px;
  border-bottom: 1px solid var(--line);
}
.sidebar-section p,
.sidebar-section label {
  margin: 6px 0 0;
  font-size: 12px;
  line-height: 1.6;
}
.section-heading {
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 9px;
}
.section-heading strong,
.governance strong {
  font-size: 15px;
}
.repo-picker {
  position: relative;
  margin-top: 6px;
}
.repo-picker select {
  width: 100%;
  min-height: 38px;
  padding: 0 30px 0 10px;
  cursor: pointer;
  color: inherit;
  appearance: none;
  border: 1px solid var(--line);
  border-radius: 7px;
  text-overflow: ellipsis;
}
.repo-picker > .v-icon {
  position: absolute;
  top: 12px;
  right: 10px;
  pointer-events: none;
}
.governance p {
  color: var(--plan-muted, #586b8f);
}
.governance-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-top: 12px;
}
.governance-actions button {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 7px;
  cursor: pointer;
  color: var(--plan-action);
  background: color-mix(in srgb, currentColor 6%, transparent);
  border-radius: 6px;
  font-size: 12px;
}
.dialog-icon.violet {
  color: var(--plan-violet);
  background: rgb(119 87 216 / 10%);
}
.index-ready {
  color: var(--plan-success);
}
.index-indexing {
  color: var(--plan-warning);
}
.index-partial,
.index-missing {
  color: var(--plan-muted, #586b8f);
}
.skeleton-stack i {
  height: 48px;
  background: rgb(128 145 168 / 9%);
  border-radius: 10px;
}
.quiet-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  border-radius: 11px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 720;
}
.quiet-action {
  margin-top: 10px;
  color: var(--plan-action, #2451c6);
  background: color-mix(in srgb, var(--plan-action, #2451c6) 7%, transparent);
  border: 1px solid color-mix(in srgb, var(--plan-action, #2451c6) 14%, transparent);
}
.runtime-readiness {
  display: grid;
  gap: 8px;
  margin-top: 13px;
}
.dispatch-policy {
  display: grid;
  gap: 7px;
  margin-top: 12px;
}
.dispatch-policy > button {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 9px 10px;
  color: inherit;
  text-align: left;
  background: transparent;
  border: 1px solid var(--line);
  border-radius: 11px;
  cursor: pointer;
}
.dispatch-policy > button.active {
  color: var(--plan-action, #2451c6);
  background: color-mix(in srgb, var(--plan-action, #2451c6) 7%, transparent);
  border-color: color-mix(in srgb, var(--plan-action, #2451c6) 28%, transparent);
}
.dispatch-policy span {
  display: grid;
  gap: 2px;
}
.dispatch-policy strong {
  font-size: 12px;
}
.dispatch-policy small {
  color: var(--plan-muted, #586b8f);
  font-size: 12px;
  line-height: 1.4;
}
.runtime-row {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  padding: 9px 10px;
  background: color-mix(in srgb, var(--gh-bg-0, #f5f7fa) 75%, transparent);
  border: 1px solid var(--line);
  border-radius: 11px;
}
.runtime-row.unavailable {
  color: var(--gh-text-2, #405478);
}
.runtime-icon {
  display: grid;
  place-items: center;
  width: 29px;
  height: 29px;
  background: var(--panel, var(--gh-bg-1, #fff));
  border-radius: 8px;
}
.runtime-row > span:nth-child(2) {
  display: grid;
  gap: 2px;
}
.runtime-row strong {
  font-size: 12px;
}
.runtime-row small {
  color: var(--plan-muted, #586b8f);
  font-size: 12px;
}
.runtime-row > i {
  width: 7px;
  height: 7px;
  background: #b1b9c4;
  border-radius: 50%;
}
.runtime-row > i.ready {
  background: #1baa72;
}
.view-bar,
.view-options,
.view-options button {
  display: flex;
  gap: 5px;
  align-items: center;
}
.view-bar {
  justify-content: space-between;
  gap: 10px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--line);
  color: var(--plan-muted, #586b8f);
  font-size: 12px;
}
.view-options {
  padding: 3px;
  border-radius: 8px;
  background: var(--gh-bg-0, #edf1f7);
}
.view-options button {
  flex: none;
  padding: 6px 10px;
  border-radius: 6px;
  color: inherit;
  cursor: pointer;
}
.view-options button[aria-pressed='true'] {
  color: var(--plan-action);
  background: var(--panel);
  box-shadow: 0 1px 3px rgb(32 61 119 / 13%);
}
.plan-blocker {
  color: var(--gh-error, #b82a2a);
}
.canvas-panel {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
  min-width: 0;
  overflow: hidden;
}
.canvas-toolbar {
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  min-height: 82px;
  padding: 15px 18px;
  border-bottom: 1px solid var(--line);
}
.canvas-toolbar > div {
  min-width: 0;
}
.canvas-toolbar h2 {
  margin: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--plan-heading);
  font-size: 18px;
}
.canvas-title-line {
  gap: 8px;
}
.revision-pill,
.unsaved-pill {
  display: inline-flex;
  min-height: 20px;
  align-items: center;
  padding: 0 7px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 750;
}
.revision-pill {
  color: var(--plan-muted, #586b8f);
  background: var(--gh-bg-0, #f5f7fa);
  border: 1px solid var(--line);
}
.unsaved-pill {
  color: #a3640e;
  background: #fff4dd;
}
.toolbar-actions {
  flex-wrap: wrap;
  gap: 6px;
}
.toolbar-button,
.run-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 36px;
  padding: 0 12px;
  border-radius: 10px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 700;
}
.toolbar-button {
  color: inherit;
  background: var(--panel, var(--gh-bg-1, #fff));
  border: 1px solid var(--line);
}
.toolbar-button.compact {
  width: 36px;
  padding: 0;
}
.toolbar-button.danger {
  color: light-dark(#a53535, #ff9999);
}
.run-button {
  color: #fff;
  background: var(--plan-primary);
  border: 1px solid var(--plan-primary);
}
.toolbar-button:disabled,
.run-button:disabled {
  cursor: not-allowed;
  opacity: 0.42;
}
.canvas-stage {
  position: relative;
  min-height: 0;
  background-color: color-mix(in srgb, var(--gh-bg-0, #f5f7fa) 82%, var(--gh-bg-1, #fff));
  background-image: radial-gradient(
    circle,
    color-mix(in srgb, var(--plan-action) 25%, transparent) 1px,
    transparent 1px
  );
  background-size: 19px 19px;
}
.canvas-stage :deep(.vue-flow) {
  width: 100%;
  height: 100%;
  min-height: 560px;
}
.canvas-stage :deep(.vue-flow__edge-path) {
  stroke: color-mix(in srgb, var(--plan-action, #2451c6) 56%, var(--plan-muted, #586b8f));
}
.canvas-stage :deep(.vue-flow__edge-textbg) {
  fill: var(--gh-bg-1, #fff);
}
.canvas-stage :deep(.vue-flow__edge-text) {
  fill: var(--plan-muted, #586b8f);
  font-size: 12px;
  font-weight: 700;
}
.session-node {
  width: 272px;
  padding: 13px;
  background: var(--panel, var(--gh-bg-1, #fff));
  border: 1px solid color-mix(in srgb, var(--plan-action, #2451c6) 17%, var(--line));
  border-radius: 15px;
  box-shadow: 0 11px 28px rgb(31 42 62 / 9%);
  transition: 0.16s;
}
.session-node:hover,
.session-node.selected {
  transform: translateY(-2px);
  border-color: color-mix(in srgb, var(--plan-action, #2451c6) 52%, transparent);
  box-shadow: 0 15px 36px color-mix(in srgb, var(--plan-action, #2451c6) 13%, transparent);
}
.node-header {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-bottom: 11px;
}
.node-runtime-icon {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  color: var(--plan-action, #2451c6);
  background: color-mix(in srgb, var(--plan-action, #2451c6) 9%, transparent);
  border-radius: 9px;
}
.runtime-claude .node-runtime-icon {
  color: var(--plan-violet);
  background: rgb(119 87 216 / 9%);
}
.node-runtime-name {
  flex: 1;
  color: var(--plan-muted, #586b8f);
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.09em;
  text-transform: uppercase;
}
.node-status-dot {
  width: 8px;
  height: 8px;
  background: #b6bec9;
  border-radius: 50%;
}
.node-status-dot.assignment_queued {
  background: #19a76e;
}
.node-status-dot.waiting {
  background: #d38b18;
}
.node-title {
  display: block;
  overflow: hidden;
  color: var(--plan-heading, var(--gh-text-1, #101828));
  font-size: 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.node-metadata {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-top: 7px;
}
.node-metadata span {
  padding: 3px 6px;
  color: var(--plan-muted, #586b8f);
  background: color-mix(in srgb, var(--plan-action, #2451c6) 6%, var(--gh-bg-0, #f5f7fa));
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}
.session-node > p {
  display: -webkit-box;
  overflow: hidden;
  min-height: 34px;
  margin: 5px 0 12px;
  color: var(--plan-muted, #586b8f);
  font-size: 12px;
  line-height: 1.55;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.session-node footer {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding-top: 10px;
  color: var(--plan-muted, #586b8f);
  border-top: 1px solid var(--line);
  font-size: 12px;
}
.session-node footer span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.session-node :deep(.vue-flow__handle) {
  width: 10px;
  height: 10px;
  background: var(--panel, var(--gh-bg-1, #fff));
  border: 2px solid var(--plan-action, #2451c6);
}
.canvas-tip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 10px;
  color: var(--plan-muted, #586b8f);
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 9px;
  font-size: 12px;
}
.canvas-controls {
  display: flex;
  overflow: hidden;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 10px;
  box-shadow: 0 8px 20px rgb(31 42 62 / 9%);
}
.canvas-controls button {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  color: inherit;
  background: transparent;
  border: 0;
  border-right: 1px solid var(--line);
  cursor: pointer;
}
.canvas-empty {
  position: absolute;
  inset: 50% auto auto 50%;
  display: grid;
  justify-items: center;
  width: min(380px, 80%);
  text-align: center;
  transform: translate(-50%, -50%);
  pointer-events: none;
}
.canvas-empty > span {
  display: grid;
  place-items: center;
  width: 60px;
  height: 60px;
  color: var(--plan-action, #2451c6);
  background: color-mix(in srgb, var(--plan-action, #2451c6) 8%, var(--gh-bg-1, #fff));
  border-radius: 20px;
}
.canvas-empty h3 {
  margin: 15px 0 5px;
  color: var(--plan-heading, var(--gh-text-1, #101828));
  font-size: 17px;
}
.canvas-empty p {
  margin: 0 0 15px;
  color: var(--plan-muted, #586b8f);
  font-size: 12px;
}
.canvas-empty button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 37px;
  padding: 0 14px;
  color: #fff;
  background: var(--plan-primary);
  border: 0;
  border-radius: 10px;
  cursor: pointer;
  pointer-events: auto;
  font-size: 12px;
  font-weight: 750;
}
.canvas-footer {
  flex-wrap: wrap;
  gap: 8px;
  min-height: 38px;
  padding: 0 16px;
  color: var(--plan-muted, #586b8f);
  border-top: 1px solid var(--line);
  font-size: 12px;
}
.canvas-footer span {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}
.canvas-footer i {
  flex: 1;
}
.run-receipt {
  gap: 12px;
  max-width: 1800px;
  margin: 13px auto 0;
  padding: 13px 15px;
  background: color-mix(in srgb, #18a66c 7%, var(--gh-bg-1, #fff));
  border: 1px solid rgb(24 166 108 / 20%);
  border-radius: 14px;
}
.receipt-icon {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  color: var(--plan-success);
  background: rgb(24 166 108 / 10%);
  border-radius: 11px;
}
.run-receipt > div {
  display: grid;
  flex: 1;
  gap: 2px;
}
.run-receipt p {
  margin: 0;
  color: var(--plan-success);
  font-size: 12px;
  font-weight: 800;
  text-transform: uppercase;
}
.run-receipt strong {
  font-size: 12px;
}
.run-receipt div span {
  color: var(--plan-muted, #586b8f);
  font-size: 12px;
}
.run-receipt > button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 12px;
  color: var(--plan-success);
  background: var(--panel, var(--gh-bg-1, #fff));
  border: 1px solid rgb(24 166 108 / 20%);
  border-radius: 10px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 750;
}
.editor-dialog {
  max-height: 88vh;
  overflow: auto;
  color: var(--gh-text-2, #253142);
  background: var(--panel, var(--gh-bg-1, #fff));
  border: 1px solid var(--line);
  border-radius: 19px;
  box-shadow: 0 30px 80px rgb(16 24 40 / 24%);
}
.editor-dialog header {
  gap: 11px;
  padding: 18px 20px;
  border-bottom: 1px solid var(--line);
}
.dialog-icon {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  color: var(--plan-action, #2451c6);
  background: color-mix(in srgb, var(--plan-action, #2451c6) 9%, transparent);
  border-radius: 12px;
}
.editor-dialog header > div {
  display: grid;
  flex: 1;
}
.editor-dialog header p {
  margin: 0;
  color: var(--plan-action, #2451c6);
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.13em;
  text-transform: uppercase;
}
.editor-dialog h2 {
  margin: 0;
  color: var(--plan-heading, var(--gh-text-1, #101828));
  font-size: 19px;
}
.editor-dialog header > button {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  color: var(--plan-muted, #586b8f);
  background: none;
  border: 0;
  border-radius: 9px;
  cursor: pointer;
}
.dialog-body {
  grid-template-columns: minmax(0, 1fr);
  display: grid;
  gap: 15px;
  padding: 20px;
}
.dialog-body > label {
  margin-bottom: -8px;
  font-size: 12px;
  font-weight: 750;
}
.form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.exchange-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}
.exchange-tabs button {
  display: grid;
  gap: 3px;
  padding: 12px;
  color: inherit;
  text-align: left;
  background: var(--gh-bg-0, #f5f7fa);
  border: 1px solid var(--line);
  border-radius: 12px;
  cursor: pointer;
}
.exchange-tabs button.active {
  background: color-mix(in srgb, var(--plan-action, #2451c6) 7%, var(--gh-bg-1, #fff));
  border-color: color-mix(in srgb, var(--plan-action, #2451c6) 34%, transparent);
}
.exchange-tabs strong {
  font-size: 12px;
}
.exchange-tabs small,
.exchange-hint {
  color: var(--plan-muted, #586b8f);
  font-size: 12px;
  line-height: 1.5;
}
.exchange-hint {
  margin: 0;
}
.exchange-dialog :deep(textarea) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
.choice-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}
.choice-grid button,
.edge-types button {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 9px;
  padding: 11px;
  text-align: left;
  color: inherit;
  background: var(--gh-bg-0, #f5f7fa);
  border: 1px solid var(--line);
  border-radius: 12px;
  cursor: pointer;
}
.choice-grid button.active,
.edge-types button.active {
  background: color-mix(in srgb, var(--plan-action, #2451c6) 7%, var(--gh-bg-1, #fff));
  border-color: color-mix(in srgb, var(--plan-action, #2451c6) 34%, transparent);
}
.choice-grid button.unavailable {
  opacity: 0.65;
}
.choice-grid button span,
.edge-types button > span:nth-child(2) {
  display: grid;
  gap: 2px;
}
.choice-grid strong,
.edge-types strong {
  font-size: 12px;
}
.choice-grid small,
.edge-types small {
  color: var(--plan-muted, #586b8f);
  font-size: 12px;
}
.editor-dialog :deep(.v-field) {
  background: color-mix(in srgb, var(--gh-bg-0, #f5f7fa) 58%, var(--gh-bg-1, #fff));
  border-radius: 12px;
}
.editor-dialog footer {
  justify-content: flex-end;
  gap: 9px;
  padding: 14px 20px;
  background: color-mix(in srgb, var(--gh-bg-0, #f5f7fa) 62%, var(--gh-bg-1, #fff));
  border-top: 1px solid var(--line);
}
.cancel-button,
.confirm-button {
  min-height: 37px;
  padding: 0 15px;
  border-radius: 10px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 740;
}
.cancel-button {
  color: inherit;
  background: var(--panel, var(--gh-bg-1, #fff));
  border: 1px solid var(--line);
}
.confirm-button {
  color: #fff;
  background: var(--plan-primary);
  border: 1px solid var(--plan-primary);
}
.confirm-button:disabled {
  opacity: 0.42;
}
.edge-types {
  gap: 9px;
}
.edge-type-icon {
  display: grid;
  place-items: center;
  width: 34px;
  height: 34px;
  color: var(--plan-violet);
  background: rgb(119 87 216 / 9%);
  border-radius: 10px;
}
@container (max-width: 1090px) {
  .graph-workbench {
    grid-template-columns: minmax(0, 1fr) 246px;
  }
  .toolbar-button span {
    display: none;
  }
  .toolbar-button {
    width: 34px;
    padding: 0;
  }
  .canvas-toolbar {
    padding: 10px 12px;
  }
}
@container (max-width: 790px) {
  .graph-workbench {
    display: flex;
    overflow: auto;
    flex-direction: column;
  }
  .has-repository .graph-sidebar {
    order: 2;
  }
  .graph-sidebar {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
    flex: none;
    overflow: visible;
    order: 0;
  }
  .canvas-panel {
    flex: none;
    min-height: 640px;
    height: 100%;
  }
  .canvas-footer > span:last-child {
    display: none;
  }
  .view-bar {
    flex-wrap: wrap;
  }
}
@media (max-width: 1050px) {
  .agent-graph-page--embedded {
    padding: 8px 8px 64px;
  }
}
@media (max-width: 820px) {
  .health-pill {
    display: none;
  }
  .form-grid,
  .choice-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .run-receipt {
    flex-wrap: wrap;
  }
}
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    animation: none !important;
    transition-duration: 0.01ms !important;
  }
}
</style>
