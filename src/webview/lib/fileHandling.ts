import { parseWorkflow } from './parseWorkflow'
import { mergeWorkflowIntoYaml, serializeWorkflow } from './serializeWorkflow'
import type { Workflow } from '@/types/workflow'

export interface VscodeApi {
  postMessage: (message: { command: string; [key: string]: unknown }) => void
}

declare global {
  interface Window {
    vscode?: VscodeApi
  }
}

export function getVscode(): VscodeApi | undefined {
  return window.vscode
}

export interface OpenResult {
  workflow: Workflow
  errors: string[]
}

export function openWorkflowFromYaml(yamlContent: string): OpenResult {
  const { workflow, errors } = parseWorkflow(yamlContent)
  return { workflow, errors }
}

export function hasUnsavedWorkflowChanges(
  workflow: Workflow | null,
  originalYaml: string | null,
  savedYaml: string | null,
): boolean {
  if (!workflow) return savedYaml !== null
  if (savedYaml === null) return true
  const currentYaml = originalYaml !== null
    ? mergeWorkflowIntoYaml(originalYaml, workflow)
    : serializeWorkflow(workflow)
  const savedWorkflow = openWorkflowFromYaml(savedYaml).workflow
  return currentYaml !== mergeWorkflowIntoYaml(savedYaml, savedWorkflow)
}

/**
 * Save workflow to file. If content is provided (e.g. from source dialog with comments),
 * that string is written; otherwise the workflow is serialized to YAML.
 */
export function saveWorkflowToFile(
  workflow: Workflow,
  filename: string = 'workflow.yml',
  content?: string
): void {
  const yaml = content ?? serializeWorkflow(workflow)
  const vscodeApi = getVscode()
  if (vscodeApi && vscodeApi.postMessage) {
    vscodeApi.postMessage({
      command: 'saveFile',
      content: yaml,
      filename,
    })
  } else {
    console.error('VSCode API not available for saving file')
  }
}

export function requestOpenFile(): void {
  // Request file open dialog from extension
  const vscodeApi = getVscode()
  if (vscodeApi && vscodeApi.postMessage) {
    vscodeApi.postMessage({
      command: 'openFile',
    })
  } else {
    console.error('VSCode API not available for opening file')
  }
}

export function validateWorkflow(workflow: Workflow): string[] {
  const yaml = serializeWorkflow(workflow)
  const { errors } = parseWorkflow(yaml)
  return errors
}
