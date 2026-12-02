// Full profile view shared by the Match tab (swipe card / LIKES YOU) and the Community
// Members tab: avatar, name, pronouns · age · MBTI, role tags, skills & tags, about me,
// looking for, plus a back button. Class names are `pv-` prefixed so they never collide
// with the host view's own styles.

/** Columns the full profile view needs from `profiles`. */
export const FULL_PROFILE_COLUMNS =
  'id, full_name, avatar_url, headline, bio, role_primary, role_secondary, tags, pronoun, age, mbti, looking_for';

export interface FullProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  headline?: string | null;
  bio: string | null;
  role_primary: string | null;
  role_secondary: string | null;
  tags: unknown;
  pronoun: string | null;
  age: number | null;
  mbti: string | null;
  looking_for: unknown;
}

const STYLE_ID = 'profile-view-styles';

// Same look as the original Match profile view. Colors use the host view's variables,
// with fallbacks so the view still renders if a host doesn't define one.
const PROFILE_VIEW_CSS = `
  .pv-host { display: flex; flex-direction: column; flex: 1; min-height: 0; }
  .pv-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 0 12px 12px; }
  .pv-top { display: flex; align-items: center; margin-bottom: 6px; }
  .pv-icon-btn {
    width: 30px; height: 30px; border: none; border-radius: var(--radius, 12px);
    background: transparent; color: var(--text-dim, #888); cursor: pointer;
  }
  .pv-icon-btn:hover { background: var(--surface, #1c1c1e); color: var(--text, #f0f0f0); }
  .pv-card {
    display: flex; flex-direction: column; align-items: center; gap: 8px;
    padding: 16px; border: 1px solid var(--border, #2c2c2e); border-radius: var(--radius, 12px);
    background: var(--surface, #1c1c1e); text-align: center;
  }
  .pv-avatar {
    flex-shrink: 0; border-radius: 50%; overflow: hidden;
    display: flex; align-items: center; justify-content: center;
    width: min(120px, 22vh); height: min(120px, 22vh); font-size: 50px;
    background: var(--border, #2c2c2e); color: var(--text, #f0f0f0); font-weight: 700;
  }
  .pv-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .pv-name { font-size: 20px; font-weight: 800; }
  .pv-meta { color: var(--text-dim, #888); font-size: 13px; }
  .pv-chip-row { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; }
  .pv-section .pv-chip-row { justify-content: flex-start; }
  .pv-role-tag {
    padding: 3px 10px; border-radius: var(--radius, 12px);
    background: var(--accent, #fff); color: var(--bg, #111); font-size: 12px; font-weight: 700;
  }
  .pv-chip {
    padding: 2px 8px; border: 1px solid var(--border, #2c2c2e); border-radius: var(--radius, 12px);
    color: var(--text-dim, #888); font-size: 11px;
  }
  .pv-section {
    margin-top: 10px; padding: 12px;
    border: 1px solid var(--border, #2c2c2e); border-radius: var(--radius, 12px);
    background: var(--surface, #1c1c1e);
  }
  .pv-label {
    margin-bottom: 6px; color: var(--text-dim, #888);
    font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase;
  }
  .pv-text { font-size: 13.5px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
  .pv-actions { display: flex; justify-content: center; gap: 28px; padding: 10px 0 14px; }
  .pv-back-wide {
    padding: 8px 18px; border: 1px solid var(--border, #2c2c2e); border-radius: var(--radius, 12px);
    background: transparent; color: var(--text, #f0f0f0); cursor: pointer;
    font-size: 12px; font-weight: 800; letter-spacing: 0.06em;
  }
  .pv-back-wide:hover { border-color: #555; }

  /* Compact variant (Match tab): small avatar, 8px between sections, back button tucked
     into the card's corner, so the whole profile fits the window without scrolling. */
  .pv-compact .pv-scroll { position: relative; padding: 0 12px 8px; }
  .pv-compact .pv-top { position: absolute; top: 4px; left: 16px; z-index: 1; margin: 0; }
  .pv-compact .pv-card { gap: 4px; padding: 10px 12px; }
  .pv-compact .pv-avatar { width: 72px; height: 72px; font-size: 30px; }
  .pv-compact .pv-name { font-size: 18px; line-height: 1.25; }
  .pv-compact .pv-section { margin-top: 8px; padding: 8px 10px; }
  .pv-compact .pv-label { margin-bottom: 4px; }
  .pv-compact .pv-text { font-size: 13px; line-height: 1.4; }
  .pv-compact .pv-actions { padding: 6px 0 8px; }
`;

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = PROFILE_VIEW_CSS;
  document.head.appendChild(style);
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  if (typeof value === 'string' && value.trim()) return value.split(',').map((s) => s.trim()).filter(Boolean);
  return [];
}

function makeAvatar(p: FullProfile): HTMLDivElement {
  const box = el('div', 'pv-avatar');
  const initial = (p.full_name?.trim() || 'Unknown').charAt(0).toUpperCase() || '?';
  const url = p.avatar_url?.trim();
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

function section(label: string, body: HTMLElement): HTMLDivElement {
  const s = el('div', 'pv-section');
  s.append(el('div', 'pv-label', label), body);
  return s;
}

export interface ProfileViewOptions {
  /** Element the view is rendered into (its children are replaced). */
  container: HTMLElement;
  /**
   * Buttons for the bottom bar (e.g. Match's ✕ / ♥ swipe buttons). When omitted,
   * the bottom bar shows a "← Back" button instead.
   */
  actions?: HTMLElement[];
  /** Tighter layout (72px avatar, 8px section spacing) that fits a short window without scrolling. */
  compact?: boolean;
}

/**
 * Renders `profile` in full into `opts.container`, with a ← back button at the top that
 * calls `onBack`. All profile text is set with textContent (it's user input).
 */
export function showProfileView(profile: FullProfile, onBack: () => void, opts: ProfileViewOptions): void {
  ensureStyles();
  const p = profile;
  const scroll = el('div', 'pv-scroll');

  const top = el('div', 'pv-top');
  const backBtn = el('button', 'pv-icon-btn', '←');
  backBtn.type = 'button';
  backBtn.title = 'Back';
  backBtn.addEventListener('click', onBack);
  top.appendChild(backBtn);
  scroll.appendChild(top);

  const card = el('div', 'pv-card');
  card.appendChild(makeAvatar(p));
  card.appendChild(el('div', 'pv-name', p.full_name?.trim() || 'Unknown'));
  const meta = [p.pronoun?.trim(), p.age !== null && p.age !== undefined ? String(p.age) : '', p.mbti?.trim()]
    .filter((v): v is string => !!v);
  if (meta.length) card.appendChild(el('div', 'pv-meta', meta.join(' · ')));
  const roles = [p.role_primary, p.role_secondary].map((r) => r?.trim()).filter((r): r is string => !!r);
  if (roles.length) {
    const roleRow = el('div', 'pv-chip-row');
    for (const r of roles) roleRow.appendChild(el('span', 'pv-role-tag', r));
    card.appendChild(roleRow);
  }
  scroll.appendChild(card);

  const tagList = toStringArray(p.tags);
  if (tagList.length) {
    const tagRow = el('div', 'pv-chip-row');
    for (const t of tagList) tagRow.appendChild(el('span', 'pv-chip', t));
    scroll.appendChild(section('Skills & Tags', tagRow));
  }
  if (p.bio?.trim()) scroll.appendChild(section('About Me', el('div', 'pv-text', p.bio.trim())));
  const lookingFor = Array.isArray(p.looking_for)
    ? toStringArray(p.looking_for).join(', ')
    : typeof p.looking_for === 'string'
      ? p.looking_for.trim()
      : '';
  if (lookingFor) scroll.appendChild(section('Looking For', el('div', 'pv-text', lookingFor)));

  const bottom = el('div', 'pv-actions');
  if (opts.actions && opts.actions.length) {
    bottom.append(...opts.actions);
  } else {
    const back = el('button', 'pv-back-wide', '← Back');
    back.type = 'button';
    back.addEventListener('click', onBack);
    bottom.appendChild(back);
  }

  opts.container.classList.toggle('pv-compact', !!opts.compact);
  opts.container.replaceChildren(scroll, bottom);
}
