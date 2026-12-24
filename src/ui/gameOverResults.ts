import { deferUntilLandscape } from '../game/displayPolicy';
import type { ResultData } from '../types/game';
import './gameOverResults.css';

export function mountGameOverResults(
  host: HTMLElement, data: ResultData, enemyArt: string[], callbacks: {
    needsRotation: () => boolean; retry: () => void; menu: () => void; leaderboard: () => void;
    mountSave: (host: HTMLElement, focusRetry: () => void) => void;
  },
): { retry: () => void; unmount: () => void } {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const node = document.createElement('section');
  node.dataset.gameOverResults = '';
  node.setAttribute('aria-label', 'Game Over results');
  const scroll = document.createElement('div');
  scroll.className = 'game-over-scroll';
  const content = document.createElement('div');
  content.className = 'game-over-content';
  const title = document.createElement('h1');
  title.className = 'game-over-title';
  title.textContent = '\u{1F480} GAME OVER';
  const recap = document.createElement('p');
  recap.className = 'game-over-recap';
  recap.textContent = `Shushki fell on Wave ${data.wave}`;
  const pies = document.createElement('p');
  pies.className = 'game-over-recap';
  pies.textContent = `\u{1F967} Pies dropped  ${data.pies ?? 0}`;
  const parade = document.createElement('div');
  parade.className = 'game-over-parade';
  parade.setAttribute('aria-hidden', 'true');
  enemyArt.forEach((src, i) => {
    const sprite = document.createElement('img');
    sprite.src = src;
    sprite.alt = '';
    sprite.style.setProperty('--beat-enemy-delay', `${i * 65}ms`);
    parade.append(sprite);
  });
  const total = document.createElement('div');
  total.className = `game-over-total${data.record ? ' game-over-record' : ''}`;
  total.setAttribute('role', 'group');
  total.setAttribute('aria-label', `Score ${data.score}; Best ${data.highScore}${data.record ? '; New best score!' : ''}`);
  const score = document.createElement('span');
  score.className = 'game-over-score';
  score.setAttribute('aria-hidden', 'true');
  score.textContent = `SCORE  ${reduce ? data.score : 0}`;
  const best = document.createElement('span');
  best.className = 'game-over-best';
  best.textContent = `Best  ${data.highScore}${data.record ? ' • NEW BEST SCORE!' : ''}`;
  total.append(score, best);
  const save = document.createElement('div');
  save.className = 'game-over-save';
  content.append(title, recap, pies, parade, total, save);
  scroll.append(content);
  const actions = document.createElement('nav');
  actions.className = 'game-over-actions';
  actions.setAttribute('aria-label', 'Game Over actions');
  const button = (label: string, className: string, action: () => void) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = className;
    item.textContent = label;
    item.addEventListener('click', action);
    return item;
  };
  const prompt = document.createElement('div');
  prompt.className = 'game-over-rotation';
  prompt.hidden = true;
  const instruction = document.createElement('p');
  instruction.setAttribute('role', 'status');
  const action = deferUntilLandscape<'retry' | 'menu'>(callbacks.needsRotation,
    (target) => callbacks[target](),
    (target) => {
      prompt.hidden = target === null;
      instruction.textContent = target === 'retry' ? 'Rotate your device to retry.' : target === 'menu' ? 'Rotate your device to open the game menu.' : '';
      for (const item of [retry, menu]) item.disabled = target !== null;
    },
  );
  const menu = button('Menu', 'game-over-menu', () => action.request('menu'));
  const retry = button('Retry', 'game-over-retry', () => action.request('retry'));
  const leaderboard = button('Leaderboard', 'game-over-board', callbacks.leaderboard);
  const cancel = button('Cancel', 'game-over-cancel', action.cancel);
  prompt.append(instruction, cancel);
  actions.append(prompt, menu, retry, leaderboard);
  node.append(scroll, actions);
  host.append(node);
  // Keyboard handlers in the game should not consume keystrokes on native controls.
  actions.addEventListener('keydown', (event) => event.stopPropagation());

  let frame = 0;
  let reveal: ReturnType<typeof setTimeout> | undefined;
  const showSave = () => callbacks.mountSave(save, () => retry.focus({ preventScroll: true }));
  if (reduce) showSave();
  else {
    total.style.visibility = 'hidden';
    reveal = setTimeout(() => {
      total.style.visibility = '';
      showSave();
      let start: number | undefined;
      const tick = (now: number) => {
        start ??= now;
        const t = Math.min(1, (now - start) / 450);
        score.textContent = `SCORE  ${Math.floor(data.score * (t * t * (3 - 2 * t)))}`;
        score.style.transform = t === 1 ? '' : `scale(${0.96 + t * 0.04})`;
        score.style.color = t < 0.6 ? '#fff4d6' : '';
        if (t < 1) frame = requestAnimationFrame(tick);
        else {
          score.classList.add('is-landed');
          score.style.color = '';
        }
      };
      frame = requestAnimationFrame(tick);
    }, 230);
  }
  const orientation = window.screen.orientation;
  const viewport = window.visualViewport;
  window.addEventListener('resize', action.refresh);
  window.addEventListener('orientationchange', action.refresh);
  orientation?.addEventListener('change', action.refresh);
  viewport?.addEventListener('resize', action.refresh);
  return { retry: () => action.request('retry'), unmount: () => {
    window.removeEventListener('resize', action.refresh);
    window.removeEventListener('orientationchange', action.refresh);
    orientation?.removeEventListener('change', action.refresh);
    viewport?.removeEventListener('resize', action.refresh);
    clearTimeout(reveal);
    cancelAnimationFrame(frame);
    node.remove();
  } };
}
