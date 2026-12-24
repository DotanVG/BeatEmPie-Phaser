import { loadNickname, savedMessage, type SubmitResult } from './client.ts';
import { saveCopy } from './copy.ts';
import type { ScoreSave } from './saveState.ts';

const STYLE_ID = 'lb-save-style';
let corner: HTMLElement | null = null;
let cornerTimer: ReturnType<typeof setTimeout> | undefined;

function host(): HTMLElement { return document.getElementById('game-root') ?? document.body; }

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    .lb-save { font-family: 'Trebuchet MS', 'Segoe UI', sans-serif; color: #fff4d6; cursor: auto; }
    .lb-save *, .lb-save button { box-sizing: border-box; cursor: auto; }
    .lb-save button, .lb-save input, button.lb-save { font: inherit; min-height: 44px; border: 2px solid #ffe08a;
      border-radius: 10px; padding: 8px 16px; color: #fff4d6; background: #3a2b6b; }
    .lb-save button:hover, button.lb-save:hover { background: #5a44a0; }
    #lb-save-card { position: absolute; z-index: 35; left: 50%; transform: translateX(-50%);
      width: min(480px, calc(100% - 24px)); padding: 24px 28px; text-align: center;
      border: 4px solid #ffe08a; border-radius: 20px; background: rgba(20,18,58,.97);
      box-shadow: 0 8px 0 #0b0d2b, 0 16px 40px #0b0d2b80; display: grid; gap: 12px; }
    #lb-save-card[data-inline] { position: static; transform: none; width: 100%; padding: 8px 12px; gap: 5px;
      border-width: 2px; border-radius: 12px; box-shadow: none; }
    #lb-save-card[data-inline] h2 { font-size: clamp(15px, 4vh, 23px); }
    #lb-save-card[data-inline] .lb-score, #lb-save-card[data-inline] .lb-pie { display: none; }
    #lb-save-card[data-inline] [data-error]:empty { display: none; }
    #lb-save-card[data-inline] input { min-width: 0; }
    @media (max-height: 520px) and (min-width: 420px) {
      #lb-save-card[data-inline] { grid-template-columns: minmax(0,1fr) auto; align-items: end; column-gap: 8px; }
      #lb-save-card[data-inline] h2, #lb-save-card[data-inline] [data-error] { grid-column: 1 / -1; }
      #lb-save-card[data-inline] footer { gap: 5px; }
      #lb-save-card[data-inline] button { padding-inline: 8px; }
    }
    #lb-save-card[hidden], #lb-save-open[hidden] { display: none; }
    #lb-save-card h2 { margin: 0; font-size: 32px; color: #ffe08a; }
    #lb-save-card .lb-score { margin: 0; font-size: 22px; font-weight: bold; unicode-bidi: isolate; }
    #lb-save-card .lb-pie { width: 64px; height: 64px; object-fit: contain; image-rendering: pixelated; margin: auto; }
    #lb-save-card label { display: grid; gap: 6px; text-align: start; font-size: 14px; color: #c9cdf0; }
    #lb-save-card input { width: 100%; background: #0b0d2b; font-size: 16px; user-select: text; -webkit-user-select: text; }
    #lb-save-card [data-error] { margin: 0; min-height: 20px; font-size: 14px; color: #ffe08a; }
    #lb-save-card footer { display: flex; gap: 12px; justify-content: center; }
    #lb-save-card .lb-skip { background: transparent; border-color: #9aa0c0; }
    #lb-save-card[data-compact=true] { padding: 10px 16px; gap: 5px; border-width: 3px; border-radius: 14px; }
    #lb-save-card[data-compact=true] h2 { font-size: 22px; }
    #lb-save-card[data-compact=true] .lb-score { font-size: 16px; }
    #lb-save-card[data-compact=true] .lb-pie, #lb-save-card[data-compact=true] .lb-hint { display: none; }
    #lb-save-open { position: absolute; z-index: 34; left: 50%; transform: translateX(-50%);
      bottom: max(12px, env(safe-area-inset-bottom)); }
    #lb-save-corner { position: absolute; z-index: 45; inset-inline-end: max(12px, env(safe-area-inset-right));
      bottom: max(12px, env(safe-area-inset-bottom)); }
    #lb-save-corner[data-loading=true] { width: 28px; height: 28px; pointer-events: none; }
    #lb-save-corner .lb-spinner { display: block; width: 22px; height: 22px; margin: 3px; border: 2px solid #ffe08a;
      border-inline-end-color: #5a44a0; border-radius: 50%; background: #3a2b6b;
      animation: lb-pie-spin .9s steps(8) infinite; }
    #lb-save-corner .lb-spinner::after { content: ''; display: block; width: 8px; height: 2px;
      background: #ffe08a; margin: 8px 5px; box-shadow: 0 -4px #ffe08a, 0 4px #ffe08a; }
    #lb-save-corner[data-loading=false] { max-width: min(360px, calc(100% - 24px)); display: flex; gap: 4px;
      background: #14123a; padding: 4px; border: 2px solid #ffe08a; border-radius: 12px; }
    #lb-save-corner button { border: 0; background: transparent; padding: 8px 10px; font-size: 14px; }
    #lb-save-corner [data-retry] { color: #ffe08a; text-decoration: underline; }
    @media (min-width: 1200px) {
      #lb-save-card { left: 12px; transform: none; width: min(360px, 25vw); }
    }
    @media (max-width: 900px), (max-height: 500px) {
      #lb-save-corner { top: max(12px, env(safe-area-inset-top)); bottom: auto;
        inset-inline-end: max(88px, env(safe-area-inset-right)); max-width: min(360px, calc(100% - 100px)); }
    }
    @media (max-height: 360px) {
      #lb-save-card[data-compact=true] { padding: 6px 16px; gap: 2px; }
      #lb-save-open { left: auto; right: max(12px, env(safe-area-inset-right)); transform: none; }
    }
    @keyframes lb-pie-spin { to { transform: rotate(360deg); } }
    @media (prefers-reduced-motion: reduce) { #lb-save-corner .lb-spinner { animation: none; } }
  `;
  document.head.append(style);
}

function replaceCorner(loading: boolean): HTMLElement {
  ensureStyle();
  clearTimeout(cornerTimer);
  corner?.remove();
  corner = document.createElement('div');
  corner.id = 'lb-save-corner';
  corner.className = 'lb-save';
  corner.dataset.loading = String(loading);
  corner.addEventListener('keydown', (event) => event.stopPropagation());
  host().append(corner);
  return corner;
}

export function showSaving(): void {
  const node = replaceCorner(true);
  const spinner = document.createElement('span');
  spinner.className = 'lb-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  const live = document.createElement('span');
  live.className = 'visually-hidden';
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  node.append(spinner, live);
  live.textContent = saveCopy['toast.saving'];
}

export function showSaveToast(result: SubmitResult, openBoard: () => void, retry?: () => void): HTMLElement {
  const node = replaceCorner(false);
  const message = document.createElement('button');
  message.type = 'button';
  message.textContent = result.message;
  message.addEventListener('click', () => { node.remove(); openBoard(); });
  const live = document.createElement('span');
  live.className = 'visually-hidden';
  live.setAttribute('role', 'status');
  live.textContent = result.message;
  node.append(message, live);
  if (!result.ok && result.retryable !== false && !result.burnToken && retry) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.retry = '';
    button.textContent = saveCopy['toast.retry'];
    button.addEventListener('click', retry);
    node.append(button);
  }
  cornerTimer = setTimeout(() => node.remove(), 3000);
  return node;
}

const observed = new WeakSet<ScoreSave>();

function observeAttempt(save: ScoreSave, openBoard: () => void): void {
  if (observed.has(save)) return;
  observed.add(save);
  const unsubscribe = save.subscribe(() => {
    if (save.phase === 'saving') { showSaving(); return; }
    const result = save.result;
    if (!result) return;
    const toast = showSaveToast(result, openBoard, () => { save.start(save.nickname); });
    if (!result.ok) return;
    unsubscribe();
    void savedMessage(save.nickname, save.score).then((message) => {
      if (!toast.isConnected) return;
      const button = toast.querySelector('button');
      if (button) button.textContent = message;
      const live = toast.querySelector('[role=status]');
      if (live) live.textContent = message;
    });
  });
}

/** UI subscribes to a run; requests and the small corner indicator outlive scene navigation. */
export function mountSaveCard(save: ScoreSave, opts: { pie: string; openBoard: () => void; inlineHost?: HTMLElement; onDismiss?: () => void }): () => void {
  ensureStyle();
  if (save.score <= 0 || save.phase === 'saved') return () => {};
  observeAttempt(save, opts.openBoard);
  const form = document.createElement('form');
  form.id = 'lb-save-card';
  form.className = 'lb-save';
  if (opts.inlineHost) form.dataset.inline = '';
  else form.setAttribute('role', 'dialog');
  form.setAttribute('aria-labelledby', 'lb-save-title');
  form.dir = 'ltr'; // English is the game's existing UI; do not infer locale from the browser.
  const pie = document.createElement('img');
  pie.className = 'lb-pie';
  pie.src = opts.pie;
  pie.alt = '';
  const title = document.createElement('h2');
  title.id = 'lb-save-title';
  title.textContent = saveCopy['card.title'];
  const score = document.createElement('p');
  score.className = 'lb-score';
  score.dir = 'ltr';
  score.textContent = saveCopy['card.score'].replace('{score}', String(save.score));
  const label = document.createElement('label');
  const hint = document.createElement('span');
  hint.className = 'lb-hint';
  hint.textContent = saveCopy['bar.hint'];
  const input = document.createElement('input');
  input.name = 'nickname';
  input.placeholder = saveCopy['bar.placeholder'];
  input.setAttribute('aria-label', saveCopy['bar.placeholder']);
  input.setAttribute('aria-describedby', 'lb-name-error');
  input.maxLength = 16;
  input.setAttribute('autocomplete', 'nickname');
  input.autocapitalize = 'off';
  input.spellcheck = false;
  input.dir = 'auto';
  input.value = loadNickname();
  label.append(hint, input);
  const error = document.createElement('p');
  error.id = 'lb-name-error';
  error.dataset.error = '';
  error.setAttribute('role', 'status');
  const footer = document.createElement('footer');
  const submit = document.createElement('button');
  submit.type = 'submit';
  submit.textContent = saveCopy['bar.save'];
  const skip = document.createElement('button');
  skip.type = 'button';
  skip.className = 'lb-skip';
  skip.textContent = saveCopy['card.skip'];
  footer.append(submit, skip);
  form.append(pie, title, score, label, error, footer);
  const open = document.createElement('button');
  open.type = 'button';
  open.id = 'lb-save-open';
  open.className = 'lb-save';
  open.textContent = saveCopy['card.open'];
  if (opts.inlineHost) opts.inlineHost.append(form);
  else host().append(form, open);
  let dismissed = false;
  let opened = false;
  const layout = () => {
    if (opts.inlineHost) {
      form.hidden = dismissed || save.phase !== 'ready';
      return;
    }
    if (save.phase !== 'ready') { form.hidden = true; open.hidden = true; return; }
    // Result buttons occupy y=678..762 of the 1080 world, with 6px hover allowance.
    const canvas = host().querySelector('canvas')?.getBoundingClientRect() ?? host().getBoundingClientRect();
    const root = host().getBoundingClientRect();
    const available = Math.max(0, canvas.top - root.top + canvas.height * (672 / 1080) - 12);
    form.style.maxHeight = '';
    form.dataset.compact = 'false';
    form.hidden = false;
    const fullHeight = form.getBoundingClientRect().height;
    const fits = fullHeight + 16 <= available;
    // Once shown, keep the card open when rotating into the compact layout.
    if (fits && !dismissed) opened = true;
    form.dataset.compact = String(!fits);
    form.hidden = dismissed || (!fits && !opened);
    open.hidden = !form.hidden;
    const height = form.hidden ? 0 : form.getBoundingClientRect().height;
    form.style.maxHeight = `${Math.max(44, available - 8)}px`;
    form.style.overflowY = 'auto';
    form.style.top = `${Math.max(8, (available - height) / 2)}px`;
  };
  const unsubscribe = save.subscribe(() => {
    error.textContent = save.error ?? '';
    input.setAttribute('aria-invalid', String(!!save.error));
    if (save.phase === 'saving') {
      form.hidden = true;
      open.hidden = true;
      if (form.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    } else if (save.result) {
      dismissed = true;
      layout();
    }
  });
  form.addEventListener('submit', (event) => { event.preventDefault(); save.start(input.value); });
  const dismiss = () => { dismissed = true; layout(); if (opts.inlineHost) opts.onDismiss?.(); else open.focus(); };
  form.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key === 'Escape') dismiss();
  });
  open.addEventListener('click', () => { dismissed = false; opened = true; layout(); input.focus(); });
  skip.addEventListener('click', dismiss);
  window.addEventListener('resize', layout);
  window.visualViewport?.addEventListener('resize', layout);
  // Window resize can precede Phaser FIT. Observe the canvas's final CSS size.
  const canvas = host().querySelector('canvas');
  const observer = new ResizeObserver(layout);
  if (canvas) observer.observe(canvas);
  layout();
  return () => {
    form.remove();
    open.remove();
    window.removeEventListener('resize', layout);
    window.visualViewport?.removeEventListener('resize', layout);
    observer.disconnect();
    unsubscribe();
  };
}
