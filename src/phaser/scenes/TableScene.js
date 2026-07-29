import Phaser from 'phaser';
import { GAME_WIDTH, GAME_HEIGHT } from '../config';
import useGameStore from '../../state/gameStore';

/**
 * Computes player seat positions around the 2.5D table rim.
 * Positions are calculated along the outer ellipse.
 */
function computeSeatPositions(cx, cy, rx, ry) {
  return [
    { angle: Math.PI / 2,     label: 'You' },       // 0 - bottom center
    { angle: Math.PI * 0.75,  label: 'Locke' },     // 1 - bottom left
    { angle: Math.PI * 0.95,  label: 'Phibi' },     // 2 - mid left
    { angle: Math.PI * 1.22,  label: 'Nelly' },     // 3 - top left
    { angle: Math.PI * 1.78,  label: 'Graggle' },   // 4 - top right
    { angle: Math.PI * 0.05,  label: 'Locke' },     // 5 - mid right
    { angle: Math.PI * 0.25,  label: 'Mallow' },    // 6 - bottom right
  ].map((seat, i) => {
    const x = cx + rx * Math.cos(seat.angle);
    const y = cy + ry * Math.sin(seat.angle);
    return { ...seat, x, y, index: i };
  });
}

export default class TableScene extends Phaser.Scene {
  constructor() {
    super({ key: 'TableScene' });
    this.seatPositions = [];
    this.seatContainers = [];
    this.communitySlots = [];
    this.opponentCards = [];
    this.gameState = null;
    this.timerGraphics = null;
    this.currentTimerPlayer = -1;
    this.currentTimerValue = 0;
  }

  create() {
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2 + 30;

    // ═════════════════════════════════════
    //  DEPTH 0 — Background
    // ═════════════════════════════════════
    if (this.textures.exists('bg_cityscape')) {
      const bg = this.add.image(cx, GAME_HEIGHT / 2, 'bg_cityscape');
      const scale = Math.max(GAME_WIDTH / bg.width, GAME_HEIGHT / bg.height);
      bg.setScale(scale);
      bg.setDepth(0);
    } else {
      const bg = this.add.rectangle(cx, GAME_HEIGHT / 2, GAME_WIDTH, GAME_HEIGHT, 0x1A1040);
      bg.setDepth(0);
    }

    // ═════════════════════════════════════
    //  DEPTH 1 — 2.5D Table Structure
    // ═════════════════════════════════════
    this.tableLayer = this.add.container(0, 0);
    this.tableLayer.setDepth(1);

    const rx = 380;
    const ry = 230;
    const rimThickness = 32; // 3D depth of the table edge
    const rimWidth = 40;     // Width of the rim ring

    const tableGraphics = this.add.graphics();
    this.tableLayer.add(tableGraphics);

    // 1. Drop shadow
    tableGraphics.fillStyle(0x000000, 0.3);
    tableGraphics.fillEllipse(cx, cy + rimThickness + 15, (rx + rimWidth) * 2 + 10, (ry + rimWidth) * 2 + 10, 128);

    // 2. Table Rim - Bottom face (depth) - Darker blue-grey
    tableGraphics.fillStyle(0x323B54, 1);
    tableGraphics.fillEllipse(cx, cy + rimThickness, (rx + rimWidth) * 2, (ry + rimWidth) * 2, 128);

    // 3. Table Rim - Top face - Soft blue-grey
    tableGraphics.fillStyle(0x4A5675, 1);
    tableGraphics.fillEllipse(cx, cy, (rx + rimWidth) * 2, (ry + rimWidth) * 2, 128);

    // 4. Inner Cyan Border (Thick)
    tableGraphics.lineStyle(8, 0x43B5C4, 1);
    tableGraphics.strokeEllipse(cx, cy, rx * 2 + 4, ry * 2 + 4, 128);

    // 5. Playing Surface - Lush felt green
    tableGraphics.fillStyle(0x5DB87A, 1);
    tableGraphics.fillEllipse(cx, cy, rx * 2, ry * 2, 128);

    // 6. Center Table Ring (Subtle darker green oval in the middle)
    tableGraphics.lineStyle(4, 0x51A36A, 0.5);
    tableGraphics.strokeEllipse(cx, cy, rx * 1.3, ry * 1.3, 128);

    // 7. Dealer Robot Head (Top center)
    const headX = cx;
    const headY = cy - ry - rimWidth + 10;
    
    // Head shadow/base
    tableGraphics.fillStyle(0x13161E, 1);
    tableGraphics.beginPath();
    tableGraphics.arc(headX, headY + 10, 60, Math.PI, 0);
    tableGraphics.fill();

    // Head main dome
    tableGraphics.fillStyle(0x1B212D, 1);
    tableGraphics.beginPath();
    tableGraphics.arc(headX, headY, 60, Math.PI, 0);
    tableGraphics.fill();

    // Glass reflection on dome
    tableGraphics.fillStyle(0xFFFFFF, 0.1);
    tableGraphics.beginPath();
    tableGraphics.arc(headX, headY, 50, Math.PI, Math.PI * 1.5);
    tableGraphics.lineTo(headX, headY);
    tableGraphics.fill();

    // Eyes
    tableGraphics.fillStyle(0xFEE75C, 1);
    tableGraphics.fillRect(headX - 25, headY - 30, 8, 4);
    tableGraphics.fillRect(headX + 17, headY - 30, 8, 4);

    // Smile
    tableGraphics.lineStyle(2, 0x4A5675, 1);
    tableGraphics.beginPath();
    tableGraphics.arc(headX, headY - 15, 10, 0, Math.PI);
    tableGraphics.stroke();

    // Dealer card slot
    tableGraphics.fillStyle(0x111319, 1);
    tableGraphics.fillRoundedRect(cx - 30, cy - ry - 20, 60, 10, 5);

    // Calculate exact rim center for avatars
    const rimCenterX = rx + rimWidth / 2 - 10;
    const rimCenterY = ry + rimWidth / 2 - 10;
    this.seatPositions = computeSeatPositions(cx, cy, rimCenterX, rimCenterY);

    // ═════════════════════════════════════
    //  DEPTH 2 — Pot Display & Community Cards
    // ═════════════════════════════════════
    this.communityLayer = this.add.container(0, 0);
    this.communityLayer.setDepth(2);

    // Pot Text ("POT" on top, pill with "$0" and arrow below)
    const potLabel = this.add.text(cx, cy - 85, 'POT', {
      fontFamily: 'Inter, sans-serif', fontSize: '18px', fontStyle: '800', color: '#FFFFFF', align: 'center'
    });
    potLabel.setOrigin(0.5);
    potLabel.setAlpha(0.9);
    this.communityLayer.add(potLabel);

    const potBg = this.add.graphics();
    potBg.fillStyle(0x2B2D31, 0.9); // Discord dark pill
    potBg.fillRoundedRect(cx - 60, cy - 70, 120, 26, 13);
    
    // Play/Arrow icon inside pot pill
    potBg.fillStyle(0xFFFFFF, 1);
    potBg.beginPath();
    potBg.moveTo(cx + 45, cy - 61);
    potBg.lineTo(cx + 45, cy - 53);
    potBg.lineTo(cx + 51, cy - 57);
    potBg.closePath();
    potBg.fill();
    this.communityLayer.add(potBg);

    this.potText = this.add.text(cx - 5, cy - 57, '$0', {
      fontFamily: 'Inter, sans-serif', fontSize: '14px', fontStyle: '700', color: '#FFFFFF', align: 'center'
    });
    this.potText.setOrigin(0.5);
    this.communityLayer.add(this.potText);

    // ═════════════════════════════════════
    //  DEPTH 3 & 4 — Chips & Hole Cards
    // ═════════════════════════════════════
    this.chipLayer = this.add.container(0, 0);
    this.chipLayer.setDepth(3);

    this.pocketLayer = this.add.container(0, 0);
    this.pocketLayer.setDepth(4);

    // Local Player Hole Cards & Hand Strength
    const hcY = GAME_HEIGHT - 140; // Moved up to avoid UI overlap
    
    // Local Player Badge (Bottom Center, shifted right to avoid card overlaps)
    this.localPlayerBadge = this.add.container(cx + 140, hcY + 20);
    const localBg = this.add.circle(0, 0, 30, 0x2B2D31);
    this.localAvatar = this.add.image(0, 0, 'aaditya');
    this.localAvatar.setDisplaySize(60, 60);
    const localMask = this.add.circle(cx + 140, hcY + 20, 28, 0xffffff).setVisible(false);
    this.localAvatar.setMask(localMask.createGeometryMask());
    
    const localName = this.add.text(40, -10, 'AADITYA MATHUR', {
      fontFamily: 'Inter, sans-serif', fontSize: '10px', fontStyle: '800', color: '#B5BAC1'
    });
    this.localChipsText = this.add.text(40, 5, '$1,500', {
      fontFamily: 'Inter, sans-serif', fontSize: '14px', fontStyle: '800', color: '#FFFFFF'
    });
    this.localPlayerBadge.add([localBg, this.localAvatar, localName, this.localChipsText]);
    this.pocketLayer.add(this.localPlayerBadge);

    this.localHoleCards = [];
    for (let i = 0; i < 2; i++) {
      const hcX = cx + (i === 0 ? -30 : 30); // Closer together
      const rot = i === 0 ? -0.1 : 0.15; // Less extreme rotation
      
      const card = this.add.image(hcX, hcY, 'card_back');
      card.setDisplaySize(72, 104); // Slightly smaller to match screenshot
      card.setRotation(rot);
      
      const shadow = this.add.image(hcX, hcY + 6, 'card_back');
      shadow.setDisplaySize(72, 104);
      shadow.setRotation(rot);
      shadow.setTint(0x000000);
      shadow.setAlpha(0.2);
      
      this.pocketLayer.add([shadow, card]);
      this.localHoleCards.push({ card, shadow });
    }

    // Local Hand Strength Indicator
    this.localHandBadge = this.add.graphics();
    this.localHandBadge.fillStyle(0x1E1F22, 0.9);
    this.localHandBadge.fillRoundedRect(cx - 75, GAME_HEIGHT - 25, 150, 24, 12);
    this.localHandBadge.lineStyle(2, 0x4A5C7A, 1);
    this.localHandBadge.strokeRoundedRect(cx - 75, GAME_HEIGHT - 25, 150, 24, 12);
    
    this.localHandText = this.add.text(cx, GAME_HEIGHT - 13, '', {
      fontFamily: 'Inter, sans-serif', fontSize: '12px', fontStyle: '800', color: '#57F287', align: 'center'
    }).setOrigin(0.5);
    
    this.pocketLayer.add([this.localHandBadge, this.localHandText]);
    this.localHandBadge.setVisible(false);
    this.localHandText.setVisible(false);

    // ═════════════════════════════════════
    //  DEPTH 5 — Player Panels
    // ═════════════════════════════════════
    this.seatContainers = [];

    this.seatPositions.forEach((pos, i) => {
      const container = this.add.container(pos.x, pos.y);
      container.setDepth(5);

      if (i !== 0) { 
        // Avatar Background & Border (Like screenshot: thick border)
        const ringSize = 34;
        const bgCircle = this.add.circle(0, 0, ringSize, 0x2B2D31);
        
        const avatarKey = `avatar_${(i % 8) + 1}`;
        const avatar = this.add.image(0, 0, avatarKey);
        avatar.setDisplaySize(ringSize * 2, ringSize * 2);
        
        const maskShape = this.add.circle(pos.x, pos.y, ringSize - 2, 0xffffff);
        maskShape.setVisible(false);
        avatar.setMask(maskShape.createGeometryMask());

        // Name/Chip Pill Badge (Dark blue, tucked under the avatar)
        const isRightSide = pos.x > cx;
        const badgeX = isRightSide ? -100 : 20;
        const badgeY = 0;
        
        const badgeContainer = this.add.container(badgeX, badgeY);
        
        const badgeBg = this.add.graphics();
        badgeBg.fillStyle(0x2B2D31, 0.85);
        badgeBg.fillRoundedRect(0, -20, 100, 40, 20);

        const textX = isRightSide ? 80 : 20;
        const textAlign = isRightSide ? 'right' : 'left';
        const textOriginX = isRightSide ? 1 : 0;

        const name = this.add.text(textX, -6, pos.label.toUpperCase(), {
          fontFamily: 'Inter, sans-serif', fontSize: '10px', fontStyle: '600', color: '#B5BAC1', align: textAlign
        }).setOrigin(textOriginX, 0.5);

        const chips = this.add.text(textX, 8, '$1,000', {
          fontFamily: 'Inter, sans-serif', fontSize: '13px', fontStyle: '800', color: '#FFFFFF', align: textAlign
        }).setOrigin(textOriginX, 0.5);

        badgeContainer.add([badgeBg, name, chips]);

        // Opponent static hole cards (hidden by default, positioned to the outer side of avatar)
        const cardsX = isRightSide ? 45 : -45;
        const oppCardsContainer = this.add.container(cardsX, badgeY);
        const c1 = this.add.image(-10, 0, 'card_back');
        c1.setScale(0.35); c1.setRotation(-0.1);
        const c2 = this.add.image(10, 0, 'card_back');
        c2.setScale(0.35); c2.setRotation(0.1);
        oppCardsContainer.add([c1, c2]);
        oppCardsContainer.setVisible(false);

        // Hand Strength Badge (below the opponent cards, off the table felt)
        const handStrengthBg = this.add.graphics();
        handStrengthBg.fillStyle(0x1E1F22, 0.9);
        handStrengthBg.fillRoundedRect(cardsX - 50, 25, 100, 20, 10);
        
        const handStrengthText = this.add.text(cardsX, 35, '', {
          fontFamily: 'Inter, sans-serif', fontSize: '10px', fontStyle: '800', color: '#57F287', align: 'center'
        }).setOrigin(0.5);
        
        handStrengthBg.setVisible(false);
        handStrengthText.setVisible(false);

        container.setVisible(false);
        container.add([oppCardsContainer, badgeContainer, bgCircle, avatar, handStrengthBg, handStrengthText]);
        this.seatContainers.push({ container, avatar, name, chips, handStrengthBg, handStrengthText, oppCardsContainer, index: i });
      } else {
        this.seatContainers.push({ container, index: 0, isLocal: true });
      }
    });

    // ═════════════════════════════════════
    //  Event Listeners (React → Phaser bridge)
    // ═════════════════════════════════════
    this.events.on('EXTERNAL_STATE_CHANGE', this.handleStateChange, this);
    this.events.on('shutdown', () => {
      this.events.off('EXTERNAL_STATE_CHANGE', this.handleStateChange, this);
    });
    
    // Initialize community slots coordinates
    const slotSpacing = 65;
    const startX = cx - (slotSpacing * 2);
    const slotY = cy - 10;
    for (let i = 0; i < 5; i++) {
      this.communitySlots.push({ x: startX + (i * slotSpacing), y: slotY, sprite: null });
    }

    this.timerGraphics = this.add.graphics();
    this.timerGraphics.setDepth(6);

    this.events.emit('TABLE_SCENE_READY');
  }

  onPhaseChanged(fromPhase, toPhase, snapshot) {
    console.log(`[TableScene] Phase: ${fromPhase} → ${toPhase}`);
    
    if (toPhase === 'DEALING') {
      this.dealInitialCards(snapshot);
    } else if (toPhase === 'FLOP') {
      this.dealCommunityCards(snapshot, 0, 3);
    } else if (toPhase === 'TURN') {
      this.dealCommunityCards(snapshot, 3, 4);
    } else if (toPhase === 'RIVER') {
      this.dealCommunityCards(snapshot, 4, 5);
    } else if (toPhase === 'SHOWDOWN') {
      this.showShowdown(snapshot);
    } else if (toPhase === 'WAITING' || (toPhase === 'PRE_FLOP' && fromPhase !== 'DEALING')) {
      this.clearCards();
    }
  }

  clearCards() {
    // Hide all community cards
    this.communitySlots.forEach(slot => {
      if (slot.sprite) slot.sprite.setVisible(false);
    });
    // Hide local hole cards
    this.localHoleCards.forEach(hc => {
      hc.card.setVisible(false);
      hc.shadow.setVisible(false);
    });
    // Destroy opponent floating cards if any exist
    if (this.opponentCards) {
      this.opponentCards.forEach(c => {
        if (c.sprite) c.sprite.destroy();
        else if (c.destroy) c.destroy();
      });
    }
    this.opponentCards = [];
  }

  dealInitialCards(snapshot) {
    this.clearCards();
    
    const deckX = GAME_WIDTH / 2;
    const deckY = GAME_HEIGHT / 2 - 120; // Top dealer slot area

    let delay = 0;
    const dealDuration = 300;

    // Deal 2 cards to each active player
    for (let c = 0; c < 2; c++) {
      snapshot.players.forEach((player, i) => {
        if (!player.id || player.isFolded) return;
        
        const isLocal = i === 0;
        let targetX, targetY, targetRot, finalScaleX, finalScaleY;
        
        if (isLocal) {
          // Target local hole cards
          const hc = this.localHoleCards[c];
          targetX = hc.card.x;
          targetY = hc.card.y;
          targetRot = hc.card.rotation;
          finalScaleX = 80 / 90; // target width / original texture width
          finalScaleY = 116 / 130;
          
          hc.card.setVisible(true);
          hc.card.setTexture('card_back'); // Start face down
          hc.shadow.setVisible(true);
          hc.shadow.setAlpha(0);
          
          // Animate from deck
          hc.card.setPosition(deckX, deckY);
          hc.card.setRotation(0);
          hc.card.setScale(0.5);

          this.tweens.add({
            targets: hc.card,
            x: targetX, y: targetY, rotation: targetRot, scaleX: finalScaleX, scaleY: finalScaleY,
            duration: dealDuration,
            delay: delay,
            ease: 'Back.easeOut',
            onComplete: () => {
              // Flip to reveal local card
              const finalKey = player.holeCards[c];
              if (finalKey) this.flipCard(hc.card, 'card_back', finalKey, targetRot, finalScaleX);
              this.tweens.add({ targets: hc.shadow, alpha: 0.3, duration: 200 });
            }
          });
        } else {
          const seat = this.seatContainers[i];
          const isRightSide = seat.container.x > GAME_WIDTH / 2;
          const cardsX = isRightSide ? 45 : -45;
          const targetX = seat.container.x + cardsX + (c === 0 ? -10 : 10);
          const targetY = seat.container.y;
          const targetRot = c === 0 ? -0.1 : 0.1;
          
          const oppCard = this.add.image(deckX, deckY, 'card_back');
          oppCard.setDepth(4);
          oppCard.setScale(0.5);
          
          this.tweens.add({
            targets: oppCard,
            x: targetX, y: targetY, rotation: targetRot, scale: 0.35,
            duration: dealDuration,
            delay: delay,
            ease: 'Back.easeOut'
          });
          
          this.opponentCards.push({ sprite: oppCard, playerIndex: i, cardIndex: c, targetRot: targetRot });
        }
        delay += 100;
      });
    }

    // Auto-transition to PRE_FLOP after deal finishes
    this.time.delayedCall(delay + dealDuration + 300, () => {
      useGameStore.getState().updateGameState({ tableState: 'PRE_FLOP' });
    });
  }

  dealCommunityCards(snapshot, startIdx, endIdx) {
    const deckX = GAME_WIDTH / 2;
    const deckY = GAME_HEIGHT / 2 - 120;
    
    let delay = 0;
    for (let i = startIdx; i < endIdx; i++) {
      const cardKey = snapshot.communityCards[i];
      if (!cardKey) continue;
      
      const slot = this.communitySlots[i];
      if (!slot.sprite) {
        slot.sprite = this.add.image(deckX, deckY, 'card_back');
        slot.sprite.setDepth(2);
        this.communityLayer.add(slot.sprite);
      }
      
      slot.sprite.setVisible(true);
      slot.sprite.setTexture('card_back');
      slot.sprite.setPosition(deckX, deckY);
      slot.sprite.setScale(0.5);
      
      const targetScale = 60 / 90; // slot width / texture width

      this.tweens.add({
        targets: slot.sprite,
        x: slot.x, y: slot.y, scaleX: targetScale, scaleY: 88 / 130,
        duration: 400,
        delay: delay,
        ease: 'Cubic.easeOut',
        onComplete: () => {
          this.flipCard(slot.sprite, 'card_back', cardKey, 0, targetScale);
        }
      });
      delay += 150;
    }
  }

  flipCard(cardSprite, backKey, faceKey, finalRot = 0, finalScaleX = 1) {
    // 3D flip effect using scaleX
    this.tweens.add({
      targets: cardSprite,
      scaleX: 0,
      duration: 150,
      ease: 'Power2',
      onComplete: () => {
        cardSprite.setTexture(faceKey);
        this.tweens.add({
          targets: cardSprite,
          scaleX: finalScaleX,
          duration: 150,
          ease: 'Power2'
        });
      }
    });
  }

  handleStateChange(snapshot) {
    const prev = this.gameState;
    this.gameState = snapshot;

    // Update local timer state when active player changes
    if (!prev || prev.activePlayerIndex !== snapshot.activePlayerIndex) {
      if (snapshot.activePlayerIndex !== -1 && snapshot.activePlayerIndex !== undefined) {
        this.currentTimerPlayer = snapshot.activePlayerIndex;
        this.currentTimerValue = (snapshot.turnTimer !== undefined ? snapshot.turnTimer : 18) * 1000;
      } else {
        this.currentTimerPlayer = -1;
        this.currentTimerValue = 0;
      }
    } else if (snapshot.activePlayerIndex !== -1 && snapshot.activePlayerIndex !== undefined) {
      // Synchronize timer if they drift by more than 1 second
      const expectedMs = snapshot.turnTimer * 1000;
      if (Math.abs(this.currentTimerValue - expectedMs) > 1000) {
        this.currentTimerValue = expectedMs;
      }
    }

    if (prev && prev.tableState !== snapshot.tableState) {
      this.onPhaseChanged(prev.tableState, snapshot.tableState, snapshot);
    } else if (!prev && snapshot.tableState === 'SHOWDOWN') {
      // Safety net: scene became active mid-showdown
      this.showShowdown(snapshot);
    }

    if (this.potText) {
      const formatted = snapshot.pot >= 1000
        ? `$${(snapshot.pot / 1000).toFixed(1)}K`
        : `$${snapshot.pot.toLocaleString()}`;
      this.potText.setText(formatted);
    }

    if (snapshot.players) {
      // First, hide all bot seats
      this.seatContainers.forEach(seat => {
        if (!seat.isLocal && seat.container) {
          seat.container.setVisible(false);
        }
      });
      
      snapshot.players.forEach((player, i) => {
        if (i >= this.seatContainers.length) return;
        const seat = this.seatContainers[i];
        
        // Handle Hand Strength display
        if (player.handStrength) {
          const strengthColor = player.isFolded ? '#ED4245' : '#57F287';
          const strengthText = player.isFolded ? 'Folded' : player.handStrength;
          
          if (seat.isLocal) {
            this.localHandBadge.setVisible(true);
            this.localHandText.setVisible(true);
            this.localHandText.setText(strengthText);
            this.localHandText.setColor(strengthColor);
          } else {
            // Hide bot hand strengths unless they are folded or it is the showdown phase
            const showBotStrength = player.isFolded || snapshot.tableState === 'SHOWDOWN';
            if (showBotStrength) {
              seat.handStrengthBg.setVisible(true);
              seat.handStrengthText.setVisible(true);
              seat.handStrengthText.setText(strengthText);
              seat.handStrengthText.setColor(strengthColor);
            } else {
              seat.handStrengthBg.setVisible(false);
              seat.handStrengthText.setVisible(false);
            }
          }
        } else {
          if (seat.isLocal) {
            this.localHandBadge.setVisible(false);
            this.localHandText.setVisible(false);
          } else {
            seat.handStrengthBg.setVisible(false);
            seat.handStrengthText.setVisible(false);
          }
        }

        const prevPlayer = prev ? prev.players[i] : null;
        if (prevPlayer && player.currentBet > prevPlayer.currentBet) {
          const diff = player.currentBet - prevPlayer.currentBet;
          this.animateChipBet(i, diff);
        }

        if (seat.isLocal) {
          // Keep local player's chips text updated in real time
          if (this.localChipsText) {
            this.localChipsText.setText(`$${player.chips.toLocaleString()}`);
          }
          return;
        }

        if (player.id) {
          seat.container.setVisible(true);
          seat.name.setText((player.name || `PLAYER ${i + 1}`).substring(0, 15).toUpperCase());
          seat.chips.setText(`$${player.chips.toLocaleString()}`);
          if (player.avatarUrl) {
            seat.avatar.setTexture(player.avatarUrl);
          }
          
          if (player.holeCards && player.holeCards.length > 0 && !player.isFolded) {
            seat.oppCardsContainer.setVisible(true);
          } else {
            seat.oppCardsContainer.setVisible(false);
          }
          
          if (player.isFolded) {
             seat.avatar.setTint(0x555555); // Darken avatar if folded
          } else {
             seat.avatar.clearTint();
          }

        } else {
          seat.container.setVisible(false);
        }
      });
    }
  }
  animateChipBet(seatIndex, amount) {
    const cx = GAME_WIDTH / 2;
    const seat = this.seatContainers[seatIndex];
    
    let startX = cx;
    let startY = GAME_HEIGHT - 60; // local player
    if (seat && !seat.isLocal) {
      startX = seat.container.x;
      startY = seat.container.y;
    }
    
    const chipKey = amount >= 1000 ? 'chip_1000' : 
                    amount >= 500 ? 'chip_500' : 
                    amount >= 100 ? 'chip_100' : 
                    amount >= 25 ? 'chip_25' : 'chip_10';
                    
    const chip = this.add.image(startX, startY, chipKey);
    chip.setDepth(4);
    if (this.chipLayer) this.chipLayer.add(chip);

    const potX = GAME_WIDTH / 2;
    const potY = GAME_HEIGHT / 2 - 80; // slightly below community cards

    this.tweens.add({
      targets: chip,
      x: potX + Phaser.Math.Between(-30, 30),
      y: potY + Phaser.Math.Between(-20, 20),
      rotation: Phaser.Math.FloatBetween(-Math.PI, Math.PI),
      duration: 450,
      ease: 'Back.easeOut',
      scale: 0.8,
      onComplete: () => {
        // Automatically destroy the chip after it lands so it doesn't pile up infinitely
        chip.destroy();
      }
    });
  }

  showShowdown(snapshot) {
    // Flip all active opponent cards
    this.opponentCards.forEach(cardObj => {
      const player = snapshot.players[cardObj.playerIndex];
      if (player && player.holeCards && !player.isFolded) {
        const faceKey = player.holeCards[cardObj.cardIndex];
        if (faceKey && cardObj.sprite) {
          this.flipCard(cardObj.sprite, 'card_back', faceKey, cardObj.targetRot, 0.35);
        }
      }
    });

    // Show a winner banner or something simple
    const cx = GAME_WIDTH / 2;
    const cy = GAME_HEIGHT / 2;
    const bg = this.add.graphics();
    bg.fillStyle(0x000000, 0.7);
    bg.fillRect(0, cy - 40, GAME_WIDTH, 80);
    
    // Find winner logic (simply pick highest hand strength as demo)
    const activePlayers = snapshot.players.filter(p => p.id && !p.isFolded);
    const winTexts = ['Straight Flush', 'Four of a Kind', 'Full House', 'Flush', 'Straight', 'Three of a Kind', 'Two Pair', 'Pair', 'High Card'];
    activePlayers.sort((a, b) => {
      const aRank = winTexts.indexOf(a.handStrength);
      const bRank = winTexts.indexOf(b.handStrength);
      return aRank - bRank; // Lower index means better hand
    });
    const winner = activePlayers[0];
    
    const handName = (winner && winner.handStrength) ? ` WITH ${winner.handStrength.toUpperCase()}` : '';
    const textStr = winner ? `${winner.name.toUpperCase()} WINS${handName}` : 'SHOWDOWN';

    const text = this.add.text(cx, cy, textStr, {
      fontFamily: 'Inter, sans-serif', fontSize: '32px', fontStyle: '900', color: '#FEE75C'
    }).setOrigin(0.5);
    
    bg.setDepth(10);
    text.setDepth(10);
    
    this.tweens.add({
      targets: [bg, text],
      alpha: 0,
      duration: 500,
      delay: 2500,
      onComplete: () => {
        bg.destroy();
        text.destroy();
        // Kick off the next round automatically
        useGameStore.getState().resetRound();
      }
    });
  }

  update(time, delta) {
    if (this.timerGraphics) {
      this.timerGraphics.clear();
    }

    // Only draw timer if a valid player has an active turn
    if (
      this.currentTimerPlayer !== undefined &&
      this.currentTimerPlayer !== null &&
      this.currentTimerPlayer !== -1 &&
      this.gameState &&
      ['PRE_FLOP', 'FLOP', 'TURN', 'RIVER'].includes(this.gameState.tableState)
    ) {
      this.currentTimerValue -= delta;
      if (this.currentTimerValue < 0) {
        this.currentTimerValue = 0;
      }

      const progress = this.currentTimerValue / 18000;

      // Determine center coordinates and radius
      let targetX, targetY, radius;
      if (this.currentTimerPlayer === 0) {
        targetX = GAME_WIDTH / 2 + 140;
        targetY = GAME_HEIGHT - 120;
        radius = 33;
      } else {
        const pos = this.seatPositions[this.currentTimerPlayer];
        if (pos) {
          targetX = pos.x;
          targetY = pos.y;
          radius = 37;
        }
      }

      if (targetX !== undefined) {
        // 1. Draw outer subtle grey track ring
        this.timerGraphics.lineStyle(4, 0x2B2D31, 0.6);
        this.timerGraphics.strokeCircle(targetX, targetY, radius);

        // 2. Determine color based on progress
        let color = 0x57F287; // Discord Green
        if (progress < 0.2) {
          color = 0xED4245; // Discord Red
        } else if (progress < 0.5) {
          color = 0xFEE75C; // Discord Yellow
        }

        // 3. Draw active progress arc (starts at top, goes clockwise)
        this.timerGraphics.lineStyle(4, color, 1);
        this.timerGraphics.beginPath();
        this.timerGraphics.arc(
          targetX,
          targetY,
          radius,
          -Math.PI / 2,
          -Math.PI / 2 + progress * Math.PI * 2,
          false
        );
        this.timerGraphics.strokePath();
      }
    }
  }
}
