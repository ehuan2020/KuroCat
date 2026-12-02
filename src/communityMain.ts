import { getCurrentWindow } from '@tauri-apps/api/window';
import { FULL_PROFILE_COLUMNS, showProfileView, type FullProfile } from './profileView';
import { supabase } from './supabase';

// ============================================================================
// Types & constants
// ============================================================================

interface MemberProfile {
  id: string;
  full_name: string | null;
  avatar_url: string | null;
  role_primary: string | null;
}

interface CommunityPost {
  id: string;
  author_id: string;
  body: string;
  tags: unknown;
  created_at: string;
  image_url: string | null;
}

interface PostView {
  post: CommunityPost;
  author: MemberProfile | null;
  likeCount: number;
  likedByMe: boolean;
  commentCount: number | null;
}

interface PostComment {
  id: string;
  authorId: string | null;
  author: MemberProfile | null;
  body: string;
  created_at: string;
}

/** A row returned by one of the database functions (exact column names may vary). */
type Row = Record<string, unknown>;

type TabName = 'feed' | 'hot' | 'members';

const PROFILE_COLUMNS = 'id, full_name, avatar_url, role_primary';
const FEED_LIMIT = 20;

const appWindow = getCurrentWindow();

// ============================================================================
// Styles
// ============================================================================

/**
 * Mounts the community view into `container` (used by the shared social window).
 * Returns an unmount function that removes its DOM, stylesheet and listeners.
 */
export function mountCommunity(container: HTMLElement): () => void {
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
    button, input, textarea { font: inherit; color: inherit; }
    button { cursor: pointer; }
    button:disabled { cursor: default; opacity: 0.5; }
    .hidden { display: none !important; }
    ::-webkit-scrollbar { width: 6px; }
    ::-webkit-scrollbar-thumb { background: var(--border); border-radius: 3px; }

    #community-root { position: absolute; inset: 0; display: flex; flex-direction: column; }

    /* Header + tabs */
    .header { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px 6px; }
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

    .view { flex: 1; min-height: 0; overflow-y: auto; padding: 0 12px 12px; }
    .notice { padding: 24px; text-align: center; color: var(--text-dim); }
    .error-line { min-height: 0; padding: 2px 2px 6px; font-size: 12px; color: var(--red); }
    .error-line:empty { display: none; }

    /* Avatars & chips */
    .avatar {
      flex-shrink: 0; border-radius: 50%; overflow: hidden;
      display: flex; align-items: center; justify-content: center;
      background: var(--border); color: var(--text); font-weight: 700;
    }
    .avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip {
      padding: 2px 8px; border: 1px solid var(--border); border-radius: var(--radius);
      color: var(--text-dim); font-size: 11px;
    }
    .chip.removable { cursor: pointer; }
    .chip.removable:hover { border-color: var(--red); color: var(--red); }
    .role-tag {
      padding: 1px 8px; border-radius: var(--radius);
      background: var(--accent); color: var(--bg); font-size: 10px; font-weight: 700;
    }

    /* Composer */
    .composer {
      display: flex; gap: 10px; padding: 12px; margin-bottom: 10px;
      border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface);
    }
    .composer-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
    .composer textarea {
      width: 100%; min-height: 64px; resize: vertical; padding: 8px 10px;
      border: 1px solid var(--border); border-radius: var(--radius); outline: none;
      background: var(--bg); color: var(--text); font-size: 13px;
    }
    .composer textarea:focus, .tag-input:focus { border-color: #555; }
    .composer-bottom { display: flex; align-items: center; gap: 8px; }
    .tag-input {
      flex: 1; min-width: 0; padding: 6px 10px;
      border: 1px solid var(--border); border-radius: var(--radius); outline: none;
      background: var(--bg); color: var(--text); font-size: 12px;
    }
    .tag-input::placeholder, .composer textarea::placeholder { color: var(--text-dim); }
    .attach-btn {
      flex-shrink: 0; width: 32px; height: 30px; padding: 0;
      border: 1px solid var(--border); border-radius: var(--radius);
      background: var(--bg); font-size: 15px; line-height: 1;
    }
    .attach-btn:hover:not(:disabled) { border-color: #555; }
    .attach-preview { position: relative; align-self: flex-start; }
    .attach-preview img {
      display: block; max-width: 96px; max-height: 96px; border-radius: 8px;
      border: 1px solid var(--border); object-fit: cover;
    }
    .attach-remove {
      position: absolute; top: -7px; right: -7px; width: 20px; height: 20px; padding: 0;
      border: 1px solid var(--border); border-radius: 50%;
      background: var(--surface); color: var(--text); font-size: 11px; line-height: 1;
    }
    .attach-remove:hover:not(:disabled) { border-color: var(--red); color: var(--red); }
    .post-btn {
      padding: 7px 16px; border: none; border-radius: var(--radius);
      background: var(--accent); color: var(--bg); font-size: 12px; font-weight: 800; letter-spacing: 0.06em;
    }

    /* Post cards */
    .post {
      display: flex; flex-direction: column; gap: 8px; padding: 12px; margin-bottom: 10px;
      border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface);
    }
    .post-head { display: flex; align-items: center; gap: 8px; }
    .post-meta { flex: 1; min-width: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .post-author { font-weight: 700; font-size: 13px; }
    .post-time { color: var(--text-dim); font-size: 11px; margin-left: auto; flex-shrink: 0; }
    .post-body { font-size: 13.5px; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
    .post-actions { display: flex; align-items: center; gap: 14px; color: var(--text-dim); font-size: 12px; }
    .like-btn {
      display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px;
      border: 1px solid var(--border); border-radius: var(--radius);
      background: transparent; color: var(--text-dim); font-size: 12px;
    }
    .like-btn:hover:not(:disabled) { border-color: var(--red); }
    .like-btn.liked { color: var(--red); border-color: var(--red); }

    /* Members */
    .members-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .member {
      display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 6px;
      border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); text-align: center;
    }
    .member-name, .member-role { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .member-name { font-weight: 700; font-size: 12.5px; }
    .member-role { color: var(--text-dim); font-size: 11px; }
    .member.clickable { cursor: pointer; }
    .member.clickable:hover, .member.clickable:focus-visible { border-color: #555; outline: none; }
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

  function displayName(p: MemberProfile | null): string {
    return p?.full_name?.trim() || 'Unknown';
  }

  /** Circular avatar: profile photo (http/https only), or the name's first letter. */
  function makeAvatar(p: MemberProfile | null, size: number): HTMLDivElement {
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

  /** "now", "5m", "3h", "2d", then a short date. */
  function timeAgo(iso: string): string {
    const t = new Date(iso).getTime();
    if (Number.isNaN(t)) return '';
    const mins = Math.floor((Date.now() - t) / 60_000);
    if (mins < 1) return 'now';
    if (mins < 60) return `${mins}m`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days}d`;
    return new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' });
  }

  async function fetchProfilesByIds(ids: string[]): Promise<Map<string, MemberProfile>> {
    const map = new Map<string, MemberProfile>();
    if (ids.length === 0) return map;
    const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).in('id', ids);
    if (error) {
      console.error('[community] profiles load failed:', error);
      return map;
    }
    for (const p of (data ?? []) as MemberProfile[]) map.set(p.id, p);
    return map;
  }

  // ============================================================================
  // Layout
  // ============================================================================

  const root = document.createElement('div');
  root.id = 'community-root';
  container.appendChild(root);

  const header = el('div', 'header');
  header.setAttribute('data-tauri-drag-region', '');
  const closeBtn = el('button', 'icon-btn', '✕');
  closeBtn.type = 'button';
  closeBtn.title = 'Close';
  closeBtn.addEventListener('click', () => void appWindow.hide());
  header.append(el('span', 'header-title', 'COMMUNITY.EXE'), closeBtn);
  header.querySelector('.header-title')?.setAttribute('data-tauri-drag-region', '');

  const tabs = el('div', 'tabs');
  const tabButtons: Record<TabName, HTMLButtonElement> = {
    feed: el('button', 'tab active', 'FEED'),
    hot: el('button', 'tab', 'HOT'),
    members: el('button', 'tab', 'MEMBERS'),
  };
  for (const b of Object.values(tabButtons)) b.type = 'button';
  tabs.append(tabButtons.feed, tabButtons.hot, tabButtons.members);

  // ---------- Composer (FEED tab) ----------
  const composer = el('form', 'composer');
  const composerAvatarSlot = el('div');
  const composerMain = el('div', 'composer-main');
  const bodyInput = el('textarea');
  bodyInput.placeholder = 'share something with the community...';
  bodyInput.maxLength = 2000;
  const draftTagsRow = el('div', 'chip-row');
  const composerBottom = el('div', 'composer-bottom');
  const tagInput = el('input', 'tag-input');
  tagInput.type = 'text';
  tagInput.placeholder = 'add a tag + Enter';
  tagInput.autocomplete = 'off';
  tagInput.maxLength = 32;
  const postBtn = el('button', 'post-btn', 'POST');
  postBtn.type = 'submit';
  const composerError = el('div', 'error-line');
  // Image attachment: hidden file input (WebView2 shows the native OS picker) + thumbnail preview.
  const imageInput = el('input');
  imageInput.type = 'file';
  imageInput.accept = '.jpg,.jpeg,.png,.gif,.webp,image/jpeg,image/png,image/gif,image/webp';
  imageInput.style.display = 'none';
  const attachBtn = el('button', 'attach-btn', '🖼');
  attachBtn.type = 'button';
  attachBtn.title = 'Attach an image';
  attachBtn.setAttribute('aria-label', 'Attach an image');
  const attachPreview = el('div', 'attach-preview hidden');
  const attachThumb = el('img');
  attachThumb.alt = 'Attached image';
  const attachRemove = el('button', 'attach-remove', '✕');
  attachRemove.type = 'button';
  attachRemove.title = 'Remove image';
  attachRemove.setAttribute('aria-label', 'Remove image');
  attachPreview.append(attachThumb, attachRemove);
  composerBottom.append(attachBtn, imageInput, tagInput, postBtn);
  composerMain.append(bodyInput, draftTagsRow, attachPreview, composerBottom, composerError);
  composer.append(composerAvatarSlot, composerMain);

  // ---------- Views ----------
  const feedView = el('div', 'view');
  const feedError = el('div', 'error-line');
  const feedList = el('div');
  feedView.append(composer, feedError, feedList);

  const hotView = el('div', 'view hidden');
  const hotError = el('div', 'error-line');
  const hotList = el('div');
  hotView.append(hotError, hotList);

  const membersView = el('div', 'view hidden');
  const membersError = el('div', 'error-line');
  const membersList = el('div');
  membersView.append(membersError, membersList);

  // Full profile of a member (opened from a Members card; shared view with the Match tab)
  const memberDetailView = el('div', 'pv-host hidden');

  const signedOutNotice = el('div', 'notice hidden', 'Please sign in via the Chat window first');

  root.append(header, tabs, feedView, hotView, membersView, memberDetailView, signedOutNotice);

  const views: Record<TabName, HTMLDivElement> = { feed: feedView, hot: hotView, members: membersView };

  function selectTab(name: TabName): void {
    hideMemberProfile();
    for (const key of Object.keys(views) as TabName[]) {
      tabButtons[key].classList.toggle('active', key === name);
      views[key].classList.toggle('hidden', key !== name);
    }
    if (name === 'feed') void loadFeed();
    else if (name === 'hot') void loadHot();
    else void loadMembers();
  }
  tabButtons.feed.addEventListener('click', () => selectTab('feed'));
  tabButtons.hot.addEventListener('click', () => selectTab('hot'));
  tabButtons.members.addEventListener('click', () => selectTab('members'));

  // ============================================================================
  // State
  // ============================================================================

  let currentUserId: string | null = null;
  let myProfile: MemberProfile | null = null;
  let draftTags: string[] = [];

  // ============================================================================
  // Composer
  // ============================================================================

  function renderDraftTags(): void {
    draftTagsRow.replaceChildren();
    for (const tag of draftTags) {
      const chip = el('span', 'chip removable', `#${tag} ✕`);
      chip.title = 'Remove tag';
      chip.addEventListener('click', () => {
        draftTags = draftTags.filter((t) => t !== tag);
        renderDraftTags();
      });
      draftTagsRow.appendChild(chip);
    }
  }

  // Enter in the tag field adds a tag (and must not submit the post).
  tagInput.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    const tag = tagInput.value.trim().replace(/^#+/, '');
    if (tag && !draftTags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
      draftTags.push(tag);
      renderDraftTags();
    }
    tagInput.value = '';
  });

  // ---------- Image attachment ----------
  const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp']);
  const IMAGE_BUCKET = 'post-images';
  let attachedImage: { file: File; ext: string } | null = null;
  let attachThumbUrl: string | null = null;

  function imageExt(file: File): string | null {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    return IMAGE_EXTS.has(ext) ? ext : null;
  }

  function clearAttachedImage(): void {
    attachedImage = null;
    if (attachThumbUrl) URL.revokeObjectURL(attachThumbUrl);
    attachThumbUrl = null;
    attachThumb.removeAttribute('src');
    attachPreview.classList.add('hidden');
    imageInput.value = '';
  }

  attachBtn.addEventListener('click', () => imageInput.click());
  attachRemove.addEventListener('click', () => clearAttachedImage());
  imageInput.addEventListener('change', () => {
    const file = imageInput.files?.[0];
    imageInput.value = ''; // so picking the same file again still fires `change`
    if (!file) return;
    const ext = imageExt(file);
    if (!ext) {
      composerError.textContent = 'Please choose a JPG, PNG, GIF or WEBP image.';
      return;
    }
    composerError.textContent = '';
    clearAttachedImage();
    attachedImage = { file, ext };
    attachThumbUrl = URL.createObjectURL(file);
    attachThumb.src = attachThumbUrl;
    attachPreview.classList.remove('hidden');
  });

  /** Uploads to community-images/posts/{userId}/{timestamp}.{ext} and returns its public URL. */
  async function uploadPostImage(userId: string, image: { file: File; ext: string }): Promise<string> {
    const path = `posts/${userId}/${Date.now()}.${image.ext}`;
    const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, image.file, {
      contentType: image.file.type || `image/${image.ext === 'jpg' ? 'jpeg' : image.ext}`,
      upsert: false,
    });
    if (error) throw error;
    const { data } = supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path);
    if (!data?.publicUrl) throw new Error('no public URL returned');
    return data.publicUrl;
  }

  function setComposerBusy(busy: boolean): void {
    postBtn.disabled = busy;
    postBtn.textContent = busy ? '...' : 'POST';
    attachBtn.disabled = busy;
    attachRemove.disabled = busy;
  }

  composer.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const body = bodyInput.value.trim();
    if (!body || !currentUserId) return;
    composerError.textContent = '';
    setComposerBusy(true);

    // Upload first; if it fails, don't create the post.
    let imageUrl: string | null = null;
    if (attachedImage) {
      try {
        imageUrl = await uploadPostImage(currentUserId, attachedImage);
      } catch (err) {
        setComposerBusy(false);
        const message = err instanceof Error ? err.message : String(err);
        composerError.textContent = `Could not upload image: ${message}`;
        console.error('[community] image upload failed:', err);
        return;
      }
    }

    const { error } = await supabase.rpc('create_community_post', {
      p_body: body,
      p_tags: draftTags,
      p_image_url: imageUrl,
    });
    setComposerBusy(false);

    if (error) {
      composerError.textContent = `Could not post: ${error.message}`;
      console.error('[community] post failed:', error);
      return;
    }
    bodyInput.value = '';
    draftTags = [];
    renderDraftTags();
    clearAttachedImage();
    void loadFeed();
  });

  // ============================================================================
  // Posts (FEED + HOT)
  // ============================================================================

  // ---------- Reading database-function rows (column names may vary) ----------

  function rowStr(row: Row, ...keys: string[]): string | null {
    for (const k of keys) {
      const v = row[k];
      if (typeof v === 'string' && v !== '') return v;
      if (typeof v === 'number') return String(v);
    }
    return null;
  }

  function rowNum(row: Row, ...keys: string[]): number | null {
    for (const k of keys) {
      const v = row[k];
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
    }
    return null;
  }

  function rowBool(row: Row, ...keys: string[]): boolean | null {
    for (const k of keys) {
      const v = row[k];
      if (typeof v === 'boolean') return v;
    }
    return null;
  }

  /** Author info included in a row, either nested (author / profile / profiles) or flat. */
  function rowAuthor(row: Row, authorId: string): MemberProfile | null {
    for (const k of ['author', 'profile', 'profiles']) {
      const nested = row[k];
      if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
        const n = nested as Row;
        return {
          id: rowStr(n, 'id') ?? authorId,
          full_name: rowStr(n, 'full_name', 'name', 'username'),
          avatar_url: rowStr(n, 'avatar_url'),
          role_primary: rowStr(n, 'role_primary', 'role'),
        };
      }
    }
    const name = rowStr(row, 'author_name', 'author_full_name', 'full_name', 'username');
    if (!name) return null;
    return {
      id: authorId,
      full_name: name,
      avatar_url: rowStr(row, 'author_avatar_url', 'avatar_url'),
      role_primary: rowStr(row, 'author_role', 'author_role_primary', 'role_primary'),
    };
  }

  // ---------- get_feed_posts / get_hot_posts rows (positional tuples) ----------

  /** Column order of the rows returned by get_feed_posts and get_hot_posts. */
  const POST_TUPLE_COLUMNS = [
    'id',
    'author_id',
    'author_name',
    'author_role',
    'body',
    'tags',
    'created_at',
    'like_count',
    'comment_count',
    'liked_by_me',
    'image_url',
  ] as const;

  /**
   * Splits the inside of a Postgres composite "(a,b,...)" or array "{a,b,...}" literal into fields.
   * Splits on commas, except commas inside double quotes: Postgres quotes any value containing a
   * comma, quote, space or parenthesis, e.g. a post body like "hi, everyone". Inside quotes, `""`
   * and `\"` are literal quotes.
   */
  function splitPgFields(inner: string): Array<{ text: string; quoted: boolean }> {
    const fields: Array<{ text: string; quoted: boolean }> = [];
    const n = inner.length;
    let i = 0;
    for (;;) {
      let text = '';
      let quoted = false;
      while (i < n && inner[i] !== ',') {
        if (inner[i] === '"') {
          quoted = true;
          i++;
          while (i < n) {
            const ch = inner[i];
            if (ch === '\\' && i + 1 < n) {
              text += inner[i + 1];
              i += 2;
            } else if (ch === '"' && inner[i + 1] === '"') {
              text += '"';
              i += 2;
            } else if (ch === '"') {
              i++;
              break;
            } else {
              text += ch;
              i++;
            }
          }
        } else {
          text += inner[i];
          i++;
        }
      }
      fields.push({ text, quoted });
      if (i >= n) break;
      i++; // skip the comma
    }
    return fields;
  }

  /** "(a,b,...)" -> field values; an empty unquoted field is NULL. */
  function parsePgComposite(text: string): Array<string | null> {
    return splitPgFields(text.trim().slice(1, -1)).map((f) => (f.text === '' && !f.quoted ? null : f.text));
  }

  /** "{a,"b c"}" -> ['a', 'b c']; unquoted NULL entries are dropped. */
  function parsePgArray(text: string): string[] {
    const inner = text.trim().slice(1, -1);
    if (inner === '') return [];
    return splitPgFields(inner)
      .filter((f) => f.quoted || f.text.toUpperCase() !== 'NULL')
      .map((f) => f.text);
  }

  /**
   * One RPC result item -> a row with the named POST_TUPLE_COLUMNS keys. Accepts:
   *  - a composite string "(uuid,uuid,name,...)"
   *  - an array, or an object with numeric keys {"0": ..., "1": ...}, in column order
   *  - an object already keyed by these names
   *  - any of the above wrapped in a single-key object, e.g. {"get_feed_posts": "(...)"}
   */
  function toPostRow(raw: unknown): Row | null {
    let values: unknown[] | null = null;
    if (typeof raw === 'string') {
      const t = raw.trim();
      if (!t.startsWith('(') || !t.endsWith(')')) return null;
      values = parsePgComposite(t);
    } else if (Array.isArray(raw)) {
      values = raw;
    } else if (raw && typeof raw === 'object') {
      const obj = raw as Row;
      const keys = Object.keys(obj);
      if ('0' in obj) {
        values = POST_TUPLE_COLUMNS.map((_, i) => obj[String(i)]);
      } else if (keys.length === 1 && !(POST_TUPLE_COLUMNS as readonly string[]).includes(keys[0])) {
        return toPostRow(obj[keys[0]]);
      } else {
        values = POST_TUPLE_COLUMNS.map((c) => obj[c]);
      }
    }
    if (!values) return null;

    const row: Row = {};
    POST_TUPLE_COLUMNS.forEach((col, i) => {
      row[col] = values![i] ?? null;
    });
    // Values parsed from text arrive as strings: convert to the real types.
    if (typeof row.tags === 'string') row.tags = row.tags.trim().startsWith('{') ? parsePgArray(row.tags) : row.tags;
    if (typeof row.liked_by_me === 'string') row.liked_by_me = ['t', 'true'].includes(row.liked_by_me.toLowerCase());
    return row;
  }

  /** RPC `data` (array, single row, or null) -> list of raw result items. */
  function rpcItems(data: unknown): unknown[] {
    if (Array.isArray(data)) return data;
    return data === null || data === undefined ? [] : [data];
  }

  /** Turns get_feed_posts / get_hot_posts results into post views, fetching any missing authors. */
  async function hydratePosts(items: unknown[]): Promise<PostView[]> {
    const rows = items.map(toPostRow).filter((r): r is Row => r !== null);
    const views = rows.map((row): PostView => {
      const authorId = rowStr(row, 'author_id') ?? '';
      const authorName = rowStr(row, 'author_name');
      return {
        post: {
          id: rowStr(row, 'id') ?? '',
          author_id: authorId,
          body: rowStr(row, 'body') ?? '',
          tags: row.tags,
          created_at: rowStr(row, 'created_at') ?? '',
          image_url: rowStr(row, 'image_url'),
        },
        author: authorName
          ? {
              id: authorId,
              full_name: authorName,
              avatar_url: rowStr(row, 'author_avatar_url', 'avatar_url'),
              role_primary: rowStr(row, 'author_role'),
            }
          : null,
        likeCount: rowNum(row, 'like_count') ?? 0,
        likedByMe: rowBool(row, 'liked_by_me') ?? false,
        commentCount: rowNum(row, 'comment_count'),
      };
    });

    // get_feed_posts / get_hot_posts don't return the author's avatar, so look up authors with no
    // avatar (or no author info at all) in profiles by author_id.
    const missing = [
      ...new Set(views.filter((v) => !v.author?.avatar_url && v.post.author_id).map((v) => v.post.author_id)),
    ];
    if (missing.length) {
      const authors = await fetchProfilesByIds(missing);
      for (const v of views) {
        const profile = authors.get(v.post.author_id);
        if (!profile) continue;
        if (!v.author) v.author = profile;
        else if (!v.author.avatar_url) v.author.avatar_url = profile.avatar_url;
      }
    }
    return views;
  }

  // ---------- Comments ----------

  async function fetchComments(postId: string): Promise<{ comments: PostComment[] } | { error: string }> {
    const { data, error } = await supabase.rpc('get_post_comments', { p_post_id: postId });
    if (error) {
      console.error('[community] comments load failed:', error);
      return { error: error.message };
    }
    const rows = (Array.isArray(data) ? data : []) as Row[];
    const comments = rows.map((row): PostComment => {
      const authorId = rowStr(row, 'author_id', 'user_id');
      return {
        id: rowStr(row, 'id', 'comment_id') ?? '',
        authorId,
        author: rowAuthor(row, authorId ?? ''),
        body: rowStr(row, 'body', 'content') ?? '',
        created_at: rowStr(row, 'created_at') ?? '',
      };
    });
    const missing = [...new Set(comments.filter((c) => !c.author && c.authorId).map((c) => c.authorId!))];
    if (missing.length) {
      const authors = await fetchProfilesByIds(missing);
      for (const c of comments) if (!c.author && c.authorId) c.author = authors.get(c.authorId) ?? null;
    }
    return { comments };
  }

  /** Comment thread under a post: list + "write a comment" box. Built from existing classes. */
  function buildCommentsPanel(view: PostView, onCount: () => void): HTMLDivElement {
    const panel = el('div');
    panel.style.cssText =
      'display:flex;flex-direction:column;gap:8px;padding-top:8px;border-top:1px solid var(--border);';
    const list = el('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
    const error = el('div', 'error-line');
    const form = el('form', 'composer-bottom');
    const input = el('input', 'tag-input');
    input.type = 'text';
    input.placeholder = 'write a comment...';
    input.autocomplete = 'off';
    input.maxLength = 1000;
    const sendBtn = el('button', 'post-btn', 'SEND');
    sendBtn.type = 'submit';
    form.append(input, sendBtn);
    panel.append(list, error, form);

    const load = async () => {
      error.textContent = '';
      if (!list.hasChildNodes()) list.appendChild(el('div', 'post-time', 'Loading...'));
      const res = await fetchComments(view.post.id);
      list.replaceChildren();
      if ('error' in res) {
        error.textContent = `Could not load comments: ${res.error}`;
        return;
      }
      view.commentCount = res.comments.length;
      onCount();
      if (res.comments.length === 0) {
        list.appendChild(el('div', 'post-time', 'No comments yet.'));
        return;
      }
      for (const c of res.comments) {
        const item = el('div');
        item.style.cssText = 'display:flex;flex-direction:column;gap:2px;';
        const head = el('div', 'post-head');
        head.appendChild(makeAvatar(c.author, 20));
        const meta = el('div', 'post-meta');
        meta.appendChild(el('span', 'post-author', displayName(c.author)));
        head.append(meta, el('span', 'post-time', timeAgo(c.created_at)));
        // textContent, never innerHTML: comments are user input
        item.append(head, el('div', 'post-body', c.body));
        list.appendChild(item);
      }
    };

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const body = input.value.trim();
      if (!body) return;
      error.textContent = '';
      sendBtn.disabled = true;
      const { error: addError } = await supabase.rpc('add_post_comment', { p_post_id: view.post.id, p_body: body });
      sendBtn.disabled = false;
      if (addError) {
        error.textContent = `Could not comment: ${addError.message}`;
        console.error('[community] comment failed:', addError);
        return;
      }
      input.value = '';
      await load();
    });

    void load();
    return panel;
  }

  function renderPost(view: PostView): HTMLDivElement {
    const card = el('div', 'post');

    const head = el('div', 'post-head');
    head.appendChild(makeAvatar(view.author, 32));
    const meta = el('div', 'post-meta');
    meta.appendChild(el('span', 'post-author', displayName(view.author)));
    const role = view.author?.role_primary?.trim();
    if (role) meta.appendChild(el('span', 'role-tag', role));
    head.append(meta, el('span', 'post-time', timeAgo(view.post.created_at)));
    card.appendChild(head);

    // textContent, never innerHTML: posts are user input
    card.appendChild(el('div', 'post-body', view.post.body ?? ''));

    const imageUrl = view.post.image_url?.trim();
    if (imageUrl && imageUrl.startsWith('https://')) {
      const img = el('img');
      img.src = imageUrl;
      img.alt = '';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      img.style.cssText = 'display:block;max-width:100%;border-radius:var(--radius);';
      card.appendChild(img);
    }

    const tags = toStringArray(view.post.tags);
    if (tags.length) {
      const row = el('div', 'chip-row');
      for (const t of tags) row.appendChild(el('span', 'chip', `#${t}`));
      card.appendChild(row);
    }

    const actions = el('div', 'post-actions');
    const likeBtn = el('button', 'like-btn');
    likeBtn.type = 'button';
    const paintLike = () => {
      likeBtn.classList.toggle('liked', view.likedByMe);
      likeBtn.textContent = `${view.likedByMe ? '♥' : '♡'} ${view.likeCount}`;
    };
    paintLike();
    likeBtn.addEventListener('click', () => void toggleLike(view, likeBtn, paintLike));
    actions.appendChild(likeBtn);

    // Comment count: click to open/close the thread (loaded via get_post_comments).
    const commentBtn = el('button', 'like-btn');
    commentBtn.type = 'button';
    const paintComments = () => {
      commentBtn.textContent = view.commentCount === null ? '💬' : `💬 ${view.commentCount}`;
    };
    paintComments();
    let commentsPanel: HTMLDivElement | null = null;
    commentBtn.addEventListener('click', () => {
      if (commentsPanel) {
        commentsPanel.remove();
        commentsPanel = null;
        return;
      }
      commentsPanel = buildCommentsPanel(view, paintComments);
      card.appendChild(commentsPanel);
    });
    actions.appendChild(commentBtn);
    card.appendChild(actions);
    return card;
  }

  /** Like / unlike, updating the button straight away and rolling back if the server refuses. */
  async function toggleLike(view: PostView, btn: HTMLButtonElement, repaint: () => void): Promise<void> {
    if (!currentUserId) return;
    const wasLiked = view.likedByMe;
    view.likedByMe = !wasLiked;
    view.likeCount += wasLiked ? -1 : 1;
    repaint();
    btn.disabled = true;

    const { data, error } = await supabase.rpc('toggle_post_like', { p_post_id: view.post.id });
    btn.disabled = false;

    if (error) {
      view.likedByMe = wasLiked;
      view.likeCount += wasLiked ? 1 : -1;
      repaint();
      console.error('[community] like toggle failed:', error);
      window.alert(`Could not ${wasLiked ? 'unlike' : 'like'}: ${error.message}`);
      return;
    }

    // Trust the server's answer if it gives one: a boolean (liked now?) or a row with liked / like_count.
    const result: unknown = Array.isArray(data) ? data[0] : data;
    if (typeof result === 'boolean') {
      if (result !== view.likedByMe) {
        view.likeCount += result ? 1 : -1;
        view.likedByMe = result;
      }
    } else if (result && typeof result === 'object') {
      const r = result as Row;
      const liked = rowBool(r, 'liked', 'is_liked', 'liked_by_me', 'has_liked');
      const count = rowNum(r, 'like_count', 'likes_count', 'count');
      if (liked !== null) view.likedByMe = liked;
      if (count !== null) view.likeCount = count;
    }
    repaint();
  }

  function renderPostList(container: HTMLElement, items: PostView[], emptyText: string): void {
    container.replaceChildren();
    if (items.length === 0) {
      container.appendChild(el('div', 'notice', emptyText));
      return;
    }
    for (const item of items) container.appendChild(renderPost(item));
  }

  let feedSeq = 0;
  async function loadFeed(): Promise<void> {
    if (!currentUserId) return;
    const seq = ++feedSeq;
    feedError.textContent = '';
    if (!feedList.hasChildNodes()) feedList.appendChild(el('div', 'notice', 'Loading...'));

    const { data, error } = await supabase.rpc('get_feed_posts', { p_limit: FEED_LIMIT });
    if (seq !== feedSeq) return;
    if (error) {
      feedList.replaceChildren();
      feedError.textContent = `Could not load posts: ${error.message}`;
      console.error('[community] feed load failed:', error);
      return;
    }
    const items = await hydratePosts(rpcItems(data));
    if (seq !== feedSeq) return;
    renderPostList(feedList, items, 'No posts yet. Be the first!');
  }

  let hotSeq = 0;
  async function loadHot(): Promise<void> {
    if (!currentUserId) return;
    const seq = ++hotSeq;
    hotError.textContent = '';
    if (!hotList.hasChildNodes()) hotList.appendChild(el('div', 'notice', 'Loading...'));

    // Ranking happens in the database; keep the order get_hot_posts returns.
    const { data, error } = await supabase.rpc('get_hot_posts', { p_limit: FEED_LIMIT });
    if (seq !== hotSeq) return;
    if (error) {
      hotList.replaceChildren();
      hotError.textContent = `Could not load posts: ${error.message}`;
      console.error('[community] hot load failed:', error);
      return;
    }
    const items = await hydratePosts(rpcItems(data));
    if (seq !== hotSeq) return;
    renderPostList(hotList, items, 'Nothing hot yet.');
  }

  // ============================================================================
  // Members
  // ============================================================================

  let membersSeq = 0;
  async function loadMembers(): Promise<void> {
    if (!currentUserId) return;
    const seq = ++membersSeq;
    membersError.textContent = '';
    if (!membersList.hasChildNodes()) membersList.appendChild(el('div', 'notice', 'Loading...'));

    const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).order('full_name');
    if (seq !== membersSeq) return;
    if (error) {
      membersList.replaceChildren();
      membersError.textContent = `Could not load members: ${error.message}`;
      console.error('[community] members load failed:', error);
      return;
    }
    const members = (data ?? []) as MemberProfile[];
    membersList.replaceChildren();
    if (members.length === 0) {
      membersList.appendChild(el('div', 'notice', 'No members to show.'));
      return;
    }
    const grid = el('div', 'members-grid');
    for (const m of members) {
      const card = el('div', 'member clickable');
      card.tabIndex = 0;
      card.setAttribute('role', 'button');
      card.title = `View ${displayName(m)}'s profile`;
      card.addEventListener('click', () => void openMemberProfile(m));
      card.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        void openMemberProfile(m);
      });
      card.appendChild(makeAvatar(m, 56));
      card.appendChild(el('div', 'member-name', displayName(m)));
      const role = m.role_primary?.trim();
      if (role) card.appendChild(el('div', 'member-role', role));
      grid.appendChild(card);
    }
    membersList.appendChild(grid);
  }

  // ============================================================================
  // Session
  // ============================================================================

  // ---------- Member full profile ----------

  let memberProfileSeq = 0;

  /** Loads the member's full profile and shows it in place of the Members list (no swipe buttons). */
  async function openMemberProfile(m: MemberProfile): Promise<void> {
    const seq = ++memberProfileSeq;
    membersError.textContent = '';
    const { data, error } = await supabase.from('profiles').select(FULL_PROFILE_COLUMNS).eq('id', m.id).maybeSingle();
    if (seq !== memberProfileSeq || membersView.classList.contains('hidden')) return;
    if (error || !data) {
      membersError.textContent = `Could not load profile: ${error?.message ?? 'not found'}`;
      if (error) console.error('[community] member profile load failed:', error);
      return;
    }
    showProfileView(data as FullProfile, closeMemberProfile, { container: memberDetailView });
    tabs.classList.add('hidden');
    membersView.classList.add('hidden');
    memberDetailView.classList.remove('hidden');
  }

  function hideMemberProfile(): void {
    memberProfileSeq++;
    memberDetailView.classList.add('hidden');
    memberDetailView.replaceChildren();
  }

  /** Back to the Members list (no reload, scroll position kept). */
  function closeMemberProfile(): void {
    hideMemberProfile();
    tabs.classList.remove('hidden');
    membersView.classList.remove('hidden');
  }

  function showSignedOut(): void {
    hideMemberProfile();
    currentUserId = null;
    myProfile = null;
    tabs.classList.add('hidden');
    for (const v of Object.values(views)) v.classList.add('hidden');
    signedOutNotice.classList.remove('hidden');
  }

  async function startSignedIn(userId: string): Promise<void> {
    if (currentUserId === userId) return;
    currentUserId = userId;
    signedOutNotice.classList.add('hidden');
    tabs.classList.remove('hidden');
    composerAvatarSlot.replaceChildren(makeAvatar(null, 32));
    selectTab('feed');

    const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle();
    if (error) console.error('[community] own profile load failed:', error);
    if (currentUserId !== userId) return;
    myProfile = (data as MemberProfile | null) ?? null;
    composerAvatarSlot.replaceChildren(makeAvatar(myProfile, 32));
  }

  async function checkSession(): Promise<void> {
    const { data } = await supabase.auth.getSession();
    if (data.session) void startSignedIn(data.session.user.id);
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
    clearAttachedImage();
    style.remove();
    root.remove();
  };
}
