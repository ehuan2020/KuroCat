import { getCurrentWindow } from '@tauri-apps/api/window';
import { showProfileView } from './profileView';
import { supabase } from './supabase';

// ============================================================================
// Types & constants
// ============================================================================

interface MatchProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  headline: string | null;
  bio: string | null;
  role_primary: string | null;
  role_secondary: string | null;
  tags: unknown;
  pronoun: string | null;
  age: number | null;
  mbti: string | null;
  looking_for: unknown;
}

type SwipeAction = 'like' | 'pass';

const PROFILE_COLUMNS =
  'id, full_name, avatar_url, headline, bio, role_primary, role_secondary, tags, pronoun, age, mbti, looking_for';
/** How many profiles to pull per load; already-swiped ones are filtered out client-side. */
const CANDIDATE_FETCH_LIMIT = 200;

const appWindow = getCurrentWindow();

// ============================================================================
// Styles
// ============================================================================

/**
 * Mounts the match view into `container` (used by the shared social window).
 * Returns an unmount function that removes its DOM, stylesheet and listeners.
 */
export function mountMatch(container: HTMLElement): () => void {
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

    #match-root { position: absolute; inset: 0; display: flex; flex-direction: column; }

    /* Header + tabs */
    .header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 10px 12px 6px;
    }
    .header-title { font-weight: 800; font-size: 16px; letter-spacing: 0.08em; }
    .icon-btn {
      width: 30px; height: 30px; border: none; border-radius: var(--radius);
      background: transparent; color: var(--text-dim);
    }
    .icon-btn:hover { background: var(--surface); color: var(--text); }
    .tabs {
      display: flex; gap: 4px; margin: 0 12px 8px; padding: 4px;
      border-radius: var(--radius); background: var(--surface);
    }
    .tab {
      flex: 1; padding: 7px 0; border: none; border-radius: calc(var(--radius) - 4px);
      background: transparent; color: var(--text-dim);
      font-size: 12px; font-weight: 700; letter-spacing: 0.06em;
    }
    .tab.active { background: var(--bg); color: var(--accent); }

    .view { display: flex; flex-direction: column; flex: 1; min-height: 0; }
    .notice { margin: auto; padding: 24px; text-align: center; color: var(--text-dim); }
    .error-line { min-height: 18px; padding: 0 14px; font-size: 12px; color: var(--red); text-align: center; }

    /* Swipe: filter bar */
    .filter-bar { display: flex; gap: 6px; margin: 0 12px 8px; }
    .filter-input {
      flex: 1; min-width: 0; padding: 8px 12px;
      border: 1px solid var(--border); border-radius: var(--radius); outline: none;
      background: var(--surface); color: var(--text); font-size: 13px;
    }
    .filter-input:focus { border-color: #555; }
    .filter-input::placeholder { color: var(--text-dim); }
    .filter-btn {
      width: 36px; border: 1px solid var(--border); border-radius: var(--radius);
      background: var(--surface); color: var(--text);
    }
    .filter-btn:hover { border-color: #555; }

    /* Swipe: card */
    .card-area { flex: 1; min-height: 0; overflow-y: auto; padding: 0 12px; display: flex; }
    .card {
      margin: auto 0; width: 100%;
      display: flex; flex-direction: column; align-items: center; gap: 8px;
      padding: 16px; border: 1px solid var(--border); border-radius: var(--radius);
      background: var(--surface); text-align: center;
    }
    .avatar {
      flex-shrink: 0; border-radius: 50%; overflow: hidden;
      display: flex; align-items: center; justify-content: center;
      background: var(--border); color: var(--text); font-weight: 700;
    }
    .avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .card-name { font-size: 20px; font-weight: 800; }
    .chip-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
    .role-tag {
      padding: 3px 10px; border-radius: var(--radius);
      background: var(--accent); color: var(--bg); font-size: 12px; font-weight: 700;
    }
    .chip {
      padding: 2px 8px; border: 1px solid var(--border); border-radius: var(--radius);
      color: var(--text-dim); font-size: 11px;
    }
    .card-bio {
      color: var(--text-dim); font-size: 13px;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
    }
    .card-link { color: var(--text); font-size: 12px; text-decoration: underline; text-underline-offset: 3px; }
    .card-link:hover { color: var(--accent); }

    /* Swipe: action buttons */
    .actions { display: flex; justify-content: center; gap: 28px; padding: 10px 0 14px; }
    .action-btn {
      width: 58px; height: 58px; border-radius: 50%;
      border: 1px solid var(--border); background: var(--surface);
      font-size: 22px; line-height: 1;
    }
    .action-btn.pass { color: var(--text-dim); }
    .action-btn.pass:hover:not(:disabled) { border-color: var(--text-dim); color: var(--text); }
    .action-btn.like { color: var(--red); }
    .action-btn.like:hover:not(:disabled) { border-color: var(--red); }

    /* Likes you: grid */
    .grid-area { flex: 1; min-height: 0; overflow-y: auto; padding: 0 12px 12px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .like-card {
      display: flex; flex-direction: column; align-items: center; gap: 6px;
      padding: 14px 8px; border: 1px solid var(--border); border-radius: var(--radius);
      background: var(--surface); cursor: pointer; text-align: center;
    }
    .like-card:hover { border-color: #555; }
    .like-name { font-weight: 700; font-size: 13px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .like-role { color: var(--text-dim); font-size: 11px; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* "View Profile" on the swipe card */
    button.card-link { border: none; background: none; padding: 0; cursor: pointer; font-family: inherit; }

  `;
  document.head.appendChild(style);

  // ============================================================================
  // Helpers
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

  function displayName(p: MatchProfile | null): string {
    return p?.full_name?.trim() || 'Unknown';
  }

  /** Circular avatar: profile photo (http/https only), or the name's first letter. */
  function makeAvatar(p: MatchProfile | null, size: number): HTMLDivElement {
    const box = el('div', 'avatar');
    box.style.width = `${size}px`;
    box.style.height = `${size}px`;
    box.style.fontSize = `${Math.round(size * 0.42)}px`;
    const initial = displayName(p).charAt(0).toUpperCase() || '?';
    const url = p?.avatar_url?.trim();
    if (url && /^https?:\/\//i.test(url)) {
      const img = el('img');
      img.alt = '';
      img.referrerPolicy = 'no-referrer';
      img.src = url;
      img.addEventListener('error', () => {
        box.textContent = initial;
      });
      box.appendChild(img);
    } else {
      box.textContent = initial;
    }
    return box;
  }

  function toStringArray(value: unknown): string[] {
    if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
    if (typeof value === 'string' && value.trim()) return value.split(',').map((s) => s.trim()).filter(Boolean);
    return [];
  }

  async function fetchProfilesByIds(ids: string[]): Promise<Map<string, MatchProfile>> {
    const map = new Map<string, MatchProfile>();
    if (ids.length === 0) return map;
    const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).in('id', ids);
    if (error) {
      console.error('[match] profiles load failed:', error);
      return map;
    }
    for (const p of (data ?? []) as MatchProfile[]) map.set(p.id, p);
    return map;
  }

  // ============================================================================
  // Layout
  // ============================================================================

  const root = document.createElement('div');
  root.id = 'match-root';
  container.appendChild(root);

  const header = el('div', 'header');
  header.setAttribute('data-tauri-drag-region', '');
  const closeBtn = el('button', 'icon-btn', '✕');
  closeBtn.type = 'button';
  closeBtn.title = 'Close';
  closeBtn.addEventListener('click', () => void appWindow.hide());
  header.append(el('span', 'header-title', 'MATCH.EXE'), closeBtn);
  header.querySelector('.header-title')?.setAttribute('data-tauri-drag-region', '');

  const tabs = el('div', 'tabs');
  const swipeTab = el('button', 'tab active', 'SWIPE');
  swipeTab.type = 'button';
  const likesTab = el('button', 'tab', 'LIKES YOU');
  likesTab.type = 'button';
  tabs.append(swipeTab, likesTab);

  // ---------- Swipe view ----------
  const swipeView = el('div', 'view');
  const filterBar = el('div', 'filter-bar');
  const filterInput = el('input', 'filter-input');
  filterInput.type = 'text';
  filterInput.placeholder = 'search by skill, role, type...';
  filterInput.autocomplete = 'off';
  const addFilterBtn = el('button', 'filter-btn', '+');
  addFilterBtn.type = 'button';
  const moreFilterBtn = el('button', 'filter-btn', '▼');
  moreFilterBtn.type = 'button';
  filterBar.append(filterInput, addFilterBtn, moreFilterBtn);

  const cardArea = el('div', 'card-area');
  const swipeError = el('div', 'error-line');
  const actions = el('div', 'actions');
  const passBtn = el('button', 'action-btn pass', '✕');
  passBtn.type = 'button';
  passBtn.title = 'Pass';
  const likeBtn = el('button', 'action-btn like', '♥');
  likeBtn.type = 'button';
  likeBtn.title = 'Like';
  actions.append(passBtn, likeBtn);
  swipeView.append(filterBar, cardArea, swipeError, actions);

  // ---------- Likes-you view ----------
  const likesView = el('div', 'view hidden');
  const likesArea = el('div', 'grid-area');
  const likesError = el('div', 'error-line');
  likesView.append(likesArea, likesError);

  // Notice shown instead of everything when signed out.
  const signedOutNotice = el('div', 'notice hidden', 'Please sign in via the Chat window first');

  // ---------- Full profile view ----------
  const detailView = el('div', 'view hidden');

  root.append(header, tabs, swipeView, likesView, detailView, signedOutNotice);

  function selectTab(name: 'swipe' | 'likes'): void {
    detailView.classList.add('hidden');
    detailView.replaceChildren();
    swipeTab.classList.toggle('active', name === 'swipe');
    likesTab.classList.toggle('active', name === 'likes');
    swipeView.classList.toggle('hidden', name !== 'swipe');
    likesView.classList.toggle('hidden', name !== 'likes');
    if (name === 'likes') void loadLikesYou();
  }
  swipeTab.addEventListener('click', () => selectTab('swipe'));
  likesTab.addEventListener('click', () => selectTab('likes'));

  // ============================================================================
  // Swipe
  // ============================================================================

  let currentUserId: string | null = null;
  let candidates: MatchProfile[] = [];
  let candidateIndex = 0;

  async function loadCandidates(): Promise<void> {
    if (!currentUserId) return;
    const uid = currentUserId;
    swipeError.textContent = '';
    cardArea.replaceChildren(el('div', 'notice', 'Loading...'));
    setActionsEnabled(false);

    // Profiles already swiped on, to skip them.
    const swiped = new Set<string>();
    const swipesRes = await supabase.from('swipes').select('target_id').eq('actor_id', uid);
    if (swipesRes.error) {
      console.error('[match] own swipes load failed:', swipesRes.error);
      swipeError.textContent = `Could not load your past swipes: ${swipesRes.error.message}`;
    } else {
      for (const row of (swipesRes.data ?? []) as Array<{ target_id: string }>) swiped.add(row.target_id);
    }

    const { data, error } = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .neq('id', uid)
      .limit(CANDIDATE_FETCH_LIMIT);
    if (currentUserId !== uid) return;
    if (error) {
      cardArea.replaceChildren();
      swipeError.textContent = `Could not load profiles: ${error.message}`;
      console.error('[match] candidates load failed:', error);
      return;
    }
    candidates = ((data ?? []) as MatchProfile[]).filter((p) => !swiped.has(p.id));
    candidateIndex = 0;
    renderCard();
  }

  function setActionsEnabled(enabled: boolean): void {
    passBtn.disabled = !enabled;
    likeBtn.disabled = !enabled;
  }

  function renderCard(): void {
    const p = candidates[candidateIndex];
    if (!p) {
      cardArea.replaceChildren(el('div', 'notice', 'No more profiles right now'));
      setActionsEnabled(false);
      return;
    }

    const card = el('div', 'card');
    // Large avatar (200px), shrinking on short windows so the buttons stay visible.
    const avatar = makeAvatar(p, 200);
    avatar.style.width = 'min(200px, 30vh)';
    avatar.style.height = 'min(200px, 30vh)';
    card.appendChild(avatar);
    card.appendChild(el('div', 'card-name', displayName(p)));

    const roles = [p.role_primary, p.role_secondary].map((r) => r?.trim()).filter((r): r is string => !!r);
    if (roles.length) {
      const roleRow = el('div', 'chip-row');
      for (const r of roles) roleRow.appendChild(el('span', 'role-tag', r));
      card.appendChild(roleRow);
    }

    const tagList = toStringArray(p.tags);
    if (tagList.length) {
      const tagRow = el('div', 'chip-row');
      for (const t of tagList) tagRow.appendChild(el('span', 'chip', t));
      card.appendChild(tagRow);
    }

    if (p.bio?.trim()) card.appendChild(el('div', 'card-bio', p.bio.trim()));

    const viewProfileBtn = el('button', 'card-link', 'View Profile');
    viewProfileBtn.type = 'button';
    viewProfileBtn.addEventListener('click', () => openDetail(p, 'swipe'));
    card.appendChild(viewProfileBtn);

    cardArea.replaceChildren(card);
    cardArea.scrollTop = 0;
    setActionsEnabled(true);
  }

  async function swipe(action: SwipeAction): Promise<void> {
    const p = candidates[candidateIndex];
    if (!p || !currentUserId) return;
    setActionsEnabled(false);
    swipeError.textContent = '';

    // Swipes go through the app's own `swipe_user` function (security definer), the same
    // way messages go through `post_message`: it records the swipe as auth.uid() and runs
    // the app's match logic. A direct insert into `swipes` would bypass that.
    const { data, error } = await supabase.rpc('swipe_user', {
      p_target_id: p.id,
      p_action: action,
    });
    if (error) {
      swipeError.textContent = `Could not save: ${error.message}`;
      console.error('[match] swipe failed:', error);
      setActionsEnabled(true);
      return;
    }
    if (data !== null && data !== undefined) console.log('[match] swipe_user result:', data);

    candidateIndex += 1;
    renderCard();
  }

  passBtn.addEventListener('click', () => void swipe('pass'));
  likeBtn.addEventListener('click', () => void swipe('like'));

  // ============================================================================
  // Likes you
  // ============================================================================

  let likesLoadSeq = 0;

  async function loadLikesYou(): Promise<void> {
    if (!currentUserId) return;
    const uid = currentUserId;
    const seq = ++likesLoadSeq;
    likesError.textContent = '';
    likesArea.replaceChildren(el('div', 'notice', 'Loading...'));

    const { data, error } = await supabase
      .from('swipes')
      .select('actor_id, created_at')
      .eq('target_id', uid)
      .eq('action', 'like')
      .order('created_at', { ascending: false });
    if (seq !== likesLoadSeq) return;
    if (error) {
      likesArea.replaceChildren();
      likesError.textContent = `Could not load likes: ${error.message}`;
      console.error('[match] likes load failed:', error);
      return;
    }

    const actorIds = [...new Set(((data ?? []) as Array<{ actor_id: string }>).map((r) => r.actor_id))];
    const profiles = await fetchProfilesByIds(actorIds);
    if (seq !== likesLoadSeq) return;

    if (actorIds.length === 0) {
      likesArea.replaceChildren(el('div', 'notice', 'No likes yet'));
      return;
    }

    const grid = el('div', 'grid');
    for (const id of actorIds) {
      const p = profiles.get(id) ?? null;
      const card = el('div', 'like-card');
      card.appendChild(makeAvatar(p, 64));
      card.appendChild(el('div', 'like-name', displayName(p)));
      const role = p?.role_primary?.trim();
      if (role) card.appendChild(el('div', 'like-role', role));
      if (p) card.addEventListener('click', () => openDetail(p, 'likes'));
      grid.appendChild(card);
    }
    likesArea.replaceChildren(grid);
  }

  // ============================================================================
  // Full profile view
  // ============================================================================

  let detailOrigin: 'swipe' | 'likes' = 'swipe';

  /**
   * Shows a profile in full via the shared profile view. From the swipe card it keeps the
   * ✕ / ♥ buttons (they swipe this same profile); from LIKES YOU it only has Back.
   */
  function openDetail(p: MatchProfile, from: 'swipe' | 'likes'): void {
    detailOrigin = from;
    let actions: HTMLElement[] | undefined;
    if (from === 'swipe') {
      const pass = el('button', 'action-btn pass', '✕');
      pass.type = 'button';
      pass.title = 'Pass';
      const like = el('button', 'action-btn like', '♥');
      like.type = 'button';
      like.title = 'Like';
      // Same swipe as the card's buttons (this profile is the current card).
      pass.addEventListener('click', () => {
        closeDetail();
        void swipe('pass');
      });
      like.addEventListener('click', () => {
        closeDetail();
        void swipe('like');
      });
      actions = [pass, like];
    }

    showProfileView(p, closeDetail, { container: detailView, actions });
    tabs.classList.add('hidden');
    swipeView.classList.add('hidden');
    likesView.classList.add('hidden');
    detailView.classList.remove('hidden');
  }

  /** Back to where the profile was opened from (no reload). */
  function closeDetail(): void {
    detailView.classList.add('hidden');
    detailView.replaceChildren();
    tabs.classList.remove('hidden');
    swipeView.classList.toggle('hidden', detailOrigin !== 'swipe');
    likesView.classList.toggle('hidden', detailOrigin !== 'likes');
  }

  // ============================================================================
  // Session
  // ============================================================================

  function showSignedOut(): void {
    currentUserId = null;
    tabs.classList.add('hidden');
    swipeView.classList.add('hidden');
    likesView.classList.add('hidden');
    detailView.classList.add('hidden');
    detailView.replaceChildren();
    signedOutNotice.classList.remove('hidden');
  }

  function startSignedIn(userId: string): void {
    if (currentUserId === userId) return;
    currentUserId = userId;
    signedOutNotice.classList.add('hidden');
    tabs.classList.remove('hidden');
    selectTab('swipe');
    void loadCandidates();
  }

  async function checkSession(): Promise<void> {
    const { data } = await supabase.auth.getSession();
    if (data.session) startSignedIn(data.session.user.id);
    else showSignedOut();
  }

  // If the user signs in (or out) in the Chat window, pick it up when this window is focused.
  const onWindowFocus = () => void checkSession();
  window.addEventListener('focus', onWindowFocus);

  void checkSession();

  // ============================================================================
  // Unmount
  // ============================================================================

  return () => {
    window.removeEventListener('focus', onWindowFocus);
    style.remove();
    root.remove();
  };
}
