import { ACESFilmicToneMapping, MathUtils, Mesh, WebGLRenderer, type Material } from 'three';
import type { SceneId } from '@/core/site';
import { buildKit, TALL_BELOW, type View } from './kit';
import { SCENES } from './scenes';

const FONT_WAIT_MS = 2000;
const HALF_VIEW = Math.tan(MathUtils.degToRad(17.5));
export interface Stage { seek(t: number): void; stop(): void }

export async function mountScene(host: HTMLElement, id: SceneId, onTime: (t: number) => void, clock: 'live' | 'manual' = 'live'): Promise<Stage> {
  const fonts = Promise.all(['900 100px Cairo', '600 60px Cairo'].map((f) => document.fonts.load(f, 'أمانة الحوامدية')));
  await Promise.race([fonts.catch(() => undefined), new Promise((done) => setTimeout(done, FONT_WAIT_MS))]);
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
  const kit = await buildKit(renderer), scene = SCENES[id](kit), view: View = { tall: false, aspect: 1 };
  const canvas = renderer.domElement; canvas.setAttribute('aria-hidden', 'true'); canvas.className = 'absolute inset-0 h-full w-full'; host.prepend(canvas);

  let now = 0;
  const draw = () => {
    scene.frame(now, view);
    kit.camera.position.x = Math.sin(now * 0.45) * 0.3; kit.camera.lookAt(0, 0, 0); renderer.render(kit.scene, kit.camera);
  };
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = host; if (!w || !h) return;
    view.aspect = w / h; view.tall = view.aspect < TALL_BELOW; const { width, height } = scene.reach(view);
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false);
    kit.camera.aspect = view.aspect; kit.camera.position.z = Math.max(height / HALF_VIEW, width / (HALF_VIEW * view.aspect)); kit.camera.updateProjectionMatrix(); draw();
  };
  const watch = new ResizeObserver(fit); watch.observe(host); fit();
  if (clock === 'live') { const start = performance.now(); renderer.setAnimationLoop(() => { now = (performance.now() - start) / 1000; draw(); onTime(now); }); }
  return {
    seek(t) { now = t; draw(); onTime(t); },
    stop() {
      watch.disconnect(); renderer.setAnimationLoop(null); canvas.remove();
      kit.scene.traverse((node) => { if (node instanceof Mesh) { node.geometry.dispose(); for (const m of [node.material].flat() as Material[]) m.dispose(); } });
      renderer.dispose();
    },
  };
}
