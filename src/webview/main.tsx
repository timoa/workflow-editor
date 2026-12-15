import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App'

let editRevision = 0
const markInteraction = () => { editRevision++ }
// Include pending input and dialog changes, not just committed workflow updates.
for (const event of ['pointerdown', 'click', 'keydown', 'input', 'change']) {
  window.addEventListener(event, markInteraction, true)
}

// Set up message listener for VSCode
window.addEventListener('message', (event) => {
  const message = event.data
  switch (message.command) {
    case 'loadFile':
      if (message.reload && message.reload.revision !== editRevision) {
        window.vscode?.postMessage({ command: 'reloadResult', requestId: message.reload.requestId, applied: false })
        break
      }
      // Dispatch custom event for App to handle
      window.dispatchEvent(
        new CustomEvent('vscode-loadFile', {
          detail: { content: message.content, filename: message.filename },
        })
      )
      if (message.reload) {
        window.vscode?.postMessage({ command: 'reloadResult', requestId: message.reload.requestId, applied: true })
      }
      break
    case 'themeChanged':
      // Dispatch theme change event
      window.dispatchEvent(
        new CustomEvent('vscode-themeChanged', {
          detail: { theme: message.theme },
        })
      )
      break
    case 'saveRequest':
      window.dispatchEvent(new CustomEvent('vscode-saveRequest'))
      break
    case 'undoRequest':
      markInteraction()
      window.dispatchEvent(new CustomEvent('vscode-undoRequest'))
      break
    case 'requestDirtyState':
      window.dispatchEvent(new CustomEvent('vscode-requestDirtyState', { detail: { requestId: message.requestId, revision: editRevision } }))
      break
    case 'fileSaved':
      window.dispatchEvent(new CustomEvent('vscode-fileSaved', { detail: { content: message.content } }))
      break
  }
})

// Render React app; App will send 'ready' to the extension after registering the loadFile listener
const rootElement = document.getElementById('root')
if (!rootElement) {
  console.error('Root element not found')
} else {
  try {
    createRoot(rootElement).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  } catch (error) {
    console.error('Failed to render React app:', error)
  }
}
