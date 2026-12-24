import Phaser from 'phaser';
import { SaveSystem } from '../systems/SaveSystem';
import {
  COPY,
  fetchBoard,
  loadNickname,
  ownBestIndex,
  currentScoreSave,
  retryOfflineScore,
  type BoardEntry,
  type SubmitResult,
} from './client.ts';
import { mountSaveCard, showSaving, showSaveToast } from './saveCard.ts';
import { PIE_TYPES } from '../data/pieTypes';

const STYLE_ID = 'lb-style';

const seen = new WeakSet<Phaser.Scene>();
let closeCard: (() => void) | null = null;
let closeBoard: (() => void) | null = null;

function watch(scene: Phaser.Scene): void {
  if (seen.has(scene)) return;
  seen.add(scene);
  scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
    seen.delete(scene);
    closeCard?.();
    closeBoard?.();
    closeCard = null;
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
    #lb-board { cursor: auto; font-family: 'Trebuchet MS', 'Segoe UI', sans-serif; color: #fff4d6; }
    #lb-board * { cursor: auto; box-sizing: border-box; }
    #lb-board button {
      font: inherit; font-weight: 700; font-size: 16px; color: #fff4d6; background: #3a2b6b;
      border: 3px solid #ffe08a; border-radius: 12px; padding: 8px 14px; min-height: 44px;
    }
    #lb-board [data-status] {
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
    @media (orientation: portrait) and (pointer: coarse) {
      #game-root:not(:has([data-game-over-results])) #lb-board { display: none !important; }
    }
  `;
  document.head.appendChild(style);
}

function stopKeys(node: HTMLElement): void {
  node.addEventListener('keydown', (event) => event.stopPropagation());
}

/** Non-modal save card on positive-score result screens. */
export function attachResultLeaderboard(
  scene: Phaser.Scene,
  opts: { victory: boolean; inlineHost?: HTMLElement; onDismiss?: () => void },
): void {
  watch(scene);
  const delay = opts.victory ? 200 : 1100;
  const mount = () => {
    // Inline is mounted by GameOverScene.create (including reduced motion),
    // before Phaser necessarily marks the scene RUNNING. Only timers need this guard.
    if (!opts.inlineHost && !scene.scene.isActive()) return;
    const save = currentScoreSave();
    if (!save || save.score <= 0) return;
    closeCard?.();
    const pie = scene.textures.getBase64(PIE_TYPES[0].assetKey);
    closeCard = mountSaveCard(save, { pie, inlineHost: opts.inlineHost, onDismiss: opts.onDismiss, openBoard: () => {
      const active = scene.scene.manager.getScenes(false).find((candidate) =>
        ['GameOverScene', 'VictoryScene', 'MainMenuScene', 'GameScene'].includes(candidate.scene.key)
        && (candidate.scene.isActive() || candidate.scene.isPaused()));
      if (active) openLeaderboard(active, { fresh: true });
    } });
  };
  if (opts.inlineHost) mount();
  else scene.time.delayedCall(delay, mount);
}

/** All-time / this week. The player's own best row is highlighted from the name saved on this device. */
export function openLeaderboard(scene: Phaser.Scene, opts?: { fresh?: boolean }): void {
  watch(scene);
  ensureStyle();
  closeBoard?.();
  closeBoard = mountBoard(scene, opts?.fresh === true);
  let ownedBoard = closeBoard;
  const notify = (result: SubmitResult | null) => {
    if (!result) return;
    const retry = result.retry;
    showSaveToast(result, () => openLeaderboard(scene, { fresh: true }),
      retry ? () => { void retry().then(notify); } : undefined);
    if (result.ok && scene.scene.isActive() && closeBoard === ownedBoard) {
      closeBoard?.();
      closeBoard = mountBoard(scene, true);
      ownedBoard = closeBoard;
    }
  };
  void retryOfflineScore(showSaving).then(notify);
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
  // The floating fullscreen button would sit on Close on narrow phones (see index.html).
  document.documentElement.dataset.lbBoard = '';

  const onKey = (event: KeyboardEvent) => {
    if (overlay.contains(event.target as Node)) return;
    event.stopPropagation();
    if (event.key === 'Escape') closeIt();
  };
  window.addEventListener('keydown', onKey, true);
  const remove = () => {
    window.removeEventListener('keydown', onKey, true);
    overlay.remove();
    delete document.documentElement.dataset.lbBoard;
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
