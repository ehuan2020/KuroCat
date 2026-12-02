import { invoke } from '@tauri-apps/api/core';
import { PhysicalPosition } from '@tauri-apps/api/dpi';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';

/** localStorage key (shared by the app's windows) for the tab to show after signing in. */
const AFTER_LOGIN_TAB_KEY = 'moyu.afterLoginTab';

/**
 * Whether a Supabase session is saved. Reads the session the Supabase client stores in the app's
 * shared localStorage (default key `sb-<project-ref>-auth-token`) instead of loading the whole
 * client into this small window. If it can't tell, it assumes signed in (old behaviour).
 */
function hasSupabaseSession(): boolean {
  try {
    const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
    if (!url) return true;
    const ref = new URL(url).hostname.split('.')[0];
    const raw = localStorage.getItem(`sb-${ref}-auth-token`);
    if (!raw) return false;
    const saved = JSON.parse(raw) as { refresh_token?: string; access_token?: string } | null;
    return !!(saved && (saved.refresh_token || saved.access_token));
  } catch {
    return true;
  }
}

function rememberTabAfterLogin(tab: string | null): void {
  try {
    if (tab) localStorage.setItem(AFTER_LOGIN_TAB_KEY, tab);
    else localStorage.removeItem(AFTER_LOGIN_TAB_KEY);
  } catch {
    // storage unavailable: after login the window just stays on Chat
  }
}

interface DockItem {
  /** Inner SVG shapes (24×24 viewBox), filled with the lime icon color. */
  svg: string;
  /** Tooltip / accessible name only; no visible label. */
  label: string;
  /** Tab of the shared social window to open (open_social_window). */
  tab: string;
}

const ITEMS: DockItem[] = [
  {
    label: 'Chat',
    tab: 'chat',
    // Speech bubble
    svg: '<path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>',
  },
  {
    label: 'Match',
    tab: 'match',
    // Heart
    svg: '<path d="M12 20.5S3 15 3 9.2C3 6.3 5.2 4 8 4c1.7 0 3.1.9 4 2.2C12.9 4.9 14.3 4 16 4c2.8 0 5 2.3 5 5.2 0 5.8-9 11.3-9 11.3z"/>',
  },
  {
    label: 'Community',
    tab: 'community',
    // Two people
    svg:
      '<circle cx="9" cy="8" r="3.5"/>' +
      '<path d="M2 20c0-3.6 3.1-5.5 7-5.5s7 1.9 7 5.5v1H2z"/>' +
      '<circle cx="17" cy="7" r="3"/>' +
      '<path d="M15.5 13.2c.5-.1 1-.2 1.5-.2 3.3 0 6 1.6 6 4.8V19h-5.2c-.3-2.4-1.3-4.3-2.3-5.8z"/>',
  },
  {
    label: 'Profile',
    tab: 'profile',
    // Single person
    svg: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6v1H4z"/>',
  },
];

const style = document.createElement('style');
style.textContent = `
  :root {
    --bg: #111;
    --surface: #1c1c1e;
    --accent: #ffffff;
    --text: #f0f0f0;
    --text-dim: #888;
    --red: #ff453a;
    --border: #2c2c2e;
    --radius: 12px;
    --lime: rgb(214, 255, 56);
  }
  * { box-sizing: border-box; }
  html, body {
    height: 100%; margin: 0; overflow: hidden;
    background: transparent; color: var(--text);
    font: 14px/1.2 system-ui, -apple-system, 'Segoe UI', sans-serif;
    user-select: none;
  }
  /* 240x48 pill inside a 256x64 transparent window (8px clear on every side for the rounded ends). */
  #dock-root {
    display: flex; align-items: stretch; gap: 2px;
    width: calc(100% - 16px); height: calc(100% - 16px); margin: 8px; padding: 4px 10px;
    border-radius: 24px;
    background: rgba(17, 17, 17, 0.92);
    border: 1px solid var(--border);
  }
  .dock-btn {
    flex: 1; min-width: 0;
    display: flex; align-items: center; justify-content: center;
    border: none; border-radius: 24px;
    background: transparent;
    cursor: pointer;
  }
  .dock-btn:focus-visible { outline: 1px solid var(--lime); outline-offset: -2px; }
  .dock-icon {
    width: 22px; height: 22px; display: block;
    fill: var(--lime); stroke: none;
    opacity: 0.85;
    transition: transform 0.12s ease, opacity 0.12s ease;
  }
  .dock-btn:hover .dock-icon { opacity: 1; transform: scale(1.1); }
`;
document.head.appendChild(style);

const root = document.getElementById('dock-root') as HTMLDivElement;
/** True while an open_social_window call is running. */
let openInFlight = false;
const SVG_NS = 'http://www.w3.org/2000/svg';

for (const item of ITEMS) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'dock-btn';
  btn.title = item.label;
  btn.setAttribute('aria-label', item.label);

  const icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('class', 'dock-icon');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = item.svg; // static markup defined above
  btn.appendChild(icon);

  const tab = item.tab;
  btn.addEventListener('click', () => {
    // Ignore repeat clicks until the previous open has finished.
    if (openInFlight) return;
    // Signed out: open the Chat tab (it shows the login screen) and remember the tab that was
    // asked for, so the social window switches to it once the user signs in.
    let openTab = tab;
    if (!hasSupabaseSession()) {
      openTab = 'chat';
      rememberTabAfterLogin(tab === 'chat' ? null : tab);
    } else {
      rememberTabAfterLogin(null);
    }
    openInFlight = true;
    // Safety net: never leave the dock dead if a call hangs.
    setTimeout(() => {
      openInFlight = false;
    }, 1500);
    void invoke('open_social_window', { tab: openTab })
      .catch((err) => {
        console.error(`[dock] open_social_window(${openTab}) failed:`, err);
      })
      .finally(() => {
        openInFlight = false;
      });
  });
  root.appendChild(btn);
}

// ============================================================================
// Follow the cat: sit directly under the main window, centered, and hide with it.
// (`getCurrentWindow()` is the import form of `window.__TAURI__.window.getCurrent()`;
// the global isn't available because `withGlobalTauri` is off in tauri.conf.json.)
// ============================================================================

/** Payload of get_main_window_position / main-window-moved (physical pixels). */
interface MainWindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
  scale_factor?: number;
  work_area?: { x: number; y: number; width: number; height: number };
  hidden?: boolean;
}

const dockWindow = getCurrentWindow();
let dockSize: { width: number; height: number } | null = null;
let dockSizeScale = 0;
let pendingRect: MainWindowRect | null = null;
let positioning = false;

/** Moves the dock under the cat. Rapid move events are coalesced (only the latest rect is applied). */
/** Gap between the character and the dock (physical px). */
const DOCK_GAP_PX = 4;
/** Transparent space under the drawn character in the main window (physical px, from main.ts). */
let contentBottomMarginPx = 0;
let lastRect: MainWindowRect | null = null;

async function placeUnderCat(rect: MainWindowRect): Promise<void> {
  lastRect = rect;
  pendingRect = rect;
  if (positioning) return;
  positioning = true;
  try {
    while (pendingRect) {
      const r = pendingRect;
      pendingRect = null;
      if (!dockSize || (r.scale_factor && r.scale_factor !== dockSizeScale)) {
        dockSize = await dockWindow.outerSize();
        dockSizeScale = r.scale_factor ?? 0;
      }
      // (x + w/2 - half the dock window's width, y + cat height). The 240px pill is centered in a
      // 256px window, so centering the window centers the pill.
      let x = Math.round(r.x + r.width / 2 - dockSize.width / 2);
      // Directly under the drawn character (the window has transparent space below it) + a 4px gap.
      const margin = Math.max(0, Math.min(contentBottomMarginPx, r.height - 1));
      let y = Math.round(r.y + r.height - margin + DOCK_GAP_PX);
      // Keep it on the cat's screen when the cat sits at the very bottom or side.
      const wa = r.work_area;
      if (wa) {
        x = Math.max(wa.x, Math.min(x, wa.x + wa.width - dockSize.width));
        y = Math.min(y, wa.y + wa.height - dockSize.height);
      }
      await dockWindow.setPosition(new PhysicalPosition(x, y));
    }
  } catch (err) {
    console.error('[dock] could not follow the cat window:', err);
  } finally {
    positioning = false;
  }
}

void listen<MainWindowRect>('main-window-moved', (ev) => void placeUnderCat(ev.payload));
void listen<number>('main-content-bottom-margin', (ev) => {
  const next = Number(ev.payload) || 0;
  if (next === contentBottomMarginPx) return;
  contentBottomMarginPx = next;
  if (lastRect) void placeUnderCat(lastRect);
});
void listen('main-window-hidden', () => void dockWindow.hide());
void listen('main-window-shown', () => void dockWindow.show());

void invoke<MainWindowRect>('get_main_window_position')
  .then(async (rect) => {
    await placeUnderCat(rect);
    if (rect.hidden) await dockWindow.hide();
  })
  .catch((err) => console.error('[dock] get_main_window_position failed:', err));
