import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  TorusGeometry,
  type Material,
  type Texture,
} from 'three';
import type { TierName } from '../quality';

/**
 * GRIPLINE showroom: a complete, real 3D room (floor, back wall with the brand installation, glass windows, side walls,
 * ceiling with beams and light bars, circular display platform) built from a few dozen simple meshes with shared
 * geometries and materials. Lighting is simulated: unlit (basic) materials for light sources and the brand, a lit floor
 * and walls from the renderer's key light, and at most three point lights on Medium and High. No real-time reflections,
 * no shadows of its own, no post-processing, no particles.
 *
 * Room coordinates: the car stands at the origin, the camera looks along +z from about z = -12.3, the back wall is at
 * z = +9.5. The caller rotates the whole room group so +z points away from the menu camera.
 * Everything created here is registered with `track` and released by MenuStage.dispose().
 */
export const ROOM = { halfW: 9, zFront: -14, zBack: 9.5, ceiling: 3.1 } as const;

/** Centre of the brand installation along the back wall (room x), chosen so it sits behind the car as seen from the menu camera. */
export const BRAND_X = 3.9;
const LOGO_URL = '/assets/branding/gripline-banner.jpg';

type Track = <T extends { dispose(): void }>(o: T) => T;

const SILVER = 0xc3c8ce;
const RED = 0xc4161c;

function canvasTex(track: Track, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  if (!g) return null;
  draw(g);
  const t = track(new CanvasTexture(c));
  t.colorSpace = SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

/** Deterministic pseudo-random so the floor looks the same every time the menu opens. */
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export interface ShowroomParts {
  group: Group;
  rim: PointLight | null;
  fill: PointLight | null;
  top: PointLight | null;
  /** Ceiling, beams and light bars. Hidden while the camera is above the ceiling height (a player tilting the view up). */
  overhead: Group;
  /** Call when the stage is disposed so a logo that is still loading is released instead of leaked. */
  markDisposed(): void;
}

export function buildShowroom(tier: TierName, track: Track): ShowroomParts {
  let dead = false;
  const group = new Group();
  const room = new Group(); // rotated by the caller to face the camera
  group.add(room);
  const lambert = (color: number, map?: Texture | null): MeshLambertMaterial => track(new MeshLambertMaterial(map ? { color, map } : { color }));
  const basic = (color: number): MeshBasicMaterial => track(new MeshBasicMaterial({ color }));
  const geos = new Map<string, BoxGeometry>();
  const boxGeo = (w: number, h: number, d: number): BoxGeometry => {
    const k = `${w}|${h}|${d}`;
    let g = geos.get(k);
    if (!g) {
      g = track(new BoxGeometry(w, h, d));
      geos.set(k, g);
    }
    return g;
  };
  const add = (parent: Group, w: number, h: number, d: number, x: number, y: number, z: number, m: Material): Mesh => {
    const mesh = new Mesh(boxGeo(w, h, d), m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };
  const { halfW, zFront, zBack, ceiling } = ROOM;
  const roomLen = zBack - zFront;
  const roomMidZ = (zBack + zFront) / 2;

  // ---- floor: polished concrete slabs (generated texture: tone variation, fine speckle, joints) ----
  const floorTex = canvasTex(
    track,
    512,
    512,
    (g) => {
      const r = rng(7);
      g.fillStyle = '#7a7d83';
      g.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 2; j++) {
          const v = 118 + Math.floor(r() * 16);
          g.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
          g.fillRect(i * 256, j * 256, 256, 256);
        }
      for (let n = 0; n < 5000; n++) {
        const v = r() < 0.5 ? 60 : 120;
        g.fillStyle = `rgba(${v},${v},${v + 4},0.1)`;
        g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 1 + r() * 2);
      }
      g.fillStyle = 'rgba(20,21,24,0.85)'; // slab joints
      g.fillRect(0, 0, 512, 3);
      g.fillRect(0, 0, 3, 512);
      g.fillRect(0, 254, 512, 2);
      g.fillRect(254, 0, 2, 512);
    },
    [(2 * halfW) / 4, roomLen / 4],
  );
  const floor = new Mesh(track(new PlaneGeometry(2 * halfW, roomLen)), lambert(0xffffff, floorTex));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, roomMidZ);
  room.add(floor);

  // ---- ceiling: dark, with cross beams and long light bars (unlit white) ----
  const overhead = new Group();
  room.add(overhead);
  const ceil = new Mesh(track(new PlaneGeometry(2 * halfW, roomLen)), lambert(0x3a3d44));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, ceiling, roomMidZ);
  overhead.add(ceil);
  const beamMat = lambert(0x4a4e56);
  for (const z of [-1, 2.5, 6, 9]) add(overhead, 2 * halfW, 0.32, 0.34, 0, ceiling - 0.16, z, beamMat);
  const barMat = basic(0xf1f5fb);
  for (const x of [-4.8, 0, 4.8]) add(overhead, 0.2, 0.05, roomLen - 0.6, x, ceiling - 0.03, roomMidZ, barMat);

  // ---- walls: four closed walls. Back and right walls (the two the camera sees) and the left wall have glass bays; the front wall is solid ----
  const wallMat = lambert(0x2a2d33);
  const pierMat = lambert(0x3a3e45);
  const frameMat = lambert(0x0f1013);
  const glassMat = track(new MeshBasicMaterial({ color: 0xdde6ee, transparent: true, opacity: 0.1, depthWrite: false, side: DoubleSide }));
  const skyTex = canvasTex(track, 8, 128, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#9aa3ad');
    grad.addColorStop(0.55, '#d9dde1');
    grad.addColorStop(1, '#eceae4');
    g.fillStyle = grad;
    g.fillRect(0, 0, 8, 128);
  });
  const skyMat = track(new MeshBasicMaterial(skyTex ? { map: skyTex } : { color: 0xc9ced4 }));
  const farMat = basic(0x8d949c);
  const sillH = 0.35;
  const topH = 0.4;
  const openH = ceiling - sillH - topH;

  /**
   * One wall in its own frame: x along the wall, y up, +z pointing OUT of the room. `openings` are [x0, x1] spans with a glass bay;
   * everything between them is solid. Adds the daylight exterior behind the glass.
   */
  const buildWall = (len: number, openings: Array<[number, number]>, pos: [number, number, number], yaw: number): Group => {
    const w = new Group();
    w.position.set(...pos);
    w.rotation.y = yaw;
    const half = len / 2;
    let cursor = -half;
    const solid = (x0: number, x1: number, mat: Material): void => {
      if (x1 - x0 > 0.01) add(w, x1 - x0, ceiling, 0.3, (x0 + x1) / 2, ceiling / 2, 0.15, mat);
    };
    openings.forEach(([x0, x1], i) => {
      solid(cursor, x0, i % 2 === 0 ? wallMat : pierMat);
      cursor = x1;
      const cx = (x0 + x1) / 2;
      const bw = x1 - x0;
      add(w, bw, sillH, 0.3, cx, sillH / 2, 0.15, pierMat);
      add(w, bw, topH, 0.3, cx, ceiling - topH / 2, 0.15, pierMat);
      const glass = new Mesh(track(new PlaneGeometry(bw, openH)), glassMat);
      glass.position.set(cx, sillH + openH / 2, 0.15);
      w.add(glass);
      for (const f of [-1 / 3, 1 / 3]) add(w, 0.06, openH, 0.08, cx + f * bw, sillH + openH / 2, 0.05, frameMat);
      add(w, 0.08, openH, 0.1, x0 + 0.04, sillH + openH / 2, 0.05, frameMat);
      add(w, 0.08, openH, 0.1, x1 - 0.04, sillH + openH / 2, 0.05, frameMat);
    });
    solid(cursor, half, wallMat);
    if (openings.length) {
      const sky = new Mesh(track(new PlaneGeometry(len, ceiling + 1)), skyMat);
      sky.position.set(0, ceiling / 2, 4.5);
      w.add(sky); // plane faces +z by default; seen from inside through the glass it is single-sided, so flip it
      sky.rotation.y = Math.PI;
      for (const [x, ww, hh] of [
        [-0.32, 2.4, 1.7],
        [-0.12, 1.6, 2.5],
        [0.18, 2.0, 1.9],
        [0.36, 2.6, 1.3],
      ] as const)
        add(w, ww, hh, 0.2, x * len, hh / 2, 4.2, farMat);
    }
    room.add(w);
    return w;
  };
  const midZ = roomMidZ;
  buildWall(2 * halfW, [[-8.2, -4.4], [-3.6, 0.2]], [0, 0, zBack], 0); // back wall: two glass bays, solid brand section at the right
  buildWall(roomLen, [[-10.8, -7.2], [-6.4, -2.8], [-2.0, 1.6]], [halfW, 0, midZ], Math.PI / 2); // right wall
  buildWall(roomLen, [[-10.8, -7.2], [-6.4, -2.8], [-2.0, 1.6]], [-halfW, 0, midZ], -Math.PI / 2); // left wall
  buildWall(2 * halfW, [], [0, 0, zFront], Math.PI); // front wall (behind the camera)
  // slim light lines along the base of the side walls, one red and one cool white
  add(room, 0.04, 0.05, roomLen, halfW - 0.02, 0.18, midZ, basic(RED));
  add(room, 0.04, 0.05, roomLen, -(halfW - 0.02), 0.18, midZ, basic(0x9aa4b2));

  // ---- brand installation on the solid part of the back wall: the official GRIPLINE logo on a dark backing with a lit frame ----
  const brandX = BRAND_X;
  const brandW = 4.2;
  const brandH = (brandW * 940) / 1672;
  const brandY = 1.75;
  const brandZ = zBack - 0.02;
  add(room, brandW + 0.5, brandH + 0.5, 0.12, brandX, brandY, brandZ + 0.05, lambert(0x050506)); // backing
  add(room, brandW + 0.5, 0.04, 0.05, brandX, brandY + (brandH + 0.5) / 2, brandZ - 0.02, basic(0xdbe3ee));
  add(room, brandW + 0.5, 0.04, 0.05, brandX, brandY - (brandH + 0.5) / 2, brandZ - 0.02, basic(RED));
  const logoMat = track(new MeshBasicMaterial({ color: 0x050506, side: DoubleSide }));
  const logo = new Mesh(track(new PlaneGeometry(brandW, brandH)), logoMat);
  logo.rotation.y = Math.PI;
  logo.position.set(brandX, brandY, brandZ - 0.03);
  room.add(logo);
  new TextureLoader().load(
    LOGO_URL,
    (tex: Texture) => {
      if (dead) {
        tex.dispose();
        return;
      }
      tex.colorSpace = SRGBColorSpace;
      track(tex);
      logoMat.map = tex;
      logoMat.color.set(0xffffff);
      logoMat.needsUpdate = true;
    },
    undefined,
    () => undefined, // if the file cannot load, the dark backing stays (no broken image)
  );
  // pillars and a low silver rail along the base of the brand wall
  for (const x of [brandX - brandW / 2 - 0.6, brandX + brandW / 2 + 0.6]) add(room, 0.28, ceiling, 0.4, x, ceiling / 2, zBack - 0.1, lambert(0x32353b));
  add(room, brandW + 1.2, 0.06, 0.06, brandX, 0.5, zBack - 0.25, lambert(SILVER));
  void midZ;

  // ---- display platform: dark top, silver rim, red edge, soft light pool ----
  const platTop = lambert(0x0f1012);
  const plat = new Mesh(track(new CylinderGeometry(4.2, 4.4, 0.16, 56)), platTop);
  plat.position.y = 0.08 - 0.001; // top face at y = 0.159; the car's tyres sit slightly into it
  plat.receiveShadow = true;
  group.add(plat);
  const rimMat = lambert(SILVER);
  const rim = new Mesh(track(new TorusGeometry(4.3, 0.07, 8, 72)), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.15;
  group.add(rim);
  const redRing = new Mesh(track(new TorusGeometry(3.95, 0.03, 6, 64)), basic(RED));
  redRing.rotation.x = Math.PI / 2;
  redRing.position.y = 0.17;
  group.add(redRing);
  const innerRing = new Mesh(track(new TorusGeometry(2.7, 0.012, 4, 64)), basic(0x5a6068));
  innerRing.rotation.x = Math.PI / 2;
  innerRing.position.y = 0.165;
  group.add(innerRing);
  const edgeGlow = new Mesh(track(new TorusGeometry(4.5, 0.025, 4, 72)), basic(0x5f6a7a)); // subtle edge lighting at the base
  edgeGlow.rotation.x = Math.PI / 2;
  edgeGlow.position.y = 0.025;
  group.add(edgeGlow);
  const poolTex = canvasTex(track, 128, 128, (g) => {
    const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(215,226,242,0.5)');
    grad.addColorStop(0.45, 'rgba(170,185,210,0.2)');
    grad.addColorStop(1, 'rgba(120,130,150,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  });
  if (poolTex) {
    const pool = new Mesh(track(new PlaneGeometry(8.4, 8.4)), track(new MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false })));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.162;
    group.add(pool);
  }

  // ---- point lights (Medium and High only): red accent, cool-white rim/fill, overhead key ----
  let redLight: PointLight | null = null;
  let fill: PointLight | null = null;
  let top: PointLight | null = null;
  if (tier !== 'low') {
    redLight = new PointLight(RED, 12, 14, 2);
    redLight.position.set(-3.2, 1.4, -3.2);
    fill = new PointLight(0xcfe0ff, 6, 16, 2);
    fill.position.set(5, 2.4, -4.5);
    group.add(redLight);
    group.add(fill);
    if (tier === 'high') {
      top = new PointLight(0xfff4e6, 9, 12, 2);
      top.position.set(0, 3.0, -0.5);
      group.add(top);
    }
  }
  return { group, rim: redLight, fill, top, overhead, markDisposed: () => { dead = true; } };
}

/** The room group is the first child of the returned group; MenuStage rotates it to face the camera. */
export function roomOf(parts: ShowroomParts): Group {
  return parts.group.children[0] as Group;
}
