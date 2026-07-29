import Phaser from 'phaser';

/**
 * BootScene — Minimal bootstrap scene.
 * Sets the game background to fully transparent and
 * immediately starts the PreloadScene.
 */
export default class BootScene extends Phaser.Scene {
  constructor() {
    super({ key: 'BootScene' });
  }

  create() {
    // Ensure the game canvas has no background fill
    this.cameras.main.setBackgroundColor('rgba(0,0,0,0)');

    // Transition immediately
    this.scene.start('PreloadScene');
  }
}
