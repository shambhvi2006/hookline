// The "Share my result" box: an optional message from the player. Without one, the card goes
// in the post's results thread (a reply to the stickied comment); with one, it becomes a
// top-level comment (message + card). Either way it is posted as the player, only from here.

import { FONT } from './theme';

const NOTE_MAX = 280; // same cap as the server (shared/service/share.ts)
const CSS_FONT = FONT.replace(/"/g, "'");
const btnCss = (bg: string, color: string): string =>
  `font:800 15px ${CSS_FONT};padding:12px 16px;border-radius:10px;border:0;background:${bg};color:${color};min-height:44px;cursor:pointer`;

/** Resolves to the message ('' = none), or null if the player cancelled. */
export const askShareNote = (): Promise<string | null> =>
  new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;background:rgba(4,6,15,.72);display:flex;align-items:center;justify-content:center;z-index:10;padding:16px';
    // keep taps and keys away from the game underneath (Space would make the swinger grab)
    for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keyup'] as const) wrap.addEventListener(ev, (e) => e.stopPropagation());
    const box = document.createElement('div');
    box.style.cssText = `font-family:${CSS_FONT};color:#eef1fa;background:#141a44;border:2px solid #3a4a9c;border-radius:16px;padding:18px;width:100%;max-width:380px;box-sizing:border-box`;
    box.innerHTML = `
      <div style="font-weight:800;font-size:20px;margin-bottom:6px">Share your result</div>
      <div style="color:#a3abc4;font-size:13px;margin-bottom:12px">Posted as you in the results thread. Add a message and it goes in the main comments instead.</div>
      <textarea id="hl-note" maxlength="${NOTE_MAX}" rows="3" placeholder="Add a message (optional)"
        style="width:100%;box-sizing:border-box;resize:none;font:600 16px ${CSS_FONT};padding:12px;border-radius:10px;border:2px solid #3a4a9c;background:#0b0e1c;color:#eef1fa"></textarea>
      <div id="hl-count" style="color:#6f789c;font-size:12px;text-align:right;margin:4px 0 12px">0 / ${NOTE_MAX}</div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button id="hl-cancel" style="${btnCss('#2a2f6a', '#eef1fa')}">Cancel</button>
        <button id="hl-go" style="${btnCss('#ffd84a', '#0b0e1c')}">Share</button>
      </div>`;
    wrap.appendChild(box);
    document.body.appendChild(wrap);
    const note = box.querySelector<HTMLTextAreaElement>('#hl-note')!;
    const count = box.querySelector<HTMLDivElement>('#hl-count')!;
    const go = box.querySelector<HTMLButtonElement>('#hl-go')!;
    const done = (v: string | null): void => {
      wrap.remove();
      resolve(v);
    };
    note.addEventListener('input', () => {
      count.textContent = `${note.value.length} / ${NOTE_MAX}`;
      go.textContent = note.value.trim() ? 'Post comment' : 'Share';
    });
    box.querySelector('#hl-cancel')?.addEventListener('click', () => done(null));
    wrap.addEventListener('click', (e) => e.target === wrap && done(null));
    go.addEventListener('click', () => done(note.value.trim()));
  });
