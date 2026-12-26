import { GIFT_CARD_CONFIG } from '../config/giftCard.ts';

export interface CommemorativeCardOptions {
  snapshotDataUrl: string;
  totalBricks: number;
  totalSteps: number;
  completedDate?: Date;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function formatCardDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

/**
 * 使用离屏 Canvas 将实时 3D 合影与冬日初雪纸面收藏铭牌合成为高清 PNG 纪念卡（1200 × 1500）
 */
export async function renderCommemorativeCardPng(
  options: CommemorativeCardOptions,
): Promise<string> {
  const { snapshotDataUrl, totalBricks, totalSteps, completedDate = new Date() } = options;
  const img = await loadImage(snapshotDataUrl);

  const W = 1200;
  const H = 1500;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }

  ctx.clearRect(0, 0, W, H);
  const cardInset = 24;
  const cardRadius = 36;

  // 1. 冬日初雪暖白微霜卡纸底色与克制描边
  ctx.save();
  drawRoundedRect(ctx, cardInset, cardInset, W - cardInset * 2, H - cardInset * 2, cardRadius);
  ctx.fillStyle = '#F7FAFE';
  ctx.fill();
  ctx.strokeStyle = 'rgba(30, 56, 94, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  const fontSans =
    '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

  // 2. 顶部收藏编号与零件规格栏
  ctx.fillStyle = '#1665D8';
  ctx.font = `700 24px ${fontSans}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(`SET #${GIFT_CARD_CONFIG.setCode}`, 84, 108);

  ctx.fillStyle = '#52657C';
  ctx.font = `600 22px ${fontSans}`;
  ctx.textAlign = 'right';
  ctx.fillText(`${totalBricks.toLocaleString()} PCS  ·  ${totalSteps} STEPS`, W - 84, 108);

  // 3. 中央 3D 成品摄影棚画幅
  const frameX = 84;
  const frameY = 160;
  const frameW = W - 168;
  const frameH = 900;

  ctx.save();
  drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 24);
  ctx.clip();

  ctx.fillStyle = '#E8EFF7';
  ctx.fillRect(frameX, frameY, frameW, frameH);

  const imgRatio = img.width / Math.max(img.height, 1);
  const boxRatio = frameW / frameH;
  let drawW = frameW;
  let drawH = frameH;
  let drawX = frameX;
  let drawY = frameY;

  if (imgRatio > boxRatio) {
    drawH = frameH;
    drawW = drawH * imgRatio;
    drawX = frameX + (frameW - drawW) * 0.5;
  } else {
    drawW = frameW;
    drawH = drawW / imgRatio;
    drawY = frameY + (frameH - drawH) * 0.5;
  }
  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();

  ctx.strokeStyle = 'rgba(30, 56, 94, 0.1)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, frameX, frameY, frameW, frameH, 24);
  ctx.stroke();

  // 4. 底部收藏铭牌区（五月天蓝海 + 星光青 + 星海金 + 卜卜橘 + 嫩叶绿 五颗积木点缀）
  const plaqueCenterX = W * 0.5;
  const dotColors = ['#0E5FE0', '#38B6FF', '#F4C144', '#EA580C', '#58B922'];
  const dotSpacing = 28;
  const dotStartX = plaqueCenterX - ((dotColors.length - 1) * dotSpacing) * 0.5;
  dotColors.forEach((hex, idx) => {
    ctx.beginPath();
    ctx.arc(dotStartX + idx * dotSpacing, 1122, 6.5, 0, Math.PI * 2);
    ctx.fillStyle = hex;
    ctx.fill();
  });

  ctx.fillStyle = '#1E2D3E';
  ctx.font = `700 42px ${fontSans}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(GIFT_CARD_CONFIG.title, plaqueCenterX, 1192);

  ctx.fillStyle = '#1665D8';
  ctx.font = `700 50px ${fontSans}`;
  ctx.fillText(GIFT_CARD_CONFIG.greeting, plaqueCenterX, 1278);

  ctx.strokeStyle = 'rgba(30, 56, 94, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(140, 1362);
  ctx.lineTo(W - 140, 1362);
  ctx.stroke();

  ctx.fillStyle = '#62758C';
  ctx.font = `500 20px ${fontSans}`;
  ctx.textAlign = 'left';
  ctx.fillText(GIFT_CARD_CONFIG.footnote, 140, 1408);

  ctx.textAlign = 'right';
  ctx.fillText(`COMPLETED  ${formatCardDate(completedDate)}`, W - 140, 1408);

  return canvas.toDataURL('image/png');
}

/** 触发下载高清纪念卡 PNG */
export function downloadDataUrlPng(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
