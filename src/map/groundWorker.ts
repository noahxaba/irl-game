/// <reference lib="webworker" />
import { paintGround, type GroundPlan } from './groundPainter';

/**
 * Fil de dessin de l'atlas du sol : le jeu continue pendant que les rues du quartier se peignent.
 * Renvoie une image prête à envoyer au GPU, ou une erreur si OffscreenCanvas manque.
 */
let canvas: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;

self.onmessage = (ev: MessageEvent<{ id: number; plan: GroundPlan }>) => {
  const { id, plan } = ev.data;
  try {
    if (!canvas || canvas.width !== plan.size) {
      canvas = new OffscreenCanvas(plan.size, plan.size);
      ctx = canvas.getContext('2d', { alpha: true });
    }
    if (!ctx) throw new Error('2d indisponible');
    paintGround(ctx, plan);
    const image = canvas.transferToImageBitmap();
    self.postMessage({ id, image }, [image]);
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
