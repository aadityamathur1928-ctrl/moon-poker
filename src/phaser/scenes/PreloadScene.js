import Phaser from 'phaser';

/**
 * PreloadScene — Loads background image and generates all game textures
 * at runtime (cards, chips, avatars) using Canvas drawing.
 */
export default class PreloadScene extends Phaser.Scene {
  constructor() {
    super({ key: 'PreloadScene' });
  }

  preload() {
    const { width, height } = this.cameras.main;
    const cx = width / 2;
    const cy = height / 2;

    // Loading bar
    const barWidth = 280;
    const barHeight = 6;
    const trackBg = this.add.rectangle(cx, cy, barWidth + 4, barHeight + 4, 0x2E3B55);
    trackBg.setOrigin(0.5);
    const progressBar = this.add.rectangle(cx - barWidth / 2, cy, 0, barHeight, 0x57F287);
    progressBar.setOrigin(0, 0.5);
    const loadingText = this.add.text(cx, cy - 24, 'Loading…', {
      fontFamily: 'Inter, sans-serif', fontSize: '13px', fontStyle: '600', color: '#8B9DC3',
    });
    loadingText.setOrigin(0.5);

    this.load.on('progress', (v) => { progressBar.width = barWidth * v; });
    this.load.on('complete', () => { trackBg.destroy(); progressBar.destroy(); loadingText.destroy(); });

    // Background image
    this.load.image('bg_cityscape', 'assets/background.png');

    // Generate textures after load
    this.generateCardTextures();
    this.generateChipTextures();
    this.generateAvatarTextures();
  }

  generateCardTextures() {
    const cw = 90, ch = 130;
    const suits = ['S', 'H', 'D', 'C'];
    const suitSymbols = { S: '♠', H: '♥', D: '♦', C: '♣' };
    const suitColors = { S: '#2B2D31', H: '#ED4245', D: '#5865F2', C: '#248046' };
    const ranks = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];

    // Card back — rich red with pattern
    const back = this.textures.createCanvas('card_back', cw, ch);
    const bc = back.getContext();
    this.roundRect(bc, 0, 0, cw, ch, 8, '#B83230');
    this.roundRect(bc, 3, 3, cw - 6, ch - 6, 6, '#C0392B');
    // Diamond pattern
    bc.fillStyle = '#A93226';
    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 4; c++) {
        const dx = 14 + c * 18, dy = 12 + r * 20;
        bc.save(); bc.translate(dx, dy); bc.rotate(Math.PI / 4);
        bc.fillRect(-5, -5, 10, 10); bc.restore();
      }
    }
    // Center emblem
    bc.fillStyle = '#D4544E';
    bc.beginPath(); bc.arc(cw / 2, ch / 2, 16, 0, Math.PI * 2); bc.fill();
    bc.fillStyle = '#C0392B';
    bc.beginPath(); bc.arc(cw / 2, ch / 2, 12, 0, Math.PI * 2); bc.fill();
    back.refresh();

    // Each card face
    for (const suit of suits) {
      for (const rank of ranks) {
        const key = `card_${rank}${suit}`;
        const canvas = this.textures.createCanvas(key, cw, ch);
        const ctx = canvas.getContext();
        this.roundRect(ctx, 0, 0, cw, ch, 8, '#FFFFFF');
        // Slight inner border
        ctx.strokeStyle = '#E0E0E0';
        ctx.lineWidth = 1;
        this.strokeRoundRect(ctx, 2, 2, cw - 4, ch - 4, 6);

        const color = suitColors[suit];
        const sym = suitSymbols[suit];

        ctx.fillStyle = color;
        ctx.font = 'bold 20px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(rank, 8, 26);
        ctx.font = '18px serif';
        ctx.fillText(sym, 8, 46);

        ctx.font = '42px serif';
        ctx.textAlign = 'center';
        ctx.fillText(sym, cw / 2, ch / 2 + 14);

        ctx.save();
        ctx.translate(cw - 8, ch - 8);
        ctx.rotate(Math.PI);
        ctx.font = 'bold 20px Inter, sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(rank, 0, 18);
        ctx.font = '18px serif';
        ctx.fillText(sym, 0, 38);
        ctx.restore();

        canvas.refresh();
      }
    }
  }

  generateChipTextures() {
    const s = 36;
    const configs = [
      { val: 1, bg: '#DBDEE1', fg: '#1E1F22', rim: '#BBBFC4' },
      { val: 5, bg: '#ED4245', fg: '#FFF', rim: '#C0392B' },
      { val: 10, bg: '#5865F2', fg: '#FFF', rim: '#4752C4' },
      { val: 25, bg: '#57F287', fg: '#1E1F22', rim: '#248046' },
      { val: 50, bg: '#FEE75C', fg: '#1E1F22', rim: '#D4A017' },
      { val: 100, bg: '#1E1F22', fg: '#DBDEE1', rim: '#383A40' },
      { val: 500, bg: '#9B59B6', fg: '#FFF', rim: '#7D3C98' },
      { val: 1000, bg: '#F0B232', fg: '#1E1F22', rim: '#C4911F' },
    ];
    for (const { val, bg, fg, rim } of configs) {
      const canvas = this.textures.createCanvas(`chip_${val}`, s, s);
      const ctx = canvas.getContext();
      const r = s / 2;
      // Rim/edge
      ctx.beginPath(); ctx.arc(r, r, r - 1, 0, Math.PI * 2);
      ctx.fillStyle = rim; ctx.fill();
      // Face
      ctx.beginPath(); ctx.arc(r, r, r - 3, 0, Math.PI * 2);
      ctx.fillStyle = bg; ctx.fill();
      // Dashes around edge
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        ctx.beginPath();
        ctx.arc(r, r, r - 2, a, a + 0.3);
        ctx.stroke();
      }
      // Value
      ctx.fillStyle = fg;
      ctx.font = `bold ${val >= 1000 ? 8 : 10}px Inter, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(val >= 1000 ? '1K' : String(val), r, r);
      canvas.refresh();
    }
  }

  generateAvatarTextures() {
    const s = 52;
    const colors = ['#5865F2','#57F287','#ED4245','#FEE75C','#EB459E','#F0B232','#9B59B6','#3498DB'];
    const emojis = ['🐰','🐸','🐱','🐻','🐷','🦊','🐼','🐶'];
    for (let i = 1; i <= 8; i++) {
      if (this.textures.exists(`avatar_${i}`)) continue; // Skip if loaded from image
      const canvas = this.textures.createCanvas(`avatar_${i}`, s, s);
      const ctx = canvas.getContext();
      const r = s / 2;
      ctx.beginPath(); ctx.arc(r, r, r, 0, Math.PI * 2);
      ctx.fillStyle = colors[i - 1]; ctx.fill();
      ctx.font = '24px serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(emojis[i - 1], r, r);
      canvas.refresh();
    }

    // Generate for the player keys as aliases
    const aliases = {
      aaditya: { color: '#5865F2', emoji: '🐰' },
      fally: { color: '#57F287', emoji: '🐸' },
      ayushkaim: { color: '#ED4245', emoji: '🐱' },
      chetan: { color: '#FEE75C', emoji: '🐻' },
      fall: { color: '#EB459E', emoji: '🐷' }
    };

    Object.entries(aliases).forEach(([key, val]) => {
      if (this.textures.exists(key)) return;
      const canvas = this.textures.createCanvas(key, s, s);
      const ctx = canvas.getContext();
      const r = s / 2;
      ctx.beginPath(); ctx.arc(r, r, r, 0, Math.PI * 2);
      ctx.fillStyle = val.color; ctx.fill();
      ctx.font = '24px serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(val.emoji, r, r);
      canvas.refresh();
    });
  }

  roundRect(ctx, x, y, w, h, rad, fill) {
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad); ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad); ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
  }

  strokeRoundRect(ctx, x, y, w, h, rad) {
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y); ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad); ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad); ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath(); ctx.stroke();
  }

  create() {
    this.scene.start('TableScene');
  }
}
