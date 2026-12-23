/**
 * Generates clearly labeled placeholder sprite-sheet PNG data URLs on the client
 * (NEVER pretending to be original FFRS pixels!) so the workshop runs immediately
 * out of the box with crisp, anatomically posed mannequins whose boots and blades
 * match the auto guide points.
 */

const CELL = 320;

export interface GeneratedPlaceholderAtlases {
  unit0010: string;
  monster419: string;
  weapon_common01: string;
  hit_spark01: string;
}

function drawHeroPose(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  pose: string,
  frameIdx: number,
  frameCount: number
) {
  const cx = ox + 160;
  const footY = oy + 260;
  const u = frameCount > 1 ? frameIdx / (frameCount - 1) : 0;

  let leftFootX = cx - 16;
  let rightFootX = cx + 16;
  let leftFootY = footY;
  let rightFootY = footY;
  let bodyLean = 0;
  let bodyBob = 0;
  let wBase = { x: cx + 16, y: footY - 72 };
  let wTip = { x: cx + 66, y: footY - 120 };
  let slashArc = false;
  let castGlow = false;
  let victory = false;

  if (pose === 'step_front') {
    const ph = (frameIdx / frameCount) * Math.PI * 2;
    const stride = Math.sin(ph) * 18;
    leftFootX = cx - 15 - stride;
    rightFootX = cx + 15 + stride;
    bodyLean = 0.12;
    bodyBob = -Math.abs(Math.cos(ph)) * 5;
    wBase = { x: cx + 15, y: footY - 75 + bodyBob };
    wTip = { x: cx + 62, y: footY - 112 + Math.sin(ph) * 6 + bodyBob };
  } else if (pose === 'idle') {
    bodyBob = Math.sin((frameIdx / frameCount) * Math.PI * 2) * 3;
    wBase = { x: cx + 16, y: footY - 72 + bodyBob };
    wTip = { x: cx + 66, y: footY - 120 + bodyBob };
  } else if (pose === 'attack') {
    leftFootX = cx - 22;
    rightFootX = cx + 24;
    bodyLean = u < 0.4 ? -0.18 : 0.28;
    bodyBob = u < 0.4 ? -4 : 2;
    const wAngle = -2.2 + u * 2.8;
    wBase = { x: cx + 22, y: footY - 80 + bodyBob };
    wTip = {
      x: wBase.x + Math.cos(wAngle) * 86,
      y: wBase.y + Math.sin(wAngle) * 86,
    };
    slashArc = frameIdx >= 5 && frameIdx <= 10;
  } else if (pose === 'step_back') {
    const hop = Math.sin(u * Math.PI);
    leftFootX = cx - 14;
    rightFootX = cx + 14;
    leftFootY = footY - hop * 18;
    rightFootY = footY - hop * 14;
    bodyLean = -0.2;
    bodyBob = -hop * 16;
    wBase = { x: cx + 12, y: footY - 76 + bodyBob };
    wTip = { x: cx + 60, y: footY - 112 + bodyBob };
  } else if (pose === 'cast') {
    const raise = Math.sin(u * Math.PI);
    bodyBob = -raise * 4;
    wBase = { x: cx + 16, y: footY - 90 - raise * 24 };
    wTip = { x: cx + 40, y: footY - 168 - raise * 22 };
    castGlow = true;
  } else if (pose === 'victory') {
    victory = true;
    bodyBob = Math.sin((frameIdx / frameCount) * Math.PI * 2) * 3;
    wBase = { x: cx + 2, y: footY - 118 + bodyBob };
    wTip = { x: cx + 2, y: footY - 190 + bodyBob };
  }

  ctx.save();

  // Subtle cell marker tag tucked cleanly below foot line
  ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.font = '10px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`占位 ${pose}#${frameIdx}`, cx, oy + 296);
  ctx.textAlign = 'left';

  // Soft cast aura
  if (castGlow) {
    const grad = ctx.createRadialGradient(wTip.x, wTip.y, 6, wTip.x, wTip.y, 48);
    grad.addColorStop(0, 'rgba(56, 189, 248, 0.8)');
    grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(wTip.x, wTip.y, 48, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.beginPath();
  ctx.ellipse(cx, footY + 2, 34, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs
  const hipY = footY - 56 + bodyBob;
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 8, hipY);
  ctx.lineTo(leftFootX, leftFootY - 6);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx + 8, hipY);
  ctx.lineTo(rightFootX, rightFootY - 6);
  ctx.stroke();

  // Boots (crisp silhouette for foot anchor accuracy)
  ctx.fillStyle = '#0f172a';
  ctx.strokeStyle = '#60a5fa';
  ctx.lineWidth = 2;
  for (const [fx, fy] of [
    [leftFootX, leftFootY],
    [rightFootX, rightFootY],
  ]) {
    ctx.beginPath();
    ctx.roundRect(fx - 10, fy - 12, 24, 12, 4);
    ctx.fill();
    ctx.stroke();
  }

  // Cape
  ctx.save();
  ctx.translate(cx, hipY - 40);
  ctx.rotate(bodyLean);
  ctx.fillStyle = '#1e3a8a';
  ctx.beginPath();
  ctx.moveTo(-14, 0);
  ctx.lineTo(-42 - (victory ? 8 : 0), 68);
  ctx.lineTo(-8, 62);
  ctx.closePath();
  ctx.fill();

  // Torso armor
  ctx.fillStyle = '#e2e8f0';
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(-20, -4, 40, 54, 10);
  ctx.fill();
  ctx.stroke();

  // Shoulder pauldrons
  ctx.fillStyle = '#3b82f6';
  ctx.beginPath();
  ctx.arc(-18, 4, 11, 0, Math.PI * 2);
  ctx.arc(18, 4, 11, 0, Math.PI * 2);
  ctx.fill();

  // Head + visor helmet
  ctx.fillStyle = '#cbd5e1';
  ctx.strokeStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(0, -24, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(2, -29, 14, 7);
  ctx.restore();

  // Slash arc FX hint during attack frames
  if (slashArc) {
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.72)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(cx + 12, footY - 82, 92, -1.25, 0.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx + 12, footY - 82, 94, -1.15, 0.42);
    ctx.stroke();
  }

  // Weapon blade
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(wBase.x, wBase.y);
  ctx.lineTo(wTip.x, wTip.y);
  ctx.stroke();
  ctx.strokeStyle = '#60a5fa';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(wBase.x, wBase.y);
  ctx.lineTo(wTip.x, wTip.y);
  ctx.stroke();

  // Hilt guard
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(wBase.x, wBase.y, 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawMonsterPose(
  ctx: CanvasRenderingContext2D,
  ox: number,
  oy: number,
  pose: string,
  frameIdx: number,
  frameCount: number
) {
  const cx = ox + 160;
  const footY = oy + 260;
  const u = frameCount > 1 ? frameIdx / (frameCount - 1) : 0;

  // Honest empty final frame of death sequence
  if (pose === 'death' && frameIdx === frameCount - 1) {
    ctx.save();
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(ox + 90, oy + 120, 140, 140);
    ctx.fillStyle = 'rgba(248, 113, 113, 0.85)';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('空帧 / 已消散', cx, oy + 195);
    ctx.restore();
    return;
  }

  let bob = Math.sin((frameIdx / frameCount) * Math.PI * 2) * 5;
  let tilt = 0;
  let alpha = 1;
  let dropY = 0;
  let hurtTint = false;

  if (pose === 'hurt') {
    tilt = 0.24 * Math.sin(u * Math.PI);
    bob = -6;
    hurtTint = true;
  } else if (pose === 'death') {
    tilt = u * 1.15;
    dropY = u * 64;
    alpha = Math.max(0.18, 1 - u * 0.85);
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.font = '10px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`占位 ${pose}#${frameIdx}`, cx, oy + 296);
  ctx.textAlign = 'left';

  // Ground shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
  ctx.beginPath();
  ctx.ellipse(cx, footY + 2, 48, 9, 0, 0, Math.PI * 2);
  ctx.fill();

  // Feet
  ctx.fillStyle = hurtTint ? '#991b1b' : '#2e1065';
  ctx.beginPath();
  ctx.roundRect(cx - 42, footY - 14, 28, 14, 5);
  ctx.roundRect(cx + 14, footY - 14, 28, 14, 5);
  ctx.fill();

  // Monster body
  ctx.save();
  ctx.translate(cx, footY - 68 + bob + dropY);
  ctx.rotate(tilt);

  ctx.fillStyle = hurtTint ? '#dc2626' : '#581c87';
  ctx.strokeStyle = hurtTint ? '#fca5a5' : '#c084fc';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, -10, 48, 56, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Horns
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(-26, -54);
  ctx.lineTo(-42, -92);
  ctx.lineTo(-10, -60);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(26, -54);
  ctx.lineTo(42, -92);
  ctx.lineTo(10, -60);
  ctx.closePath();
  ctx.fill();

  // Glowing eyes
  ctx.fillStyle = hurtTint ? '#fef08a' : '#f43f5e';
  ctx.beginPath();
  ctx.ellipse(-18, -24, 9, 5, -0.2, 0, Math.PI * 2);
  ctx.ellipse(8, -24, 7, 5, 0.2, 0, Math.PI * 2);
  ctx.fill();

  // Heavy claw/club facing left toward hero
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-48, -10);
  ctx.lineTo(-86, 26);
  ctx.stroke();

  ctx.restore();
  ctx.restore();
}

function generateCanvasDataUrl(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  return canvas.toDataURL('image/png');
}

export function generateAllPlaceholderAtlases(): GeneratedPlaceholderAtlases {
  // Hero: 6 rows, max 14 cols
  const heroRows: Array<[string, number]> = [
    ['step_front', 12],
    ['idle', 8],
    ['attack', 14],
    ['step_back', 10],
    ['cast', 10],
    ['victory', 8],
  ];
  const unit0010 = generateCanvasDataUrl(14 * CELL, heroRows.length * CELL, (ctx) => {
    heroRows.forEach(([pose, count], r) => {
      for (let i = 0; i < count; i++) {
        drawHeroPose(ctx, i * CELL, r * CELL, pose, i, count);
      }
    });
  });

  // Monster: 3 rows, max 10 cols
  const monsterRows: Array<[string, number]> = [
    ['idle', 8],
    ['hurt', 6],
    ['death', 10],
  ];
  const monster419 = generateCanvasDataUrl(10 * CELL, monsterRows.length * CELL, (ctx) => {
    monsterRows.forEach(([pose, count], r) => {
      for (let i = 0; i < count; i++) {
        drawMonsterPose(ctx, i * CELL, r * CELL, pose, i, count);
      }
    });
  });

  // Wind blade projectile: 6 frames of 160x160
  const weapon_common01 = generateCanvasDataUrl(6 * 160, 160, (ctx) => {
    for (let i = 0; i < 6; i++) {
      const cx = i * 160 + 80;
      const cy = 80;
      const rot = (i / 6) * Math.PI * 2;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot * 0.15);
      const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, 56);
      grad.addColorStop(0, 'rgba(186, 230, 253, 0.95)');
      grad.addColorStop(0.5, 'rgba(56, 189, 248, 0.72)');
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 56, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#f0f9ff';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(-8, 0, 34, -1.1, 1.1);
      ctx.stroke();

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(-20, 0, 26, -0.9, 0.9);
      ctx.stroke();
      ctx.restore();
    }
  });

  // Hit spark: 6 frames of 180x180
  const hit_spark01 = generateCanvasDataUrl(6 * 180, 180, (ctx) => {
    for (let i = 0; i < 6; i++) {
      const u = i / 5;
      const cx = i * 180 + 90;
      const cy = 90;
      const r = 18 + u * 64;
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, 1 - u * 0.85);
      ctx.strokeStyle = i < 2 ? '#fef08a' : '#f97316';
      ctx.lineWidth = Math.max(2, 10 * (1 - u));
      for (let s = 0; s < 8; s++) {
        const ang = (s / 8) * Math.PI * 2 + u * 0.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * (r * 0.3), cy + Math.sin(ang) * (r * 0.3));
        ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(4, 24 * (1 - u)), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  });

  return { unit0010, monster419, weapon_common01, hit_spark01 };
}
