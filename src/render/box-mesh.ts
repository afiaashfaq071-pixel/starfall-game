/** One axis-aligned coloured box: centre, size and linear RGB. */
export interface BoxPart {
  c: readonly [number, number, number];
  s: readonly [number, number, number];
  rgb: readonly [number, number, number];
}

export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint16Array;
}

// Each face: outward normal, then four corner signs (counter-clockwise seen from outside).
const FACES: ReadonlyArray<{ n: readonly [number, number, number]; v: ReadonlyArray<readonly [number, number, number]> }> = [
  { n: [1, 0, 0], v: [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]] },
  { n: [-1, 0, 0], v: [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]] },
  { n: [0, 1, 0], v: [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]] },
  { n: [0, -1, 0], v: [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]] },
  { n: [0, 0, 1], v: [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]] },
  { n: [0, 0, -1], v: [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]] },
];

/** Merge boxes into one set of flat-shaded vertex arrays, so many parts cost a single draw call. */
export function buildBoxes(parts: readonly BoxPart[]): MeshData {
  const nv = parts.length * 24;
  const positions = new Float32Array(nv * 3);
  const normals = new Float32Array(nv * 3);
  const colors = new Float32Array(nv * 3);
  const indices = new Uint16Array(parts.length * 36);
  let v = 0;
  let i = 0;
  for (const p of parts) {
    for (const f of FACES) {
      const base = v;
      for (const s of f.v) {
        positions[v * 3] = p.c[0] + (s[0] * p.s[0]) / 2;
        positions[v * 3 + 1] = p.c[1] + (s[1] * p.s[1]) / 2;
        positions[v * 3 + 2] = p.c[2] + (s[2] * p.s[2]) / 2;
        normals[v * 3] = f.n[0];
        normals[v * 3 + 1] = f.n[1];
        normals[v * 3 + 2] = f.n[2];
        colors[v * 3] = p.rgb[0];
        colors[v * 3 + 1] = p.rgb[1];
        colors[v * 3 + 2] = p.rgb[2];
        v++;
      }
      indices.set([base, base + 1, base + 2, base, base + 2, base + 3], i);
      i += 6;
    }
  }
  return { positions, normals, colors, indices };
}
