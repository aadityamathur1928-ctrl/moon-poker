import Phaser from 'phaser';
import BootScene from './scenes/BootScene';
import PreloadScene from './scenes/PreloadScene';
import TableScene from './scenes/TableScene';

/**
 * Base Phaser 3 configuration.
 *
 * - `transparent: true` lets the React dark background show through,
 *   avoiding a double-paint of the bg color.
 * - Scale mode FIT keeps the 16:9 canvas responsive at any window size.
 * - Physics is disabled; all motion is tween-driven with custom spring easing.
 */
const GAME_WIDTH = 1280;
const GAME_HEIGHT = 720;

const phaserConfig = {
  type: Phaser.AUTO,
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  transparent: true,
  antialias: true,
  roundPixels: true,
  pixelArt: false,

  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    parent: undefined, // set dynamically when mounting
  },

  scene: [BootScene, PreloadScene, TableScene],

  // No physics — all animation is tween-based
  physics: {
    default: false,
  },

  // Render settings
  render: {
    antialias: true,
    antialiasGL: true,
    desynchronized: false,
  },

  // Audio
  audio: {
    disableWebAudio: false,
  },
};

export { GAME_WIDTH, GAME_HEIGHT };
export default phaserConfig;
