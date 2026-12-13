import { parsePlanGoal } from './agentPlanReview.js'

const steps = ['research', 'implementation', 'review']

// Derive plain session data only. IDs, graph state and dispatch remain with the editor.
export function reusePlanDraft({ goal, runtimes, executionMode, indexStatus, t }) {
  const parsed = parsePlanGoal(goal)
  if (!parsed?.title || !['manual', 'coordinator'].includes(executionMode)) return null
  const allowed = runtimes.filter(
    (item) => item.assignable === true && (item.toolId === 'codex' || item.toolId === 'claude')
  )
  const ready = allowed.find((item) => item.ready === true)
  const tool = ready ?? (executionMode === 'manual' ? allowed[0] : null)
  if (!tool) return { blocker: 'runtime', tasks: [] }
  const toolIds = [
    ...new Set(
      allowed
        .filter((item) => executionMode === 'manual' || item.ready === true)
        .map((item) => item.toolId)
    )
  ]
  const tasks = steps.map((nodeType) => {
    const stage = t('agent.workflow.graph.nodeTypes.' + nodeType)
    const action = t('agent.workflow.plan.reuse.' + nodeType)
    const title = t('agent.workflow.plan.reuse.stepTitle', { stage, title: parsed.title })
    return {
      nodeType,
      stage,
      title,
      toolId: tool.toolId,
      skillRefs: [],
      contextMode: indexStatus === 'ready' ? 'indexed' : 'repository',
      instruction: action + '\n\n' + parsed.instruction
    }
  })
  if (tasks.some((task) => task.title.length > 512 || task.instruction.length > 16384))
    return { blocker: 'limit', tasks: [] }
  return { blocker: '', tasks, toolIds }
}
