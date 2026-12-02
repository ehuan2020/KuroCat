import { listen } from '@tauri-apps/api/event';
import { supabase } from './supabase';
import { mountChat } from './chatMain';
import { mountCommunity } from './communityMain';
import { mountMatch } from './matchMain';
import { mountProfile } from './profileMain';

// One window, four views. Switching tabs unmounts the current view and mounts the next one
// into #content; only one view (and its stylesheet) exists at a time.

type SocialTab = 'chat' | 'match' | 'community' | 'profile';

interface TabDef {
  tab: SocialTab;
  label: string;
  /** Inner SVG shapes (24×24 viewBox), same icons as the dock. */
  svg: string;
  mount: (container: HTMLElement) => () => void;
}

const TABS: TabDef[] = [
  {
    tab: 'chat',
    label: 'Chat',
    svg: '<path d="M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-5 4v-4H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/>',
    mount: mountChat,
  },
  {
    tab: 'match',
    label: 'Match',
    svg: '<path d="M12 20.5S3 15 3 9.2C3 6.3 5.2 4 8 4c1.7 0 3.1.9 4 2.2C12.9 4.9 14.3 4 16 4c2.8 0 5 2.3 5 5.2 0 5.8-9 11.3-9 11.3z"/>',
    mount: mountMatch,
  },
  {
    tab: 'community',
    label: 'Community',
    svg:
      '<circle cx="9" cy="8" r="3.5"/>' +
      '<path d="M2 20c0-3.6 3.1-5.5 7-5.5s7 1.9 7 5.5v1H2z"/>' +
      '<circle cx="17" cy="7" r="3"/>' +
      '<path d="M15.5 13.2c.5-.1 1-.2 1.5-.2 3.3 0 6 1.6 6 4.8V19h-5.2c-.3-2.4-1.3-4.3-2.3-5.8z"/>',
    mount: mountCommunity,
  },
  {
    tab: 'profile',
    label: 'Profile',
    svg: '<circle cx="12" cy="8" r="4"/><path d="M4 20c0-4 3.6-6 8-6s8 2 8 6v1H4z"/>',
    mount: mountProfile,
  },
];

function isSocialTab(value: unknown): value is SocialTab {
  return TABS.some((t) => t.tab === value);
}

// Shell styles. Variables are scoped to the shell (not :root) so they never collide with the
// mounted view's own :root variables, which come and go with it.
const shellStyle = document.createElement('style');
shellStyle.textContent = `
  html, body { height: 100%; margin: 0; overflow: hidden; background: #111; }
  #social-shell {
    --shell-bg: #111;
    --shell-border: #2c2c2e;
    --shell-pill: rgba(17, 17, 17, 0.92);
    --shell-icon: #888;
    --shell-lime: rgb(214, 255, 56);
    position: fixed; inset: 0;
    display: flex; flex-direction: column;
    background: var(--shell-bg);
    border: 1px solid var(--shell-border);
    box-sizing: border-box;
  }
  #content { position: relative; flex: 1; min-height: 0; overflow: hidden; }
  #social-tabbar {
    flex-shrink: 0; display: flex; justify-content: center;
    padding: 8px; border-top: 1px solid var(--shell-border);
  }
  .social-pill {
    display: flex; align-items: stretch; gap: 2px;
    width: 240px; height: 48px; padding: 4px 10px; box-sizing: border-box;
    border-radius: 24px; background: var(--shell-pill); border: 1px solid var(--shell-border);
  }
  .social-tab {
    flex: 1; min-width: 0;
    display: flex; align-items: center; justify-content: center;
    border: none; border-radius: 24px; background: transparent; cursor: pointer;
  }
  .social-tab:focus-visible { outline: 1px solid var(--shell-lime); outline-offset: -2px; }
  .social-tab svg {
    width: 22px; height: 22px; display: block;
    fill: var(--shell-icon); stroke: none;
    transition: transform 0.12s ease, fill 0.12s ease;
  }
  .social-tab:hover svg { transform: scale(1.1); }
  .social-tab.active svg { fill: var(--shell-lime); }
`;
document.head.appendChild(shellStyle);

const content = document.getElementById('content') as HTMLDivElement;
const tabbar = document.getElementById('social-tabbar') as HTMLElement;
const pill = document.createElement('div');
pill.className = 'social-pill';
tabbar.appendChild(pill);

const SVG_NS = 'http://www.w3.org/2000/svg';
const tabButtons = new Map<SocialTab, HTMLButtonElement>();

for (const def of TABS) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'social-tab';
  btn.title = def.label;
  btn.setAttribute('aria-label', def.label);
  const icon = document.createElementNS(SVG_NS, 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('aria-hidden', 'true');
  icon.innerHTML = def.svg; // static markup defined above
  btn.appendChild(icon);
  btn.addEventListener('click', () => showTab(def.tab));
  tabButtons.set(def.tab, btn);
  pill.appendChild(btn);
}

let current: { tab: SocialTab; unmount: () => void } | null = null;

function showTab(tab: SocialTab): void {
  if (current?.tab === tab) return;
  if (current) {
    try {
      current.unmount();
    } catch (err) {
      console.error(`[social] unmounting ${current.tab} failed:`, err);
    }
    current = null;
  }
  content.replaceChildren();

  for (const [t, btn] of tabButtons) {
    btn.classList.toggle('active', t === tab);
    if (t === tab) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  }

  const def = TABS.find((t) => t.tab === tab)!;
  current = { tab, unmount: def.mount(content) };
}

// Rust's open_social_window tells an already-open window which tab to show.
void listen<string>('social-switch-tab', (ev) => {
  if (isSocialTab(ev.payload)) showTab(ev.payload);
});

// After signing in (from the login screen the dock sent a signed-out user to), switch to the tab
// they originally clicked on the dock, if one was remembered; otherwise stay where they are.
const AFTER_LOGIN_TAB_KEY = 'moyu.afterLoginTab';
supabase.auth.onAuthStateChange((event) => {
  if (event !== 'SIGNED_IN') return;
  let pending: string | null = null;
  try {
    pending = localStorage.getItem(AFTER_LOGIN_TAB_KEY);
    localStorage.removeItem(AFTER_LOGIN_TAB_KEY);
  } catch {
    pending = null;
  }
  // Deferred: Supabase must not be called from inside its own auth callback.
  if (isSocialTab(pending)) setTimeout(() => showTab(pending as SocialTab), 0);
});

// First tab comes from the URL the window was created with (social.html?tab=...).
const initialTab = new URLSearchParams(window.location.search).get('tab');
showTab(isSocialTab(initialTab) ? initialTab : 'chat');
