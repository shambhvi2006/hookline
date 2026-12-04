// The ⚙ menu on the start screen: ghosts, sound and how to play in one place, so the top of
// the screen keeps a single button. A DOM overlay (like the share box): big rows, easy to tap.

import { FONT } from './theme';

const CSS_FONT = FONT.replace(/"/g, "'");

export type SettingsRow =
  | { kind: 'toggle'; icon: string; label: string; on: boolean; set: (on: boolean) => void }
  | { kind: 'action'; icon: string; label: string; run: () => void };

/** Opens the menu; resolves when it closes. */
export const openSettings = (rows: SettingsRow[]): Promise<void> =>
  new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.style.cssText = 'position:fixed;inset:0;background:rgba(4,6,15,.6);display:flex;align-items:flex-start;justify-content:flex-end;z-index:10;padding:64px 12px 12px';
    for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keyup'] as const) wrap.addEventListener(ev, (e) => e.stopPropagation());
    const box = document.createElement('div');
    box.style.cssText = `font-family:${CSS_FONT};color:#eef1fa;background:#141a44;border:2px solid #3a4a9c;border-radius:16px;padding:8px;width:240px;box-sizing:border-box`;
    const close = (): void => {
      wrap.remove();
      document.removeEventListener('keydown', onKey);
      resolve();
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    for (const r of rows) {
      const b = document.createElement('button');
      b.style.cssText = `display:flex;align-items:center;gap:12px;width:100%;min-height:52px;padding:10px 12px;border:0;border-radius:10px;background:transparent;color:#eef1fa;font:800 16px ${CSS_FONT};cursor:pointer;text-align:left`;
      const paint = (): void => {
        const state =
          r.kind === 'toggle'
            ? `<span style="margin-left:auto;padding:4px 10px;border-radius:999px;font-size:13px;background:${r.on ? '#2fe0b0' : '#2a2f6a'};color:${r.on ? '#0b0e1c' : '#a3abc4'}">${r.on ? 'ON' : 'OFF'}</span>`
            : '';
        b.innerHTML = `<span style="width:24px;text-align:center;font-size:20px">${r.icon}</span><span>${r.label}</span>${state}`;
      };
      paint();
      b.addEventListener('click', () => {
        if (r.kind === 'toggle') {
          r.on = !r.on;
          r.set(r.on);
          paint();
        } else {
          close();
          r.run();
        }
      });
      box.appendChild(b);
    }
    wrap.appendChild(box);
    wrap.addEventListener('click', (e) => e.target === wrap && close());
    document.body.appendChild(wrap);
  });
