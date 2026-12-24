import * as THREE from 'three';
import type { DirectionMode, NotchValue, StationDef } from './types';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  isColor = true,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = anisotropy;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  tex.needsUpdate = true;
  return tex;
}

export function createConcreteTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#9aa19d';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle concrete mottling & weathering
  for (let i = 0; i < 2400; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const s = 1 + Math.random() * 4;
    const shade = 138 + Math.floor(Math.random() * 34);
    ctx.fillStyle = `rgba(${shade}, ${shade + 2}, ${shade - 1}, 0.25)`;
    ctx.fillRect(x, y, s, s);
  }

  // Segmental box-girder joint lines & monsoon drip streaks
  ctx.strokeStyle = 'rgba(55, 62, 58, 0.45)';
  ctx.lineWidth = 3;
  for (let y = 0; y < 512; y += 128) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }
  for (let x = 0; x < 512; x += 64) {
    const grad = ctx.createLinearGradient(x, 0, x, 140 + Math.random() * 140);
    grad.addColorStop(0, 'rgba(42, 48, 45, 0.22)');
    grad.addColorStop(1, 'rgba(42, 48, 45, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 6 + Math.random() * 10, 260);
  }

  return finalizeTexture(c, anisotropy, true, 1, 2);
}

export function createRoadTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = '#2b2f33';
  ctx.fillRect(0, 0, 512, 512);

  // Asphalt grain
  for (let i = 0; i < 3200; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const g = 32 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgba(${g},${g + 1},${g + 3},0.35)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Curbs
  ctx.fillStyle = '#8b8f8c';
  ctx.fillRect(0, 0, 14, 512);
  ctx.fillRect(498, 0, 14, 512);

  // Central divider yellow double line
  ctx.fillStyle = '#d9a429';
  ctx.fillRect(248, 0, 5, 512);
  ctx.fillRect(259, 0, 5, 512);

  // Dashed lane dividers
  ctx.fillStyle = '#d7dcd9';
  for (let y = 16; y < 512; y += 64) {
    ctx.fillRect(128, y, 6, 32);
    ctx.fillRect(378, y, 6, 32);
  }

  return finalizeTexture(c, anisotropy, true, 1, 6);
}

export function createTrackBedTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#5c605c';
  ctx.fillRect(0, 0, 256, 256);

  // Crushed stone noise
  for (let i = 0; i < 1800; i++) {
    const shade = 75 + Math.floor(Math.random() * 48);
    ctx.fillStyle = `rgb(${shade},${shade},${shade - 4})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
  }

  // Concrete slab sleepers
  ctx.fillStyle = '#7b7f7b';
  for (let y = 0; y < 256; y += 32) {
    ctx.fillRect(20, y + 6, 216, 12);
    ctx.fillStyle = '#404542';
    ctx.fillRect(58, y + 9, 10, 6);
    ctx.fillRect(188, y + 9, 10, 6);
    ctx.fillStyle = '#7b7f7b';
  }

  return finalizeTexture(c, anisotropy, true, 1, 10);
}

export function createBuildingFacadeTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(512, 512);
  const [ec, ectx] = makeCanvas(512, 512);

  // Neutral bright base so instanceColor multiplies cleanly
  ctx.fillStyle = '#d7d5ce';
  ctx.fillRect(0, 0, 512, 512);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 512);

  // Concrete horizontal floor bands
  const rows = 10;
  const cols = 6;
  const padX = 16;
  const padY = 12;
  const cellW = 512 / cols;
  const cellH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = 'rgba(0,0,0,0.09)';
    ctx.fillRect(0, r * cellH, 512, 5);

    for (let col = 0; col < cols; col++) {
      const wx = col * cellW + padX * 0.7;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 1.4;
      const wh = cellH - padY * 1.65;

      // Subtle Dhaka balcony / recess
      ctx.fillStyle = '#25313a';
      ctx.fillRect(wx, wy, ww, wh);

      // Window frame mullion
      ctx.strokeStyle = '#9aa3a8';
      ctx.lineWidth = 2;
      ctx.strokeRect(wx, wy, ww, wh);
      ctx.beginPath();
      ctx.moveTo(wx + ww * 0.5, wy);
      ctx.lineTo(wx + ww * 0.5, wy + wh);
      ctx.stroke();

      // Night window illumination pattern
      const litRoll = Math.random();
      if (litRoll > 0.42) {
        const warm = litRoll > 0.72;
        ectx.fillStyle = warm ? '#ffcf86' : '#a8d8f0';
        ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        // Subtle curtain bar
        ectx.fillStyle = warm ? '#cc9444' : '#568ea8';
        ectx.fillRect(wx + 2, wy + wh * 0.55, ww - 4, wh * 0.42);
      }
    }
  }

  return {
    map: finalizeTexture(c, anisotropy, true, 1, 1),
    emissiveMap: finalizeTexture(ec, anisotropy, true, 1, 1),
  };
}

export function createStationSignTexture(station: StationDef, anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 256);

  // Authentic Dhaka MRT Line-6 green-and-white station signboard
  ctx.fillStyle = '#f4f8f6';
  ctx.fillRect(0, 0, 1024, 256);

  // Top emerald band
  ctx.fillStyle = '#008c45';
  ctx.fillRect(0, 0, 1024, 46);

  // Bottom vermilion red hairline
  ctx.fillStyle = '#d62828';
  ctx.fillRect(0, 232, 1024, 24);

  // Station badge square (left)
  ctx.fillStyle = '#008c45';
  ctx.fillRect(36, 70, 132, 132);
  ctx.strokeStyle = '#d62828';
  ctx.lineWidth = 8;
  ctx.strokeRect(36, 70, 132, 132);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px "Oxanium", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(station.code, 102, 138);

  // MRT Line-6 header text
  ctx.fillStyle = '#e7f8ef';
  ctx.font = '600 24px "Oxanium", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(`DHAKA MRT LINE-6  •  STATION ${String(station.index + 1).padStart(2, '0')} / 16`, 40, 24);

  // Bangla Station Name
  ctx.fillStyle = '#08261a';
  ctx.font = '700 66px "Noto Sans Bengali", "Plus Jakarta Sans", sans-serif';
  ctx.fillText(station.nameBn, 200, 114);

  // English Station Name
  ctx.fillStyle = '#006b34';
  ctx.font = '700 50px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(station.nameEn.toUpperCase(), 200, 184);

  return finalizeTexture(c, anisotropy, true);
}

export function createArrivalBoardTexture(station: StationDef, anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 128);
  ctx.fillStyle = '#071411';
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 504, 120);

  ctx.fillStyle = '#f59e0b';
  ctx.font = '700 26px "Oxanium", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`MRT-6 ▶ MOTIJHEEL`, 22, 40);

  ctx.fillStyle = '#34d399';
  ctx.font = '700 32px "Oxanium", sans-serif';
  ctx.fillText(`${station.nameEn.toUpperCase()}`, 22, 82);

  ctx.fillStyle = '#e2f4ec';
  ctx.font = '500 20px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${(station.distanceM / 1000).toFixed(1)} KM`, 488, 40);
  ctx.fillText(`STOP MARK ▼`, 488, 82);

  return finalizeTexture(c, anisotropy, true);
}

export function createContactShadowTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 120);
  grad.addColorStop(0, 'rgba(0,0,0,0.58)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  return finalizeTexture(c, anisotropy, true);
}

export function createSkyDomeTexture(
  topColor: string,
  midColor: string,
  horizonColor: string,
  sunGlowColor?: string
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, topColor);
  grad.addColorStop(0.42, midColor);
  grad.addColorStop(0.54, horizonColor);
  grad.addColorStop(1, horizonColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  if (sunGlowColor) {
    const sunGrad = ctx.createRadialGradient(340, 112, 4, 340, 112, 85);
    sunGrad.addColorStop(0, '#fff9e6');
    sunGrad.addColorStop(0.25, sunGlowColor);
    sunGrad.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, 512, 256);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class CabClusterCanvas {
  public readonly canvas: HTMLCanvasElement;
  public readonly ctx: CanvasRenderingContext2D;
  public readonly texture: THREE.CanvasTexture;

  constructor(anisotropy: number) {
    const [canvas, ctx] = makeCanvas(512, 256);
    this.canvas = canvas;
    this.ctx = ctx;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = anisotropy;
    this.render(0, 60, 0, 'FWD', false, false, 'UTTARA NORTH');
  }

  public render(
    speedKmh: number,
    limitKmh: number,
    notch: NotchValue,
    direction: DirectionMode,
    doorsOpen: boolean,
    eBrake: boolean,
    nextStation: string
  ): void {
    const { ctx } = this;
    ctx.fillStyle = '#061411';
    ctx.fillRect(0, 0, 512, 256);

    // Subtle glass grid border
    ctx.strokeStyle = '#10b981';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 244);

    // Header
    ctx.fillStyle = '#0c2922';
    ctx.fillRect(10, 10, 492, 42);
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '700 20px "Oxanium", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('MRT-6 TMS  •  ATP ACTIVE', 22, 37);

    ctx.fillStyle = direction === 'FWD' ? '#34d399' : '#fbbf24';
    ctx.textAlign = 'right';
    ctx.fillText(direction, 488, 37);

    // Speed gauge arc
    const cx = 135;
    const cy = 152;
    const r = 74;
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * 2.25);
    ctx.strokeStyle = '#193b32';
    ctx.lineWidth = 14;
    ctx.stroke();

    const frac = Math.max(0, Math.min(1, Math.abs(speedKmh) / 100));
    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * frac));
    ctx.strokeStyle = speedKmh > limitKmh ? '#ef4444' : '#10b981';
    ctx.lineWidth = 14;
    ctx.stroke();

    ctx.fillStyle = '#f2f7f5';
    ctx.font = '800 48px "Oxanium", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(Math.abs(speedKmh))), cx, cy + 8);
    ctx.fillStyle = '#8fb0a7';
    ctx.font = '600 16px "Oxanium", sans-serif';
    ctx.fillText('KM/H', cx, cy + 36);

    // Right side telemetry
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8fb0a7';
    ctx.font = '600 16px "Oxanium", sans-serif';
    ctx.fillText('LIMIT', 248, 86);
    ctx.fillStyle = '#f59e0b';
    ctx.font = '700 34px "Oxanium", monospace';
    ctx.fillText(`${limitKmh}`, 248, 120);

    ctx.fillStyle = '#8fb0a7';
    ctx.font = '600 16px "Oxanium", sans-serif';
    ctx.fillText('NOTCH', 368, 86);
    const notchLabel = eBrake ? 'EB' : notch > 0 ? `P${notch}` : notch < 0 ? `B${Math.abs(notch)}` : 'N';
    ctx.fillStyle = eBrake || notch < 0 ? '#ef4444' : notch > 0 ? '#10b981' : '#e5e7eb';
    ctx.font = '800 36px "Oxanium", monospace';
    ctx.fillText(notchLabel, 368, 120);

    ctx.fillStyle = '#8fb0a7';
    ctx.font = '600 15px "Oxanium", sans-serif';
    ctx.fillText('NEXT STATION', 248, 162);
    ctx.fillStyle = '#f2f7f5';
    ctx.font = '700 22px "Oxanium", sans-serif';
    ctx.fillText(nextStation.slice(0, 18).toUpperCase(), 248, 190);

    // Status pills on cab monitor
    ctx.fillStyle = doorsOpen ? '#f59e0b' : '#008c45';
    ctx.fillRect(248, 206, 120, 30);
    ctx.fillStyle = '#05110e';
    ctx.font = '700 15px "Oxanium", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(doorsOpen ? 'DOORS OPEN' : 'DOORS LOCK', 308, 226);

    ctx.fillStyle = eBrake ? '#dc2626' : '#13312a';
    ctx.fillRect(378, 206, 110, 30);
    ctx.fillStyle = eBrake ? '#ffffff' : '#6ee7b7';
    ctx.fillText(eBrake ? 'E-BRAKE' : 'LINE OK', 433, 226);

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}

export function createPillarLabelTexture(label: string, anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 64);
  ctx.fillStyle = '#0d5e35';
  ctx.fillRect(0, 0, 128, 64);
  ctx.strokeStyle = '#d62828';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 124, 60);
  ctx.fillStyle = '#f2f7f5';
  ctx.font = '700 26px "Oxanium", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 34);
  return finalizeTexture(c, anisotropy, true);
}
