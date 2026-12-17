// ============================================================
//  kinematics.js - математика: директна и инверзна кинематика
//  Нема врска со екранот: прима агли, враќа матрици и обратно.
// ============================================================

const toRad = (a) => a.map((x) => x * D);
const toDeg = (a) => a.map((x) => x / D);

// ---------- Директна кинематика ----------

// DH матрица на еден зглоб: A = Rz(theta) * Tz(d) * Tx(a) * Rx(alpha)
function dhMatrix(j, angle) {
  const th = (angle + (j.off || 0)) * D,
    al = j.alpha * D,
    c = Math.cos(th),
    s = Math.sin(th),
    ca = Math.cos(al),
    sa = Math.sin(al);
  // prettier-ignore
  return new THREE.Matrix4().set(
    c, -s * ca,  s * sa, j.a * c,
    s,  c * ca, -c * sa, j.a * s,
    0,      sa,      ca,     j.d,
    0,       0,       0,       1,
  );
}

// Враќа листа матрици [T0, T1, ... Tn]. Секоја е положба и ротација на еден зглоб
// во однос на основата: Ti = A1 * A2 * ... * Ai. Последната е крајниот ефектор.
function fk(angles) {
  const T = [new THREE.Matrix4()];
  cfg.joints.forEach((j, i) => T.push(T[i].clone().multiply(dhMatrix(j, angles[i]))));
  return T;
}

// Roll, Pitch, Yaw (степени) од матрица на ротација R = Rz(yaw) * Ry(pitch) * Rx(roll)
function rpy(M) {
  const e = M.elements,
    r = (row, col) => e[row + 4 * col];
  return toDeg([
    Math.atan2(r(2, 1), r(2, 2)),
    Math.atan2(-r(2, 0), Math.hypot(r(0, 0), r(1, 0))),
    Math.atan2(r(1, 0), r(0, 0)),
  ]);
}

// Поза на крајниот ефектор за корисникот: Z се мери од подот
function endPose(angles) {
  const M = fk(angles)[cfg.joints.length],
    e = M.elements,
    [roll, pitch, yaw] = rpy(M);
  return { x: e[12], y: e[13], z: e[14] + BASE_H, roll, pitch, yaw };
}

// ---------- Јакобијан и сингуларитети ----------

// Јакобијан 6 x n: како секој зглоб влијае врз брзината на крајниот ефектор.
// За ротационен зглоб i колоната е [ z x (pe - p) ; z ],
// каде z е оската на зглобот, p неговата положба, а pe положбата на ефекторот.
function jacobian(T) {
  const n = T.length - 1,
    pe = new V3().setFromMatrixPosition(T[n]),
    J = [[], [], [], [], [], []];
  for (let i = 0; i < n; i++) {
    const z = new V3().setFromMatrixColumn(T[i], 2),
      p = new V3().setFromMatrixPosition(T[i]),
      v = z.clone().cross(pe.clone().sub(p));
    [v.x, v.y, v.z, z.x, z.y, z.z].forEach((value, row) => (J[row][i] = value));
  }
  return J;
}

// J * J^T (со мало придушување на дијагоналата, ако е зададено)
const timesTranspose = (J, damping = 0) =>
  J.map((r, i) => J.map((s, j) => r.reduce((t, x, k) => t + x * s[k], 0) + (i === j ? damping : 0)));

// Манипулабилност по Јошикава: w = sqrt(det(J * J^T)).
// Кога w се приближува до 0, роботот е близу до сингуларитет.
// Со помалку од 6 зглобови det на целиот 6 x 6 производ е секогаш 0, па се зема само делот за позиција.
function manipulability(T) {
  const rows = T.length - 1 >= 6 ? 6 : 3,
    JJ = timesTranspose(jacobian(T).slice(0, rows));
  return Math.sqrt(Math.max(solveLinear(JJ, Array(rows).fill(0)).det, 0));
}

// Гаусова елиминација со избор на главен елемент: решава M * x = b и ја враќа и детерминантата
function solveLinear(M, b) {
  const m = M.length;
  M = M.map((r, i) => [...r, b[i]]);
  let det = 1;
  for (let c = 0; c < m; c++) {
    let p = c;
    for (let r = c + 1; r < m; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return { x: b.map(() => 0), det: 0 };
    if (p !== c) {
      [M[p], M[c]] = [M[c], M[p]];
      det = -det;
    }
    det *= M[c][c];
    for (let r = c + 1; r < m; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= m; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = [];
  for (let r = m - 1; r >= 0; r--) {
    let t = M[r][m];
    for (let k = r + 1; k < m; k++) t -= M[r][k] * x[k];
    x[r] = t / M[r][r];
  }
  return { x, det };
}

// ---------- Инверзна кинематика ----------

// Придушени најмали квадрати (Damped Least Squares):
//   dq = J^T * (J * J^T + lambda^2 * I)^-1 * e
// Придушувањето го држи решението стабилно и близу до сингуларитет.
const LAMBDA2 = 0.0025;
function dls(J, e) {
  const y = solveLinear(timesTranspose(J, LAMBDA2), e).x;
  return J[0].map((_, i) => J.reduce((t, row, k) => t + row[i] * y[k], 0));
}

// Разлика меѓу тековната и целната поза: 3 броја за позиција (m) и 3 за ротација (rad)
function poseError(Tn, target) {
  const dp = target.p.clone().sub(new V3().setFromMatrixPosition(Tn)),
    Rnow = new THREE.Matrix4().extractRotation(Tn),
    Rerr = target.R.clone().multiply(Rnow.transpose()),
    Q = new THREE.Quaternion().setFromRotationMatrix(Rerr);
  if (Q.w < 0) Q.set(-Q.x, -Q.y, -Q.z, -Q.w); // пократкиот пат на вртење
  const s = Math.hypot(Q.x, Q.y, Q.z),
    k = s > 1e-9 ? (2 * Math.atan2(s, Q.w)) / s : 2;
  return [dp.x, dp.y, dp.z, Q.x * k, Q.y * k, Q.z * k];
}

// Нумеричка инверзна кинематика: почнува од start и во секој чекор ја намалува грешката.
// mode: "position"  само позиција
//       "pose"      точна позиција и точна ориентација
//       "keep"      точна позиција, а ориентацијата останува што поблиску до зададената
//                   (роботот има 5 зглобови, па не може секогаш да ги задржи двете)
function solveIK(start, target, mode) {
  let q = toRad(start),
    posErr = Infinity,
    angErr = Infinity,
    before = Infinity;
  for (let step = 0; step < 250; step++) {
    const T = fk(toDeg(q)),
      e = poseError(T[T.length - 1], target),
      J = jacobian(T),
      Jp = J.slice(0, 3),
      Jo = J.slice(3);
    posErr = Math.hypot(e[0], e[1], e[2]);
    angErr = Math.hypot(e[3], e[4], e[5]);
    const there = posErr < 5e-4;
    if (there && mode === "position") break;
    if (there && mode === "pose" && angErr < 2e-3) break;
    if (there && mode === "keep" && (angErr < 2e-3 || before - angErr < 1e-5 || step > 150) && step > 5) break;
    before = angErr;

    let dq;
    if (mode === "position") dq = dls(Jp, e.slice(0, 3));
    else if (mode === "pose") dq = dls(J, e);
    else {
      // прво позицијата, а ориентацијата само со движења што не ја расипуваат позицијата:
      // N * v = v - J^+ * (J * v)
      // по 150 чекори останува само позицијата, за целта сигурно да се достигне
      dq = dls(Jp, e.slice(0, 3));
      const want = dls(Jo, e.slice(3)).map((x) => (step > 150 ? 0 : x * 0.5)),
        moved = Jp.map((row) => row.reduce((t, x, i) => t + x * want[i], 0)),
        back = dls(Jp, moved);
      dq = dq.map((v, i) => v + want[i] - back[i]);
    }
    const size = Math.hypot(...dq);
    if (size > 0.3) dq = dq.map((x) => (x * 0.3) / size); // најмногу 0.3 rad по чекор
    // секој зглоб останува во своите граници
    q = q.map((v, i) =>
      Math.min(cfg.joints[i].max * D, Math.max(cfg.joints[i].min * D, v + dq[i])),
    );
  }
  const ok = posErr < 5e-4 && (mode !== "pose" || angErr < 2e-3);
  return { q: toDeg(q), ok, posErr, angErr };
}

// Случајни агли во границите на зглобовите
const randomAngles = () => cfg.joints.map((j) => j.min + Math.random() * (j.max - j.min));

// Најголема разлика меѓу две решенија, во степени
const angleDist = (a, b) =>
  Math.max(
    ...a.map((x, i) =>
      Math.abs(Math.atan2(Math.sin((x - b[i]) * D), Math.cos((x - b[i]) * D)) / D),
    ),
  );

// Бара повеќе решенија: го пушта solveIK од тековната поза и од 60 случајни почетоци
function findSolutions(current, target, mode) {
  const found = [];
  let best = null;
  for (const start of [current, ...Array.from({ length: 60 }, randomAngles)]) {
    const r = solveIK(start, target, mode);
    const score = (x) => x.posErr + (mode === "pose" ? x.angErr : 0);
    if (!best || score(r) < score(best)) best = r;
    if (r.ok && !found.some((o) => angleDist(o.q, r.q) < 5)) found.push(r);
  }
  // најпрво решението најблиску до тековната поза; кај "keep" она со најмала грешка на ориентацијата
  found.sort((a, b) =>
    mode === "keep" ? a.angErr - b.angErr : angleDist(a.q, current) - angleDist(b.q, current),
  );
  return { found, best };
}
