import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-dom/client', () => ({ createRoot: () => ({ render: vi.fn() }) }))
vi.mock('./App', () => ({ default: () => null }))

describe('webview reload messages', () => {
  let webview: EventTarget & { vscode: { postMessage: ReturnType<typeof vi.fn> } }
  let loads: Array<unknown>
  let dirtyRequests: Array<{ requestId: number; revision: number }>

  beforeEach(async () => {
    vi.resetModules()
    webview = Object.assign(new EventTarget(), { vscode: { postMessage: vi.fn() } })
    loads = []
    dirtyRequests = []
    webview.addEventListener('vscode-loadFile', (event) => loads.push((event as CustomEvent).detail))
    webview.addEventListener('vscode-requestDirtyState', (event) => dirtyRequests.push((event as CustomEvent).detail))
    vi.stubGlobal('window', webview)
    vi.stubGlobal('document', { getElementById: () => ({}) })
    await import('./main')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function receive(data: object) {
    webview.dispatchEvent(new MessageEvent('message', { data }))
  }

  it('applies a reload when the edit revision is unchanged', () => {
    receive({ command: 'requestDirtyState', requestId: 7 })
    const revision = dirtyRequests[0].revision
    receive({ command: 'loadFile', content: 'yaml', filename: 'workflow.yml', reload: { requestId: 7, revision } })
    expect(loads).toEqual([{ content: 'yaml', filename: 'workflow.yml' }])
    expect(webview.vscode.postMessage).toHaveBeenCalledWith({ command: 'reloadResult', requestId: 7, applied: true })
  })

  it.each(['pointerdown', 'click', 'keydown', 'input', 'change'])('rejects a reload after a subsequent %s interaction', (eventType) => {
    receive({ command: 'requestDirtyState', requestId: 7 })
    const revision = dirtyRequests[0].revision
    webview.dispatchEvent(new Event(eventType))
    receive({ command: 'loadFile', content: 'yaml', filename: 'workflow.yml', reload: { requestId: 7, revision } })
    expect(loads).toEqual([])
    expect(webview.vscode.postMessage).toHaveBeenCalledWith({ command: 'reloadResult', requestId: 7, applied: false })
  })

  it('rejects a reload after an extension undo request', () => {
    receive({ command: 'requestDirtyState', requestId: 7 })
    const revision = dirtyRequests[0].revision
    receive({ command: 'undoRequest' })
    receive({ command: 'loadFile', content: 'yaml', filename: 'workflow.yml', reload: { requestId: 7, revision } })
    expect(loads).toEqual([])
    expect(webview.vscode.postMessage).toHaveBeenCalledWith({ command: 'reloadResult', requestId: 7, applied: false })
  })
})
