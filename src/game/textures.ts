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

export function createStopTargetSignTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.fillStyle = '#071411';
  ctx.fillRect(0, 0, 512, 256);

  // Outer amber + emerald safety bezel
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, 496, 240);
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, 476, 220);

  // Red-emerald top pill
  ctx.fillStyle = '#d62828';
  ctx.fillRect(30, 30, 148, 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 26px "Oxanium", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('6-CAR', 104, 62);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 58px "Oxanium", sans-serif';
  ctx.fillText('STOP', 300, 82);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 46px "Noto Sans Bengali", sans-serif';
  ctx.fillText('এখানে থামুন', 256, 154);

  // Glowing alignment arrows bar
  ctx.fillStyle = '#10b981';
  ctx.font = '800 32px "JetBrains Mono", monospace';
  ctx.fillText('▼   ALIGN NOSE HERE   ▼', 256, 214);

  return finalizeTexture(c, anisotropy, true);
}

export function createStopDistanceMarkerTexture(meters: number, anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#081b16';
  ctx.fillRect(0, 0, 128, 128);

  ctx.strokeStyle = meters <= 5 ? '#fbbf24' : '#34d399';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 116, 116);

  ctx.fillStyle = meters <= 5 ? '#fde047' : '#ffffff';
  ctx.font = '800 48px "Oxanium", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(`${meters}m`, 64, 72);

  ctx.fillStyle = '#34d399';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.fillText('TO STOP', 64, 104);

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
    nextStation: string,
    extra: {
      atpAlarm?: string;
      wheelSlip?: boolean;
      signalAspect?: 'green' | 'yellow' | 'red';
      modeTag?: string;
    } = {}
  ): void {
    const { ctx } = this;
    ctx.fillStyle = '#061411';
    ctx.fillRect(0, 0, 512, 256);

    // Subtle glass grid border
    ctx.strokeStyle = extra.atpAlarm && extra.atpAlarm !== 'none' ? '#ef4444' : '#10b981';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 244);

    // Header
    ctx.fillStyle = '#0c2922';
    ctx.fillRect(10, 10, 492, 42);
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '700 19px "Oxanium", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(extra.modeTag ? `MRT-6 · ${extra.modeTag}` : 'MRT-6 TMS  •  ATP ACTIVE', 22, 37);

    // Live track signal lamp dot in top header
    const sigColor =
      extra.signalAspect === 'red' ? '#ef4444' : extra.signalAspect === 'yellow' ? '#fbbf24' : '#10b981';
    ctx.fillStyle = sigColor;
    ctx.beginPath();
    ctx.arc(415, 31, 8, 0, Math.PI * 2);
    ctx.fill();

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

    // Status indicators on cab monitor
    ctx.fillStyle = extra.wheelSlip ? '#f59e0b' : doorsOpen ? '#f59e0b' : '#008c45';
    ctx.fillRect(248, 206, 120, 30);
    ctx.fillStyle = '#05110e';
    ctx.font = '700 14px "Oxanium", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(extra.wheelSlip ? 'WHEEL SLIP!' : doorsOpen ? 'DOORS OPEN' : 'DOORS LOCK', 308, 226);

    const hasAlarm = eBrake || (extra.atpAlarm && extra.atpAlarm !== 'none') || extra.signalAspect === 'red';
    ctx.fillStyle = hasAlarm ? '#dc2626' : '#13312a';
    ctx.fillRect(378, 206, 110, 30);
    ctx.fillStyle = hasAlarm ? '#ffffff' : '#6ee7b7';
    ctx.fillText(
      eBrake
        ? 'E-BRAKE'
        : extra.signalAspect === 'red'
          ? 'RED HOLD'
          : extra.atpAlarm === 'overspeed'
            ? 'OVERSPEED'
            : 'ATP OK',
      433,
      226
    );

    this.texture.needsUpdate = true;
  }

  public dispose(): void {
    this.texture.dispose();
  }
}

/** Translucent windshield monsoon mist/streak texture. */
export function createWindshieldRainTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.clearRect(0, 0, 512, 256);
  for (let i = 0; i < 180; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 256;
    const r = 1 + Math.random() * 2.2;
    ctx.fillStyle = `rgba(215, 236, 250, ${0.12 + Math.random() * 0.22})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (Math.random() > 0.55) {
      ctx.strokeStyle = 'rgba(210, 235, 252, 0.16)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (Math.random() - 0.5) * 3, y + 6 + Math.random() * 14);
      ctx.stroke();
    }
  }
  return finalizeTexture(c, anisotropy, true);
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

/** Authentic 16-station Dhaka MRT Line-6 overhead LED route map for coach interior. */
export function createMrtRouteStripTexture(
  stations: StationDef[],
  anisotropy: number
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(1024, 192);
  ctx.fillStyle = '#f6faf8';
  ctx.fillRect(0, 0, 1024, 192);

  // MRT Line-6 header bar
  ctx.fillStyle = '#008c45';
  ctx.fillRect(0, 0, 1024, 36);
  ctx.fillStyle = '#d62828';
  ctx.fillRect(0, 180, 1024, 12);

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 20px "Oxanium", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('DHAKA MRT LINE-6  •  UTTARA NORTH ⇄ MOTIJHEEL', 20, 19);

  ctx.textAlign = 'right';
  ctx.font = '600 18px "Noto Sans Bengali", sans-serif';
  ctx.fillText('এমআরটি লাইন-৬', 1004, 19);

  // Route track line
  const left = 44;
  const right = 980;
  const lineY = 92;
  ctx.strokeStyle = '#008c45';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(left, lineY);
  ctx.lineTo(right, lineY);
  ctx.stroke();

  const count = stations.length;
  stations.forEach((st, i) => {
    const x = left + (i / Math.max(1, count - 1)) * (right - left);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x, lineY, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = i === 0 || i === count - 1 ? '#d62828' : '#008c45';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Alternate crisp labels above/below so zero crowding
    ctx.save();
    ctx.translate(x, i % 2 === 0 ? lineY + 26 : lineY - 22);
    ctx.fillStyle = '#0b291d';
    ctx.font = '700 11px "Oxanium", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(st.code, 0, 0);
    ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = '#1f4d3a';
    const shortName = st.nameEn.replace('Bangladesh ', 'B. ').replace('Dhaka University', 'DU');
    ctx.fillText(shortName.slice(0, 12), 0, i % 2 === 0 ? 12 : -11);
    ctx.restore();
  });

  // Footer legend
  ctx.fillStyle = '#475569';
  ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('20.1 km Elevated Corridor  •  16 Stations  •  Tap Rapid Pass / MRT Pass at Exit Gates', 512, 160);

  return finalizeTexture(c, anisotropy, true);
}

/** Generate tangent-space Sobel normalMap + roughnessMap from a loaded albedo image. */
export function buildPbrMapsFromImage(
  img: HTMLImageElement,
  anisotropy: number,
  options: {
    normalStrength?: number;
    repeatX?: number;
    repeatY?: number;
    rotation?: number;
    roughMin?: number;
    roughMax?: number;
    extractFacadeEmissive?: boolean;
  } = {}
): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
} {
  const size = 512;
  const repeatX = options.repeatX ?? 1;
  const repeatY = options.repeatY ?? 1;
  const rotation = options.rotation ?? 0;
  const strength = options.normalStrength ?? 2.2;
  const roughMin = options.roughMin ?? 0.35;
  const roughMax = options.roughMax ?? 0.88;

  const [cColor, ctxColor] = makeCanvas(size, size);
  ctxColor.drawImage(img, 0, 0, size, size);
  const srcData = ctxColor.getImageData(0, 0, size, size).data;

  const gray = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    gray[i] = (0.299 * srcData[o] + 0.587 * srcData[o + 1] + 0.114 * srcData[o + 2]) / 255;
  }

  // Sobel normal + roughness + optional facade night windows emissive
  const [cNorm, ctxNorm] = makeCanvas(size, size);
  const normImg = ctxNorm.createImageData(size, size);
  const [cRough, ctxRough] = makeCanvas(size, size);
  const roughImg = ctxRough.createImageData(size, size);

  let cEm: HTMLCanvasElement | undefined;
  let emImg: ImageData | undefined;
  let ctxEm: CanvasRenderingContext2D | undefined;
  if (options.extractFacadeEmissive) {
    [cEm, ctxEm] = makeCanvas(size, size);
    emImg = ctxEm.createImageData(size, size);
  }

  const sampleG = (x: number, y: number): number => {
    const wx = (x + size) % size;
    const wy = (y + size) % size;
    return gray[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      // 3x3 Sobel gradients
      const tl = sampleG(x - 1, y - 1);
      const t = sampleG(x, y - 1);
      const tr = sampleG(x + 1, y - 1);
      const l = sampleG(x - 1, y);
      const r = sampleG(x + 1, y);
      const bl = sampleG(x - 1, y + 1);
      const b = sampleG(x, y + 1);
      const br = sampleG(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      normImg.data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      normImg.data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      normImg.data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      normImg.data[idx + 3] = 255;

      const gVal = gray[y * size + x];
      const roughByte = Math.round((roughMin + (1 - gVal) * (roughMax - roughMin)) * 255);
      roughImg.data[idx] = roughByte;
      roughImg.data[idx + 1] = roughByte;
      roughImg.data[idx + 2] = roughByte;
      roughImg.data[idx + 3] = 255;

      if (emImg) {
        const rr = srcData[idx];
        const gg = srcData[idx + 1];
        const bb = srcData[idx + 2];
        // Detect recessed dark blue-grey glass window panes in Dhaka facade image
        const isGlass = rr < 92 && gg < 106 && bb < 126 && bb >= rr - 4;
        if (isGlass) {
          // Deterministic apartment cell lighting so whole rooms glow warmly/coolly at night
          const cellX = Math.floor(x / 64);
          const cellY = Math.floor(y / 64);
          const hash = ((cellX * 73 + cellY * 139) % 17) / 17;
          if (hash > 0.38) {
            const warm = hash > 0.65;
            emImg.data[idx] = warm ? 255 : 165;
            emImg.data[idx + 1] = warm ? 206 : 212;
            emImg.data[idx + 2] = warm ? 132 : 242;
            emImg.data[idx + 3] = 255;
          } else {
            emImg.data[idx + 3] = 255;
          }
        } else {
          emImg.data[idx + 3] = 255;
        }
      }
    }
  }

  ctxNorm.putImageData(normImg, 0, 0);
  ctxRough.putImageData(roughImg, 0, 0);
  if (ctxEm && emImg) ctxEm.putImageData(emImg, 0, 0);

  const setup = (tex: THREE.CanvasTexture, isColor: boolean): THREE.CanvasTexture => {
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = anisotropy;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    if (rotation !== 0) {
      tex.center.set(0.5, 0.5);
      tex.rotation = rotation;
    }
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: setup(new THREE.CanvasTexture(cColor), true),
    normalMap: setup(new THREE.CanvasTexture(cNorm), false),
    roughnessMap: setup(new THREE.CanvasTexture(cRough), false),
    emissiveMap: cEm ? setup(new THREE.CanvasTexture(cEm), true) : undefined,
  };
}

export function loadImageAsync(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = (e) => reject(e);
    img.src = url;
  });
}

/** Brick & concrete Dhaka apartment facade with recessed balconies & AC units. */
export function createBrickApartmentTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(512, 512);
  const [e, ectx] = makeCanvas(512, 512);

  // Terracotta brick & cream plaster base
  ctx.fillStyle = '#b9694c';
  ctx.fillRect(0, 0, 512, 512);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 512);

  // Subtle brick mortar bands
  ctx.fillStyle = 'rgba(72, 32, 22, 0.22)';
  for (let y = 0; y < 512; y += 16) {
    ctx.fillRect(0, y, 512, 2);
  }

  const rows = 8;
  const cols = 4;
  const cellW = 512 / cols;
  const cellH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    // Concrete floor slab trim
    ctx.fillStyle = '#d8cec4';
    ctx.fillRect(0, r * cellH, 512, 8);

    for (let col = 0; col < cols; col++) {
      const bx = col * cellW + 14;
      const by = r * cellH + 14;
      const bw = cellW - 28;
      const bh = cellH - 22;

      // Recessed balcony / window opening
      ctx.fillStyle = '#243038';
      ctx.fillRect(bx, by, bw, bh);

      // Balcony railing
      ctx.fillStyle = '#9aa5aa';
      ctx.fillRect(bx, by + bh - 14, bw, 4);
      for (let rx = bx + 6; rx < bx + bw; rx += 10) {
        ctx.fillRect(rx, by + bh - 14, 2, 14);
      }

      // Split AC outdoor compressor unit on alternate balconies
      if ((r + col) % 3 === 0) {
        ctx.fillStyle = '#e5e7eb';
        ctx.fillRect(bx + bw - 18, by + 4, 15, 11);
      }

      const seed = ((r * 19 + col * 37) % 13) / 13;
      if (seed > 0.34) {
        const warm = seed > 0.62;
        ectx.fillStyle = warm ? '#ffcf86' : '#a7e2f8';
        ectx.fillRect(bx + 3, by + 3, bw - 22, bh - 18);
      }
    }
  }

  return {
    map: finalizeTexture(c, anisotropy, true, 1, 1),
    emissiveMap: finalizeTexture(e, anisotropy, true, 1, 1),
  };
}

/** Modern tinted glass corporate skyscraper facade with aluminum mullions. */
export function createGlassTowerTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(512, 512);
  const [e, ectx] = makeCanvas(512, 512);

  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#133a52');
  grad.addColorStop(0.5, '#1e5b73');
  grad.addColorStop(1, '#0d2b3e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 512);

  const rows = 10;
  const cols = 8;
  const cw = 512 / cols;
  const ch = 512 / rows;

  for (let r = 0; r < rows; r++) {
    // Structural spandrel band
    ctx.fillStyle = '#0a1f2d';
    ctx.fillRect(0, r * ch, 512, 10);
    for (let col = 0; col < cols; col++) {
      const gx = col * cw + 4;
      const gy = r * ch + 11;
      const gw = cw - 8;
      const gh = ch - 13;

      ctx.fillStyle = (r + col) % 2 === 0 ? 'rgba(130, 210, 240, 0.22)' : 'rgba(90, 175, 215, 0.14)';
      ctx.fillRect(gx, gy, gw, gh);

      const hash = ((r * 41 + col * 29) % 11) / 11;
      if (hash > 0.36) {
        ectx.fillStyle = hash > 0.7 ? '#b8f3ff' : '#ffd89a';
        ectx.fillRect(gx + 2, gy + 2, gw - 4, gh - 4);
      }
    }
  }

  return {
    map: finalizeTexture(c, anisotropy, true, 1, 1),
    emissiveMap: finalizeTexture(e, anisotropy, true, 1, 1),
  };
}

/** Commercial Dhaka shopping mall / plaza facade + colorful Bengali & English shop signs. */
export function createCommercialPlazaTextures(anisotropy: number): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  signTex: THREE.CanvasTexture;
} {
  const [c, ctx] = makeCanvas(512, 512);
  const [e, ectx] = makeCanvas(512, 512);

  ctx.fillStyle = '#dfd8cc';
  ctx.fillRect(0, 0, 512, 512);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, 512, 512);

  // Upper commercial floors
  const palette = ['#0284c7', '#059669', '#d97706', '#dc2626', '#7c3aed'];
  for (let r = 0; r < 6; r++) {
    const y = r * 84;
    ctx.fillStyle = '#25323b';
    ctx.fillRect(20, y + 14, 472, 48);
    ectx.fillStyle = r >= 4 ? '#fff1c9' : '#bae6fd';
    ectx.fillRect(24, y + 18, 464, 40);

    // Colorful commercial fascia band
    ctx.fillStyle = palette[r % palette.length];
    ctx.fillRect(14, y + 64, 484, 14);
    ectx.fillStyle = palette[r % palette.length];
    ectx.fillRect(14, y + 64, 484, 14);
  }

  // Rooftop / Facade vibrant Dhaka shop billboard atlas
  const [sc, sctx] = makeCanvas(512, 192);
  sctx.fillStyle = '#041b15';
  sctx.fillRect(0, 0, 512, 192);
  sctx.strokeStyle = '#10b981';
  sctx.lineWidth = 6;
  sctx.strokeRect(4, 4, 504, 184);

  sctx.fillStyle = '#f59e0b';
  sctx.fillRect(18, 18, 476, 56);
  sctx.fillStyle = '#05110e';
  sctx.font = '800 30px "Noto Sans Bengali", sans-serif';
  sctx.textAlign = 'center';
  sctx.textBaseline = 'middle';
  sctx.fillText('ঢাকা মেট্রো শপিং কমপ্লেক্স • মিরপুর', 256, 46);

  sctx.fillStyle = '#38bdf8';
  sctx.font = '800 26px "Oxanium", sans-serif';
  sctx.fillText('CITY PLAZA · BANK · CAFE · DIGITAL', 256, 114);

  sctx.fillStyle = '#10b981';
  sctx.font = '700 20px "Noto Sans Bengali", sans-serif';
  sctx.fillText('স্বাগতম · ২৪ ঘণ্টা খোলা · এয়ার কন্ডিশন্ড', 256, 156);

  return {
    map: finalizeTexture(c, anisotropy, true, 1, 1),
    emissiveMap: finalizeTexture(e, anisotropy, true, 1, 1),
    signTex: finalizeTexture(sc, anisotropy, true, 1, 1),
  };
}

/** Under-construction Dhaka high-rise exposed slabs & safety netting texture. */
export function createConstructionTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 512);
  ctx.fillStyle = '#7b807d';
  ctx.fillRect(0, 0, 256, 512);

  for (let y = 0; y < 512; y += 64) {
    // Open concrete slab edge
    ctx.fillStyle = '#9ca3af';
    ctx.fillRect(0, y, 256, 12);
    // Dark interior hollow bay
    ctx.fillStyle = '#292e30';
    ctx.fillRect(12, y + 12, 232, 50);
    // Green / Orange construction safety netting & bamboo/steel scaffolding grid
    ctx.fillStyle = y % 128 === 0 ? 'rgba(249, 115, 22, 0.55)' : 'rgba(16, 185, 129, 0.45)';
    ctx.fillRect(10, y + 26, 236, 26);
    ctx.fillStyle = '#57534e';
    for (let x = 24; x < 240; x += 52) {
      ctx.fillRect(x, y + 10, 8, 54);
    }
  }

  return finalizeTexture(c, anisotropy, true, 1, 1);
}

/**
 * Photorealistic Multi-Layer Dhaka Horizon Skyline Texture (2048x512 RGBA + Emissive Windows)
 * Features Motijheel towers, Jatiya Sangsad dome silhouettes, Hatirjheel bridges & tropical greenery.
 */
export function createDhakaParallaxSkylineTexture(
  layer: 0 | 1,
  anisotropy: number
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const W = 2048;
  const H = 512;
  const [c, ctx] = makeCanvas(W, H);
  const [e, ectx] = makeCanvas(W, H);

  ctx.clearRect(0, 0, W, H);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, W, H);

  const isFar = layer === 1;
  const baseShade = isFar ? '#1e3346' : '#263640';
  const hiShade = isFar ? '#2c4860' : '#3a4c57';
  const brickShade = isFar ? '#36434d' : '#58443d';

  // Atmospheric lower haze band
  const groundFade = ctx.createLinearGradient(0, H * 0.48, 0, H);
  groundFade.addColorStop(0, 'rgba(20, 32, 42, 0)');
  groundFade.addColorStop(0.65, isFar ? 'rgba(26, 44, 58, 0.72)' : 'rgba(18, 28, 34, 0.88)');
  groundFade.addColorStop(1, isFar ? 'rgba(24, 40, 52, 0.96)' : 'rgba(14, 22, 27, 1)');
  ctx.fillStyle = groundFade;
  ctx.fillRect(0, H * 0.48, W, H * 0.52);

  // Seamless wrapping tower silhouettes + glass/brick architectural detail
  const count = isFar ? 68 : 54;
  for (let i = 0; i < count; i++) {
    const seed = Math.abs(Math.sin((i + 1) * (isFar ? 41.3 : 27.9)) * 9183.7) % 1;
    const seed2 = Math.abs(Math.sin((i + 1) * (isFar ? 17.1 : 63.4)) * 5421.3) % 1;
    const x = Math.floor((i / count) * W);
    const bw = Math.floor((isFar ? 24 : 30) + seed * (isFar ? 38 : 48));
    const bh = Math.floor((isFar ? 95 : 75) + seed2 * (isFar ? 245 : 225));
    const y = H - bh;

    const drawBuildingAt = (bx: number) => {
      const grad = ctx.createLinearGradient(bx, y, bx + bw, H);
      const isGlass = seed > 0.48;
      grad.addColorStop(0, isGlass ? hiShade : brickShade);
      grad.addColorStop(1, baseShade);
      ctx.fillStyle = grad;
      ctx.fillRect(bx, y, bw, bh);

      // Stepped modern crown or rooftop antenna spire
      if (seed2 > 0.62) {
        const crownW = Math.floor(bw * 0.64);
        const crownX = bx + Math.floor((bw - crownW) / 2);
        ctx.fillStyle = hiShade;
        ctx.fillRect(crownX, y - 16, crownW, 16);
        if (seed > 0.78) {
          ctx.fillRect(bx + bw * 0.5 - 1, y - 42, 2, 28);
          // Aviation obstruction beacon
          ectx.fillStyle = '#ef4444';
          ectx.fillRect(bx + bw * 0.5 - 2, y - 44, 4, 4);
        }
      }

      // Iconic Dhaka dome silhouette occasionally
      if (!isFar && i % 13 === 4) {
        ctx.fillStyle = '#1b5e46';
        ctx.beginPath();
        ctx.arc(bx + bw * 0.5, y, bw * 0.34, Math.PI, 0);
        ctx.fill();
      }

      // Crisp micro window grid + night emissive windows
      const cols = Math.max(2, Math.floor(bw / 8));
      const rows = Math.max(4, Math.floor(bh / 11));
      for (let r = 1; r < rows - 1; r++) {
        for (let col = 0; col < cols; col++) {
          const wx = bx + 4 + col * 8;
          const wy = y + 6 + r * 11;
          if (wx + 4 >= bx + bw) continue;
          const wRoll = Math.abs(Math.sin(r * 19.3 + col * 37.7 + i * 7.1)) % 1;
          ctx.fillStyle = isGlass ? 'rgba(130, 200, 235, 0.24)' : 'rgba(15, 23, 30, 0.45)';
          ctx.fillRect(wx, wy, 4, 6);
          if (wRoll > (isFar ? 0.58 : 0.48)) {
            ectx.fillStyle = wRoll > 0.8 ? '#ffd89a' : '#8ee0ff';
            ectx.fillRect(wx, wy, 4, 6);
          }
        }
      }
    };

    drawBuildingAt(x);
    if (x + bw > W) drawBuildingAt(x - W);
  }

  // Lower lush Dhaka tropical tree canopy edge along bottom strip
  if (!isFar) {
    for (let tx = 0; tx < W; tx += 18) {
      const tr = 12 + (Math.sin(tx * 0.13) * 0.5 + 0.5) * 14;
      ctx.fillStyle = '#173624';
      ctx.beginPath();
      ctx.arc(tx, H - 6, tr, Math.PI, 0);
      ctx.fill();
    }
  }

  const map = finalizeTexture(c, anisotropy, true, isFar ? 2 : 3, 1);
  const emissiveMap = finalizeTexture(e, anisotropy, true, isFar ? 2 : 3, 1);
  return { map, emissiveMap };
}

/** Subtle slanted glass windshield specular glare overlay for cab cockpit realism. */
export function createCabGlassReflectionTexture(anisotropy: number): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 256);
  ctx.clearRect(0, 0, 512, 256);

  const grad = ctx.createLinearGradient(0, 0, 512, 256);
  grad.addColorStop(0, 'rgba(180, 232, 255, 0.08)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.02)');
  grad.addColorStop(0.42, 'rgba(210, 244, 255, 0.09)');
  grad.addColorStop(0.54, 'rgba(255, 255, 255, 0.0)');
  grad.addColorStop(1, 'rgba(150, 220, 245, 0.05)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle corner glass edge tint
  const edge = ctx.createRadialGradient(256, 128, 120, 256, 128, 280);
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(10, 34, 46, 0.16)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, 512, 256);

  return finalizeTexture(c, anisotropy, true);
}


