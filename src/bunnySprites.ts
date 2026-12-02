// Sprite sheet loader for the leaf-eared bunny (the default "black" look).
// Every source PNG is a 1230x1278 frame; each sprite is cropped to its content box and
// pre-scaled onto a small offscreen canvas, so the full-size images can be released.
// face_grumpy.png and props.png share reference_layout.png's frame (positions line up).

import bodyBothDownUrl from './assets/bunny/body_down.png';
import bodyIdleUrl from './assets/bunny/body_idle.png';
import bodyLeftDownUrl from './assets/bunny/body_left_down.png';
import bodyLoafUrl from './assets/bunny/body_loaf.png';
import bodyRightDownUrl from './assets/bunny/body_right_down.png';
import faceGrumpyUrl from './assets/bunny/face_grumpy.png';
import propsUrl from './assets/bunny/props.png';
import sideUrl from './assets/bunny/side.png';

/** A cropped sprite. `x0/y0/w/h` are in SOURCE pixels (the 1230x1278 frame). */
export interface BunnySprite {
  canvas: HTMLCanvasElement;
  x0: number;
  y0: number;
  w: number;
  h: number;
}

export interface BunnySprites {
  /** Bongo-style whole-body poses: no keys / left keys / right keys / both sides held. */
  bodyIdle: BunnySprite;
  bodyLeftDown: BunnySprite;
  bodyRightDown: BunnySprite;
  /** body_down.png until a body_both_down.png exists. */
  bodyBothDown: BunnySprite;
  /** Loaf pose: arms tucked under, settled down (after the drowsy nod and through sleep). */
  bodyLoaf: BunnySprite;
  /** Peeking over a ledge (the grey bar at the bottom), used at the screen edge. */
  side: BunnySprite;
  face: BunnySprite;
  keyboard: BunnySprite;
  mouse: BunnySprite;
}

/** Content boxes [x0, y0, x1, y1] measured from the PNGs' alpha channel. */
export const BUNNY_CROPS = {
  bodyIdle: [217, 92, 1069, 1194],
  // body_left_down.png is 621x1278 and body_right_down.png 639x1278 (drawn ~0.56x the idle scale).
  bodyLeftDown: [108, 324, 538, 920],
  bodyRightDown: [70, 324, 536, 920],
  bodyBothDown: [286, 116, 1046, 1170],
  bodyLoaf: [230, 276, 1042, 1024],
  side: [286, 142, 1048, 920],
  face: [509, 587, 854, 772],
  keyboard: [564, 924, 955, 1035],
  mouse: [959, 885, 1121, 995],
} as const;

/** Offscreen resolution relative to source (bodies render ~0.26x on a 1x screen, so 0.55 covers 2x DPI). */
const BAKE_SCALE = 0.55;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load ${url}`));
    img.src = url;
  });
}

function bake(img: HTMLImageElement, box: readonly [number, number, number, number], featherFace = false): BunnySprite {
  const [x0, y0, x1, y1] = box;
  const w = x1 - x0;
  const h = y1 - y0;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * BAKE_SCALE));
  canvas.height = Math.max(1, Math.round(h * BAKE_SCALE));
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, x0, y0, w, h, 0, 0, canvas.width, canvas.height);
    if (featherFace) {
      // Soft elliptical fade so the face patch's skin blends into the body without a seam.
      ctx.globalCompositeOperation = 'destination-in';
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.scale(canvas.width / 2, canvas.height / 2);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(0.72, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
      ctx.globalCompositeOperation = 'source-over';
    }
  }
  return { canvas, x0, y0, w, h };
}

/** Loads and bakes every bunny sprite. Rejects if any image fails (caller falls back to vector drawing). */
export async function loadBunnySprites(): Promise<BunnySprites> {
  const [idle, leftDown, rightDown, bothDown, loaf, side, face, props] = await Promise.all([
    loadImage(bodyIdleUrl),
    loadImage(bodyLeftDownUrl),
    loadImage(bodyRightDownUrl),
    loadImage(bodyBothDownUrl),
    loadImage(bodyLoafUrl),
    loadImage(sideUrl),
    loadImage(faceGrumpyUrl),
    loadImage(propsUrl),
  ]);
  const c = BUNNY_CROPS;
  return {
    bodyIdle: bake(idle, c.bodyIdle),
    bodyLeftDown: bake(leftDown, c.bodyLeftDown),
    bodyRightDown: bake(rightDown, c.bodyRightDown),
    bodyBothDown: bake(bothDown, c.bodyBothDown),
    bodyLoaf: bake(loaf, c.bodyLoaf),
    side: bake(side, c.side),
    face: bake(face, c.face, true),
    keyboard: bake(props, c.keyboard),
    mouse: bake(props, c.mouse),
  };
}
