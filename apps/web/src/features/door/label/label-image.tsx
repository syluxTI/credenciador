import type { BadgeLabel } from '@credenciador/shared';
import { QRCodeSVG } from 'qrcode.react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { NAME_MAX_PT, NAME_MIN_PT, nameVariants } from './fit-name';
import { labelLine } from './label-line';

export const LABEL_DPI = 300;
const mm = (value: number) => (value * LABEL_DPI) / 25.4;
const pt = (value: number) => (value * LABEL_DPI) / 72;

export const LABEL_WIDTH_PX = Math.round(mm(90));
export const LABEL_HEIGHT_PX = Math.round(mm(29));
const PADDING = mm(2.5);
const GAP = mm(2);
const QR_SIZE = Math.round(mm(23));
const NAME_BOX_WIDTH = LABEL_WIDTH_PX - PADDING * 2 - QR_SIZE - GAP;
const NAME_BOX_HEIGHT = mm(24);
const LINE_HEIGHT = 1.12;
const TIER_PT = 6.5;
const TIER_GAP = mm(1);
const TIER_SPACING = (1.5 * LABEL_DPI) / 96;
const FONT_FAMILY = "'Sora Variable', 'Sora', Arial, sans-serif";
const MAX_LINES = 3;
const BLACK_BELOW = 150;

export type Measure = (text: string, fontPx: number) => number;

export interface NameLayout {
  lines: string[];
  fontPx: number;
  pt: number;
}

function breakWord(word: string, fontPx: number, maxWidth: number, measure: Measure): string[] {
  const parts: string[] = [];
  let current = '';
  for (const char of word) {
    if (current !== '' && measure(current + char, fontPx) > maxWidth) {
      parts.push(current);
      current = char;
    } else {
      current += char;
    }
  }
  if (current !== '') parts.push(current);
  return parts;
}

export function wrapLines(text: string, fontPx: number, maxWidth: number, measure: Measure): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(' ')) {
    const pieces = measure(word, fontPx) > maxWidth ? breakWord(word, fontPx, maxWidth, measure) : [word];
    for (const piece of pieces) {
      const candidate = current === '' ? piece : `${current} ${piece}`;
      if (current !== '' && measure(candidate, fontPx) > maxWidth) {
        lines.push(current);
        current = piece;
      } else {
        current = candidate;
      }
    }
  }
  if (current !== '') lines.push(current);
  return lines;
}

export function layoutName(fullName: string, hasTier: boolean, measure: Measure): NameLayout {
  const tierHeight = hasTier ? TIER_GAP + pt(TIER_PT) * LINE_HEIGHT : 0;
  const variants = nameVariants(fullName);
  for (const variant of variants) {
    for (let size = NAME_MAX_PT; size >= NAME_MIN_PT; size -= 0.5) {
      const fontPx = pt(size);
      const lines = wrapLines(variant, fontPx, NAME_BOX_WIDTH, measure);
      if (lines.length <= MAX_LINES && lines.length * fontPx * LINE_HEIGHT + tierHeight <= NAME_BOX_HEIGHT + 1) {
        return { lines, fontPx, pt: size };
      }
    }
  }
  const fontPx = pt(NAME_MIN_PT);
  const shortest = variants[variants.length - 1] ?? '';
  return { lines: wrapLines(shortest, fontPx, NAME_BOX_WIDTH, measure).slice(0, MAX_LINES), fontPx, pt: NAME_MIN_PT };
}

function qrImage(payload: string): Promise<HTMLImageElement> {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => {
    root.render(<QRCodeSVG value={payload} size={QR_SIZE} level="M" marginSize={2} bgColor="#ffffff" fgColor="#000000" />);
  });
  const svg = host.querySelector('svg');
  const markup = svg ? new XMLSerializer().serializeToString(svg) : '';
  root.unmount();
  return new Promise((resolve, reject) => {
    if (markup === '') {
      reject(new Error('QR'));
      return;
    }
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('QR'));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
  });
}

function toBlackAndWhite(context: CanvasRenderingContext2D): void {
  const image = context.getImageData(0, 0, LABEL_WIDTH_PX, LABEL_HEIGHT_PX);
  const data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    const luminance = 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
    const value = luminance < BLACK_BELOW ? 0 : 255;
    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
    data[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}

export async function renderLabelPng(label: Pick<BadgeLabel, 'name' | 'tier' | 'category' | 'area' | 'qrPayload'>): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = LABEL_WIDTH_PX;
  canvas.height = LABEL_HEIGHT_PX;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('CANVAS');
  const nameFont = (fontPx: number) => `700 ${fontPx}px ${FONT_FAMILY}`;
  const tierFont = `800 ${pt(TIER_PT)}px ${FONT_FAMILY}`;
  await Promise.all([document.fonts?.load(nameFont(pt(NAME_MAX_PT))), document.fonts?.load(tierFont)]).catch(() => undefined);

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, LABEL_WIDTH_PX, LABEL_HEIGHT_PX);
  context.fillStyle = '#000000';
  context.textBaseline = 'middle';
  context.textAlign = 'left';

  const tier = labelLine(label).toLocaleUpperCase('pt-BR');
  const measure: Measure = (text, fontPx) => {
    context.font = nameFont(fontPx);
    return context.measureText(text).width;
  };
  const layout = layoutName(label.name, tier !== '', measure);
  const lineHeight = layout.fontPx * LINE_HEIGHT;
  const tierLine = pt(TIER_PT) * LINE_HEIGHT;
  const blockHeight = layout.lines.length * lineHeight + (tier ? TIER_GAP + tierLine : 0);
  let y = (LABEL_HEIGHT_PX - blockHeight) / 2;
  context.font = nameFont(layout.fontPx);
  for (const line of layout.lines) {
    context.fillText(line, PADDING, y + lineHeight / 2);
    y += lineHeight;
  }
  if (tier) {
    context.font = tierFont;
    context.letterSpacing = `${TIER_SPACING}px`;
    context.fillText(tier, PADDING, y + TIER_GAP + tierLine / 2, NAME_BOX_WIDTH);
    context.letterSpacing = '0px';
  }

  const qr = await qrImage(label.qrPayload);
  context.imageSmoothingEnabled = false;
  context.drawImage(qr, LABEL_WIDTH_PX - PADDING - QR_SIZE, (LABEL_HEIGHT_PX - QR_SIZE) / 2, QR_SIZE, QR_SIZE);
  toBlackAndWhite(context);
  return canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, '');
}
