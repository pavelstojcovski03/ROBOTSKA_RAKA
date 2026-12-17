// ============================================================
//  robot.js - Three.js сцена, координатни системи и STL делови
// ============================================================

// ---------- Сцена ----------
const view = $("v"),
  scene = new THREE.Scene(),
  cam = new THREE.PerspectiveCamera(45, 1, 0.005, 20),
  ren = new THREE.WebGLRenderer({ antialias: true, alpha: true });
view.appendChild(ren.domElement);
cam.position.set(-0.5, 0.48, -0.42);
const ctl = new THREE.OrbitControls(cam, ren.domElement); // ротирање, зумирање, панорамирање
ctl.target.set(0, 0.2, 0);
scene.add(new THREE.HemisphereLight(0xffffff, 0xa8b2c0, 0.72));
const sun = new THREE.DirectionalLight(0xffffff, 0.42);
sun.position.set(2, 4, 3);
scene.add(sun);
const grid = new THREE.GridHelper(1, 20, 0xa9bbd4, 0x7f93ad); // подот: 1 x 1 m, поле од 5 cm
grid.material.opacity = 0.4;
grid.material.transparent = true;
scene.add(grid);

// Во кинематиката Z е нагоре, а во Three.js нагоре е Y. Затоа целиот робот е во завртена група.
const root = new THREE.Group();
root.rotation.x = -Math.PI / 2;
root.position.y = BASE_H;
scene.add(root);

function resize() {
  ren.setSize(view.clientWidth, view.clientHeight);
  cam.aspect = view.clientWidth / view.clientHeight;
  cam.updateProjectionMatrix();
}
addEventListener("resize", resize);

// Оски на координатен систем (X црвена, Y зелена, Z сина) што се гледаат и низ деловите
function axes(size) {
  const a = new THREE.AxesHelper(size);
  a.material.depthTest = false;
  a.material.transparent = true;
  a.renderOrder = 10;
  return a;
}

// Маркер за целта на инверзната кинематика
const marker = new THREE.Mesh(
  new THREE.SphereGeometry(0.01),
  new THREE.MeshBasicMaterial({ color: 0xef4444 }),
);
marker.add(axes(0.05));
marker.visible = false;

// ---------- Состојба ----------
let q = [...START_POSE], // тековни агли на зглобовите, во степени
  frames = [], // по една група за секој координатен систем
  bones = [], // едноставни стапчиња, се гледаат само додека нема STL
  stl = []; // вчитани STL делови

// Другите модули (панел, траекторија, WebSocket) слушаат "pose" наместо да бидат повикани директно
const bus = new EventTarget();

// Ги прави координатните системи според DH конфигурацијата
function buildRobot() {
  while (root.children.length) root.remove(root.children[0]);
  frames = [];
  bones = [];
  stl = [];
  const n = cfg.joints.length;
  for (let i = 0; i <= n; i++) {
    const f = new THREE.Group();
    f.matrixAutoUpdate = false;
    f.userData.axes = axes(0.05);
    f.add(f.userData.axes);
    root.add(f);
    frames.push(f);
    if (i) {
      const b = new THREE.Mesh(
        new THREE.CylinderGeometry(0.012, 0.012, 1, 16),
        new THREE.MeshStandardMaterial({ color: 0xf0a020 }),
      );
      root.add(b);
      bones.push(b);
    }
  }
  root.add(marker);
  q = q.slice(0, n);
  while (q.length < n) q.push(0);
}

// Ги поставува сите делови според тековните агли и јавува дека позата е сменета
function refresh() {
  const T = fk(q),
    up = new V3(0, 1, 0);
  frames.forEach((f, i) => {
    f.matrix.copy(T[i]);
    f.matrixWorldNeedsUpdate = true;
  });
  bones.forEach((b, i) => {
    const from = new V3().setFromMatrixPosition(T[i]),
      dir = new V3().setFromMatrixPosition(T[i + 1]).sub(from),
      len = dir.length();
    b.visible = !stl.length && len > 1e-4;
    if (!b.visible) return;
    b.position.copy(from).addScaledVector(dir, 0.5);
    b.scale.set(1, len, 1);
    b.quaternion.setFromUnitVectors(up, dir.normalize());
  });
  bus.dispatchEvent(new CustomEvent("pose", { detail: { T, pose: endPose(q) } }));
}

// Оди до зададените агли, но застанува пред судир и пред границите
function moveJoints(to) {
  motion = null;
  marker.visible = false;
  q = walk(
    q,
    to.map((v, i) => Math.min(cfg.joints[i].max, Math.max(cfg.joints[i].min, v))),
  ).q;
  refresh();
}

// Ги отвора клештите, освен ако прстите би удриле во нешто
function moveGrip(percent) {
  const old = grip,
    wasFree = !hitTest(q);
  grip = Math.min(100, Math.max(0, percent));
  stl.forEach(placePart);
  if (wasFree && hitTest(q)) {
    grip = old;
    stl.forEach(placePart);
  }
}

// ---------- Анимација ----------
let motion = null; // { points, i, start }
function startMotion(points) {
  motion = { points, i: 0, start: performance.now() };
}
// Се повикува во секој кадар. Меѓу две пози оди мазно: 3u^2 - 2u^3 (бавен почеток и крај).
function stepMotion(now) {
  if (!motion) return;
  const u = Math.min(1, Math.max(0, (now - motion.start) / 1400)),
    k = u * u * (3 - 2 * u),
    from = motion.points[motion.i],
    to = motion.points[motion.i + 1];
  q = from.map((a, i) => a + (to[i] - a) * k);
  if (u >= 1) {
    motion.i++;
    motion.start = now;
    if (motion.i >= motion.points.length - 1) motion = null;
  }
  refresh();
}

// ---------- STL делови ----------

// Ја пресметува положбата на делот во неговиот координатен систем
function placePart(m) {
  const p = m.userData.p,
    k = m.userData.s,
    r = p.rot || [0, 0, 0],
    Wh = fk(q.map(() => 0)); // склоп со сите зглобови на 0
  let T;
  if (p.gl) {
    // gl и rot се само фино поместување врз пресметаната положба
    const F = new THREE.Matrix4()
      .makeTranslation(p.gl[0], p.gl[1], p.gl[2])
      .multiply(p.g ? gripMatrix(p.g) : new THREE.Matrix4())
      .multiply(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r[0] * D, r[1] * D, r[2] * D)),
      );
    T = gripMount().multiply(F);
    T.elements[12] = (T.elements[12] - O[0]) / 1000;
    T.elements[13] = (T.elements[13] - O[1]) / 1000;
    T.elements[14] = (T.elements[14] - O[2]) / 1000;
  } else {
    T = new THREE.Matrix4()
      .makeTranslation((p.pos[0] - O[0]) / 1000, (p.pos[1] - O[1]) / 1000, (p.pos[2] - O[2]) / 1000)
      .multiply(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r[0] * D, r[1] * D, r[2] * D)),
      );
  }
  m.matrix
    .copy(Wh[p.frame].clone().invert())
    .multiply(T)
    .multiply(new THREE.Matrix4().makeScale(k, k, k));
  m.matrixWorldNeedsUpdate = true;
}

// Од една STL датотека прави еден или повеќе делови (на пр. gripper_link се користи 5 пати)
function addPart(name, buffer) {
  const same = (cfg.parts || []).filter(
    (x) => x.f.toLowerCase() === name.toLowerCase() && frames[x.frame],
  );
  if (!same.length) return;
  const geo = new THREE.STLLoader().parse(buffer),
    pts = surfacePoints(geo);
  same.forEach((p) => {
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color: PART_COLORS[p.f] || 0xc62828,
        metalness: 0.15,
        roughness: 0.55,
      }),
    );
    if (p.f === "base_link_upper.stl") {
      // двата дела на основата се допираат; ова спречува треперење на допирот
      m.material.polygonOffset = true;
      m.material.polygonOffsetFactor = -2;
      m.material.polygonOffsetUnits = -2;
    }
    m.userData = { p, pts, s: +$("sc").value || 0.001 };
    m.matrixAutoUpdate = false;
    placePart(m);
    frames[p.frame].add(m);
    stl.push(m);
  });
  bus.dispatchEvent(new Event("parts"));
  refresh();
}
function clearParts() {
  stl.forEach((m) => m.parent && m.parent.remove(m));
  stl = [];
}
// Ги вчитува сите STL датотеки од папката stl/. Враќа { ok, total }.
async function loadParts() {
  clearParts();
  const files = [...new Set((cfg.parts || []).map((p) => p.f))];
  const results = await Promise.all(
    files.map((f) =>
      fetch("stl/" + f)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
        .then((b) => (addPart(f, b), true))
        .catch(() => false),
    ),
  );
  return { ok: results.filter(Boolean).length, total: files.length };
}
