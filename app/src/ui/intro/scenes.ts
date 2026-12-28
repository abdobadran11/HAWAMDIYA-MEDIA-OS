import * as T from 'three';
import type { SceneId } from '@/core/site';
import { ease, GOLD, mix, showName, type Kit, type Scene, type View } from './kit';

const SIDES = [1, -1] as const;
const coinHeight = (view: View) => (view.tall ? 1.1 : 0.75);

function settleCoin({ coin }: Kit, t: number, view: View, from: number, to: number, turns = 1.5) {
  const k = ease(t, from, to);
  coin.visible = k > 0.001; coin.position.set(0, coinHeight(view), 0.75); coin.scale.setScalar(Math.max(0.001, k));
  coin.rotation.y = (1 - k) * -turns * 2 * Math.PI + Math.sin(Math.max(0, t - to) * 0.9) * 0.28;
}
function settleNames({ names }: Kit, t: number, view: View, from: number, spread = 4.35) {
  const k = ease(t, from, from + 1.1);
  names.forEach((name, i) => {
    const side = SIDES[i]!;
    name.position.set(side * mix(view.tall ? 0.4 : 1.6, view.tall ? 1.12 : spread, k), view.tall ? -1.45 : coinHeight(view), 0.3);
    name.rotation.set(0, view.tall ? 0 : -0.2 * side, 0); name.scale.setScalar((view.tall ? 0.8 : 1.05) * mix(0.7, 1, k)); showName(name, k);
  });
}

function rings(kit: Kit): Scene {
  const { scene, gold, names } = kit;
  const pair = SIDES.map(() => { const ring = new T.Group(); ring.add(new T.Mesh(new T.TorusGeometry(1.6, 0.075, 24, 160), gold), new T.Mesh(new T.TorusGeometry(1.42, 0.018, 12, 160), gold)); scene.add(ring); return ring; });
  const dust = kit.dust(2600);
  return {
    reach: ({ tall }) => (tall ? { width: 2.35, height: 4.7 } : { width: 6, height: 3.4 }),
    frame(t, view) {
      const { tall } = view, gather = ease(t, 0.2, 2), join = ease(t, 3.5, 5.1), solid = ease(t, 1.5, 2.3), show = ease(t, 1.9, 2.6), y = coinHeight(view);
      const home = (side: number) => ({ x: tall ? 0 : side * 2.35, y: tall ? side * 1.95 + 0.2 : 0.35 });
      SIDES.forEach((side, i) => {
        const from = home(side), ring = pair[i]!, name = names[i]!;
        ring.position.set(mix(from.x, side * (tall ? 0.72 : 1.2), join), mix(from.y, y, join), 0);
        ring.rotation.set(Math.sin(join * Math.PI) * 0.7, (1 - solid) * 2.6 * side + join * (0.3 + Math.sin(t * 0.8) * 0.06) * side, 0);
        ring.scale.setScalar(Math.max(0.001, mix(solid, tall ? 0.94 : 1.05, join)));
        name.position.set(mix(from.x, side * (tall ? 1.12 : 4.35), join), mix(from.y, tall ? -1.45 : y, join), 0.3 + Math.sin(join * Math.PI) * 1.2);
        name.rotation.y = (1 - show) * -1.2 * side + (tall ? 0 : -0.2 * side * join); name.scale.setScalar(mix(1, tall ? 0.8 : 1.05, join) * mix(0.7, 1, show)); showName(name, show);
      });
      settleCoin(kit, t, view, 4, 5.6);
      dust.seed.forEach((s, i) => {
        const [a, b, d, e] = s as [number, number, number, number], side = i % 2 ? 1 : -1, from = home(side), angle = a * 6.283 + t * (0.25 + e * 0.3) * side;
        const k = Math.min(1, Math.max(0, gather * 1.5 - d * 0.5)), out = ease(t, 3.6 + d * 0.5, 5.6 + d * 0.8), swirl = (1 - k) * 2.4;
        const sx = (a - 0.5) * 16, sy = (b - 0.5) * 10, jitter = 0.1 + (1 - solid) * 0.12, radius = 1.6 + (b - 0.5) * jitter, halo = 2.3 + b * b * 4.5;
        const x = mix(sx * Math.cos(swirl) - sy * Math.sin(swirl), from.x + Math.cos(angle) * radius, k), gy = mix(sx * Math.sin(swirl) + sy * Math.cos(swirl), from.y + Math.sin(angle) * radius, k), z = mix((e - 0.5) * 12 - 1, (e - 0.5) * jitter, k);
        dust.position.set([mix(x, Math.cos(angle) * halo, out), mix(gy, y + Math.sin(angle) * halo * 0.42 + (e - 0.5) * 1.5, out), mix(z, Math.sin(angle) * halo * 0.8 - 1.2, out)], i * 3);
      });
      dust.commit(ease(t, 0, 0.6) * mix(1, 0.6, join));
    },
  };
}

const STRANDS = 6;
function streams(gold: T.Material, tall: boolean) {
  const y = coinHeight({ tall, aspect: 1 }), group = new T.Group();
  const paths = SIDES.flatMap((side) => Array.from({ length: STRANDS }, (_, n) => {
    const spread = (n - (STRANDS - 1) / 2) * 0.17, twist = n * 1.05, wrap = 1.52 + n * 0.055, points: T.Vector3[] = [];
    const far = tall ? 3 : 8.5;
    points.push(new T.Vector3(side * far, (tall ? 5.4 : 3.9) + spread * 3, -2), new T.Vector3(side * far * 0.62, (tall ? 4.2 : 2.3) + spread * 2.4, -0.6 + Math.sin(twist) * 0.4));
    for (let k = 0; k <= 7; k++) { const angle = Math.PI * (0.36 - k * 0.123); points.push(new T.Vector3(side * Math.cos(angle) * wrap, y + Math.sin(angle) * wrap, Math.sin(twist + k * 0.8) * 0.16)); }
    return new T.CatmullRomCurve3(points, false, 'centripetal');
  }));
  const tubes = paths.map((path, i) => { const tube = new T.Mesh(new T.TubeGeometry(path, 180, 0.012 + (i % STRANDS) * 0.004, 8), gold); group.add(tube); return tube; });
  return { group, tubes, points: paths.map((path) => path.getPoints(240)) };
}
function nile(kit: Kit): Scene {
  const banks = [streams(kit.gold, false), streams(kit.gold, true)]; banks.forEach((b) => kit.scene.add(b.group));
  const dust = kit.dust(3600, 0.1);
  return {
    reach: ({ tall }) => (tall ? { width: 2.35, height: 4.7 } : { width: 6, height: 3.4 }),
    frame(t, view) {
      const river = banks[view.tall ? 1 : 0]!; banks.forEach((b) => { b.group.visible = b === river; });
      river.tubes.forEach((tube, i) => { const total = tube.geometry.index!.count; tube.geometry.setDrawRange(0, Math.floor((total / 3) * ease(t, 0.2 + (i % STRANDS) * 0.12, 3.6 + (i % STRANDS) * 0.12)) * 3); });
      const head = ease(t, 0, 3.4) * 1.05;
      dust.seed.forEach((s, i) => {
        const [a, b, d, e] = s as [number, number, number, number], line = river.points[i % river.points.length]!, along = (a + t * (0.1 + e * 0.05)) % 1;
        const p = line[Math.floor(Math.min(along, head) * 240)]!, loose = 0.05 + b * b * 0.45;
        dust.position.set([p.x + Math.cos(d * 6.283 + t) * loose, p.y + Math.sin(d * 6.283 + t * 0.8) * loose, p.z + (e - 0.5) * loose], i * 3);
      });
      dust.commit(ease(t, 0, 0.7) * 0.8);
      settleCoin(kit, t, view, 2.4, 4.4); settleNames(kit, t, view, 3.6);
    },
  };
}

function gates(kit: Kit): Scene {
  const { scene, gold } = kit;
  const navy = new T.MeshStandardMaterial({ color: 0x14207a, metalness: 0.55, roughness: 0.42 });
  const leaves = SIDES.map((side) => {
    const hinge = new T.Group(), width = 4.6, height = 9;
    const panel = new T.Mesh(new T.BoxGeometry(width, height, 0.24), navy); panel.position.x = -side * width / 2; hinge.add(panel);
    const bar = (w: number, h: number, x: number, y: number) => { const m = new T.Mesh(new T.BoxGeometry(w, h, 0.34), gold); m.position.set(-side * width / 2 + x, y, 0); hinge.add(m); };
    for (const y of [-4.35, -1.45, 1.45, 4.35]) bar(width, 0.09, 0, y);
    for (const x of [-width / 2 + 0.05, 0, width / 2 - 0.05]) bar(0.09, height, x, 0);
    for (const y of [-2.9, 0, 2.9]) for (const x of [-width / 4, width / 4]) { const stud = new T.Mesh(new T.SphereGeometry(0.3, 24, 16), gold); stud.position.set(-side * width / 2 + x, y, 0.12); stud.scale.z = 0.5; hinge.add(stud); }
    hinge.position.set(side * width, 0, 2.4); scene.add(hinge); return hinge;
  });
  const lamp = new T.PointLight(0xffd98a, 60, 30); lamp.position.set(0, 1, 6); scene.add(lamp);
  const dust = kit.dust(1800, 0.13);
  return {
    reach: ({ tall }) => (tall ? { width: 2.35, height: 4.7 } : { width: 6, height: 3.4 }),
    frame(t, view) {
      const open = ease(t, 0.9, 3.4), gone = ease(t, 2.6, 4);
      leaves.forEach((hinge, i) => { hinge.rotation.y = SIDES[i]! * open * 1.95; hinge.position.z = mix(2.4, 5, gone); hinge.visible = gone < 0.99; });
      dust.seed.forEach((s, i) => {
        const [a, b, d, e] = s as [number, number, number, number], burst = ease(t, 1.1 + d * 0.9, 4.2 + d), angle = a * 6.283 + t * 0.08, radius = mix(0.2, 2.2 + b * 6.5, burst);
        dust.position.set([Math.cos(angle) * radius, coinHeight(view) + Math.sin(angle) * radius * 0.62, mix(-3, (e - 0.5) * 5 - 1.5, burst)], i * 3);
      });
      dust.commit(ease(t, 1, 1.8) * 0.8);
      settleCoin(kit, t, view, 1.7, 4.3, 1); settleNames(kit, t, view, 3.7);
    },
  };
}

function city(kit: Kit): Scene {
  const { scene } = kit, side = 22, towers: { x: number; z: number; height: number; delay: number }[] = [];
  for (let i = 0; i < side; i++) for (let j = 0; j < 9; j++) {
    const x = (i - (side - 1) / 2) * 0.82, z = -j * 0.95 + 1.5, noise = Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1;
    towers.push({ x, z, height: 0.35 + noise * noise * (1.1 + j * 0.2) * (0.5 + Math.min(1, Math.abs(x) / 5)), delay: Math.abs(x) * 0.13 + (8 - j) * 0.07 });
  }
  const stone = new T.MeshStandardMaterial({ color: 0x1c2a86, metalness: 0.6, roughness: 0.35 });
  const body = new T.InstancedMesh(new T.BoxGeometry(0.56, 1, 0.56), stone, towers.length), roof = new T.InstancedMesh(new T.BoxGeometry(0.6, 0.05, 0.6), new T.MeshStandardMaterial({ color: GOLD, metalness: 0.55, roughness: 0.35, emissive: 0x7a5410, emissiveIntensity: 0.6 }), towers.length);
  body.frustumCulled = roof.frustumCulled = false;
  const ground = new T.Group(); ground.add(body, roof); scene.add(ground);
  const sun = new T.PointLight(0xffce73, 45, 26); scene.add(sun);
  const dust = kit.dust(900, 0.11), at = new T.Matrix4(), size = new T.Vector3(), place = new T.Vector3(), upright = new T.Quaternion();
  return {
    reach: ({ tall }) => (tall ? { width: 2.35, height: 4.7 } : { width: 6, height: 3.4 }),
    frame(t, view) {
      ground.position.y = view.tall ? -5 : -3.35;
      towers.forEach((tower, i) => {
        const h = Math.max(0.001, tower.height * ease(t, 0.2 + tower.delay, 1.9 + tower.delay));
        body.setMatrixAt(i, at.compose(place.set(tower.x, h / 2, tower.z), upright, size.set(1, h, 1))); roof.setMatrixAt(i, at.compose(place.set(tower.x, h, tower.z), upright, size.set(1, 1, 1)));
      });
      body.instanceMatrix.needsUpdate = roof.instanceMatrix.needsUpdate = true;
      settleCoin(kit, t, view, 2, 4.4, 1); const rise = ease(t, 2, 4.4); kit.coin.position.y = mix(-2.4, coinHeight(view), rise); sun.position.set(0, kit.coin.position.y, 2.4);
      settleNames(kit, t, view, 3.8);
      dust.seed.forEach((s, i) => { const [a, b, d, e] = s as [number, number, number, number]; dust.position.set([(a - 0.5) * 16, -3 + ((b + t * (0.03 + e * 0.05)) % 1) * 8, (d - 0.5) * 8], i * 3); });
      dust.commit(ease(t, 0.6, 2.4) * 0.6);
    },
  };
}

export const SCENES: Record<SceneId, (kit: Kit) => Scene> = { rings, nile, gates, city };
