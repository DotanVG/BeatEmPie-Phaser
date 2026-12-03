import Phaser from 'phaser';
import { SaveSystem } from '../systems/SaveSystem';
import {
  COPY,
  fetchBoard,
  loadNickname,
  ownBestIndex,
  submitNickname,
  type BoardEntry,
} from './client.ts';
import { nicknameBarShift } from './barPlace.ts';

const STYLE_ID = 'lb-style';

const seen = new WeakSet<Phaser.Scene>();
let closeBar: (() => void) | null = null;
let closeBoard: (() => void) | null = null;

function watch(scene: Phaser.Scene): void {
  if (seen.has(scene)) return;
  seen.add(scene);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    closeBar?.();
    closeBoard?.();
    closeBar = null;
    closeBoard = null;
  });
}

function parent(): HTMLElement {
  return document.getElementById('game-root') ?? document.body;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    #lb-bar, #lb-board { cursor: auto; font-family: 'Trebuchet MS', 'Segoe UI', sans-serif; color: #fff4d6; }
    #lb-bar *, #lb-board * { cursor: auto; box-sizing: border-box; }
    #lb-bar {
      position: absolute; left: 50%; bottom: max(10px, env(safe-area-inset-bottom));
      transform: translateX(-50%); width: min(860px, calc(100% - 24px)); z-index: 30;
      display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center;
      padding: 10px 12px; border: 3px solid #ffe08a; border-radius: 16px;
      background: rgba(11, 13, 43, 0.92);
    }
    #lb-bar input {
      font: inherit; font-size: 16px; color: #fff4d6; background: #14123a;
      border: 3px solid #ffe08a; border-radius: 12px; padding: 8px 10px;
      width: 12rem; min-height: 44px; user-select: text; -webkit-user-select: text;
    }
    #lb-bar button, #lb-board button {
      font: inherit; font-weight: 700; font-size: 16px; color: #fff4d6; background: #3a2b6b;
      border: 3px solid #ffe08a; border-radius: 12px; padding: 8px 14px; min-height: 44px;
    }
    #lb-bar [data-status], #lb-board [data-status] {
      flex: 1 0 100%; margin: 0; text-align: center; min-height: 1.2em; color: #ffe08a;
    }
    #lb-board {
      position: absolute; inset: 0; z-index: 40; display: flex; align-items: center;
      justify-content: center; background: rgba(11, 13, 43, 0.55); padding: 16px;
    }
    #lb-board .lb-card {
      width: min(640px, 100%); max-height: 86%; overflow: hidden; display: flex;
      flex-direction: column; gap: 10px; padding: 16px; border: 3px solid #ffe08a;
      border-radius: 16px; background: rgba(11, 13, 43, 0.96);
    }
    #lb-board header, #lb-board .lb-tabs { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    #lb-board h2, #lb-board p { margin: 0; }
    #lb-board h2 { color: #ffe08a; font-size: 28px; }
    #lb-board .lb-tabs button[aria-pressed="true"] { background: #5a44a0; }
    #lb-board ol { list-style: none; margin: 0; padding: 0; overflow: auto; touch-action: pan-y; }
    #lb-board li { display: grid; grid-template-columns: 3rem 1fr auto auto; gap: 8px; padding: 6px 8px; border-radius: 8px; }
    #lb-board li.is-you { background: rgba(255, 224, 138, 0.18); color: #ffe08a; }
    #lb-board .lb-terms { color: #9aa0c0; font-size: 14px; }
    #lb-bar .lb-save-short { display: none; }
    @media (pointer: coarse), (max-height: 500px) {
      #lb-bar {
        flex-wrap: nowrap; gap: 6px; padding: 4px 8px;
        bottom: max(4px, env(safe-area-inset-bottom));
        width: min(960px, calc(100% - 12px));
      }
      #lb-bar input { width: 7.5rem; min-height: 34px; padding: 2px 8px; }
      #lb-bar button { min-height: 34px; padding: 2px 10px; font-size: 14px; }
      #lb-bar .lb-save-long { display: none; }
      #lb-bar .lb-save-short { display: inline; }
      #lb-bar [data-status] {
        flex: 1 1 auto; min-width: 0; min-height: 0; text-align: left;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 13px;
      }
      #lb-bar [data-status]:empty { display: none; }
    }
    @media (orientation: portrait) and (pointer: coarse) {
      #lb-bar, #lb-board { display: none !important; }
    }
  `;
  document.head.appendChild(style);
}

function stopKeys(node: HTMLElement): void {
  node.addEventListener('keydown', (event) => event.stopPropagation());
}

function applyBarShift(form: HTMLElement): void {
  const host = form.parentElement?.getBoundingClientRect();
  const node = document.querySelector('.dvc-bar');
  const consent = node instanceof HTMLElement ? node.getBoundingClientRect() : null;
  const shift = host ? nicknameBarShift(host, consent) : null;
  form.style.left = '';
  form.style.width = '';
  form.style.transform = '';
  form.style.bottom = '';
  if (!shift) return;
  if ('left' in shift) {
    form.style.transform = 'none';
    form.style.left = `${Math.ceil(shift.left)}px`;
    form.style.width = `${Math.floor(shift.width)}px`;
    form.style.bottom = 'max(8px, env(safe-area-inset-bottom))';
    return;
  }
  form.style.bottom = `${Math.ceil(shift.bottom)}px`;
}

function watchConsentBox(form: HTMLElement): () => void {
  const run = () => applyBarShift(form);
  run();
  const observer = new MutationObserver(run);
  if (document.body) observer.observe(document.body, { childList: true });
  window.addEventListener('resize', run);
  return () => {
    observer.disconnect();
    window.removeEventListener('resize', run);
  };
}

/** Nickname + save on the victory / game-over screen. Play stays available if this fails. */
export function attachResultLeaderboard(
  scene: Phaser.Scene,
  opts: { victory: boolean },
): void {
  watch(scene);
  ensureStyle();
  const delay = opts.victory ? 200 : 1100;
  scene.time.delayedCall(delay, () => {
    if (!scene.scene.isActive()) return;
    closeBar?.();
    closeBar = mountBar(scene);
  });
}

function mountBar(scene: Phaser.Scene): () => void {
  const form = document.createElement('form');
  form.id = 'lb-bar';
  form.autocomplete = 'off';
  const label = document.createElement('label');
  const input = document.createElement('input');
  input.name = 'nickname';
  input.placeholder = 'Nickname';
  input.maxLength = 16;
  input.enterKeyHint = 'done';
  input.spellcheck = false;
  input.autocapitalize = 'off';
  input.autocomplete = 'off';
  input.setAttribute('aria-label', 'Nickname, 3 to 16 characters');
  input.value = loadNickname().slice(0, 16);
  label.append(input);
  const save = document.createElement('button');
  save.type = 'submit';
  const saveLong = document.createElement('span');
  saveLong.className = 'lb-save-long';
  saveLong.textContent = 'Save to leaderboard';
  const saveShort = document.createElement('span');
  saveShort.className = 'lb-save-short';
  saveShort.textContent = 'Save';
  save.append(saveLong, saveShort);
  const board = document.createElement('button');
  board.type = 'button';
  board.textContent = 'Board';
  const status = document.createElement('p');
  status.dataset.status = '';
  status.setAttribute('role', 'status');
  form.append(label, save, board, status);
  stopKeys(form);
  parent().append(form);
  const unwatch = watchConsentBox(form);

  board.addEventListener('click', () => openLeaderboard(scene, { fresh: false }));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (save.disabled) return;
    save.disabled = true;
    status.textContent = 'Saving…';
    void submitNickname(input.value).then((result) => {
      status.textContent = result.message;
      status.title = result.message;
      if (result.ok) {
        save.disabled = true;
        save.textContent = 'Saved';
        openLeaderboard(scene, { fresh: true });
        return;
      }
      save.disabled = false;
    }).catch(() => {
      save.disabled = false;
      status.textContent = COPY.offline;
    });
  });

  return () => {
    unwatch();
    form.remove();
  };
}

/** All-time / this week. The player's own best row is highlighted from the name saved on this device. */
export function openLeaderboard(scene: Phaser.Scene, opts?: { fresh?: boolean }): void {
  watch(scene);
  ensureStyle();
  closeBoard?.();
  closeBoard = mountBoard(scene, opts?.fresh === true);
}

function mountBoard(scene: Phaser.Scene, fresh: boolean): () => void {
  const overlay = document.createElement('div');
  overlay.id = 'lb-board';
  const card = document.createElement('div');
  card.className = 'lb-card';
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Leaderboard');
  const header = document.createElement('header');
  const title = document.createElement('h2');
  title.textContent = 'Leaderboard';
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = 'Close';
  header.append(title, close);
  const tabs = document.createElement('div');
  tabs.className = 'lb-tabs';
  const all = document.createElement('button');
  all.type = 'button';
  all.textContent = 'All-time';
  all.dataset.range = 'all';
  const week = document.createElement('button');
  week.type = 'button';
  week.textContent = 'This week';
  week.dataset.range = 'week';
  tabs.append(all, week);
  const yours = document.createElement('p');
  yours.textContent = `Your best  ${SaveSystem.getHighScore()}`;
  const list = document.createElement('ol');
  const status = document.createElement('p');
  status.dataset.status = '';
  status.setAttribute('role', 'status');
  const terms = document.createElement('p');
  terms.className = 'lb-terms';
  terms.textContent = 'Nicknames on this board are public.';
  card.append(header, tabs, yours, list, status, terms);
  overlay.append(card);
  stopKeys(overlay);
  parent().append(overlay);

  const onKey = (event: KeyboardEvent) => {
    if (overlay.contains(event.target as Node)) return;
    event.stopPropagation();
    if (event.key === 'Escape') closeIt();
  };
  window.addEventListener('keydown', onKey, true);
  const remove = () => {
    window.removeEventListener('keydown', onKey, true);
    overlay.remove();
  };
  const closeIt = () => {
    remove();
    closeBoard = null;
  };
  close.addEventListener('click', closeIt);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) closeIt();
  });
  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeIt();
  });

  let range: 'all' | 'week' = 'all';
  const render = (entries: BoardEntry[]) => {
    list.replaceChildren();
    if (entries.length === 0) {
      status.textContent = 'No scores yet.';
      return;
    }
    status.textContent = '';
    const youAt = ownBestIndex(entries, loadNickname());
    entries.forEach((entry, index) => {
      const li = document.createElement('li');
      const you = index === youAt;
      if (you) li.className = 'is-you';
      const rank = document.createElement('span');
      rank.textContent = String(entry.rank);
      const name = document.createElement('span');
      name.textContent = entry.nickname.slice(0, 32);
      const score = document.createElement('span');
      score.textContent = String(entry.score);
      const tag = document.createElement('span');
      tag.textContent = you ? 'you' : entry.victory ? 'win' : '';
      li.append(rank, name, score, tag);
      list.append(li);
    });
  };
  const load = (next: 'all' | 'week') => {
    range = next;
    all.setAttribute('aria-pressed', next === 'all' ? 'true' : 'false');
    week.setAttribute('aria-pressed', next === 'week' ? 'true' : 'false');
    status.textContent = 'Loading…';
    list.replaceChildren();
    void fetchBoard(next, { fresh }).then((result) => {
      if (!overlay.isConnected || range !== next) return;
      if (!result.ok) {
        status.textContent = COPY.offline;
        return;
      }
      render(result.entries);
    }).catch(() => {
      if (overlay.isConnected) status.textContent = COPY.offline;
    });
  };
  all.addEventListener('click', () => load('all'));
  week.addEventListener('click', () => load('week'));
  load('all');
  close.focus();
  return remove;
}
