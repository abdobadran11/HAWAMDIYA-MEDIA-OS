import * as T from 'three';

export const GOLD = 0xe0b23c;
export const TALL_BELOW = 0.9;
export const ease = (t: number, from: number, to: number) => { const x = Math.min(1, Math.max(0, (t - from) / (to - from))); return x * x * x * (x * (x * 6 - 15) + 10); };
export const mix = (a: number, b: number, k: number) => a + (b - a) * k;

export interface View { tall: boolean; aspect: number }
export interface Scene { frame(t: number, view: View): void; reach(view: View): { width: number; height: number } }
export interface Kit { scene: T.Scene; camera: T.PerspectiveCamera; gold: T.MeshStandardMaterial; coin: T.Group; names: [T.Group, T.Group]; dust(count: number, size?: number): Dust }
export interface Dust { count: number; seed: number[][]; position: Float32Array; commit(opacity: number): void }

const NAMES = ['الحوامدية', 'أبو النمرس'] as const;

function studio(renderer: T.WebGLRenderer) {
  const room = new T.Scene(); room.background = new T.Color(0x070b26);
  const panels: [number, number, number, number, number, number, number][] = [[0, 6, 2, 9, 3, 0xffffff, 7], [-7, 1, 3, 3, 7, 0xffe2a0, 6], [7, 0, 3, 3, 7, 0x6f86ff, 4], [0, -5, 4, 10, 2, 0xffc860, 2], [0, 2, 9, 5, 2, 0xffffff, 4]];
  for (const [x, y, z, w, h, color, power] of panels) {
    const panel = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(color).multiplyScalar(power), side: T.DoubleSide }));
    panel.position.set(x, y, z); panel.lookAt(0, 0, 0); room.add(panel);
  }
  const generator = new T.PMREMGenerator(renderer); const { texture } = generator.fromScene(room, 0.03); generator.dispose();
  return texture;
}

function nameplate(name: string) {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 512;
  const g = canvas.getContext('2d')!; g.direction = 'rtl'; g.textAlign = 'center'; g.fillStyle = '#fff';
  g.font = '600 96px Cairo, Tahoma, sans-serif'; g.fillText('أمانة', 512, 160);
  g.font = '900 190px Cairo, Tahoma, sans-serif'; g.fillText(name, 512, 360, 980);
  const map = new T.CanvasTexture(canvas); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
  const plate = new T.Group();
  for (let i = 0; i < 9; i++) {
    const layer = new T.Mesh(new T.PlaneGeometry(2.5, 1.25), new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, color: i === 8 ? 0xfff3c8 : 0x8a6414 }));
    layer.position.z = i * 0.012; layer.renderOrder = 20 + i; plate.add(layer);
  }
  return plate;
}
export function showName(plate: T.Group, opacity: number) {
  plate.visible = opacity > 0.01;
  for (const layer of plate.children as T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>[]) layer.material.opacity = opacity;
}

async function emblemCoin(gold: T.Material) {
  const map = await new T.TextureLoader().loadAsync('brand/emblem.jpg'); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8;
  const coin = new T.Group(); const face = new T.MeshBasicMaterial({ map, toneMapped: false });
  const edge = new T.Mesh(new T.CylinderGeometry(1.25, 1.25, 0.16, 128, 1, true), gold); edge.rotation.x = Math.PI / 2; coin.add(edge);
  for (const side of [1, -1]) {
    const disc = new T.Mesh(new T.CircleGeometry(1.25, 128), face); disc.position.z = 0.08 * side; if (side < 0) disc.rotation.y = Math.PI;
    const rim = new T.Mesh(new T.TorusGeometry(1.25, 0.035, 16, 128), gold); rim.position.z = 0.08 * side; coin.add(disc, rim);
  }
  return coin;
}

function sparkTexture() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!; const glow = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, '#fff'); glow.addColorStop(0.25, 'rgba(255,255,255,.7)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow; g.fillRect(0, 0, 64, 64);
  return new T.CanvasTexture(canvas);
}
function dustIn(scene: T.Scene, count: number, size = 0.12): Dust {
  const seed = Array.from({ length: count }, () => [Math.random(), Math.random(), Math.random(), Math.random()]);
  const position = new Float32Array(count * 3), color = new Float32Array(count * 3);
  const [amber, red, white] = [new T.Color(0xffd977), new T.Color(0xff4a4f), new T.Color(0xffffff)];
  seed.forEach((s, i) => { const c = s[3]! < 0.12 ? red : s[3]! < 0.3 ? white : amber; color.set([c.r, c.g, c.b], i * 3); });
  const geometry = new T.BufferGeometry(); const points = new T.BufferAttribute(position, 3);
  geometry.setAttribute('position', points); geometry.setAttribute('color', new T.BufferAttribute(color, 3));
  const material = new T.PointsMaterial({ size, map: sparkTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
  const cloud = new T.Points(geometry, material); cloud.frustumCulled = false; scene.add(cloud);
  return { count, seed, position, commit(opacity) { points.needsUpdate = true; material.opacity = opacity; } };
}

export async function buildKit(renderer: T.WebGLRenderer): Promise<Kit> {
  const scene = new T.Scene(); scene.environment = studio(renderer);
  const gold = new T.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness: 0.2 });
  const coin = await emblemCoin(gold); const names: [T.Group, T.Group] = [nameplate(NAMES[0]), nameplate(NAMES[1])];
  scene.add(coin, ...names);
  return { scene, camera: new T.PerspectiveCamera(35, 1, 0.1, 100), gold, coin, names, dust: (count, size) => dustIn(scene, count, size) };
}
