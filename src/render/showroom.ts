import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  DoubleSide,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  PointLight,
  RepeatWrapping,
  SRGBColorSpace,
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
export const ROOM = { halfW: 8.5, zFront: -14, zBack: 9.5, ceiling: 3.1 } as const;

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
}

export function buildShowroom(tier: TierName, track: Track): ShowroomParts {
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

  // ---- side walls: dark panels, slim vertical slats (one instanced draw), thin light lines ----
  const wallMat = lambert(0x24272c);
  const slatMat = lambert(0x6c7178);
  const slatGeo = boxGeo(0.12, ceiling - 0.4, 0.12);
  const slats = track(new InstancedMesh(slatGeo, slatMat, 28));
  const m4 = new Matrix4();
  let si = 0;
  for (const side of [-1, 1]) {
    add(room, 0.3, ceiling, roomLen, side * (halfW + 0.15), ceiling / 2, roomMidZ, wallMat);
    for (let z = zFront + 1; z < zBack - 0.5 && si < 28; z += 1.7) {
      m4.makeTranslation(side * (halfW - 0.06), ceiling / 2, z);
      slats.setMatrixAt(si++, m4);
    }
    add(room, 0.04, 0.05, roomLen, side * (halfW - 0.02), 0.5, roomMidZ, basic(side < 0 ? RED : 0x9aa4b2));
  }
  slats.count = si;
  room.add(slats);

  // ---- back wall: brand section in the middle, glass windows either side ----
  const backMat = lambert(0x1b1d21);
  const pierMat = lambert(0x2c2f35);
  const bz = zBack + 0.15;
  add(room, 7.6, ceiling, 0.3, 0, ceiling / 2, bz, backMat); // brand section
  add(room, 1.1, ceiling, 0.3, -(halfW - 0.55), ceiling / 2, bz, pierMat);
  add(room, 1.1, ceiling, 0.3, halfW - 0.55, ceiling / 2, bz, pierMat);
  const winW = 3.6;
  const winX = 5.6;
  for (const s of [-1, 1]) {
    add(room, winW, 0.35, 0.3, s * winX, 0.175, bz, pierMat); // sill
    add(room, winW, 0.4, 0.3, s * winX, ceiling - 0.2, bz, pierMat); // lintel
  }
  // exterior seen through the glass: pale overcast daylight gradient with a few far silhouettes (unlit)
  const skyTex = canvasTex(track, 8, 128, (g) => {
    const grad = g.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0, '#9aa3ad');
    grad.addColorStop(0.55, '#d9dde1');
    grad.addColorStop(1, '#eceae4');
    g.fillStyle = grad;
    g.fillRect(0, 0, 8, 128);
  });
  const sky = new Mesh(track(new PlaneGeometry(2 * halfW, ceiling + 1)), track(new MeshBasicMaterial(skyTex ? { map: skyTex } : { color: 0xc9ced4 })));
  sky.rotation.y = Math.PI;
  sky.position.set(0, ceiling / 2, zBack + 4);
  room.add(sky);
  const farMat = basic(0x8d949c);
  for (const [x, w, h] of [
    [-7, 2.2, 1.6],
    [-4.6, 1.5, 2.3],
    [4.4, 1.8, 1.9],
    [6.8, 2.4, 1.3],
  ] as const)
    add(room, w, h, 0.2, x, h / 2, zBack + 3.7, farMat);
  const glassMat = track(new MeshBasicMaterial({ color: 0xdde6ee, transparent: true, opacity: 0.1, depthWrite: false, side: DoubleSide }));
  const glassGeo = track(new PlaneGeometry(winW, ceiling - 0.75));
  const frameMat = lambert(0x0f1013);
  for (const s of [-1, 1]) {
    const glass = new Mesh(glassGeo, glassMat);
    glass.position.set(s * winX, 0.35 + (ceiling - 0.75) / 2, zBack);
    room.add(glass);
    for (const dx of [-winW / 2 + 0.03, -winW / 6, winW / 6, winW / 2 - 0.03]) add(room, 0.07, ceiling - 0.75, 0.1, s * winX + dx, 0.35 + (ceiling - 0.75) / 2, zBack - 0.05, frameMat);
    add(room, winW, 0.07, 0.1, s * winX, 1.7, zBack - 0.05, frameMat); // transom
  }

  // ---- brand installation: GRIP in silver, LINE in red, layered for depth, on a dark backing with a lit frame ----
  const brandW = 4.8;
  const brandH = 1.2;
  const brandTex = canvasTex(track, 2048, 512, (g) => {
    g.textBaseline = 'middle';
    g.font = 'italic 900 330px "Arial Black", Impact, "Segoe UI", Arial, sans-serif';
    const wg = g.measureText('GRIP').width;
    const wl = g.measureText('LINE').width;
    const x0 = (2048 - (wg + wl + 14)) / 2;
    const sg = g.createLinearGradient(0, 100, 0, 410);
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(0.5, '#cfd3d8');
    sg.addColorStop(1, '#868c94');
    g.textAlign = 'left';
    g.fillStyle = sg;
    g.fillText('GRIP', x0, 262);
    g.fillStyle = '#d4161c';
    g.fillText('LINE', x0 + wg + 14, 262);
  });
  const brandZ = zBack - 0.02;
  add(room, brandW + 0.6, brandH + 0.6, 0.12, 0, 1.9, brandZ + 0.05, lambert(0x0a0b0d)); // dark backing
  const frameLit = basic(0xdbe3ee);
  add(room, brandW + 0.6, 0.04, 0.05, 0, 1.9 + (brandH + 0.6) / 2, brandZ - 0.02, frameLit);
  add(room, brandW + 0.6, 0.04, 0.05, 0, 1.9 - (brandH + 0.6) / 2, brandZ - 0.02, basic(RED));
  if (brandTex) {
    const planeGeo = track(new PlaneGeometry(brandW, brandW / 4));
    // Front layer is the lit lettering; darker copies sit just behind it so the letters read as raised, not painted.
    const layers: Array<[number, number]> = [
      [0x16171a, -0.028],
      [0x24262a, -0.042],
      [0x383b40, -0.056],
      [0xffffff, -0.07],
    ];
    for (const [color, off] of layers) {
      const m = track(new MeshBasicMaterial({ map: brandTex, color, alphaTest: 0.5, side: DoubleSide }));
      const p = new Mesh(planeGeo, m);
      p.rotation.y = Math.PI;
      p.position.set(0, 1.9, brandZ + off);
      room.add(p);
    }
  }
  // pillars and a low silver rail along the base of the brand wall
  for (const s of [-1, 1]) add(room, 0.28, ceiling, 0.4, s * 3.95, ceiling / 2, zBack - 0.1, lambert(0x32353b));
  add(room, 7.4, 0.06, 0.06, 0, 0.55, zBack - 0.25, lambert(SILVER));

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
  return { group, rim: redLight, fill, top, overhead };
}

/** The room group is the first child of the returned group; MenuStage rotates it to face the camera. */
export function roomOf(parts: ShowroomParts): Group {
  return parts.group.children[0] as Group;
}
