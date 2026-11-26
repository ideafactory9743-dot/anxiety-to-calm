// 오프라인 고해상도 불안 해열 처방전 PNG 카드 생성기 (Canvas API)

function wrapKoreanLines(ctx, text, maxWidth, maxLines = 4) {
  const safe = String(text || '').trim();
  if (!safe) return ['—'];
  const paragraphs = safe.split(/\n+/);
  const lines = [];

  for (const para of paragraphs) {
    let current = '';
    for (const ch of para) {
      const test = current + ch;
      if (ctx.measureText(test).width > maxWidth && current.length > 0) {
        lines.push(current.trim());
        current = ch;
        if (lines.length >= maxLines) break;
      } else {
        current = test;
      }
    }
    if (lines.length < maxLines && current.trim()) {
      lines.push(current.trim());
    }
    if (lines.length >= maxLines) break;
  }

  if (lines.length === maxLines && safe.length > lines.join('').length + 2) {
    lines[maxLines - 1] = `${lines[maxLines - 1].slice(0, -1)}…`;
  }
  return lines;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function downloadPrescriptionPng(entry, type) {
  const W = 1200;
  const H = 1520;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  const sans = "'Pretendard', -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
  const serif = "'Noto Serif KR', Georgia, serif";

  // Warm paper background
  ctx.fillStyle = '#faf7f2';
  ctx.fillRect(0, 0, W, H);

  // Subtle decorative glow
  const g1 = ctx.createRadialGradient(180, 140, 20, 180, 140, 420);
  g1.addColorStop(0, 'rgba(72, 107, 90, 0.10)');
  g1.addColorStop(1, 'rgba(72, 107, 90, 0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(1040, 1360, 20, 1040, 1360, 420);
  g2.addColorStop(0, 'rgba(194, 113, 79, 0.10)');
  g2.addColorStop(1, 'rgba(194, 113, 79, 0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  // Inner prescription card
  const pad = 64;
  drawRoundedRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 32);
  ctx.fillStyle = '#fffdf9';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#d5cbb9';
  ctx.stroke();

  const innerX = pad + 56;
  const innerW = W - (pad + 56) * 2;
  let y = pad + 64;

  // Eyebrow pill
  drawRoundedRect(ctx, innerX, y, 260, 40, 20);
  ctx.fillStyle = '#e8f0eb';
  ctx.fill();
  ctx.fillStyle = '#486b5a';
  ctx.font = `700 18px ${sans}`;
  ctx.fillText('💊 오늘의 불안 해열 처방전', innerX + 20, y + 26);

  // Temp badge on top right
  const tempText = `불안 온도  ${entry.tempBefore} → ${entry.tempAfter} / 10`;
  ctx.font = `700 19px ${sans}`;
  const tw = ctx.measureText(tempText).width + 40;
  drawRoundedRect(ctx, innerX + innerW - tw, y, tw, 42, 21);
  ctx.fillStyle = '#f6eae3';
  ctx.fill();
  ctx.fillStyle = '#c2714f';
  ctx.fillText(tempText, innerX + innerW - tw + 20, y + 27);

  y += 74;

  // Title
  ctx.fillStyle = '#1e2521';
  ctx.font = `700 40px ${serif}`;
  ctx.fillText(`${type.icon} ${type.name}`, innerX, y);
  y += 34;

  // Date & subtitle
  const dateStr = new Date(entry.createdAt || Date.now()).toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  ctx.fillStyle = '#7b8780';
  ctx.font = `500 20px ${sans}`;
  ctx.fillText(`${dateStr}  ·  장면 · 불안에서 안정으로 마음 작업실`, innerX, y);
  y += 30;

  // Divider
  ctx.strokeStyle = '#e6dfd3';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(innerX, y);
  ctx.lineTo(innerX + innerW, y);
  ctx.stroke();
  y += 38;

  // Helper to draw labeled block
  const drawBlock = (label, content, opts = {}) => {
    const { bg = '#faf7f2', border = '#e6dfd3', accent = '#486b5a', maxLines = 3 } = opts;
    ctx.font = `500 22px ${sans}`;
    const lines = wrapKoreanLines(ctx, content, innerW - 48, maxLines);
    const boxH = 56 + lines.length * 34;

    drawRoundedRect(ctx, innerX, y, innerW, boxH, 18);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = border;
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = `700 18px ${sans}`;
    ctx.fillText(label, innerX + 24, y + 34);

    ctx.fillStyle = '#1e2521';
    ctx.font = `500 22px ${sans}`;
    lines.forEach((line, idx) => {
      ctx.fillText(line, innerX + 24, y + 68 + idx * 34);
    });

    y += boxH + 20;
  };

  drawBlock('📌 오늘의 장면', entry.scene || '작성 생략', { maxLines: 3 });

  // Two-column Facts vs Guesses
  const colGap = 20;
  const colW = (innerW - colGap) / 2;
  ctx.font = `500 20px ${sans}`;
  const factLines = wrapKoreanLines(ctx, entry.facts || '작성 생략', colW - 40, 3);
  const guessLines = wrapKoreanLines(ctx, entry.guesses || '작성 생략', colW - 40, 3);
  const rowH = 58 + Math.max(factLines.length, guessLines.length) * 32;

  // Left: Facts
  drawRoundedRect(ctx, innerX, y, colW, rowH, 18);
  ctx.fillStyle = '#f4f8f5';
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 107, 90, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = '#355244';
  ctx.font = `700 18px ${sans}`;
  ctx.fillText('✅ 확인된 사실', innerX + 20, y + 34);
  ctx.fillStyle = '#1e2521';
  ctx.font = `500 20px ${sans}`;
  factLines.forEach((l, i) => ctx.fillText(l, innerX + 20, y + 66 + i * 32));

  // Right: Guesses
  const rightX = innerX + colW + colGap;
  drawRoundedRect(ctx, rightX, y, colW, rowH, 18);
  ctx.fillStyle = '#faf5ee';
  ctx.fill();
  ctx.strokeStyle = 'rgba(181, 132, 61, 0.28)';
  ctx.stroke();
  ctx.fillStyle = '#9c6d2c';
  ctx.font = `700 18px ${sans}`;
  ctx.fillText('💭 아직 모르는 예상', rightX + 20, y + 34);
  ctx.fillStyle = '#1e2521';
  ctx.font = `500 20px ${sans}`;
  guessLines.forEach((l, i) => ctx.fillText(l, rightX + 20, y + 66 + i * 32));

  y += rowH + 20;

  drawBlock(
    '✂️ 루프 끊기 & 지금 당장 안 해도 되는 것',
    entry.letGo || type.letGoExamples[0],
    { bg: '#faf7f2', border: '#e6dfd3', accent: '#c2714f', maxLines: 2 }
  );

  drawBlock(
    '🟢 24시간 안 10분 작은 선택',
    entry.experiment || '작은 외부 행동 하나 선택하기',
    { bg: '#f4f8f5', border: 'rgba(72, 107, 90, 0.35)', accent: '#355244', maxLines: 3 }
  );

  if (entry.supportLine) {
    drawBlock('🤝 혼자 버티지 않을 의존 포인트', entry.supportLine, { maxLines: 2 });
  }

  // Highlight quote card at bottom
  const quote = `“${entry.calmingSentence || type.calmingSentences[0]}”`;
  ctx.font = `600 27px ${serif}`;
  const quoteLines = wrapKoreanLines(ctx, quote, innerW - 80, 3);
  const quoteH = 74 + quoteLines.length * 42;
  const quoteY = Math.min(y + 10, H - pad - 88 - quoteH);

  drawRoundedRect(ctx, innerX, quoteY, innerW, quoteH, 22);
  ctx.fillStyle = '#e8f0eb';
  ctx.fill();
  ctx.strokeStyle = 'rgba(72, 107, 90, 0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#486b5a';
  ctx.font = `700 17px ${sans}`;
  ctx.textAlign = 'center';
  ctx.fillText('✨ 오늘의 해열 문장 (새 내면의 말)', W / 2, quoteY + 38);

  ctx.fillStyle = '#263e32';
  ctx.font = `600 27px ${serif}`;
  quoteLines.forEach((line, idx) => {
    ctx.fillText(line, W / 2, quoteY + 84 + idx * 42);
  });

  // Footer caption
  ctx.fillStyle = '#7b8780';
  ctx.font = `500 16px ${sans}`;
  ctx.fillText('불안은 없애야 할 적이 아니라 들여다봐야 할 질문입니다  ·  장면 마음 작업실', W / 2, H - pad - 28);
  ctx.textAlign = 'left';

  const link = document.createElement('a');
  const safeDate = new Date(entry.createdAt || Date.now()).toISOString().slice(0, 10);
  link.download = `불안해열처방전_${type.shortName}_${safeDate}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  return true;
}
