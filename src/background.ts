import { logWarning } from './debug'

const INSTALL_URL = 'https://episode-roulette.prakashsewani.com/thanks'
const UNINSTALL_URL = 'https://episode-roulette.prakashsewani.com/uninstalled'

function registerUninstallUrl(): void {
  if (typeof chrome.runtime.setUninstallURL !== 'function') {
    return
  }

  try {
    chrome.runtime.setUninstallURL(UNINSTALL_URL)
  } catch (error) {
    logWarning('Could not register the uninstall survey URL', error)
  }
}

function openInstallPage(): void {
  try {
    void chrome.tabs.create({ url: INSTALL_URL }).catch((error: unknown) => {
      logWarning('Could not open the install onboarding page', error)
    })
  } catch (error) {
    logWarning('Could not open the install onboarding page', error)
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  registerUninstallUrl()

  if (details.reason !== 'install') {
    return
  }

  openInstallPage()
})

registerUninstallUrl()

const SHORTCUT_COMMAND = 'random-roll'

function sendShortcut(tabId: number | undefined): void {
  if (tabId === undefined) return
  try {
    // Tabs without the content script reject with "Receiving end does not exist".
    void chrome.tabs.sendMessage(tabId, { type: 'shortcut' }).catch(() => undefined)
  } catch (error) {
    logWarning('Could not relay the keyboard shortcut', error)
  }
}

function relayShortcut(command: string, tab?: chrome.tabs.Tab): void {
  if (command !== SHORTCUT_COMMAND) return
  if (tab?.id !== undefined) {
    sendShortcut(tab.id)
    return
  }
  try {
    void chrome.tabs.query({ active: true, currentWindow: true })
      .then((tabs) => sendShortcut(tabs[0]?.id))
      .catch((error: unknown) => logWarning('Could not find the active tab for the shortcut', error))
  } catch (error) {
    logWarning('Could not find the active tab for the shortcut', error)
  }
}

if (typeof chrome.commands?.onCommand?.addListener === 'function') {
  chrome.commands.onCommand.addListener(relayShortcut)
}
