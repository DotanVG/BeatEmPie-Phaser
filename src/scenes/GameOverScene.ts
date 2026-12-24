import Phaser from 'phaser';
import type { ResultData } from '../types/game';
import { GAME_WIDTH, GAME_HEIGHT } from '../game/constants';
import { TEX, AUDIO, enemyAssetKey } from '../utils/assetKeys';
import { AudioSystem } from '../systems/AudioSystem';
import { attachResultLeaderboard, openLeaderboard } from '../leaderboard/panel';
import { mountGameOverResults } from '../ui/gameOverResults';

/** Defeat recap and accessible, non-modal score and navigation controls. */
export class GameOverScene extends Phaser.Scene {
  constructor() {
    super('GameOverScene');
  }

  create(data: ResultData): void {
    this.sound.stopAll();
    this.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, TEX.bgGradient);
    this.add.rectangle(GAME_WIDTH / 2, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x0b0d2b, 0.55);

    const audio = new AudioSystem(this);
    audio.playMusic(AUDIO.musicGameOver, false);

    let leaving = false;
    const next = (key: 'GameScene' | 'MainMenuScene') => {
      if (leaving) return;
      leaving = true;
      this.sound.stopAll();
      this.scene.start(key);
    };
    const restart = () => next('GameScene');
    const enemies = ['fish', 'pufferFish', 'whale'].flatMap((kind) => {
      const key = enemyAssetKey(kind, 'swim');
      return this.textures.exists(key) ? [this.textures.getBase64(key, 0)] : [];
    });
    const cleanup = mountGameOverResults(document.getElementById('game-root') ?? document.body, data, enemies, {
      retry: restart,
      menu: () => next('MainMenuScene'),
      leaderboard: () => openLeaderboard(this),
      mountSave: (inlineHost, onDismiss) => attachResultLeaderboard(this, { victory: false, inlineHost, onDismiss }),
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, cleanup);
    this.input.keyboard?.once('keydown-R', restart);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.input.keyboard?.off('keydown-R', restart));
  }
}
