// ============================================================
//  workspace.js - работен простор и достижливи точки
// ============================================================

let cloud = null, // достижливи точки (без судир)
  shell = null, // обвивка на работниот простор
  cloudJob = 0;

function dropWorkspace() {
  cloudJob++;
  [cloud, shell].forEach((o) => o && (root.remove(o), o.geometry.dispose()));
  cloud = shell = null;
}

// Достижливи точки: случајни агли -> директна кинематика -> остануваат само тие без судир.
// Се пресметува во мали групи, за страницата да не замрзне.
function showCloud(on) {
  if (cloud) cloud.visible = on;
  if (!on || cloud) return;
  const job = ++cloudJob,
    pts = [];
  cloud = new THREE.Points(
    new THREE.BufferGeometry(),
    new THREE.PointsMaterial({ color: 0x34d399, size: 0.005, transparent: true, opacity: 0.8 }),
  );
  cloud.frustumCulled = false;
  root.add(cloud);
  (function batch() {
    if (job !== cloudJob) return;
    for (let i = 0; i < 60; i++) {
      const a = randomAngles();
      if (hitTest(a)) continue;
      const e = fk(a)[cfg.joints.length].elements;
      pts.push(e[12], e[13], e[14]);
    }
    cloud.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    if (pts.length < 3 * 3000) setTimeout(batch, 15);
  })();
}

// Обвивка: докаде најдалеку стигнува ефекторот во секој правец.
// Се мери профил напред (-X) и назад (+X) со основата на 0, па профилот се врти со основата.
function showShell(on) {
  if (shell) shell.visible = on;
  if (!on || shell) return;
  const EL = 36, // чекори по висина
    AZ = 72, // чекори околу основата
    front = Array(EL + 1).fill(0),
    back = Array(EL + 1).fill(0),
    steps = (j, size) => {
      const n = Math.max(1, Math.ceil((j.max - j.min) / size));
      return Array.from({ length: n + 1 }, (_, i) => j.min + ((j.max - j.min) * i) / n);
    },
    J = cfg.joints,
    rest = J.map(() => 0);
  for (const a of steps(J[1], 5))
    for (const b of steps(J[2], 5))
      for (const c of steps(J[J.length - 1], 20)) {
        const t = [...rest];
        t[1] = a;
        t[2] = b;
        t[J.length - 1] = c;
        const e = fk(t)[J.length].elements,
          h = Math.hypot(e[12], e[13]),
          i = Math.round(((Math.atan2(e[14], h) + Math.PI / 2) / Math.PI) * EL),
          side = e[12] < 0 ? front : back;
        side[i] = Math.max(side[i], Math.hypot(h, e[14]));
      }
  // правец во кој не паднала ниту една проба ја зема вредноста од соседниот
  for (const p of [front, back]) {
    for (let i = 1; i <= EL; i++) p[i] = p[i] || p[i - 1];
    for (let i = EL - 1; i >= 0; i--) p[i] = p[i] || p[i + 1];
  }
  front[EL] = back[EL] = Math.max(front[EL], back[EL]); // врвот е заеднички
  const inside = (az, shift) => {
    const x = ((az - shift + 540) % 360) - 180;
    return x >= J[0].min - 0.01 && x <= J[0].max + 0.01;
  };
  const pos = [],
    idx = [];
  for (let i = 0; i <= EL; i++)
    for (let k = 0; k <= AZ; k++) {
      const el = (i / EL - 0.5) * Math.PI,
        az = (k / AZ) * 360 - 180;
      let r = Math.max(inside(az, 0) ? front[i] : 0, inside(az, 180) ? back[i] : 0);
      if (el < 0) r = Math.min(r, BASE_H / Math.sin(-el)); // не оди под подот
      pos.push(-r * Math.cos(el) * Math.cos(az * D), -r * Math.cos(el) * Math.sin(az * D), r * Math.sin(el));
      if (i < EL && k < AZ) {
        const a = i * (AZ + 1) + k,
          b = a + AZ + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  shell = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      color: 0x60a5fa,
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  shell.add(
    new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: 0x93c5fd, wireframe: true, transparent: true, opacity: 0.12 }),
    ),
  );
  root.add(shell);
}
