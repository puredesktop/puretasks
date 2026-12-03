import { createRoot } from 'react-dom/client'
import { App } from './App'
import { TasksStyles } from './ui/styles'
import './compact-in-room.css'
import { applyEmbedMobileAttribute } from './lib/embedMode'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('PureTasks root element #root not found')
}
// ?embed=mobile: marked before the first render so the compact layout never flashes the desktop chrome.
applyEmbedMobileAttribute(window.location.search, rootElement)

createRoot(rootElement).render(<><TasksStyles /><App /></>)
