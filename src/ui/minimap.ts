import { C_JOIN_S } from '../game/murree-layout';
import { getActiveProgress } from '../game/murree-checkpoints';
import type { MurreeNetwork, Proj, Road } from '../game/murree-map';

/** What the map needs to know about the car. psi is the heading: forward = (sin psi, cos psi), left = (cos psi, -sin psi). */
export interface MapCar {
  x: number;
  z: number;
  psi: number;
}

type XZ = [number, number];
interface Line {
  pts: XZ[];
}
interface MapData {
  roads: Array<Line & { id: string }>;
  tunnels: Line[];
  bridges: Line[];
  flyovers: Line[];
  rivers: Line[];
  lift: Line;
  liftTowers: XZ[];
  start: XZ;
  finish: XZ;
  bounds: { x0: number; x1: number; z0: number; z1: number };
  /** Distance from each road's end to the finish, and road lengths, for the distance readout. */
  lengths: Record<string, number>;
  net: MurreeNetwork;
  labels: Array<{ text: string; x: number; z: number; kind: 'route' | 'zone' | 'river' | 'point' }>;
}

const COLOUR = { a: '#f3b73f', b: '#62bdf0', c: '#c47dff', main: '#f1f2f4', river: '#3f86ad', lift: '#e6479b', casing: 'rgba(8,10,14,0.92)', tunnel: '#14161a' };
const MINI_RADIUS_M = 280;

function sub(road: Road, s0: number, s1: number, step = 2): XZ[] {
  const out: XZ[] = [];
  for (let i = 0; i < road.pts.length; i += step) {
    const p = road.pts[i];
    if (p.s >= s0 && p.s <= s1) out.push([p.x, p.z]);
  }
  return out;
}

function buildData(net: MurreeNetwork): MapData {
  const roads = net.roads.map((r) => {
    const pts: XZ[] = [];
    for (let i = 0; i < r.pts.length; i += 5) pts.push([r.pts[i].x, r.pts[i].z]);
    const last = r.pts[r.pts.length - 1];
    pts.push([last.x, last.z]);
    return { id: r.id, pts };
  });
  const tunnels: Line[] = [];
  const bridges: Line[] = [];
  const flyovers: Line[] = [];
  const labels: MapData['labels'] = [];
  let ti = 0;
  let bi = 0;
  let fi = 0;
  for (const r of net.roads)
    for (const z of r.zones) {
      const pts = sub(r, z.s0, z.s1);
      if (pts.length < 2) continue;
      const mid = pts[Math.floor(pts.length / 2)];
      if (z.kind === 'tunnel') {
        tunnels.push({ pts });
        labels.push({ text: `Tunnel ${++ti}`, x: mid[0], z: mid[1], kind: 'zone' });
      } else if (z.kind === 'flyover') {
        flyovers.push({ pts });
        labels.push({ text: `Flyover ${++fi}`, x: mid[0], z: mid[1], kind: 'zone' });
      } else {
        bridges.push({ pts });
        labels.push({ text: `Bridge ${++bi}`, x: mid[0], z: mid[1], kind: 'zone' });
      }
    }
  const rivers = net.rivers.map((rv) => ({ pts: rv.map((p): XZ => [p.x, p.z]) }));
  rivers.forEach((rv, i) => labels.push({ text: `River ${i + 1}`, x: rv.pts[Math.floor(rv.pts.length * 0.8)][0], z: rv.pts[Math.floor(rv.pts.length * 0.8)][1], kind: 'river' }));
  const L = net.lift;
  const a = net.roadById('route-a');
  const b = net.roadById('route-b');
  const st = net.roadById('start');
  const fr = net.roadById('finish-run');
  const fin = fr.pts[fr.pts.length - 1];
  const midA = a.pts[Math.floor(a.pts.length * 0.2)];
  const midB = b.pts[Math.floor(b.pts.length * 0.28)];
  const cRoad = net.roadById('route-c');
  const midC = cRoad.pts[Math.floor(cRoad.pts.length * 0.3)];
  labels.push({ text: 'Route A', x: midA.x, z: midA.z, kind: 'route' }, { text: 'Route B', x: midB.x, z: midB.z, kind: 'route' }, { text: 'Route C', x: midC.x, z: midC.z, kind: 'route' });
  labels.push({ text: 'Chairlift', x: (L.x0 + L.x1) / 2, z: (L.z0 + L.z1) / 2, kind: 'zone' });
  labels.push({ text: 'Start', x: st.pts[0].x, z: st.pts[0].z, kind: 'point' }, { text: 'Finish', x: fin.x, z: fin.z, kind: 'point' });
  const lengths: Record<string, number> = {};
  for (const r of net.roads) lengths[r.id] = r.length;
  return {
    roads,
    tunnels,
    bridges,
    flyovers,
    rivers,
    lift: { pts: [[L.x0, L.z0], ...L.towers.map((t): XZ => [t.x, t.z]), [L.x1, L.z1]] },
    liftTowers: L.towers.map((t): XZ => [t.x, t.z]),
    start: [st.pts[0].x, st.pts[0].z],
    finish: [fin.x, fin.z],
    bounds: { x0: net.minX, x1: net.maxX, z0: net.minZ, z1: net.maxZ },
    lengths,
    net,
    labels,
  };
}

interface View {
  cx: number;
  cz: number;
  /** Pixels per metre. */
  scale: number;
  /** Heading the map is rotated to (car up), or null for north up. */
  rot: number | null;
  w: number;
  h: number;
  /** Where the view centre sits on the canvas (fraction of height). */
  anchorY: number;
}

function toScreen(v: View, x: number, z: number): XZ {
  const dx = x - v.cx;
  const dz = z - v.cz;
  const ay = v.h * v.anchorY;
  if (v.rot === null) return [v.w / 2 - dx * v.scale, ay - dz * v.scale];
  const f = dx * Math.sin(v.rot) + dz * Math.cos(v.rot);
  const l = dx * Math.cos(v.rot) - dz * Math.sin(v.rot);
  return [v.w / 2 - l * v.scale, ay - f * v.scale];
}

function stroke(c: CanvasRenderingContext2D, v: View, line: Line, width: number, colour: string, dash?: number[]): void {
  if (line.pts.length < 2) return;
  c.beginPath();
  line.pts.forEach((p, i) => {
    const [x, y] = toScreen(v, p[0], p[1]);
    if (i === 0) c.moveTo(x, y);
    else c.lineTo(x, y);
  });
  c.lineWidth = width;
  c.strokeStyle = colour;
  c.setLineDash(dash ?? []);
  c.stroke();
  c.setLineDash([]);
}

function roadColour(id: string): string {
  return id === 'route-a' ? COLOUR.a : id === 'route-b' ? COLOUR.b : id === 'route-c' ? COLOUR.c : COLOUR.main;
}

function drawArrow(c: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number): void {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.beginPath();
  c.moveTo(0, -size);
  c.lineTo(size * 0.72, size * 0.82);
  c.lineTo(0, size * 0.4);
  c.lineTo(-size * 0.72, size * 0.82);
  c.closePath();
  c.fillStyle = '#e0202a';
  c.strokeStyle = '#ffffff';
  c.lineWidth = Math.max(1.5, size * 0.16);
  c.lineJoin = 'round';
  c.stroke();
  c.fill();
  c.restore();
}

function drawFlag(c: CanvasRenderingContext2D, x: number, y: number, colour: string, r: number): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = colour;
  c.fill();
  c.lineWidth = Math.max(1.5, r * 0.28);
  c.strokeStyle = '#ffffff';
  c.stroke();
}

function drawMap(c: CanvasRenderingContext2D, d: MapData, v: View, full: boolean, car: MapCar): void {
  // the full map draws the roads a little heavier than true width so the three routes stay easy to tell apart
  const roadPx = full ? Math.max(5.5, Math.min(18, 32 * v.scale)) : 3.6;
  const casing = roadPx + (full ? 3 : 2);
  for (const r of d.rivers) stroke(c, v, r, full ? Math.max(3, Math.min(16, 14 * v.scale)) : 3, COLOUR.river);
  for (const r of d.roads) stroke(c, v, r, casing, COLOUR.casing);
  for (const r of d.roads) stroke(c, v, r, roadPx, roadColour(r.id));
  for (const t of d.tunnels) stroke(c, v, t, roadPx * 0.6, COLOUR.tunnel, [roadPx * 1.4, roadPx * 0.9]);
  for (const b of d.bridges) {
    stroke(c, v, b, roadPx + 3, '#ffffff');
    stroke(c, v, b, roadPx, COLOUR.b);
  }
  for (const f of d.flyovers) {
    stroke(c, v, f, roadPx + 4, '#ffffff');
    stroke(c, v, f, roadPx, COLOUR.c);
  }
  const pr = getActiveProgress();
  if (pr) {
    const cur = pr.route;
    for (const cp of pr.layout.all) {
      if (cp.kind === 'finish' && cp.routes[0] !== (cur ?? 'a')) continue;
      if (cur && !cp.routes.includes(cur)) {
        if (!full) continue;
      }
      const [x, y] = toScreen(v, cp.x, cp.z);
      if (x < -10 || y < -10 || x > v.w + 10 || y > v.h + 10) continue;
      const st = pr.status(cp);
      const mine = !cur || cp.routes.includes(cur);
      // a small thin half-ring across the road, bulging the way the road runs (like the arch itself)
      const [fx, fy] = toScreen(v, cp.x + Math.sin(cp.psi) * 10, cp.z + Math.cos(cp.psi) * 10);
      const ang = Math.atan2(fy - y, fx - x);
      const r = (full ? 6 : 4.2) * (st === 1 ? 1.25 : 1);
      c.beginPath();
      c.arc(x, y, r, ang - Math.PI / 2, ang + Math.PI / 2);
      c.lineCap = 'round';
      if (st === 1) {
        c.lineWidth = (full ? 3.2 : 2.6) + 2;
        c.strokeStyle = 'rgba(255,255,255,0.85)';
        c.stroke();
      }
      c.lineWidth = full ? 2.2 : 1.7;
      c.strokeStyle = st === 2 ? '#2cff7a' : mine ? '#ff3b4d' : 'rgba(255,59,77,0.45)';
      c.stroke();
      c.lineCap = 'butt';
    }
  }
  stroke(c, v, d.lift, full ? 2 : 1.5, COLOUR.lift, [5, 4]);
  if (full) for (const t of d.liftTowers) {
    const [x, y] = toScreen(v, t[0], t[1]);
    c.fillStyle = COLOUR.lift;
    c.fillRect(x - 2, y - 2, 4, 4);
  }
  const [sx, sy] = toScreen(v, d.start[0], d.start[1]);
  const [fx, fy] = toScreen(v, d.finish[0], d.finish[1]);
  drawFlag(c, sx, sy, '#2fbf5b', full ? 8 : 5);
  drawFlag(c, fx, fy, '#e0202a', full ? 9 : 6);
  if (full) {
    c.font = '600 13px system-ui, sans-serif';
    c.textAlign = 'center';
    c.lineJoin = 'round';
    for (const l of d.labels) {
      const [x, y] = toScreen(v, l.x, l.z);
      if (x < -60 || y < -20 || x > v.w + 60 || y > v.h + 20) continue;
      const dy = l.kind === 'point' ? -16 : l.kind === 'route' ? -14 : -10;
      c.lineWidth = 4;
      c.strokeStyle = 'rgba(8,10,14,0.9)';
      c.strokeText(l.text, x, y + dy);
      c.fillStyle = l.kind === 'route' ? (l.text.endsWith('A') ? COLOUR.a : l.text.endsWith('C') ? COLOUR.c : COLOUR.b) : l.kind === 'river' ? '#8cc4e4' : l.kind === 'point' ? (l.text === 'Start' ? '#7be39b' : '#ff7b82') : '#f1f2f4';
      c.fillText(l.text, x, y + dy);
    }
  }
  const [px, py] = toScreen(v, car.x, car.z);
  const fwd: XZ = v.rot === null ? [-Math.sin(car.psi), -Math.cos(car.psi)] : [-Math.sin(car.psi - v.rot), -Math.cos(car.psi - v.rot)];
  // forward on screen: for the rotated view the car points straight up
  const ang = v.rot === null ? Math.atan2(fwd[0], -fwd[1]) : 0;
  drawArrow(c, px, py, ang, full ? 11 : 8);
}

function format(m: number): string {
  if (m < 50) return 'Finish!';
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

/**
 * Round minimap (top-left, turns with the car) and a full-screen map you open by tapping it. The full map can be dragged and zoomed
 * (mouse wheel, pinch, + / - buttons). Murree only: it draws the road network, rivers, tunnels, bridges and the chairlift.
 */
export class Minimap {
  private readonly box = document.createElement('div');
  private readonly mini = document.createElement('canvas');
  private readonly readout = document.createElement('div');
  private readonly overlay = document.createElement('div');
  private readonly big = document.createElement('canvas');
  private readonly bigInfo = document.createElement('div');
  private data: MapData | null = null;
  private loading = false;
  private last = 0;
  private lastCar: MapCar = { x: 0, z: 0, psi: 0 };
  private openState = false;
  private view: View = { cx: 0, cz: 0, scale: 0.1, rot: null, w: 1, h: 1, anchorY: 0.5 };
  private fit = 0.1;
  private readonly pointers = new Map<number, XZ>();
  private pinch = 0;
  private drag: XZ | null = null;
  /** Called when the full map opens or closes (the game pauses while it is open). */
  onToggle: ((open: boolean) => void) | null = null;
  private visible = false;

  constructor() {
    this.box.id = 'minimap';
    this.box.hidden = true;
    this.mini.width = 136;
    this.mini.height = 136;
    this.mini.setAttribute('aria-label', 'Map. Tap to open the full map.');
    this.readout.className = 'mm-readout';
    this.box.append(this.mini, this.readout);
    this.box.addEventListener('click', () => this.open());
    document.body.append(this.box);

    this.overlay.id = 'map-full';
    this.overlay.hidden = true;
    const bar = document.createElement('div');
    bar.className = 'mf-bar';
    const title = document.createElement('div');
    title.className = 'mf-title';
    title.textContent = 'Murree map';
    this.bigInfo.className = 'mf-info';
    const mk = (label: string, cls: string, fn: () => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = label;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
      return b;
    };
    const zoom = document.createElement('div');
    zoom.className = 'mf-zoom';
    zoom.append(mk('+', 'mf-btn', () => this.zoomBy(1.5)), mk('\u2212', 'mf-btn', () => this.zoomBy(1 / 1.5)), mk('\u2316', 'mf-btn', () => this.centreOnCar()));
    bar.append(title, this.bigInfo, mk('\u2715', 'mf-btn mf-close', () => this.close()));
    this.overlay.append(this.big, bar, zoom);
    document.body.append(this.overlay);

    this.big.addEventListener('pointerdown', (e) => {
      this.big.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (this.pointers.size === 1) this.drag = [e.clientX, e.clientY];
      if (this.pointers.size === 2) this.pinch = this.pinchDistance();
    });
    this.big.addEventListener('pointermove', (e) => {
      if (!this.pointers.has(e.pointerId)) return;
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (this.pointers.size === 1 && this.drag) {
        const dx = e.clientX - this.drag[0];
        const dy = e.clientY - this.drag[1];
        this.drag = [e.clientX, e.clientY];
        this.view.cx += dx / this.view.scale;
        this.view.cz += dy / this.view.scale;
      } else if (this.pointers.size === 2) {
        const dist = this.pinchDistance();
        if (this.pinch > 0 && dist > 0) this.zoomBy(dist / this.pinch);
        this.pinch = dist;
      }
      this.drawBig();
    });
    const up = (e: PointerEvent): void => {
      this.pointers.delete(e.pointerId);
      this.drag = null;
      this.pinch = 0;
      if (this.pointers.size === 1) {
        const p = [...this.pointers.values()][0];
        this.drag = [p[0], p[1]];
      }
    };
    this.big.addEventListener('pointerup', up);
    this.big.addEventListener('pointercancel', up);
    this.big.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.zoomBy(Math.exp(-e.deltaY * 0.0015));
      },
      { passive: false },
    );
    window.addEventListener('keydown', (e) => {
      if (!this.visible) return;
      if (e.code === 'KeyM') {
        e.preventDefault();
        if (this.openState) this.close();
        else this.open();
      } else if (this.openState && e.code === 'Escape') {
        e.stopImmediatePropagation();
        this.close();
      }
    }, true);
    window.addEventListener('resize', () => {
      if (this.openState) {
        this.sizeBig();
        this.drawBig();
      }
    });
  }

  get isOpen(): boolean {
    return this.openState;
  }

  private pinchDistance(): number {
    const p = [...this.pointers.values()];
    return p.length < 2 ? 0 : Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
  }

  private zoomBy(k: number): void {
    this.view.scale = Math.max(this.fit * 0.7, Math.min(this.fit * 60, this.view.scale * k));
    this.drawBig();
  }

  private centreOnCar(): void {
    this.view.cx = this.lastCar.x;
    this.view.cz = this.lastCar.z;
    this.view.scale = Math.max(this.view.scale, this.fit * 5);
    this.drawBig();
  }

  private sizeBig(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.big.width = Math.round(w * dpr);
    this.big.height = Math.round(h * dpr);
    this.big.style.width = `${w}px`;
    this.big.style.height = `${h}px`;
    this.view.w = w;
    this.view.h = h;
  }

  open(): void {
    if (this.openState || !this.data) return;
    this.openState = true;
    this.overlay.hidden = false;
    this.sizeBig();
    const b = this.data.bounds;
    const bw = b.x1 - b.x0;
    const bh = b.z1 - b.z0;
    this.fit = Math.min(this.view.w / (bw * 1.12), this.view.h / (bh * 1.35));
    this.view.scale = this.fit;
    this.view.cx = (b.x0 + b.x1) / 2;
    this.view.cz = (b.z0 + b.z1) / 2;
    this.view.rot = null;
    this.view.anchorY = 0.5;
    this.drawBig();
    this.onToggle?.(true);
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
    this.overlay.hidden = true;
    this.pointers.clear();
    this.onToggle?.(false);
  }

  /** Hide everything (menu, or a map without a minimap). */
  hide(): void {
    if (this.openState) this.close();
    this.visible = false;
    this.box.hidden = true;
  }

  private ensureData(): void {
    if (this.data || this.loading) return;
    this.loading = true;
    void import('../game/murree-map').then((m) => {
      this.data = buildData(m.murreeNetwork());
      this.loading = false;
    });
  }

  private drawBig(): void {
    const d = this.data;
    if (!d || !this.openState) return;
    const c = this.big.getContext('2d');
    if (!c) return;
    const dpr = this.big.width / this.view.w;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = '#10151b';
    c.fillRect(0, 0, this.view.w, this.view.h);
    // faint grid so panning and zooming read as movement
    const step = 500;
    c.lineWidth = 1;
    c.strokeStyle = 'rgba(255,255,255,0.05)';
    c.beginPath();
    for (let gx = Math.floor((d.bounds.x0 - 800) / step) * step; gx < d.bounds.x1 + 800; gx += step) {
      const [x0, y0] = toScreen(this.view, gx, d.bounds.z0 - 800);
      const [x1, y1] = toScreen(this.view, gx, d.bounds.z1 + 800);
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
    }
    for (let gz = Math.floor((d.bounds.z0 - 800) / step) * step; gz < d.bounds.z1 + 800; gz += step) {
      const [x0, y0] = toScreen(this.view, d.bounds.x0 - 800, gz);
      const [x1, y1] = toScreen(this.view, d.bounds.x1 + 800, gz);
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
    }
    c.stroke();
    drawMap(c, d, this.view, true, this.lastCar);
  }

  /** Call every frame with the car; it redraws at 10 Hz, only for Murree. */
  update(nowMs: number, car: MapCar, mapId: string | null): void {
    if (mapId !== 'murree') {
      if (this.visible) this.hide();
      return;
    }
    if (!this.visible) {
      this.visible = true;
      this.box.hidden = false;
    }
    this.ensureData();
    this.lastCar = car;
    if (nowMs - this.last < 100 || !this.data) return;
    this.last = nowMs;
    const d = this.data;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const size = 136;
    if (this.mini.width !== Math.round(size * dpr)) {
      this.mini.width = Math.round(size * dpr);
      this.mini.height = Math.round(size * dpr);
    }
    const c = this.mini.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, size, size);
    c.save();
    c.beginPath();
    c.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = 'rgba(16,21,27,0.86)';
    c.fillRect(0, 0, size, size);
    const view: View = { cx: car.x, cz: car.z, scale: size / 2 / MINI_RADIUS_M, rot: car.psi, w: size, h: size, anchorY: 0.6 };
    drawMap(c, d, view, false, car);
    c.restore();
    this.readout.textContent = format(this.distanceLeft(car));
    if (this.openState) {
      this.bigInfo.textContent = `To finish: ${this.readout.textContent}`;
      this.drawBig();
    }
  }

  /** Distance left to the finish along the road you are on (m). */
  private distanceLeft(car: MapCar): number {
    const d = this.data;
    if (!d) return 0;
    const out = this.proj;
    if (!d.net.project(car.x, car.z, out, d.net.hintY)) return 0;
    const id = d.net.roads[out.road].id;
    const L = d.lengths;
    if (id === 'finish-run') return 0;
    if (id === 'finish-road') return Math.max(0, L['finish-road'] - out.s);
    if (id === 'route-a' || id === 'route-b') return Math.max(0, L[id] - out.s) + L['finish-road'];
    if (id === 'route-c') return Math.max(0, L[id] - out.s) + Math.max(0, L['finish-road'] - C_JOIN_S);
    return Math.max(0, L.start - out.s) + Math.min(L['route-a'], L['route-b']) + L['finish-road'];
  }

  private readonly proj: Proj = { road: -1, k: -1, t: 0, px: 0, pz: 0, py: 0, dist: Infinity, lat: 0, limit: 0, excess: Infinity, psi: 0, grade: 0, s: 0, hw: 0 };
}
