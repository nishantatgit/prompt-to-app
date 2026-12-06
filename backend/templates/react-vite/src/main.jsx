import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

const root = document.getElementById('root')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// index.html's title stays "App" unless the build names the app, so the tab,
// history and an icon added to the Home Screen would all say "App". Until a
// title is set there, the page takes the text of the app's <h1>, and follows
// it when the screen changes. A title the build wrote is left alone.
const TEMPLATE_TITLE = 'App'
if (document.title === TEMPLATE_TITLE) {
  let named = TEMPLATE_TITLE
  const nameAfterHeading = () => {
    if (document.title !== named) return // the app set its own title
    const heading = root.querySelector('h1')?.textContent.replace(/\s+/g, ' ').trim().slice(0, 60)
    if (heading && heading !== named) document.title = named = heading
  }
  new MutationObserver(nameAfterHeading).observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
  })
}
