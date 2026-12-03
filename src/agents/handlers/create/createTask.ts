import { formatAgentToolJson } from '@purescience/platform-ui/bridge/agentToolHelpers'
import type {
  AgentToolHandlerResult,
  AgentToolInvokeContext,
} from '@purescience/platform-ui/bridge/react/usePlatformAgentTools'
import { createTaskAgentMutation } from '../../../lib/agentWriteTools'
import { applyEnabledRulesForEvent } from '../../../lib/boardRules'
import type { TaskPriority, TaskRepeat } from '../../../types'
import type { TasksAgentToolContext } from '../../context'
import {
  optionalBoolean,
  optionalNumberOrNull,
  optionalObjectArray,
  optionalString,
  optionalStringArray,
  optionalStringOrNull,
  persistAgentMutation,
  requiredString,
} from '../agentArgs'
import { compactMutationReply } from '../replies'

export async function createTaskHandler(
  context: TasksAgentToolContext,
  { arguments: args }: AgentToolInvokeContext,
): Promise<AgentToolHandlerResult> {
  const result = await persistAgentMutation(context, store => {
    const mutation = createTaskAgentMutation(
      store,
      {
        title: requiredString(args, 'title'),
        projectId: optionalString(args, 'projectId'),
        status: optionalString(args, 'status'),
        notes: optionalString(args, 'notes'),
        priority: optionalString(args, 'priority') as TaskPriority | undefined,
        ownerName: optionalString(args, 'ownerName'),
        labels: optionalStringArray(args, 'labels'),
        dueAt: optionalString(args, 'dueAt'),
        links: optionalObjectArray(args, 'links'),
        blockedBy: optionalStringArray(args, 'blockedBy'),
        parentId: optionalStringOrNull(args, 'parentId'),
        estimateHours: optionalNumberOrNull(args, 'estimateHours'),
        loggedHours: optionalNumberOrNull(args, 'loggedHours'),
        repeat: optionalStringOrNull(args, 'repeat') as TaskRepeat | null | undefined,
        remindAt: optionalStringOrNull(args, 'remindAt'),
      },
      context.activeProject.id,
    )
    const createdTask = mutation.result.task
    const evaluated = applyEnabledRulesForEvent(mutation.store, {
      type: 'card_created',
      taskId: createdTask.id,
    })
    if (evaluated.nextStore === mutation.store) return mutation
    const updatedTask = evaluated.nextStore.tasks.find(t => t.id === createdTask.id) ?? createdTask
    return {
      ...mutation,
      store: evaluated.nextStore,
      result: { ...mutation.result, task: updatedTask },
    }
  })
  return { content: formatAgentToolJson(compactMutationReply(result)) }
}
