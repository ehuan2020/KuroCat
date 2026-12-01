import type { RealtimeChannel } from '@supabase/supabase-js';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { supabase } from './supabase';

// ============================================================================
// Types & constants
// ============================================================================

interface ChatMessage {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  created_at: string;
}

interface Profile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  role_primary: string | null;
  last_seen_at: string | null;
}

interface Conversation {
  id: string;
  initiator_id: string;
  recipient_id: string;
  status: string;
  match_reason?: string | null;
  created_at?: string | null;
}

interface InboxItem {
  convo: Conversation;
  other: Profile | null;
  last: ChatMessage | null;
  unread: boolean;
}

// Fallback only: real navigation opens actual conversation ids from the inbox.
const GLOBAL_CONVO_ID = '15539856-7385-46bd-9cd1-6417f16182b2';

const MESSAGES_TABLE = 'messages';
const HISTORY_LIMIT = 20;
const ONLINE_WINDOW_MS = 10 * 60 * 1000;
const MESSAGE_COLUMNS = 'id, conversation_id, sender_id, content, created_at';
const PROFILE_COLUMNS = 'id, full_name, avatar_url, role_primary, last_seen_at';

const appWindow = getCurrentWindow();

// ============================================================================
// Styles
// ============================================================================

/**
 * Mounts the chat view into `container` (used by the shared social window).
 * Returns an unmount function that removes its DOM, stylesheet and listeners.
 */
export function mountChat(container: HTMLElement): () => void {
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
    }
    * { box-sizing: border-box; }
    html, body {
      height: 100%; margin: 0; overflow: hidden;
      background: var(--bg); color: var(--text);
      font: 14px/1.45 system-ui, -apple-system, 'Segoe UI', sans-serif;
    }
    button, input { font: inherit; color: inherit; }
    button { cursor: pointer; }
    button:disabled { cursor: default; opacity: 0.5; }
    .hidden { display: none !important; }
    ::-webkit-scrollbar { width: 6px; }
    ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }

    #chat-root {
      position: absolute; inset: 0;
      display: flex; flex-direction: column;
      background: var(--bg);
    }
    .view { display: flex; flex-direction: column; flex: 1; min-height: 0; }

    /* Header (same pattern as MATCH.EXE / COMMUNITY.EXE / MY PROFILE.EXE) */
    .titlebar {
      flex-shrink: 0;
      display: flex; align-items: center; gap: 6px;
      padding: 10px 12px 6px;
      user-select: none;
    }
    .titlebar-title {
      font-weight: 800; font-size: 16px; letter-spacing: 0.08em;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .titlebar-spacer { flex: 1; align-self: stretch; }
    .titlebar-btn {
      width: 30px; height: 30px; flex-shrink: 0;
      border: none; border-radius: var(--radius);
      background: transparent; color: var(--text-dim);
    }
    .titlebar-btn:hover { background: var(--surface); color: var(--text); }
    .chat-title-name {
      font-weight: 800; font-size: 16px; letter-spacing: 0.08em; text-transform: uppercase;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .status-dot { width: 6px; height: 6px; flex-shrink: 0; border-radius: 50%; background: var(--text-dim); }
    .status-dot.online { background: var(--accent); }

    /* Avatars */
    .avatar {
      flex-shrink: 0; border-radius: 50%; overflow: hidden;
      display: flex; align-items: center; justify-content: center;
      background: var(--border); color: var(--text); font-weight: 700;
    }
    .avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }

    /* Shared bits */
    .mono-label { font-size: 11px; color: var(--text-dim); }
    .error-line { min-height: 18px; padding: 0 14px; font-size: 12px; color: var(--red); }
    .text-input {
      min-width: 0; padding: 8px 10px;
      border: 1px solid var(--border); border-radius: var(--radius); outline: none;
      background: var(--surface); color: var(--text); font-size: 13px;
    }
    .text-input:focus { border-color: #555; }
    .text-input::placeholder { color: var(--text-dim); }
    .text-input:disabled { opacity: 0.5; cursor: not-allowed; }

    /* Login */
    .login-form { display: flex; flex-direction: column; gap: 10px; margin: auto 0; padding: 24px; }
    .login-title { margin: 0 0 4px; font-size: 20px; font-weight: 800; letter-spacing: 0.08em; }
    .login-info { min-height: 18px; font-size: 12px; color: var(--text); }
    .login-info:empty { display: none; }
    .login-links { display: flex; justify-content: space-between; gap: 8px; margin-top: 2px; }
    .login-links .link-btn:hover { color: var(--accent); }
    .btn-accent {
      padding: 8px 16px; border: none; border-radius: var(--radius);
      background: var(--accent); color: var(--bg);
      font-size: 12px; font-weight: 800; letter-spacing: 0.06em;
    }

    /* Account strip (sign out) */
    .account-strip {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 0 14px 8px;
    }
    .account-email { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .link-btn {
      border: none; background: none; padding: 2px 4px; flex-shrink: 0;
      color: var(--text); font-size: 11px; font-weight: 800; letter-spacing: 0.08em;
      text-decoration: underline; text-underline-offset: 3px;
    }
    .link-btn:hover { color: var(--red); }

    /* Inbox: search (same as the match filter bar) */
    .search-row { display: flex; gap: 6px; margin: 0 12px 8px; }
    .search-row .text-input { flex: 1; }
    .search-go {
      width: 36px; border: 1px solid var(--border); border-radius: var(--radius);
      background: var(--surface); color: var(--text);
    }
    .search-go:hover { border-color: #555; }

    /* Inbox: requests banner (card) */
    .requests-banner {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      margin: 0 12px 8px; padding: 10px 12px;
      border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface);
    }
    .requests-banner-text { font-size: 12px; font-weight: 700; color: var(--text); }
    .requests-banner-btn {
      border: none; background: none; padding: 2px 4px; flex-shrink: 0;
      color: var(--text); font-size: 11px; font-weight: 800; letter-spacing: 0.08em;
      text-decoration: underline; text-underline-offset: 3px;
    }
    .requests-banner-btn:hover { color: var(--accent); }

    /* Lists of cards (inbox + requests) */
    .scroll-list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 12px 12px; }
    .empty-line { padding: 24px; text-align: center; font-size: 13px; }
    .inbox-row, .request-row {
      display: flex; align-items: center; gap: 10px;
      padding: 12px; margin-bottom: 10px;
      border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface);
    }
    .inbox-row { cursor: pointer; }
    .inbox-row:hover { border-color: #555; }
    .row-main { flex: 1; min-width: 0; }
    .row-top { display: flex; align-items: baseline; gap: 8px; }
    .row-name {
      flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-weight: 700; font-size: 13px; color: var(--text);
    }
    .row-status { flex-shrink: 0; font-size: 11px; color: var(--text-dim); }
    .row-status.online { color: var(--text); }
    .row-preview {
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-size: 13px; color: var(--text-dim);
    }
    .row-preview.unread { color: var(--text); }
    .unread-dot { width: 8px; height: 8px; flex-shrink: 0; border-radius: 50%; background: var(--red); }

    /* Requests */
    .count-line { padding: 0 14px 8px; }
    .request-headline { font-size: 11px; color: var(--text-dim); text-transform: uppercase; }
    .request-actions { display: flex; gap: 6px; flex-shrink: 0; }
    .btn-accept, .btn-decline {
      min-width: 64px; padding: 7px 10px; border-radius: var(--radius);
      font-size: 11px; font-weight: 800; letter-spacing: 0.06em;
    }
    .btn-accept { border: none; background: var(--accent); color: var(--bg); }
    .btn-decline { border: 1px solid var(--border); background: transparent; color: var(--text); }
    .btn-decline:hover:not(:disabled) { border-color: var(--red); color: var(--red); }

    /* Chat */
    .match-banner {
      flex-shrink: 0; margin: 0 12px 8px; padding: 8px 12px;
      border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface);
      font-size: 12px; color: var(--text-dim);
    }
    .feed { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 12px; }
    .day-sep { text-align: center; margin: 10px 0 8px; font-size: 11px; color: var(--text-dim); }
    .msg { display: flex; flex-direction: column; margin-bottom: 10px; }
    .msg-row { display: flex; align-items: flex-end; gap: 6px; }
    .msg.mine { align-items: flex-end; }
    .msg.mine .msg-row { flex-direction: row-reverse; }
    .msg.theirs { align-items: flex-start; }
    .bubble {
      max-width: 82%; padding: 8px 12px;
      border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface);
      font-size: 13.5px; color: var(--text);
      white-space: pre-wrap; overflow-wrap: anywhere;
      user-select: text; cursor: text;
    }
    .msg.mine .bubble { border-color: #555; }
    .msg.failed .bubble { border-color: var(--red); }
    .msg-time { margin-top: 3px; font-size: 11px; color: var(--text-dim); }
    .msg.mine .msg-time { margin-right: 30px; }
    .msg.theirs .msg-time { margin-left: 30px; }
    .msg.failed .msg-time { color: var(--red); }
    .input-row {
      flex-shrink: 0; display: flex; align-items: center; gap: 8px;
      padding: 10px 12px 12px; border-top: 1px solid var(--border);
    }
    .input-row .text-input { flex: 1; }
    .send-btn {
      flex-shrink: 0; padding: 8px 16px; border: none; border-radius: var(--radius);
      background: var(--accent); color: var(--bg);
      font-size: 12px; font-weight: 800; letter-spacing: 0.06em;
    }
  `;
  document.head.appendChild(style);

  // ============================================================================
  // Small helpers
  // ============================================================================

  function el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = '',
    text?: string,
  ): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function displayName(p: Profile | null): string {
    return p?.full_name?.trim() || 'Unknown';
  }

  function isSafeImageUrl(url: string | null | undefined): url is string {
    return typeof url === 'string' && /^https?:\/\//i.test(url.trim());
  }

  /** Square avatar: profile photo, or the name's first letter on --surface2. */
  function makeAvatar(p: Profile | null, size: number): HTMLDivElement {
    const box = el('div', 'avatar');
    box.style.width = `${size}px`;
    box.style.height = `${size}px`;
    box.style.fontSize = `${Math.max(9, Math.round(size * 0.5))}px`;
    const initial = displayName(p).charAt(0).toUpperCase() || '?';
    if (isSafeImageUrl(p?.avatar_url)) {
      const img = el('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.src = p!.avatar_url!.trim();
      img.addEventListener('error', () => {
        box.textContent = initial;
      });
      box.appendChild(img);
    } else {
      box.textContent = initial;
    }
    return box;
  }

  function isOnline(lastSeen: string | null | undefined): boolean {
    if (!lastSeen) return false;
    const t = new Date(lastSeen).getTime();
    return !Number.isNaN(t) && Date.now() - t <= ONLINE_WINDOW_MS;
  }

  /** "online", "last seen 5m ago", "last seen 3h ago", "last seen 2d ago", or null. */
  function presenceText(lastSeen: string | null | undefined): string | null {
    if (!lastSeen) return null;
    const t = new Date(lastSeen).getTime();
    if (Number.isNaN(t)) return null;
    const diff = Date.now() - t;
    if (diff <= ONLINE_WINDOW_MS) return 'online';
    const mins = Math.floor(diff / 60_000);
    if (mins < 60) return `last seen ${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `last seen ${hours}h ago`;
    return `last seen ${Math.floor(hours / 24)}d ago`;
  }

  function pad2(n: number): string {
    return n < 10 ? `0${n}` : String(n);
  }

  function formatTime24(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  function dayKey(d: Date): string {
    return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
  }

  const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  /** "TODAY", "YESTERDAY", or "MON 3 NOV". */
  function daySeparatorLabel(d: Date): string {
    const today = new Date();
    const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
    if (dayKey(d) === dayKey(today)) return 'TODAY';
    if (dayKey(d) === dayKey(yesterday)) return 'YESTERDAY';
    return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  }

  function timeOf(iso: string | null | undefined): number {
    if (!iso) return 0;
    const t = new Date(iso).getTime();
    return Number.isNaN(t) ? 0 : t;
  }

  // ============================================================================
  // Title bars (draggable, custom window buttons)
  // ============================================================================

  function markDrag(node: HTMLElement): HTMLElement {
    node.setAttribute('data-tauri-drag-region', '');
    return node;
  }

  function makeWindowButtons(full: boolean): HTMLElement[] {
    const buttons: HTMLElement[] = [];
    if (full) {
      const min = el('button', 'titlebar-btn', '_');
      min.type = 'button';
      min.title = 'Minimize';
      min.addEventListener('click', () => void appWindow.minimize());
      const max = el('button', 'titlebar-btn', '□');
      max.type = 'button';
      max.title = 'Restore';
      max.addEventListener('click', () => void appWindow.toggleMaximize());
      buttons.push(min, max);
    }
    const close = el('button', 'titlebar-btn close', '✕');
    close.type = 'button';
    close.title = 'Close';
    close.addEventListener('click', () => {
      // Hide from Rust first; fall back to the window API. Errors are logged, not swallowed.
      invoke('hide_calling_window')
        .catch((err) => {
          console.error('[chat] hide_calling_window failed, trying window.hide():', err);
          return appWindow.hide();
        })
        .catch((err) => console.error('[chat] closing the window failed:', err));
    });
    buttons.push(close);
    return buttons;
  }

  function makeBackButton(onBack: () => void): HTMLButtonElement {
    const back = el('button', 'titlebar-btn titlebar-back', '←');
    back.type = 'button';
    back.title = 'Back';
    back.addEventListener('click', onBack);
    return back;
  }

  function makeTitleBar(title: string, opts: { back?: () => void; fullButtons: boolean }): HTMLDivElement {
    const bar = el('div', 'titlebar');
    markDrag(bar);
    if (opts.back) bar.appendChild(makeBackButton(opts.back));
    bar.appendChild(markDrag(el('span', 'titlebar-title', title)));
    bar.appendChild(markDrag(el('span', 'titlebar-spacer')));
    bar.append(...makeWindowButtons(opts.fullButtons));
    return bar;
  }

  // ============================================================================
  // Views
  // ============================================================================

  const root = document.createElement('div');
  root.id = 'chat-root';
  container.appendChild(root);

  // ---------- Login ----------
  const loginView = el('div', 'view hidden');
  const loginForm = el('form', 'login-form');
  const emailInput = el('input', 'text-input');
  emailInput.type = 'email';
  emailInput.placeholder = 'email';
  emailInput.autocomplete = 'email';
  emailInput.required = true;
  const passwordInput = el('input', 'text-input');
  passwordInput.type = 'password';
  passwordInput.placeholder = 'password';
  passwordInput.autocomplete = 'current-password';
  passwordInput.required = true;
  const confirmInput = el('input', 'text-input');
  confirmInput.type = 'password';
  confirmInput.placeholder = 'confirm password';
  confirmInput.autocomplete = 'new-password';
  const signInBtn = el('button', 'btn-accent', 'LOG IN');
  signInBtn.type = 'submit';
  const loginError = el('div', 'error-line');
  loginError.style.padding = '0';
  const loginInfo = el('div', 'login-info');
  const loginTitle = el('h1', 'login-title', 'LOG IN');
  const loginLinks = el('div', 'login-links');
  loginForm.append(loginTitle, emailInput, passwordInput, confirmInput, signInBtn, loginError, loginInfo, loginLinks);

  // ---------- Auth modes: Log In / Sign Up / Forgot Password ----------
  type AuthMode = 'login' | 'signup' | 'reset';
  let authMode: AuthMode = 'login';
  const AUTH_MODES: Record<AuthMode, { title: string; button: string }> = {
    login: { title: 'LOG IN', button: 'LOG IN' },
    signup: { title: 'SIGN UP', button: 'SIGN UP' },
    reset: { title: 'FORGOT PASSWORD', button: 'SEND RESET LINK' },
  };

  function authLink(text: string, mode: AuthMode): HTMLButtonElement {
    const link = el('button', 'link-btn', text);
    link.type = 'button';
    link.addEventListener('click', () => setAuthMode(mode));
    return link;
  }

  function setAuthMode(mode: AuthMode): void {
    authMode = mode;
    loginTitle.textContent = AUTH_MODES[mode].title;
    signInBtn.textContent = AUTH_MODES[mode].button;
    signInBtn.disabled = false;
    loginError.textContent = '';
    loginInfo.textContent = '';
    passwordInput.value = '';
    confirmInput.value = '';
    // Hidden fields must not be `required`, or the form refuses to submit.
    const needsPassword = mode !== 'reset';
    passwordInput.classList.toggle('hidden', !needsPassword);
    passwordInput.required = needsPassword;
    passwordInput.autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    confirmInput.classList.toggle('hidden', mode !== 'signup');
    confirmInput.required = mode === 'signup';
    loginLinks.replaceChildren(
      ...(mode === 'login'
        ? [authLink('Sign up →', 'signup'), authLink('Forgot password?', 'reset')]
        : [authLink('Log in →', 'login')]),
    );
    if (loginView.isConnected && !loginView.classList.contains('hidden')) {
      (emailInput.value ? (needsPassword ? passwordInput : signInBtn) : emailInput).focus();
    }
  }
  setAuthMode('login');
  loginView.append(makeTitleBar('MESSAGES.EXE', { fullButtons: true }), loginForm);

  // ---------- Inbox ----------
  const inboxView = el('div', 'view hidden');
  const accountStrip = el('div', 'account-strip');
  const accountEmail = el('span', 'mono-label account-email');
  const signOutBtn = el('button', 'link-btn', 'SIGN OUT');
  signOutBtn.type = 'button';
  accountStrip.append(accountEmail, signOutBtn);

  const searchRow = el('form', 'search-row');
  const searchInput = el('input', 'text-input');
  searchInput.type = 'text';
  searchInput.placeholder = 'search messages...';
  searchInput.autocomplete = 'off';
  const searchGo = el('button', 'search-go', '▶');
  searchGo.type = 'submit';
  searchRow.append(searchInput, searchGo);

  const requestsBanner = el('div', 'requests-banner hidden');
  const requestsBannerText = el('span', 'requests-banner-text');
  const requestsBannerBtn = el('button', 'requests-banner-btn', 'VIEW →');
  requestsBannerBtn.type = 'button';
  requestsBanner.append(requestsBannerText, requestsBannerBtn);

  const inboxList = el('div', 'scroll-list');
  const inboxError = el('div', 'error-line');
  inboxView.append(
    makeTitleBar('MESSAGES.EXE', { fullButtons: true }),
    accountStrip,
    searchRow,
    requestsBanner,
    inboxList,
    inboxError,
  );

  // ---------- Requests ----------
  const requestsView = el('div', 'view hidden');
  const requestsCount = el('div', 'mono-label count-line');
  const requestsList = el('div', 'scroll-list');
  const requestsError = el('div', 'error-line');
  requestsView.append(
    makeTitleBar('REQUESTS.EXE', { back: () => showInbox(), fullButtons: false }),
    requestsCount,
    requestsList,
    requestsError,
  );

  // ---------- Chat ----------
  const chatView = el('div', 'view hidden');
  const chatTitleBar = el('div', 'titlebar');
  markDrag(chatTitleBar);
  const chatAvatarSlot = markDrag(el('span'));
  chatAvatarSlot.style.display = 'flex';
  const chatName = markDrag(el('span', 'chat-title-name'));
  const chatDot = markDrag(el('span', 'status-dot'));
  chatTitleBar.append(
    makeBackButton(() => showInbox()),
    chatAvatarSlot,
    chatName,
    chatDot,
    markDrag(el('span', 'titlebar-spacer')),
    ...makeWindowButtons(true),
  );
  const matchBanner = el('div', 'match-banner hidden');
  const feed = el('div', 'feed');
  const chatError = el('div', 'error-line');
  const inputRow = el('form', 'input-row');
  const messageInput = el('input', 'text-input');
  messageInput.type = 'text';
  messageInput.placeholder = 'type a message...';
  messageInput.autocomplete = 'off';
  const sendBtn = el('button', 'send-btn', 'SEND');
  sendBtn.type = 'submit';
  inputRow.append(messageInput, sendBtn);
  const sendStateBanner = el('div', 'match-banner hidden');
  chatView.append(chatTitleBar, matchBanner, feed, chatError, sendStateBanner, inputRow);

  root.append(loginView, inboxView, requestsView, chatView);

  type ViewName = 'login' | 'inbox' | 'requests' | 'chat';
  let currentView: ViewName = 'login';

  function switchView(name: ViewName): void {
    currentView = name;
    loginView.classList.toggle('hidden', name !== 'login');
    inboxView.classList.toggle('hidden', name !== 'inbox');
    requestsView.classList.toggle('hidden', name !== 'requests');
    chatView.classList.toggle('hidden', name !== 'chat');
  }

  // ============================================================================
  // Session state
  // ============================================================================

  let currentUserId: string | null = null;
  let currentUserEmail: string | null = null;
  let myProfile: Profile | null = null;

  // ---------- "Seen" tracking (per user, per conversation, in localStorage) ----------
  function seenStorageKey(): string {
    return `moyu.chat.seen.${currentUserId ?? 'anon'}`;
  }

  function loadSeenMap(): Record<string, string> {
    try {
      const raw = localStorage.getItem(seenStorageKey());
      const parsed: unknown = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  /** Records that the conversation was viewed up to (at least) this message time. */
  function markSeen(convoId: string, atIso: string): void {
    const map = loadSeenMap();
    if (timeOf(atIso) <= timeOf(map[convoId])) return;
    map[convoId] = atIso;
    try {
      localStorage.setItem(seenStorageKey(), JSON.stringify(map));
    } catch {
      /* storage full / unavailable: unread state just won't persist */
    }
  }

  function isUnread(convoId: string, last: ChatMessage | null, seen: Record<string, string>): boolean {
    if (!last || last.sender_id === currentUserId) return false;
    return timeOf(last.created_at) > timeOf(seen[convoId]);
  }

  // ============================================================================
  // Inbox
  // ============================================================================

  let inboxItems: InboxItem[] = [];
  let inboxLoadSeq = 0;

  async function fetchProfiles(ids: string[]): Promise<Map<string, Profile>> {
    const map = new Map<string, Profile>();
    if (ids.length === 0) return map;
    const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).in('id', ids);
    if (error) {
      console.error('[chat] profiles load failed:', error);
      return map;
    }
    for (const p of (data ?? []) as Profile[]) map.set(p.id, p);
    return map;
  }

  async function fetchPendingRequests(): Promise<Conversation[] | null> {
    const { data, error } = await supabase
      .from('conversations')
      .select('*')
      .eq('recipient_id', currentUserId!)
      .eq('status', 'pending');
    if (error) {
      console.error('[chat] requests load failed:', error);
      return null;
    }
    return (data ?? []) as Conversation[];
  }

  function setRequestBanner(count: number): void {
    requestsBanner.classList.toggle('hidden', count <= 0);
    requestsBannerText.textContent = `⊕ // CONNECT REQUESTS ${count} PENDING`;
  }

  async function loadInbox(): Promise<void> {
    if (!currentUserId) return;
    const uid = currentUserId;
    const seq = ++inboxLoadSeq;
    inboxError.textContent = '';

    const { data, error } = await supabase
      .from('conversations')
      .select('*')
      .or(`initiator_id.eq.${uid},recipient_id.eq.${uid}`)
      .neq('status', 'rejected');
    if (seq !== inboxLoadSeq) return;
    if (error) {
      inboxError.textContent = `Could not load conversations: ${error.message}`;
      console.error('[chat] conversations load failed:', error);
      return;
    }
    const convos = (data ?? []) as Conversation[];
    const otherIds = [...new Set(convos.map((c) => (c.initiator_id === uid ? c.recipient_id : c.initiator_id)))];

    const [profiles, lastMessages, requests] = await Promise.all([
      fetchProfiles(otherIds),
      Promise.all(
        convos.map(async (c) => {
          const res = await supabase
            .from(MESSAGES_TABLE)
            .select(MESSAGE_COLUMNS)
            .eq('conversation_id', c.id)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          if (res.error) console.error('[chat] last message load failed:', c.id, res.error);
          return (res.data as ChatMessage | null) ?? null;
        }),
      ),
      fetchPendingRequests(),
    ]);
    if (seq !== inboxLoadSeq || currentUserId !== uid) return;

    const seen = loadSeenMap();
    inboxItems = convos.map((convo, i) => {
      const otherId = convo.initiator_id === uid ? convo.recipient_id : convo.initiator_id;
      const last = lastMessages[i];
      return { convo, other: profiles.get(otherId) ?? null, last, unread: isUnread(convo.id, last, seen) };
    });
    // Unread first, then most recent activity.
    inboxItems.sort((a, b) => {
      if (a.unread !== b.unread) return a.unread ? -1 : 1;
      const ta = timeOf(a.last?.created_at ?? a.convo.created_at);
      const tb = timeOf(b.last?.created_at ?? b.convo.created_at);
      return tb - ta;
    });

    setRequestBanner(requests?.length ?? 0);
    renderInbox();
  }

  function renderInbox(): void {
    const q = searchInput.value.trim().toLowerCase();
    const visible = q
      ? inboxItems.filter(
          (it) =>
            displayName(it.other).toLowerCase().includes(q) ||
            (it.last?.content ?? '').toLowerCase().includes(q),
        )
      : inboxItems;

    inboxList.replaceChildren();
    if (visible.length === 0) {
      inboxList.appendChild(
        el('div', 'mono-label empty-line', q ? '// no matches' : '// no conversations yet'),
      );
      return;
    }

    for (const item of visible) {
      const row = el('div', 'inbox-row');
      row.appendChild(makeAvatar(item.other, 34));

      const main = el('div', 'row-main');
      const top = el('div', 'row-top');
      top.appendChild(el('span', 'row-name', displayName(item.other)));
      const presence = presenceText(item.other?.last_seen_at);
      if (presence) {
        top.appendChild(el('span', `row-status${presence === 'online' ? ' online' : ''}`, presence));
      }
      const preview = el(
        'div',
        `row-preview${item.unread ? ' unread' : ''}`,
        item.last ? item.last.content : '// no messages yet',
      );
      main.append(top, preview);
      row.appendChild(main);

      if (item.unread) row.appendChild(el('span', 'unread-dot'));
      row.addEventListener('click', () => void openChat(item.convo, item.other));
      inboxList.appendChild(row);
    }
  }

  function showInbox(): void {
    leaveChat();
    switchView('inbox');
    void loadInbox();
  }

  searchInput.addEventListener('input', renderInbox);
  searchRow.addEventListener('submit', (ev) => {
    ev.preventDefault();
    renderInbox();
  });
  requestsBannerBtn.addEventListener('click', () => void showRequests());

  // ============================================================================
  // Requests
  // ============================================================================

  let requestsLoadSeq = 0;
  let pendingRequestCount = 0;

  function setRequestsCount(n: number): void {
    pendingRequestCount = n;
    requestsCount.textContent = `// ${n} PENDING`;
  }

  async function showRequests(): Promise<void> {
    switchView('requests');
    requestsError.textContent = '';
    requestsList.replaceChildren();
    requestsCount.textContent = '// LOADING...';
    const seq = ++requestsLoadSeq;

    const requests = await fetchPendingRequests();
    if (seq !== requestsLoadSeq) return;
    if (!requests) {
      requestsError.textContent = 'Could not load requests.';
      setRequestsCount(0);
      return;
    }
    const profiles = await fetchProfiles([...new Set(requests.map((r) => r.initiator_id))]);
    if (seq !== requestsLoadSeq) return;

    setRequestsCount(requests.length);
    if (requests.length === 0) {
      requestsList.appendChild(el('div', 'mono-label empty-line', '// nothing pending'));
      return;
    }
    for (const req of requests) {
      requestsList.appendChild(makeRequestRow(req, profiles.get(req.initiator_id) ?? null));
    }
  }

  function makeRequestRow(req: Conversation, other: Profile | null): HTMLDivElement {
    const row = el('div', 'request-row');
    row.appendChild(makeAvatar(other, 28));

    const main = el('div', 'row-main');
    main.appendChild(el('div', 'row-name', displayName(other)));
    const role = other?.role_primary?.trim();
    main.appendChild(el('div', 'request-headline', `// ${role ? role.toUpperCase() : 'CREATOR'}`));
    row.appendChild(main);

    const actions = el('div', 'request-actions');
    const acceptBtn = el('button', 'btn-accept', 'ACCEPT');
    acceptBtn.type = 'button';
    const declineBtn = el('button', 'btn-decline', 'DECLINE');
    declineBtn.type = 'button';
    actions.append(acceptBtn, declineBtn);
    row.appendChild(actions);

    const respond = async (status: 'accepted' | 'rejected', btn: HTMLButtonElement, label: string) => {
      requestsError.textContent = '';
      acceptBtn.disabled = true;
      declineBtn.disabled = true;
      btn.textContent = '...';

      // `.select()` so an update silently blocked by RLS (0 rows changed) is caught as a failure.
      const { data, error } = await supabase
        .from('conversations')
        .update({ status })
        .eq('id', req.id)
        .select('id');

      if (error || !data || data.length === 0) {
        acceptBtn.disabled = false;
        declineBtn.disabled = false;
        btn.textContent = label;
        requestsError.textContent = error
          ? `Could not update request: ${error.message}`
          : 'Could not update request: not permitted.';
        console.error('[chat] request update failed:', error ?? 'no rows updated');
        return;
      }
      row.remove();
      setRequestsCount(Math.max(0, pendingRequestCount - 1));
      if (pendingRequestCount === 0) {
        requestsList.appendChild(el('div', 'mono-label empty-line', '// nothing pending'));
      }
      if (status === 'accepted') void loadInbox();
    };

    acceptBtn.addEventListener('click', () => void respond('accepted', acceptBtn, 'ACCEPT'));
    declineBtn.addEventListener('click', () => void respond('rejected', declineBtn, 'DECLINE'));
    return row;
  }

  // ============================================================================
  // Chat
  // ============================================================================

  let activeConvoId: string | null = null;
  let activeOther: Profile | null = null;
  let chatChannel: RealtimeChannel | null = null;
  let chatLoadSeq = 0;
  let lastFeedDayKey: string | null = null;
  const shownMessageIds = new Set<string>();
  /** Optimistic bubbles waiting for their realtime echo, oldest first. */
  let pendingSends: Array<{ content: string; node: HTMLDivElement }> = [];

  function scrollFeedToBottom(): void {
    feed.scrollTop = feed.scrollHeight;
  }

  function appendDaySeparatorIfNeeded(d: Date): void {
    const key = dayKey(d);
    if (key === lastFeedDayKey) return;
    lastFeedDayKey = key;
    feed.appendChild(el('div', 'day-sep', daySeparatorLabel(d)));
  }

  function renderMessage(msg: ChatMessage): HTMLDivElement {
    const mine = msg.sender_id === currentUserId;
    const date = new Date(msg.created_at);
    appendDaySeparatorIfNeeded(Number.isNaN(date.getTime()) ? new Date() : date);

    const wrap = el('div', `msg ${mine ? 'mine' : 'theirs'}`);
    const row = el('div', 'msg-row');
    row.appendChild(makeAvatar(mine ? myProfile : activeOther, 24));
    // textContent, never innerHTML: messages are user input
    row.appendChild(el('div', 'bubble', msg.content));
    wrap.appendChild(row);
    wrap.appendChild(el('div', 'msg-time', formatTime24(msg.created_at)));
    feed.appendChild(wrap);
    return wrap;
  }

  function handleIncoming(msg: ChatMessage): void {
    if (msg.conversation_id !== activeConvoId) return;
    if (msg.id && shownMessageIds.has(msg.id)) return;
    if (msg.id) shownMessageIds.add(msg.id);

    // Our own message coming back over realtime: confirm the optimistic bubble instead of duplicating it.
    if (msg.sender_id === currentUserId) {
      const idx = pendingSends.findIndex((p) => p.content === msg.content);
      if (idx !== -1) {
        pendingSends.splice(idx, 1);
        markSeen(msg.conversation_id, msg.created_at);
        return;
      }
    }
    renderMessage(msg);
    scrollFeedToBottom();
    markSeen(msg.conversation_id, msg.created_at);
  }

  // ---------- Who can send (conversation status) ----------
  // accepted: send normally. pending: the requester may send one opener, then waits.
  // rejected: nobody can send. (post_message enforces the same rules on the server.)
  let activeStatus = 'accepted';
  let activeIsRecipient = false;

  /** Disables the input; shows `message` in the banner (or no banner while still deciding). */
  function lockComposer(message: string | null): void {
    messageInput.disabled = true;
    sendBtn.disabled = true;
    sendStateBanner.textContent = message ?? '';
    sendStateBanner.classList.toggle('hidden', !message);
  }

  function unlockComposer(): void {
    messageInput.disabled = false;
    sendBtn.disabled = false;
    sendStateBanner.textContent = '';
    sendStateBanner.classList.add('hidden');
  }

  function waitingForAcceptText(): string {
    return `Message sent — waiting for ${displayName(activeOther)} to accept your request.`;
  }

  /** Pending conversation, once we know how many messages it has. */
  function applyPendingState(messageCount: number): void {
    if (activeIsRecipient) {
      // They sent the request to us: replying happens after accepting it in Requests.
      lockComposer(`${displayName(activeOther)} sent you a request — accept it in Requests to reply.`);
    } else if (messageCount === 0) {
      unlockComposer(); // exactly one opener allowed
      messageInput.focus();
    } else {
      lockComposer(waitingForAcceptText());
    }
  }

  function leaveChat(): void {
    activeStatus = 'accepted';
    activeIsRecipient = false;
    unlockComposer();
    if (chatChannel) {
      void supabase.removeChannel(chatChannel);
      chatChannel = null;
    }
    activeConvoId = null;
    activeOther = null;
    pendingSends = [];
    shownMessageIds.clear();
    lastFeedDayKey = null;
    chatLoadSeq++;
  }

  async function openChat(convo: Conversation | null, other: Profile | null): Promise<void> {
    leaveChat();
    const convoId = convo?.id ?? GLOBAL_CONVO_ID;
    activeConvoId = convoId;
    activeOther = other;
    const seq = chatLoadSeq;

    // Header
    chatAvatarSlot.replaceChildren(makeAvatar(other, 18));
    chatName.textContent = displayName(other);
    chatDot.classList.toggle('online', isOnline(other?.last_seen_at));
    chatDot.title = presenceText(other?.last_seen_at) ?? '';
    const reason = convo?.match_reason?.trim();
    matchBanner.textContent = reason ?? '';
    matchBanner.classList.toggle('hidden', !reason);

    // Fresh feed and input (switching conversations clears the unsent draft)
    feed.replaceChildren();
    chatError.textContent = '';
    messageInput.value = '';
    activeStatus = convo?.status ?? 'accepted';
    activeIsRecipient = !!convo && convo.recipient_id === currentUserId;
    if (activeStatus === 'rejected') lockComposer('This conversation was declined');
    else if (activeStatus === 'pending') lockComposer(null); // decided once the history is loaded
    else unlockComposer();
    switchView('chat');
    messageInput.focus();

    // Subscribe before loading history so nothing sent in between is missed (duplicates are skipped by id).
    chatChannel = supabase
      .channel(`conversation:${convoId}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: MESSAGES_TABLE, filter: `conversation_id=eq.${convoId}` },
        (payload) => handleIncoming(payload.new as ChatMessage),
      )
      .subscribe((state, err) => {
        if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') {
          chatError.textContent = 'Realtime connection failed.';
          console.error('[chat] realtime subscribe failed:', state, err);
        }
      });

    // Newest 20, reversed to show oldest first.
    const { data, error } = await supabase
      .from(MESSAGES_TABLE)
      .select(MESSAGE_COLUMNS)
      .eq('conversation_id', convoId)
      .order('created_at', { ascending: false })
      .limit(HISTORY_LIMIT);
    if (seq !== chatLoadSeq) return;
    if (error) {
      chatError.textContent = `Could not load messages: ${error.message}`;
      console.error('[chat] history load failed:', error);
      return;
    }
    const history = ((data ?? []) as ChatMessage[]).reverse();
    // Rebuild the feed in order (a realtime message may have landed first).
    const early = [...feed.querySelectorAll<HTMLDivElement>('.msg')];
    feed.replaceChildren();
    lastFeedDayKey = null;
    for (const msg of history) {
      shownMessageIds.add(msg.id);
      renderMessage(msg);
    }
    for (const node of early) feed.appendChild(node);
    scrollFeedToBottom();
    if (activeStatus === 'pending') applyPendingState(history.length + early.length);
    const newest = history[history.length - 1];
    if (newest) markSeen(convoId, newest.created_at);
  }

  // Enter sends (form submit); Shift+Enter does nothing.
  messageInput.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' && ev.shiftKey) ev.preventDefault();
  });

  inputRow.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const content = messageInput.value.trim();
    const convoId = activeConvoId;
    if (!content || !convoId || !currentUserId) return;

    messageInput.value = '';
    messageInput.focus();
    chatError.textContent = '';
    const isOpener = activeStatus === 'pending';
    if (isOpener) lockComposer(null); // one opener only: block a second send while this one is in flight

    // Optimistic bubble with the current time.
    const node = renderMessage({
      id: '',
      conversation_id: convoId,
      sender_id: currentUserId,
      content,
      created_at: new Date().toISOString(),
    });
    const pending = { content, node };
    pendingSends.push(pending);
    scrollFeedToBottom();

    // Signed-in users can't insert into `messages` directly; database functions do the insert
    // (sender = auth.uid()) and their checks. post_message only accepts `accepted` conversations,
    // so a pending conversation's single opener goes through send_pending_opener instead.
    const { error } = await supabase.rpc(isOpener ? 'send_pending_opener' : 'post_message', {
      p_conversation_id: convoId,
      p_content: content,
    });
    if (error) {
      pendingSends = pendingSends.filter((p) => p !== pending);
      node.classList.add('failed');
      const time = node.querySelector('.msg-time');
      if (time) time.textContent = `${time.textContent} · not sent`;
      // Full error (code, details, hint) so a server-side rejection says exactly what was refused.
      const errorParts = [error.code && `[${error.code}]`, error.message, error.details, error.hint].filter(Boolean);
      if (activeConvoId === convoId) chatError.textContent = `Send failed: ${errorParts.join(' — ')}`;
      console.error('[chat] send failed:', error);
      if (isOpener && activeConvoId === convoId) unlockComposer(); // let them retry the opener
      return;
    }
    if (isOpener && activeConvoId === convoId) lockComposer(waitingForAcceptText());
  });

  // ============================================================================
  // Auth
  // ============================================================================

  function showLogin(): void {
    leaveChat();
    currentUserId = null;
    currentUserEmail = null;
    myProfile = null;
    inboxItems = [];
    inboxList.replaceChildren();
    requestsList.replaceChildren();
    feed.replaceChildren();
    searchInput.value = '';
    messageInput.value = '';
    setAuthMode('login');
    setRequestBanner(0);
    switchView('login');
    (emailInput.value ? passwordInput : emailInput).focus();
  }

  async function onSignedIn(userId: string, email: string | undefined): Promise<void> {
    if (currentUserId === userId) return;
    currentUserId = userId;
    currentUserEmail = email ?? null;
    accountEmail.textContent = currentUserEmail ? `// ${currentUserEmail}` : '// signed in';

    // Own profile, cached for chat bubble avatars.
    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', userId)
      .maybeSingle();
    if (error) console.error('[chat] own profile load failed:', error);
    if (currentUserId !== userId) return;
    myProfile = (data as Profile | null) ?? null;

    showInbox();
  }

  loginForm.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    loginError.textContent = '';
    loginInfo.textContent = '';
    const mode = authMode;
    const email = emailInput.value.trim();

    if (mode === 'signup' && passwordInput.value !== confirmInput.value) {
      loginError.textContent = 'Passwords do not match.';
      return;
    }

    signInBtn.disabled = true;
    signInBtn.textContent = '...';
    const done = () => {
      signInBtn.disabled = false;
      signInBtn.textContent = AUTH_MODES[authMode].button;
    };

    if (mode === 'login') {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: passwordInput.value,
      });
      done();
      if (error || !data.user) {
        loginError.textContent = error?.message ?? 'Log in failed.';
        return;
      }
      passwordInput.value = '';
      void onSignedIn(data.user.id, data.user.email);
      return;
    }

    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({ email, password: passwordInput.value });
      done();
      if (error) {
        loginError.textContent = error.message;
        return;
      }
      passwordInput.value = '';
      confirmInput.value = '';
      // If the project doesn't require email confirmation, sign-up returns a session: go straight in.
      if (data.session && data.user) {
        void onSignedIn(data.user.id, data.user.email);
        return;
      }
      loginInfo.textContent = 'Check your email to confirm your account.';
      return;
    }

    // mode === 'reset'
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    done();
    if (error) {
      loginError.textContent = error.message;
      return;
    }
    loginInfo.textContent = 'If an account exists for that email, a password reset link is on its way.';
  });

  signOutBtn.addEventListener('click', async () => {
    const { error } = await supabase.auth.signOut();
    if (error) console.error('[chat] sign out failed:', error);
    showLogin();
  });

  // Session ended elsewhere (signed out in another window, refresh token expired, ...).
  const { data: authListener } = supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      // Defer: Supabase advises against calling back into supabase-js inside this callback.
      window.setTimeout(showLogin, 0);
    }
  });

  // Refresh the inbox whenever the window comes back to the front (e.g. reopened from the menu).
  const onWindowFocus = () => {
    if (currentView === 'inbox' && currentUserId) void loadInbox();
  };
  window.addEventListener('focus', onWindowFocus);

  void supabase.auth.getSession().then(({ data }) => {
    if (data.session) void onSignedIn(data.session.user.id, data.session.user.email);
    else showLogin();
  });

  // ============================================================================
  // Unmount
  // ============================================================================

  return () => {
    window.removeEventListener('focus', onWindowFocus);
    authListener.subscription.unsubscribe();
    leaveChat(); // removes the realtime channel
    style.remove();
    root.remove();
  };
}
