// ============================================================
//  gripper.js - механизам на клештите
//  Два запчаника ги движат лостовите, а лостовите ги движат прстите.
// ============================================================

let grip = START_GRIP; // отвореност во %

// Го става делот така што точката A доаѓа во P, а правецот A->B по P->Q (z0 = висина).
// flip = делот е превртен наопаку
function pin(A, B, P, Q, z0, flip) {
  const k = flip ? -1 : 1,
    th = Math.atan2(Q[1] - P[1], Q[0] - P[0]) - Math.atan2(k * (B[1] - A[1]), B[0] - A[0]),
    M = new THREE.Matrix4().makeTranslation(P[0], P[1], z0);
  M.multiply(new THREE.Matrix4().makeRotationZ(th));
  if (flip) M.multiply(new THREE.Matrix4().makeRotationX(Math.PI));
  return M.multiply(new THREE.Matrix4().makeTranslation(-A[0], -A[1], 0));
}
// Четиризглобен механизам: запчаник -> прст <- gripper_link
function gripSolve(S) {
  const len = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]),
    th = (GR.closed + (GR.open - GR.closed) * (grip / 100) + S.s * GR.mesh) * D,
    Lg = len(GR.gearHub, GR.gearTip),
    Ll = len(GR.linkA, GR.linkB),
    Lf = len(GR.fingOut, GR.fingIn),
    out = [S.gear[0] + S.s * Lg * Math.sin(th), S.gear[1] - Lg * Math.cos(th)],
    d = len(S.link, out),
    u = [(out[0] - S.link[0]) / d, (out[1] - S.link[1]) / d],
    a = (Ll * Ll - Lf * Lf + d * d) / (2 * d),
    h = S.s * Math.sqrt(Math.max(0, Ll * Ll - a * a));
  // од двата пресеци на кружниците се зема оној понапред (кон -Y)
  const c = [h, -h].map((t) => [
    S.link[0] + u[0] * a - u[1] * t,
    S.link[1] + u[1] * a + u[0] * t,
  ]);
  return { out, inn: c[0][1] < c[1][1] ? c[0] : c[1] };
}
function gripMatrix(g) {
  if (g === "base") return new THREE.Matrix4();
  const S = GR[g.slice(-1)],
    sv = S === GR.S,
    { out, inn } = gripSolve(S);
  switch (g.slice(0, -1)) {
    case "gear":
      return pin(GR.gearHub, GR.gearTip, S.gear, out, sv ? 5.5 : 9.5, !sv);
    case "fing":
      return pin(GR.fingOut, GR.fingIn, out, inn, sv ? 5.5 : 0, sv);
    case "front":
      return pin(GR.linkA, GR.linkB, S.link, inn, 5.5, false);
    case "rear":
      return pin(GR.linkA, GR.linkB, S.link, inn, -3.5, false);
    case "loose": {
      const a = GR.loose * D,
        Q = [S.gear[0] + S.s * Math.cos(a), S.gear[1] + Math.sin(a)];
      return pin(GR.linkA, GR.linkB, S.gear, Q, -3.5, false);
    }
    case "sleeve":
      return new THREE.Matrix4().makeTranslation(S.link[0], S.link[1], 3);
  }
  return new THREE.Matrix4();
}
// gripper_base -> рака (mm): оската на наклон на базата легнува врз онаа на arm_link_3
function gripMount() {
  const a = cfg.parts.find((x) => x.f === "arm_link_3.stl").pos;
  return new THREE.Matrix4().set(
    0, 0, 1, a[0] + 6.5,
    -1, 0, 0, a[1] - 6.91,
    0, -1, 0, a[2] + 30.65,
    0, 0, 0, 1,
  );
}
