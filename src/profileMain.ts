import { getCurrentWindow } from '@tauri-apps/api/window';
import { supabase } from './supabase';

// ============================================================================
// Types & constants
// ============================================================================

type ProfileRow = Record<string, unknown> & { id: string };

type FieldKind = 'text' | 'number' | 'textarea' | 'tags';

interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  placeholder?: string;
}

/** Editable fields, in display order. is_verified / is_invisible are intentionally absent. */
const FIELDS: FieldDef[] = [
  { key: 'full_name', label: 'Username', kind: 'text' },
  { key: 'pronoun', label: 'Pronoun', kind: 'text', placeholder: 'she/her, he/him, they/them...' },
  { key: 'age', label: 'Age', kind: 'number' },
  { key: 'mbti', label: 'MBTI', kind: 'text', placeholder: 'INTJ' },
  { key: 'school', label: 'School', kind: 'text' },
  { key: 'company', label: 'Company', kind: 'text' },
  { key: 'role_primary', label: 'Role Primary', kind: 'text' },
  { key: 'role_secondary', label: 'Role Secondary', kind: 'text' },
  { key: 'bio', label: 'About Me', kind: 'textarea' },
  { key: 'looking_for', label: 'Looking For', kind: 'textarea' },
  { key: 'tags', label: 'Skills & Tags', kind: 'tags' },
];

const PROFILE_COLUMNS = ['id', 'avatar_url', ...FIELDS.map((f) => f.key)].join(', ');

const AVATAR_BUCKET = 'avatars';
const CROP_BOX = 280; // crop container size (px)
const CROP_CIRCLE = 220; // circle diameter (px)
const AVATAR_OUTPUT_MAX = 512; // exported JPEG size (px)

const appWindow = getCurrentWindow();

// ============================================================================
// Styles
// ============================================================================

/**
 * Mounts the profile view into `container` (used by the shared social window).
 * Returns an unmount function that removes its DOM, stylesheet and listeners.
 */
export function mountProfile(container: HTMLElement): () => void {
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

    #profile-root { position: absolute; inset: 0; display: flex; flex-direction: column; }
    .header { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px 6px; flex-shrink: 0; }
    .header-title { font-weight: 800; font-size: 16px; letter-spacing: 0.08em; }
    .icon-btn {
      width: 30px; height: 30px; border: none; border-radius: var(--radius);
      background: transparent; color: var(--text-dim);
    }
    .icon-btn:hover { background: var(--surface); color: var(--text); }
    .notice { margin: auto; padding: 24px; text-align: center; color: var(--text-dim); }

    .scroll { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 16px 16px; }

    /* Avatar */
    .avatar-section { display: flex; flex-direction: column; align-items: center; gap: 6px; margin-bottom: 14px; }
    .avatar {
      flex-shrink: 0; border-radius: 50%; overflow: hidden;
      display: flex; align-items: center; justify-content: center;
      background: var(--border); color: var(--text); font-weight: 700;
    }
    .avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .link-btn {
      border: none; background: none; padding: 2px 4px;
      color: var(--text); font-size: 11px; font-weight: 800; letter-spacing: 0.08em;
      text-decoration: underline; text-underline-offset: 3px;
    }
    .link-btn:hover:not(:disabled) { color: var(--accent); }
    .avatar-status { min-height: 16px; font-size: 12px; color: var(--text-dim); text-align: center; }
    .avatar-status.error { color: var(--red); }

    /* Crop */
    .crop-panel { display: flex; flex-direction: column; align-items: center; gap: 10px; margin-bottom: 14px; }
    .crop-box {
      position: relative; overflow: hidden; touch-action: none; cursor: grab;
      border-radius: var(--radius); background: #000;
    }
    .crop-box.dragging { cursor: grabbing; }
    .crop-box img {
      position: absolute; left: 0; top: 0; max-width: none;
      user-select: none; -webkit-user-drag: none; pointer-events: none;
    }
    .crop-circle {
      position: absolute; border-radius: 50%; pointer-events: none;
      box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.6);
      outline: 2px solid rgba(255, 255, 255, 0.85);
    }
    .crop-hint { font-size: 11px; color: var(--text-dim); }
    .crop-actions { display: flex; gap: 8px; }

    /* Form */
    .field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; }
    .field-label { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; color: var(--text-dim); text-transform: uppercase; }
    .input {
      width: 100%; padding: 8px 10px;
      border: 1px solid var(--border); border-radius: var(--radius); outline: none;
      background: var(--surface); color: var(--text); font-size: 13px;
    }
    .input:focus { border-color: #555; }
    .input::placeholder { color: var(--text-dim); }
    textarea.input { min-height: 72px; resize: vertical; }
    .chip-row { display: flex; flex-wrap: wrap; gap: 6px; }
    .chip-row:empty { display: none; }
    .chip {
      padding: 2px 8px; border: 1px solid var(--border); border-radius: var(--radius);
      color: var(--text-dim); font-size: 11px; cursor: pointer;
    }
    .chip:hover { border-color: var(--red); color: var(--red); }

    /* Buttons + save */
    .btn {
      padding: 8px 16px; border-radius: var(--radius);
      font-size: 12px; font-weight: 800; letter-spacing: 0.06em;
    }
    .btn-primary { border: none; background: var(--accent); color: var(--bg); }
    .btn-outline { border: 1px solid var(--border); background: transparent; color: var(--text); }
    .btn-outline:hover:not(:disabled) { border-color: #555; }
    .save-bar {
      flex-shrink: 0; display: flex; align-items: center; gap: 10px;
      padding: 10px 16px 12px; border-top: 1px solid var(--border);
    }
    .save-bar .btn-primary { flex-shrink: 0; min-width: 96px; }
    .save-status { flex: 1; min-width: 0; font-size: 12px; color: var(--text-dim); }
    .save-status.ok { color: var(--text); }
    .save-status.error { color: var(--red); }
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

  function makeAvatar(name: string, avatarUrl: string | null, size: number): HTMLDivElement {
    const box = el('div', 'avatar');
    box.style.width = `${size}px`;
    box.style.height = `${size}px`;
    box.style.fontSize = `${Math.round(size * 0.42)}px`;
    const initial = name.trim().charAt(0).toUpperCase() || '?';
    const url = avatarUrl?.trim();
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

  function setStatus(node: HTMLElement, text: string, kind: '' | 'ok' | 'error' = ''): void {
    node.textContent = text;
    node.classList.toggle('ok', kind === 'ok');
    node.classList.toggle('error', kind === 'error');
  }

  // ============================================================================
  // Layout
  // ============================================================================

  const root = document.createElement('div');
  root.id = 'profile-root';
  container.appendChild(root);

  const header = el('div', 'header');
  header.setAttribute('data-tauri-drag-region', '');
  const closeBtn = el('button', 'icon-btn', '✕');
  closeBtn.type = 'button';
  closeBtn.title = 'Close';
  closeBtn.addEventListener('click', () => void appWindow.hide());
  header.append(el('span', 'header-title', 'MY PROFILE.EXE'), closeBtn);
  header.querySelector('.header-title')?.setAttribute('data-tauri-drag-region', '');

  const scroll = el('div', 'scroll hidden');

  // ---------- Avatar section ----------
  const avatarSection = el('div', 'avatar-section');
  const avatarSlot = el('div');
  const changeBtn = el('button', 'link-btn', 'CHANGE');
  changeBtn.type = 'button';
  const fileInput = el('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/*';
  fileInput.className = 'hidden';
  const avatarStatus = el('div', 'avatar-status');
  avatarSection.append(avatarSlot, changeBtn, fileInput, avatarStatus);

  // ---------- Crop panel ----------
  const cropPanel = el('div', 'crop-panel hidden');
  const cropBox = el('div', 'crop-box');
  cropBox.style.width = `${CROP_BOX}px`;
  cropBox.style.height = `${CROP_BOX}px`;
  const cropImg = el('img');
  cropImg.alt = '';
  cropImg.draggable = false;
  const cropCircle = el('div', 'crop-circle');
  const circleOffset = (CROP_BOX - CROP_CIRCLE) / 2;
  cropCircle.style.width = `${CROP_CIRCLE}px`;
  cropCircle.style.height = `${CROP_CIRCLE}px`;
  cropCircle.style.left = `${circleOffset}px`;
  cropCircle.style.top = `${circleOffset}px`;
  cropBox.append(cropImg, cropCircle);
  const cropActions = el('div', 'crop-actions');
  const cropCancelBtn = el('button', 'btn btn-outline', 'CANCEL');
  cropCancelBtn.type = 'button';
  const cropUseBtn = el('button', 'btn btn-primary', 'USE PHOTO');
  cropUseBtn.type = 'button';
  cropActions.append(cropCancelBtn, cropUseBtn);
  cropPanel.append(cropBox, el('div', 'crop-hint', 'drag to reposition'), cropActions);

  // ---------- Form ----------
  const form = el('form');
  form.id = 'profile-form';
  const inputs = new Map<string, HTMLInputElement | HTMLTextAreaElement>();
  let tagValues: string[] = [];
  const tagChips = el('div', 'chip-row');

  for (const f of FIELDS) {
    const wrap = el('label', 'field');
    wrap.appendChild(el('span', 'field-label', f.label));
    if (f.kind === 'textarea') {
      const ta = el('textarea', 'input');
      ta.maxLength = 2000;
      if (f.placeholder) ta.placeholder = f.placeholder;
      inputs.set(f.key, ta);
      wrap.appendChild(ta);
    } else if (f.kind === 'tags') {
      const tagInput = el('input', 'input');
      tagInput.type = 'text';
      tagInput.placeholder = 'type a skill or tag + Enter';
      tagInput.autocomplete = 'off';
      tagInput.maxLength = 32;
      // Enter adds a chip (and must not submit the form).
      tagInput.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter') return;
        ev.preventDefault();
        const tag = tagInput.value.trim().replace(/^#+/, '');
        if (tag && !tagValues.some((t) => t.toLowerCase() === tag.toLowerCase())) {
          tagValues.push(tag);
          renderTagChips();
        }
        tagInput.value = '';
      });
      wrap.append(tagChips, tagInput);
    } else {
      const input = el('input', 'input');
      input.type = f.kind === 'number' ? 'number' : 'text';
      if (f.kind === 'number') {
        input.min = '0';
        input.max = '150';
        input.step = '1';
      }
      input.autocomplete = 'off';
      if (f.placeholder) input.placeholder = f.placeholder;
      inputs.set(f.key, input);
      wrap.appendChild(input);
    }
    form.appendChild(wrap);
  }

  scroll.append(avatarSection, cropPanel, form);

  const saveBar = el('div', 'save-bar hidden');
  const saveBtn = el('button', 'btn btn-primary', 'SAVE');
  saveBtn.type = 'submit';
  saveBtn.setAttribute('form', 'profile-form');
  const saveStatus = el('div', 'save-status');
  saveBar.append(saveBtn, saveStatus);

  const notice = el('div', 'notice', 'Loading...');

  root.append(header, notice, scroll, saveBar);

  function renderTagChips(): void {
    tagChips.replaceChildren();
    for (const tag of tagValues) {
      const chip = el('span', 'chip', `${tag} ✕`);
      chip.title = 'Remove';
      chip.addEventListener('click', () => {
        tagValues = tagValues.filter((t) => t !== tag);
        renderTagChips();
      });
      tagChips.appendChild(chip);
    }
  }

  // ============================================================================
  // State & loading
  // ============================================================================

  let currentUserId: string | null = null;
  let profile: ProfileRow | null = null;
  /** Remembers whether `looking_for` came back as an array, so it's saved in the same shape. */
  let lookingForIsArray = false;

  function renderAvatar(): void {
    const name = String(profile?.full_name ?? '');
    avatarSlot.replaceChildren(makeAvatar(name, (profile?.avatar_url as string | null) ?? null, 80));
  }

  function populateForm(): void {
    for (const f of FIELDS) {
      if (f.kind === 'tags') continue;
      const input = inputs.get(f.key)!;
      const value = profile?.[f.key];
      if (f.key === 'looking_for' && Array.isArray(value)) {
        lookingForIsArray = true;
        input.value = toStringArray(value).join(', ');
      } else {
        input.value = value === null || value === undefined ? '' : String(value);
      }
    }
    tagValues = toStringArray(profile?.tags);
    renderTagChips();
  }

  async function loadProfile(userId: string): Promise<void> {
    const { data, error } = await supabase.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle();
    if (currentUserId !== userId) return;
    if (error || !data) {
      notice.textContent = error ? `Could not load your profile: ${error.message}` : 'No profile found for this account.';
      notice.classList.remove('hidden');
      console.error('[profile] load failed:', error ?? 'no row');
      return;
    }
    profile = data as unknown as ProfileRow;
    renderAvatar();
    populateForm();
    notice.classList.add('hidden');
    scroll.classList.remove('hidden');
    saveBar.classList.remove('hidden');
  }

  // ============================================================================
  // Save
  // ============================================================================

  function collectPayload(): { payload: Record<string, unknown> } | { error: string } {
    const payload: Record<string, unknown> = {};
    for (const f of FIELDS) {
      if (f.kind === 'tags') {
        payload[f.key] = tagValues;
        continue;
      }
      const raw = inputs.get(f.key)!.value.trim();
      if (f.kind === 'number') {
        if (raw === '') payload[f.key] = null;
        else {
          const n = Number(raw);
          if (!Number.isInteger(n) || n < 0 || n > 150) return { error: `${f.label} must be a whole number.` };
          payload[f.key] = n;
        }
      } else if (f.key === 'looking_for' && lookingForIsArray) {
        payload[f.key] = raw ? raw.split(/[,\n]/).map((s) => s.trim()).filter(Boolean) : [];
      } else {
        payload[f.key] = raw === '' ? null : raw;
      }
    }
    return { payload };
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    if (!currentUserId) return;
    const collected = collectPayload();
    if ('error' in collected) {
      setStatus(saveStatus, collected.error, 'error');
      return;
    }

    saveBtn.disabled = true;
    setStatus(saveStatus, 'Saving...');
    // `.select('id')` so an update silently blocked by RLS (0 rows changed) shows as a failure.
    const { data, error } = await supabase
      .from('profiles')
      .update(collected.payload)
      .eq('id', currentUserId)
      .select('id');
    saveBtn.disabled = false;

    if (error || !data || data.length === 0) {
      setStatus(saveStatus, error ? `Save failed: ${error.message}` : 'Save failed: not permitted.', 'error');
      console.error('[profile] save failed:', error ?? 'no rows updated');
      return;
    }
    profile = { ...(profile ?? { id: currentUserId }), ...collected.payload };
    renderAvatar();
    setStatus(saveStatus, 'Saved!', 'ok');
  });

  // ============================================================================
  // Avatar: pick -> crop -> upload
  // ============================================================================

  let cropObjectUrl: string | null = null;
  let imgNaturalW = 0;
  let imgNaturalH = 0;
  let imgScale = 1;
  let imgX = 0;
  let imgY = 0;

  /** Keeps the image covering the whole circle. */
  function clampImagePosition(): void {
    const dw = imgNaturalW * imgScale;
    const dh = imgNaturalH * imgScale;
    imgX = Math.min(circleOffset, Math.max(circleOffset + CROP_CIRCLE - dw, imgX));
    imgY = Math.min(circleOffset, Math.max(circleOffset + CROP_CIRCLE - dh, imgY));
    cropImg.style.transform = `translate(${imgX}px, ${imgY}px)`;
  }

  function closeCrop(): void {
    cropPanel.classList.add('hidden');
    changeBtn.disabled = false;
    cropImg.removeAttribute('src');
    if (cropObjectUrl) {
      URL.revokeObjectURL(cropObjectUrl);
      cropObjectUrl = null;
    }
    fileInput.value = '';
  }

  changeBtn.addEventListener('click', () => fileInput.click());

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setStatus(avatarStatus, 'Please choose an image file.', 'error');
      fileInput.value = '';
      return;
    }
    setStatus(avatarStatus, '');
    if (cropObjectUrl) URL.revokeObjectURL(cropObjectUrl);
    cropObjectUrl = URL.createObjectURL(file);
    cropImg.onload = () => {
      imgNaturalW = cropImg.naturalWidth;
      imgNaturalH = cropImg.naturalHeight;
      // Scale so the image fills the whole container, then center it.
      imgScale = Math.max(CROP_BOX / imgNaturalW, CROP_BOX / imgNaturalH);
      cropImg.style.width = `${imgNaturalW * imgScale}px`;
      cropImg.style.height = `${imgNaturalH * imgScale}px`;
      imgX = (CROP_BOX - imgNaturalW * imgScale) / 2;
      imgY = (CROP_BOX - imgNaturalH * imgScale) / 2;
      clampImagePosition();
      cropPanel.classList.remove('hidden');
      changeBtn.disabled = true;
      cropUseBtn.disabled = false;
    };
    cropImg.onerror = () => {
      setStatus(avatarStatus, 'Could not read that image.', 'error');
      closeCrop();
    };
    cropImg.src = cropObjectUrl;
  });

  // Drag the image behind the fixed circle.
  let dragStart: { px: number; py: number; x: number; y: number } | null = null;
  cropBox.addEventListener('pointerdown', (ev) => {
    dragStart = { px: ev.clientX, py: ev.clientY, x: imgX, y: imgY };
    cropBox.setPointerCapture(ev.pointerId);
    cropBox.classList.add('dragging');
  });
  cropBox.addEventListener('pointermove', (ev) => {
    if (!dragStart) return;
    imgX = dragStart.x + (ev.clientX - dragStart.px);
    imgY = dragStart.y + (ev.clientY - dragStart.py);
    clampImagePosition();
  });
  const endDrag = (ev: PointerEvent) => {
    if (!dragStart) return;
    dragStart = null;
    cropBox.classList.remove('dragging');
    if (cropBox.hasPointerCapture(ev.pointerId)) cropBox.releasePointerCapture(ev.pointerId);
  };
  cropBox.addEventListener('pointerup', endDrag);
  cropBox.addEventListener('pointercancel', endDrag);

  cropCancelBtn.addEventListener('click', closeCrop);

  /** Crops the area under the circle into a square JPEG (JPEG has no transparency; avatars render circular). */
  function exportCroppedJpeg(): Promise<Blob> {
    const srcX = (circleOffset - imgX) / imgScale;
    const srcY = (circleOffset - imgY) / imgScale;
    const srcSize = CROP_CIRCLE / imgScale;
    const out = Math.max(1, Math.min(AVATAR_OUTPUT_MAX, Math.round(srcSize)));
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) return Promise.reject(new Error('Canvas not available'));
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, out, out);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cropImg, srcX, srcY, srcSize, srcSize, 0, 0, out, out);
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Could not encode JPEG'))), 'image/jpeg', 0.9);
    });
  }

  cropUseBtn.addEventListener('click', async () => {
    if (!currentUserId) return;
    const uid = currentUserId;
    cropUseBtn.disabled = true;
    cropCancelBtn.disabled = true;
    setStatus(avatarStatus, 'Uploading...');

    try {
      const blob = await exportCroppedJpeg();
      const path = `${uid}/avatar.jpg`;
      const upload = await supabase.storage
        .from(AVATAR_BUCKET)
        .upload(path, blob, { upsert: true, contentType: 'image/jpeg', cacheControl: '3600' });
      if (upload.error) throw new Error(`Upload failed: ${upload.error.message}`);

      // Same path every time, so add a version query to get past cached copies of the old photo.
      const { publicUrl } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data;
      const versionedUrl = `${publicUrl}?v=${Date.now()}`;

      const { data, error } = await supabase
        .from('profiles')
        .update({ avatar_url: versionedUrl })
        .eq('id', uid)
        .select('id');
      if (error || !data || data.length === 0) {
        throw new Error(`Photo uploaded, but saving it to your profile failed: ${error?.message ?? 'not permitted'}`);
      }

      profile = { ...(profile ?? { id: uid }), avatar_url: versionedUrl };
      renderAvatar();
      setStatus(avatarStatus, 'Photo updated!', 'ok');
      closeCrop();
    } catch (err) {
      setStatus(avatarStatus, err instanceof Error ? err.message : String(err), 'error');
      console.error('[profile] avatar update failed:', err);
      cropUseBtn.disabled = false;
    } finally {
      cropCancelBtn.disabled = false;
    }
  });

  // ============================================================================
  // Session
  // ============================================================================

  function showSignedOut(): void {
    currentUserId = null;
    profile = null;
    closeCrop();
    scroll.classList.add('hidden');
    saveBar.classList.add('hidden');
    notice.textContent = 'Please sign in via the Chat window first';
    notice.classList.remove('hidden');
  }

  async function checkSession(): Promise<void> {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      showSignedOut();
      return;
    }
    const uid = data.session.user.id;
    if (currentUserId === uid) return; // already loaded; don't overwrite unsaved edits
    currentUserId = uid;
    setStatus(saveStatus, '');
    setStatus(avatarStatus, '');
    notice.textContent = 'Loading...';
    notice.classList.remove('hidden');
    await loadProfile(uid);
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
    closeCrop(); // frees the picked photo (object URL)
    style.remove();
    root.remove();
  };
}
