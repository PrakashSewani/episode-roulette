const STYLE_ID = 'ep-roulette-styles'

const CSS = `
.ep-roulette-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 10px 24px;
  border: none;
  border-radius: var(--border-radius, 4px);
  background: var(--color-background-soft, #1a1a1a);
  color: var(--color-text-primary, #ffffff);
  font-family: var(--font-family, 'Helvetica Neue', Helvetica, Arial, sans-serif);
  font-size: 16px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.2s ease, filter 0.2s ease;
  white-space: nowrap;
  user-select: none;
}

.ep-roulette-btn:hover {
  background: var(--color-primary, #e50914);
}

.ep-roulette-btn:active {
  filter: brightness(0.8);
}

.ep-roulette-icon {
  font-size: 18px;
  line-height: 1;
}

.ep-roulette-text {
  line-height: 1;
}

.ep-roulette-btn[data-state="loading"] {
  opacity: 0.7;
  cursor: wait;
  pointer-events: none;
}

.ep-roulette-btn[data-state="loading"] .ep-roulette-text::after {
  content: '';
  display: inline-block;
  width: 12px;
  animation: ep-roulette-dots 1.5s steps(4, end) infinite;
}

.ep-roulette-btn[data-phase="spawn"] {
  position: absolute;
  left: 4%;
  bottom: 8%;
  z-index: 2;
}

.ep-roulette-btn--browse {
  margin-left: 16px;
  padding: 6px 16px;
  font-size: 14px;
  vertical-align: middle;
}

.ep-roulette-btn--browse[data-phase="spawn"] {
  position: fixed;
  z-index: 10;
}

@keyframes ep-roulette-dots {
  0% { content: ''; }
  25% { content: '.'; }
  50% { content: '..'; }
  75% { content: '...'; }
  100% { content: ''; }
}

.ep-roulette-toast {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: min(560px, calc(100vw - 32px));
  padding: 12px 12px 12px 20px;
  background: #333;
  color: #fff;
  border-radius: 8px;
  font-family: var(--font-family, 'Helvetica Neue', Helvetica, Arial, sans-serif);
  font-size: 14px;
  z-index: 9999;
  animation: ep-roulette-toast-in 0.3s ease;
}

.ep-roulette-toast-text {
  flex: 1 1 auto;
}

.ep-roulette-toast-action {
  flex: 0 0 auto;
  padding: 6px 12px;
  border: 1px solid rgba(255, 255, 255, 0.45);
  border-radius: 4px;
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.2s ease;
}

.ep-roulette-toast-action:hover {
  background: rgba(255, 255, 255, 0.16);
}

.ep-roulette-toast-close {
  flex: 0 0 auto;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: rgba(255, 255, 255, 0.7);
  font-family: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.2s ease, color 0.2s ease;
}

.ep-roulette-toast-close:hover {
  background: rgba(255, 255, 255, 0.16);
  color: #fff;
}

.ep-roulette-toast[data-kind="status"] {
  border-left: 4px solid #46d369;
}

.ep-roulette-toast[data-kind="error"] {
  border-left: 4px solid #e50914;
}

.ep-roulette-toast-exit {
  animation: ep-roulette-toast-out 0.3s ease forwards;
}

@keyframes ep-roulette-toast-in {
  from { opacity: 0; transform: translateX(-50%) translateY(20px); }
  to { opacity: 1; transform: translateX(-50%) translateY(0); }
}

@keyframes ep-roulette-toast-out {
  from { opacity: 1; transform: translateX(-50%) translateY(0); }
  to { opacity: 0; transform: translateX(-50%) translateY(20px); }
}

.ep-roulette-btn[data-state="error"] {
  opacity: 0.7;
  cursor: pointer;
  pointer-events: auto;
}

.ep-roulette-btn[data-state="error"]::after {
  content: '\\26A0';
  margin-left: 4px;
  font-size: 14px;
}

.ep-roulette-btn[data-state="error"]::before {
  content: attr(data-error);
  position: absolute;
  bottom: 100%;
  left: 50%;
  transform: translateX(-50%);
  padding: 4px 8px;
  background: #333;
  color: #fff;
  font-size: 12px;
  border-radius: 4px;
  white-space: nowrap;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.2s;
}

.ep-roulette-btn[data-state="error"]:hover::before {
  opacity: 1;
}

/* Prime Video theme: match the observed white "Watch now" play pill */
.ep-roulette-btn[data-provider="prime-video"] {
  background: #ffffff;
  color: #00050d;
  border-radius: 8px;
  padding: 8px 21px;
  margin: 8px 0;
  min-height: 62px;
  height: 62px;
  box-sizing: border-box;
  align-items: center;
  justify-content: center;
  font-family: "Amazon Ember", "Amazon Arabic Ember", Arial, sans-serif;
  font-size: 20px;
  font-weight: 500;
}

.ep-roulette-btn[data-provider="prime-video"] .ep-roulette-icon {
  font-size: 24px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.ep-roulette-btn[data-provider="prime-video"]:hover {
  background: #e6e6e6;
}

.ep-roulette-btn[data-provider="prime-video"][data-state="loading"] {
  opacity: 0.6;
}
`

export function injectStyles(): void {
  if (document.getElementById(STYLE_ID) !== null) {
    return
  }

  const style = document.createElement('style')
  style.id = STYLE_ID
  style.textContent = CSS
  ;(document.head ?? document.documentElement).append(style)
}

export function removeStyles(): void {
  document.getElementById(STYLE_ID)?.remove()
}
