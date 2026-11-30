import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

const mock = vi.hoisted(() => {
  const documentListeners: Array<(event: { document: unknown; contentChanges: unknown[] }) => void> = []
  const documents = new Map<string, { uri: { fsPath: string; toString(): string }; getText(): string; isDirty: boolean }>()
  const panels: Array<{
    active: boolean
    visible: boolean
    title: string
    messages: Array<Record<string, unknown>>
    receive: (message: Record<string, unknown>) => Promise<void>
    webview: {
      html: string
      cspSource: string
      asWebviewUri: (uri: unknown) => unknown
      postMessage: (message: Record<string, unknown>) => Promise<boolean>
      onDidReceiveMessage: (listener: (message: Record<string, unknown>) => Promise<void>) => void
    }
    onDidDispose: () => void
    onDidChangeViewState: () => void
    reveal: () => void
    dispose: () => void
  }> = []
  const warning = vi.fn()
  const error = vi.fn()
  const writeFile = vi.fn()
  const uri = (name: string) => ({ fsPath: name, toString: () => name })
  return { documentListeners, documents, panels, warning, error, writeFile, uri }
})

vi.mock('vscode', () => ({
  Uri: { joinPath: (_uri: unknown, ...parts: string[]) => mock.uri(parts.join('/')), file: mock.uri },
  ViewColumn: { One: 1 },
  ColorThemeKind: { Dark: 2, Light: 1 },
  commands: { executeCommand: vi.fn() },
  window: {
    activeTextEditor: undefined,
    activeColorTheme: { kind: 2 },
    onDidChangeActiveColorTheme: vi.fn(),
    showWarningMessage: mock.warning,
    showErrorMessage: mock.error,
    showInformationMessage: vi.fn(),
    createWebviewPanel: () => {
      const panel = {
        active: true,
        visible: true,
        title: '',
        messages: [] as Array<Record<string, unknown>>,
        receive: vi.fn(async (_message: Record<string, unknown>) => { void _message }),
        webview: {
          html: '',
          cspSource: 'test',
          asWebviewUri: (uri: unknown) => uri,
          postMessage: async (message: Record<string, unknown>) => {
            panel.messages.push(message)
            return true
          },
          onDidReceiveMessage: (listener: typeof panel.receive) => { panel.receive = listener },
        },
        onDidDispose: vi.fn(),
        onDidChangeViewState: vi.fn(),
        reveal: vi.fn(),
        dispose: vi.fn(),
      }
      mock.panels.push(panel)
      return panel
    },
  },
  workspace: {
    openTextDocument: async (uri: { toString(): string }) => {
      const document = mock.documents.get(uri.toString())
      if (!document) throw new Error('Document not found')
      return document
    },
    onDidChangeTextDocument: (listener: typeof mock.documentListeners[number], _thisArg: unknown, disposables: Array<{ dispose(): void }>) => {
      mock.documentListeners.push(listener)
      disposables.push({ dispose: () => {
        const index = mock.documentListeners.indexOf(listener)
        if (index >= 0) mock.documentListeners.splice(index, 1)
      } })
    },
    fs: { writeFile: mock.writeFile },
  },
}))

import { WorkflowEditorProvider } from '../extension/webview'

describe('workflow editor live synchronization', () => {
  const providers: WorkflowEditorProvider[] = []
  beforeEach(() => {
    vi.useFakeTimers()
    mock.warning.mockReset()
    mock.error.mockReset()
    mock.writeFile.mockReset()
    mock.documents.clear()
    mock.panels.length = 0
  })
  afterEach(() => {
    providers.splice(0).forEach((provider) => provider.dispose())
    vi.useRealTimers()
  })

  async function open(name: string, initial: string) {
    const uri = mock.uri(name)
    let text = initial
    const document = { uri, getText: () => text, isDirty: false }
    mock.documents.set(name, document)
    const provider = await WorkflowEditorProvider.createOrShow(mock.uri('extension'), uri)
    providers.push(provider)
    const panel = mock.panels[mock.panels.length - 1]
    await panel.receive({ command: 'ready' })
    panel.messages.length = 0
    return {
      provider, panel, document,
      edit(content: string) {
        text = content
        document.isDirty = true
        for (const listener of mock.documentListeners) listener({ document, contentChanges: [{}] })
      },
    }
  }

  it('updates only the matching panel with the latest unsaved text after a burst of edits', async () => {
    const first = await open('first.yml', 'original')
    const second = await open('second.yml', 'other')
    first.edit('intermediate')
    first.edit('latest')
    await vi.advanceTimersByTimeAsync(250)
    expect(first.panel.messages).toEqual([{ command: 'requestDirtyState', requestId: 1 }])
    expect(second.panel.messages).toEqual([])
    first.edit('newest')
    await first.panel.receive({ command: 'dirtyState', requestId: 1, isDirty: false })
    expect(first.panel.messages.at(-1)).toEqual({ command: 'loadFile', content: 'newest', filename: 'first.yml' })
    await vi.advanceTimersByTimeAsync(250)
    expect(first.panel.messages).toHaveLength(2)
  })

  it('preserves visual changes on cancel, and reloads the newest text on discard', async () => {
    const editor = await open('workflow.yml', 'original')
    editor.edit('changed')
    await vi.advanceTimersByTimeAsync(250)
    mock.warning.mockResolvedValueOnce('Cancel')
    await editor.panel.receive({ command: 'dirtyState', requestId: 1, isDirty: true })
    expect(editor.panel.messages).toHaveLength(1)
    editor.edit('changed again')
    await vi.advanceTimersByTimeAsync(250)
    mock.warning.mockResolvedValueOnce('Discard')
    await editor.panel.receive({ command: 'dirtyState', requestId: 2, isDirty: true })
    expect(editor.panel.messages.at(-1)).toEqual({ command: 'loadFile', content: 'changed again', filename: 'workflow.yml' })
  })

  it('ignores stale responses and prevents saving over a modified text buffer', async () => {
    const editor = await open('workflow.yml', 'original')
    editor.edit('unsaved text')
    await vi.advanceTimersByTimeAsync(250)
    await editor.panel.receive({ command: 'dirtyState', requestId: 0, isDirty: false })
    expect(editor.panel.messages).toHaveLength(1)
    await editor.panel.receive({ command: 'saveFile', content: 'visual changes' })
    expect(mock.writeFile).not.toHaveBeenCalled()
    expect(mock.error).toHaveBeenCalledOnce()
  })

  it('acknowledges a successful save without triggering a reload of its own changes', async () => {
    const editor = await open('workflow.yml', 'original')
    await editor.panel.receive({ command: 'saveFile', content: 'saved' })
    expect(mock.writeFile).toHaveBeenCalledOnce()
    expect(editor.panel.messages).toContainEqual({ command: 'fileSaved', content: 'saved' })
    editor.edit('saved')
    await vi.advanceTimersByTimeAsync(250)
    expect(editor.panel.messages).toEqual([{ command: 'fileSaved', content: 'saved' }])
  })
})
