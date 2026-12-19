import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT, COLORS, DEPTHS } from '../game/constants';
import { TEX, AUDIO, MUSIC_FILES } from '../utils/assetKeys';
import { AudioSystem } from '../systems/AudioSystem';
import { SaveSystem } from '../systems/SaveSystem';
import { PIE_TYPES } from '../data/pieTypes';
import { ENEMY_TYPES } from '../data/enemyTypes';
import type { PieType, EnemyKind } from '../types/game';
import { ANIM } from '../utils/assetKeys';
import { hasPlayerAnims } from '../utils/playerAnims';
import { makeButton } from '../ui/Button';
import { withEmojiPadding } from '../utils/text';
import { popIn, pulse } from '../utils/animation';
import { PieInfoCard } from '../ui/PieInfoCard';
import { stepFloaters, type MenuFloaterBounds, type MenuFloaterState } from '../utils/menuFloaters';
import { getHudRightInset } from '../game/displayPolicy';
import { BEAT_ARCADE, readCabinet, usingCabinet } from '../game/cabinetInput';
import { installMissClickPuff, menuPieDrop } from '../ui/menuPieFx';
import { openLeaderboard } from '../leaderboard/panel';
import { setConsentMenuLinks } from '../utils/consentLinks';

interface MenuFloater {
  image: Phaser.GameObjects.Image;
  spinDegPerSecond: number;
  state: MenuFloaterState;
}

interface ShowcaseIcon {
  image: Phaser.GameObjects.Image;
  pie: PieType;
  baseY: number;
  baseScale: number;
  hovered: boolean;
}

interface MenuSwimmer {
  image: Phaser.GameObjects.Sprite;
  vx: number;
  baseY: number;
  bobPhase: number;
  radius: number;
  dying: boolean;
}

/** Readable background opacity; 0.24 read as "vanishing" on the navy menu. */
const MENU_SWIMMER_ALPHA = 0.65;
const MENU_SWIMMER_EDGE = 160;
/** Just above the background, below all menu chrome (title/buttons/text). */
const MENU_SWIMMER_DEPTH = DEPTHS.BACKGROUND + 1;
const MENU_CHROME_DEPTH = 8;

/** Menu-only scales: keep the kind size order without huge whales filling a lane. */
const MENU_SWIMMER_SCALE: Record<EnemyKind, number> = {
  fish: 0.95,
  angryFish: 0.95,
  pufferFish: 1,
  seaUrchin: 1,
  jellyfish: 1,
  seaSnake: 1.05,
  whale: 1.1,
  bossWhale: 1.2,
};

/**
 * Horizontal swim lanes that miss the title (~126–234), subtitle (~274–306),
 * pie row (~347–423), PLAY button (~490–590) and Leaderboard (~902–978).
 * Large whales only fit the mid-lower lane.
 */
const MENU_SWIMMER_BANDS_SMALL: { min: number; max: number }[] = [
  { min: 54, max: 68 },
  { min: 650, max: 850 },
];
const MENU_SWIMMER_BANDS_LARGE: { min: number; max: number }[] = [{ min: 700, max: 790 }];
const MENU_SWIMMER_LARGE: ReadonlySet<EnemyKind> = new Set(['whale', 'bossWhale']);

/** Title screen: pitch, play button, controls, high score and a mute toggle. */
export class MainMenuScene extends Phaser.Scene {
  private audio!: AudioSystem;
  private floaters: MenuFloater[] = [];
  private muteLabel!: Phaser.GameObjects.Text;
  private pieCard!: PieInfoCard;
  private showcaseIcons: ShowcaseIcon[] = [];
  private swimmers: MenuSwimmer[] = [];
  private playButton!: Phaser.GameObjects.Container;
  private starting = false;
  private readonly relayoutTopRight = () => this.layoutTopRight();
  private readonly floaterBounds: MenuFloaterBounds = {
    minX: 40,
    maxX: GAME_WIDTH - 40,
    minY: 60,
    maxY: GAME_HEIGHT - 60,
  };

  constructor() {
    super('MainMenuScene');
  }

  create(): void {
    this.sound.stopAll();
    this.starting = false;
    // Field initializers do not re-run on scene restart; stale entries blocked new spawns.
    this.swimmers = [];
    this.add.image(GAME_WIDTH / 2, GAME_HEIGHT / 2, TEX.bgGradient);
    this.buildFloatingPies();
    installMissClickPuff(this);
    this.time.addEvent({ delay: 2600, loop: true, callback: () => this.spawnSwimmer() });

    this.audio = new AudioSystem(this);
    this.loadMusicDeferred();
    this.audio.playMusic(AUDIO.musicMenu);

    const cx = GAME_WIDTH / 2;

    const title = this.add
      .text(
        cx,
        180,
        '🥧 BeatEmPie',
        withEmojiPadding(
          {
            fontFamily: 'Trebuchet MS, sans-serif',
            fontSize: '108px',
            color: COLORS.goldHex,
            fontStyle: 'bold',
            stroke: '#0b0d2b',
            strokeThickness: 10,
          },
          108,
        ),
      )
      .setOrigin(0.5)
      .setDepth(MENU_CHROME_DEPTH);
    popIn(this, title, 1, 360);

    this.add
      .text(cx, 290, 'Shushki fights waves of fish and whales by dropping magical pies from the sky!', {
        fontFamily: 'Trebuchet MS, sans-serif',
        fontSize: '32px',
        color: COLORS.cream,
        align: 'center',
        wordWrap: { width: 1200 },
      })
      .setOrigin(0.5)
      .setDepth(MENU_CHROME_DEPTH);

    this.buildPieShowcase(cx, 385);

    const play = makeButton(this, cx, 540, '▶  PLAY', () => this.startGame(), {
      width: 420,
      height: 100,
      fontSize: 48,
    });
    play.setDepth(5); // Shushki's game-start jump pops out from BEHIND this button
    this.playButton = play;
    popIn(this, play, 1, 280);
    this.time.delayedCall(320, () => pulse(this, play, 1, 1.04, 1100));

    // Controls line adapts to the device actually being used.
    const touchDevice = this.sys.game.device.input.touch;
    const controlsText = usingCabinet()
      ? 'Move: cabinet joystick   •   A: play / drop pie   •   B: dash   •   C: switch pie'
      : touchDevice
      ? 'Move: on-screen joystick   •   Drop pie: tap anywhere in the arena   •   🥧 button: auto-drop\nSelect pie: tap its slot   •   Cycle pie: ↶ / ↷ arrows   •   Dash: 💨 button'
      : 'Move: WASD / Arrows   •   Drop pie: Space or Click   •   Aim: Mouse\nSelect pie: 1-0   •   Cycle: Q / E   •   Dash: Shift   •   Pause: P / Esc';
    this.add
      .text(
        cx,
        700,
        controlsText,
        withEmojiPadding(
          {
            fontFamily: 'Trebuchet MS, sans-serif',
            fontSize: '28px',
            color: '#c9cdf0',
            align: 'center',
            lineSpacing: 12,
          },
          28,
        ),
      )
      .setOrigin(0.5)
      .setDepth(MENU_CHROME_DEPTH);

    const board = makeButton(this, cx, 940, '🏆  Leaderboard', () => openLeaderboard(this), {
      width: 460,
      height: 76,
      fontSize: 32,
      pieDrop: false,
      repeat: true,
    });
    board.setDepth(MENU_CHROME_DEPTH);
    popIn(this, board, 1, 280);

    this.add
      .text(cx, 840, `BEST SCORE  ${SaveSystem.getHighScore()}`, {
        fontFamily: 'Trebuchet MS, sans-serif',
        fontSize: '34px',
        color: COLORS.goldHex,
        fontStyle: 'bold',
      })
      .setOrigin(0.5)
      .setDepth(MENU_CHROME_DEPTH);

    this.buildMuteToggle();
    this.layoutTopRight();
    document.addEventListener('fullscreenchange', this.relayoutTopRight);
    document.addEventListener('webkitfullscreenchange', this.relayoutTopRight as EventListener);
    window.addEventListener('resize', this.relayoutTopRight);

    this.add
      .text(cx, GAME_HEIGHT - 40, 'A game by Dotan · Romi · Noam', {
        fontFamily: 'Trebuchet MS, sans-serif',
        fontSize: '24px',
        color: '#7a7fb0',
      })
      .setOrigin(0.5)
      .setDepth(MENU_CHROME_DEPTH);

    this.input.keyboard?.once('keydown-ENTER', () => this.startGame());
    this.input.keyboard?.once('keydown-SPACE', () => this.startGame());
    setConsentMenuLinks(true);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      setConsentMenuLinks(false);
      document.removeEventListener('fullscreenchange', this.relayoutTopRight);
      document.removeEventListener('webkitfullscreenchange', this.relayoutTopRight as EventListener);
      window.removeEventListener('resize', this.relayoutTopRight);
    });
  }

  update(time: number, delta: number): void {
    if (readCabinet().pressed & BEAT_ARCADE.primary) this.startGame();
    const dt = Math.min(delta / 1000, 1 / 30);

    if (this.floaters.length > 0) {
      const stepped = stepFloaters(
        this.floaters.map((floater) => floater.state),
        this.floaterBounds,
        dt,
      );
      stepped.forEach((state, index) => {
        const floater = this.floaters[index];
        floater.state = state;
        floater.image.setPosition(state.x, state.y);
        floater.image.angle += floater.spinDegPerSecond * dt;
      });
    }

    // Showcase icons bob on a staggered sine wave; a hovered icon eases back to
    // its base position and holds still (it also grows via its own tween).
    this.showcaseIcons.forEach((icon, i) => {
      if (icon.hovered || this.pieCard.isShown) {
        icon.image.y = Phaser.Math.Linear(icon.image.y, icon.baseY, 0.25);
      } else {
        icon.image.y = icon.baseY + Math.sin(time / 1000 * 2.2 + i * 0.55) * 9;
      }
    });

    this.updateSwimmers(time, dt);
  }

  /**
   * The pie showcase row: real pie art bobbing on a staggered sine wave.
   * CLICK/TAP (desktop and mobile alike) opens the pie's info card; hovering
   * grows the icon and pauses its float so it reads as clickable.
   */
  private buildPieShowcase(cx: number, y: number): void {
    const iconSize = 76;
    const gap = 100;
    const startX = cx - ((PIE_TYPES.length - 1) * gap) / 2;

    this.pieCard = new PieInfoCard(this);

    PIE_TYPES.forEach((pie, i) => {
      const image = this.add
        .image(startX + i * gap, y, pie.assetKey)
        .setDepth(MENU_CHROME_DEPTH)
        .setInteractive({ useHandCursor: true });
      const baseScale = iconSize / Math.max(image.width, image.height);
      image.setScale(baseScale);
      const icon: ShowcaseIcon = { image, pie, baseY: y, baseScale, hovered: false };

      image.on('pointerover', () => {
        icon.hovered = true;
        this.tweens.killTweensOf(image);
        this.tweens.add({ targets: image, scale: baseScale * 1.22, duration: 140, ease: 'Back.easeOut' });
      });
      image.on('pointerout', () => {
        icon.hovered = false;
        this.tweens.killTweensOf(image);
        this.tweens.add({ targets: image, scale: baseScale, duration: 140, ease: 'Quad.easeOut' });
      });
      image.on('pointerdown', () => this.pieCard.show(pie));

      this.showcaseIcons.push(icon);
    });
  }

  /** Up to 8 translucent enemies swim across the menu; a floater hit whacks them away. */
  private updateSwimmers(time: number, dt: number): void {
    for (let i = this.swimmers.length - 1; i >= 0; i--) {
      const s = this.swimmers[i];
      if (s.dying) continue;
      s.image.x += s.vx * dt;
      s.image.y = s.baseY + Math.sin(time / 1000 * 1.6 + s.bobPhase) * 12;
      // Fade only at the left/right edges so mid-screen bodies stay readable.
      const x = s.image.x;
      let alpha = MENU_SWIMMER_ALPHA;
      if (x < MENU_SWIMMER_EDGE) alpha *= Math.max(0, x / MENU_SWIMMER_EDGE);
      else if (x > GAME_WIDTH - MENU_SWIMMER_EDGE) {
        alpha *= Math.max(0, (GAME_WIDTH - x) / MENU_SWIMMER_EDGE);
      }
      s.image.setAlpha(alpha);

      const gone = s.vx > 0 ? s.image.x > GAME_WIDTH + 120 : s.image.x < -120;
      if (gone) {
        s.image.destroy();
        this.swimmers.splice(i, 1);
        continue;
      }

      // Whacked by a floating pie?
      for (const f of this.floaters) {
        if (Math.hypot(f.state.x - s.image.x, f.state.y - s.image.y) < f.state.radius + s.radius) {
          s.dying = true;
          this.tweens.add({
            targets: s.image,
            angle: s.vx > 0 ? 540 : -540,
            scale: s.image.scale * 0.3,
            alpha: 0,
            duration: 420,
            ease: 'Quad.easeIn',
            onComplete: () => {
              s.image.destroy();
              const idx = this.swimmers.indexOf(s);
              if (idx >= 0) this.swimmers.splice(idx, 1);
            },
          });
          break;
        }
      }
    }
  }

  private spawnSwimmer(): void {
    if (this.swimmers.length >= 8) return;
    const kinds: EnemyKind[] = [
      'fish', 'angryFish', 'pufferFish', 'whale', 'bossWhale', 'seaUrchin', 'seaSnake', 'jellyfish',
    ];
    const kind = Phaser.Utils.Array.GetRandom(kinds);
    const def = ENEMY_TYPES[kind];
    const fromLeft = Math.random() < 0.5;
    const bands = MENU_SWIMMER_LARGE.has(kind) ? MENU_SWIMMER_BANDS_LARGE : MENU_SWIMMER_BANDS_SMALL;
    const band = Phaser.Utils.Array.GetRandom(bands);
    const y = Phaser.Math.Between(band.min, band.max);
    const scale = MENU_SWIMMER_SCALE[kind];
    const image = this.add
      .sprite(fromLeft ? -100 : GAME_WIDTH + 100, y, def.textureKey, 0)
      .setAlpha(MENU_SWIMMER_ALPHA)
      .setDepth(MENU_SWIMMER_DEPTH)
      .setScale(scale);
    if (this.anims.exists(def.textureKey)) image.play(def.textureKey);
    // Romi enemy art faces right; flip when swimming left.
    image.setFlipX(!fromLeft);
    this.swimmers.push({
      image,
      vx: (fromLeft ? 1 : -1) * Phaser.Math.Between(60, 140),
      baseY: y,
      bobPhase: Math.random() * Math.PI * 2,
      radius: def.bodyRadius * (scale / Math.max(def.scale, 0.01)),
      dying: false,
    });
  }

  /** Menu pies fly around the full screen and bounce off walls and each other — exactly one of each pie. */
  private buildFloatingPies(): void {
    const totalFloaters = PIE_TYPES.length;

    for (let i = 0; i < totalFloaters; i++) {
      const size = Phaser.Math.Between(46, 88);
      const radius = Math.round(size * 0.42);
      const state = this.placeFloater(radius);
      state.vx = Phaser.Math.FloatBetween(-180, 180);
      state.vy = Phaser.Math.FloatBetween(-150, 150);

      const pie = PIE_TYPES[i];
      const image = this.add.image(state.x, state.y, pie.assetKey).setAlpha(0.24).setDepth(DEPTHS.BACKGROUND + 1);
      image.setScale(size / Math.max(image.width, image.height));

      this.floaters.push({
        image,
        state,
        spinDegPerSecond: Phaser.Math.FloatBetween(-22, 22),
      });
    }
  }

  private placeFloater(radius: number): MenuFloaterState {
    let candidate: MenuFloaterState = {
      x: GAME_WIDTH / 2,
      y: GAME_HEIGHT / 2,
      vx: 0,
      vy: 0,
      radius,
    };

    for (let attempt = 0; attempt < 40; attempt++) {
      candidate = {
        x: Phaser.Math.Between(this.floaterBounds.minX + radius, this.floaterBounds.maxX - radius),
        y: Phaser.Math.Between(this.floaterBounds.minY + radius, this.floaterBounds.maxY - radius),
        vx: 0,
        vy: 0,
        radius,
      };

      const overlaps = this.floaters.some((floater) => {
        const dx = floater.state.x - candidate.x;
        const dy = floater.state.y - candidate.y;
        return Math.hypot(dx, dy) < floater.state.radius + candidate.radius + 24;
      });
      if (!overlaps) break;
    }

    return candidate;
  }

  /** Background-loads music (skipped by PreloadScene) so the loading screen stays fast. */
  private loadMusicDeferred(): void {
    const missing = Object.entries(MUSIC_FILES).filter(([key]) => !this.cache.audio.exists(key));
    if (missing.length === 0) return;
    for (const [key, path] of missing) this.load.audio(key, path);
    this.load.start();
  }

  private buildMuteToggle(): void {
    this.muteLabel = this.add
      .text(
        GAME_WIDTH - 40,
        40,
        this.audio.isMuted() ? '🔇 Muted' : '🔊 Sound',
        withEmojiPadding(
          {
            fontFamily: 'Trebuchet MS, sans-serif',
            fontSize: '30px',
            color: COLORS.cream,
          },
          30,
        ),
      )
      .setOrigin(1, 0)
      .setDepth(MENU_CHROME_DEPTH)
      .setInteractive({ useHandCursor: true });
    this.muteLabel.on('pointerdown', () => {
      // Pie falls onto the toggle; the sound state flips on splat.
      const cx = this.muteLabel.x - this.muteLabel.displayWidth / 2;
      const cy = this.muteLabel.y + this.muteLabel.displayHeight / 2;
      menuPieDrop(this, cx, cy, () => {
        const muted = !this.audio.isMuted();
        this.audio.setMuted(muted);
        this.muteLabel.setText(muted ? '🔇 Muted' : '🔊 Sound');
        if (!muted) this.audio.playMusic(AUDIO.musicMenu);
      });
    });
  }

  private layoutTopRight(): void {
    const button = document.getElementById('fullscreen-btn') as HTMLButtonElement | null;
    this.muteLabel?.setX(GAME_WIDTH - getHudRightInset(Boolean(button && !button.hidden)));
  }

  /**
   * Game-start flourish: Shushki jumps out from BEHIND the Play button, lands
   * below it, and the game begins seamlessly with her standing exactly there.
   */
  private startGame(): void {
    setConsentMenuLinks(false);
    if (this.starting) return;
    this.starting = true;
    this.audio.playSfx(AUDIO.uiClick);
    this.pieCard.hide();

    const bx = this.playButton.x;
    const by = this.playButton.y;
    const landY = Math.min(by + 190, GAME_HEIGHT - 130);
    const useAnims = hasPlayerAnims(this);

    const shushki = this.add
      .sprite(bx, by + 26, useAnims ? TEX.shushkiAnimJump : TEX.shushkiJump)
      .setDepth(4) // behind the Play button (depth 5)
      .setScale(useAnims ? 1.15 : 0.82)
      .setAlpha(0);
    if (useAnims) shushki.play(ANIM.jumpStart);

    this.tweens.add({ targets: shushki, alpha: 1, duration: 90 });
    // Up from behind the button…
    this.tweens.add({
      targets: shushki,
      y: by - 170,
      duration: 380,
      ease: 'Quad.easeOut',
      onStart: () => {
        if (useAnims) shushki.play(ANIM.jumpLoop, true);
      },
      onComplete: () => {
        // …and down onto the "stage", in front of everything.
        shushki.setDepth(20);
        this.tweens.add({
          targets: shushki,
          y: landY,
          duration: 360,
          ease: 'Quad.easeIn',
          onComplete: () => {
            if (useAnims) shushki.play(ANIM.jumpLand, true);
            this.time.delayedCall(140, () => {
              this.sound.stopAll();
              this.scene.start('GameScene', { playerX: bx, playerY: landY });
            });
          },
        });
      },
    });
  }
}
