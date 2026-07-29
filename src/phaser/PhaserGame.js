import Phaser from 'phaser';
import phaserConfig from './config';

/**
 * Creates and returns a Phaser.Game instance, parenting it
 * into the supplied DOM element.
 *
 * @param {HTMLElement} parentEl - The container div from React's ref.
 * @returns {Phaser.Game} The live game instance.
 */
export function createPhaserGame(parentEl) {
  if (!parentEl) {
    throw new Error('[PhaserGame] parentEl is required to mount the canvas.');
  }

  const config = {
    ...phaserConfig,
    scale: {
      ...phaserConfig.scale,
      parent: parentEl,
    },
  };

  const game = new Phaser.Game(config);

  // Expose a helper so React can push state into the active TableScene
  game.emitToTable = (eventName, data) => {
    const tableScene = game.scene.getScene('TableScene');
    if (tableScene && tableScene.scene.isActive()) {
      tableScene.events.emit(eventName, data);
    }
  };

  return game;
}
