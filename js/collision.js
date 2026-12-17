// ============================================================
//  collision.js - заштита од судир со подот, основата и самата рака
//  Точките од површината на деловите што се движат се проверуваат
//  дали влегле во едноставно тело (цилиндар, кутија) на друг дел.
// ============================================================

// Телата се опишани во mm, во склопот при сите зглобови на 0 (мерено од STL).
const FLOOR = -BASE_H * 1000, // подот, во mm од координатниот почеток
  // рамна рака со заоблени краеви околу z1 и z2
  inArm = (x, z, z1, z2) =>
    Math.hypot(x, z - z1) < 21.7 ||
    (z2 && Math.hypot(x, z - z2) < 21.7) ||
    (Math.abs(x) < 16.6 && z > z1 && z < (z2 || 271));
const SOLIDS = [
  {
    name: "основата",
    frame: 0,
    hits: [2, 3, 4, 5],
    in: (x, y, z) =>
      z < 33.9 &&
      z > -17 &&
      (x < 23.13 ? Math.hypot(x - 23.13, y - 20) < 49.2 : x < 103 && Math.abs(y - 20) < 49.2),
  },
  {
    name: "рамото",
    frame: 1,
    hits: [3, 4, 5],
    in: (x, y, z) =>
      (z > 26 && z < 39 && Math.hypot(x - 23.13, y - 20) < 49) ||
      (y > -6.5 &&
        y < 20 &&
        (Math.hypot(x, z - 73) < 21.7 || (z > 39 && z < 75 && x > -11 && x + z < 96.6))),
  },
  {
    name: "надлактицата",
    frame: 2,
    hits: [4, 5],
    in: (x, y, z) => y > 21 && y < 47.5 && inArm(x, z, 73, 186.1),
  },
  {
    name: "подлактицата",
    frame: 3,
    hits: [5],
    in: (x, y, z) =>
      (y > -6.5 && y < 20 && inArm(x, z, 186.1)) ||
      (z > 271 && z < 283 && Math.hypot(x, y - 4.75) < 22.5),
  },
];
// Точки по површината на STL делот, на околу 5 mm
function surfacePoints(geo) {
  const p = geo.attributes.position,
    seen = new Map(),
    a = new V3(),
    b = new V3(),
    c = new V3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    const m = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 5));
    for (let u = 0; u <= m; u++)
      for (let v = 0; v <= m - u; v++) {
        const w = m - u - v,
          t = [0, 1, 2].map(
            (k) => (a.getComponent(k) * u + b.getComponent(k) * v + c.getComponent(k) * w) / m,
          ),
          key = t.map((x) => Math.round(x / 4)).join();
        if (!seen.has(key)) seen.set(key, t);
      }
  }
  return new Float32Array([...seen.values()].flat());
}
// Враќа со што се судира раката во положба qs, или null ако е слободна
function hitTest(qs) {
  if (!stl.length) return null;
  const W = fk(qs),
    HOME = fk(qs.map(() => 0)),
    toMm = new THREE.Matrix4().makeScale(1000, 1000, 1000),
    solids = SOLIDS.map((s) => ({
      ...s,
      inv: toMm
        .clone()
        .multiply(HOME[s.frame])
        .multiply(W[s.frame].clone().invert()),
    })),
    v = new V3();
  for (const m of stl) {
    const f = m.userData.p.frame,
      P = m.userData.pts;
    if (f < 2 || !P) continue;
    const M = W[f].clone().multiply(m.matrix),
      E = toMm.clone().multiply(M).elements,
      near = solids
        .filter((s) => s.hits.includes(f))
        .map((s) => ({ s, M: s.inv.clone().multiply(M) }));
    for (let i = 0; i < P.length; i += 3)
      if (E[2] * P[i] + E[6] * P[i + 1] + E[10] * P[i + 2] + E[14] < FLOOR) return "подот";
    for (const { s, M } of near)
      for (let i = 0; i < P.length; i += 3) {
        v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(M);
        if (s.in(v.x + O[0], v.y + O[1], v.z + O[2])) return s.name;
      }
  }
  return null;
}
// Оди од a кон b во мали чекори и застанува пред судир
function walk(a, b) {
  if (hitTest(a)) return { q: b, hit: null };
  const k = Math.max(1, Math.ceil(Math.max(...a.map((x, i) => Math.abs(b[i] - x))) / 2));
  let last = a;
  for (let j = 1; j <= k; j++) {
    const c = a.map((x, i) => x + ((b[i] - x) * j) / k),
      hit = hitTest(c);
    if (hit) return { q: last, hit };
    last = c;
  }
  return { q: b, hit: null };
}
// Слободна патека: директно, или преку подигната рака
function route(to) {
  const up = (p) => p.map((x, i) => (i == 1 ? 0 : i == 2 ? -60 : i == 4 ? 0 : x));
  for (const pts of [
    [q, to],
    [q, up(q), up(to), to],
  ])
    if (pts.slice(1).every((p, i) => !walk(pts[i], p).hit)) return pts;
  return null;
}
