// ============================================================
//  panel.js - контролен панел: лизгачи, прикази и копчиња
// ============================================================

const clean = (x, digits) => +x.toFixed(digits) || 0; // заокружува и го трга "-0"

// Ред со лизгач и поле за точен број. apply(број) се повикува при промена, а враќа set(број).
function sliderRow(box, { id, label, min, max, step, digits, apply }) {
  const row = document.createElement("div");
  row.className = "r";
  row.innerHTML =
    `<span></span><input type="range" id="s_${id}" min="${min}" max="${max}" step="${step}">` +
    `<input type="text" inputmode="decimal" class="num" id="${id}">`;
  box.appendChild(row);
  const [name, slider, field] = row.children;
  name.textContent = label;
  slider.setAttribute("aria-label", label);
  field.setAttribute("aria-label", label + ", точна вредност");
  field.title = `Од ${min} до ${max}. Впиши број и притисни Enter`;
  let value = 0;
  const set = (v) => {
    value = v;
    slider.value = v;
    if (document.activeElement !== field) field.value = clean(v, digits);
  };
  slider.oninput = () => apply(+slider.value);
  // клик го става курсорот меѓу цифрите, а двоен клик го означува целиот број (заедно со минусот)
  field.ondblclick = () => field.select();
  field.onkeydown = (e) => {
    if (e.key === "Enter") field.blur();
  };
  field.onchange = () => {
    const v = parseFloat(field.value.replace(",", ".").replace(/[−–]/, "-"));
    if (!isNaN(v)) apply(Math.min(max, Math.max(min, v)));
    field.value = clean(value, digits);
  };
  return set;
}

// ---------- Директна кинематика ----------
let jointSet = [], // функции што го местат секој лизгач
  gripSet = null,
  typicalW = 0; // вообичаена манипулабилност, за споредба

function buildPanel() {
  $("sl").innerHTML = "";
  jointSet = cfg.joints.map((j, i) =>
    sliderRow($("sl"), {
      id: "v" + i,
      label: j.name + " (°)",
      min: j.min,
      max: j.max,
      step: 1,
      digits: 1,
      apply: (v) => moveJoints(q.map((x, k) => (k === i ? v : x))),
    }),
  );
  gripSet = sliderRow($("sl"), {
    id: "vgrip",
    label: "Клешти (%)",
    min: 0,
    max: 100,
    step: 1,
    digits: 0,
    apply: (v) => {
      moveGrip(v);
      gripSet(grip);
    },
  });
  gripSet(grip);
  const w = Array.from({ length: 600 }, () => manipulability(fk(randomAngles()))).sort((a, b) => a - b);
  typicalW = w[300];
  showAxes();
}

// Прикази во реално време: агли, поза, Јакобијан и сингуларитет
bus.addEventListener("pose", ({ detail: { T, pose: p } }) => {
  q.forEach((v, i) => jointSet[i](v));
  $("dat").textContent =
    cfg.joints.map((j, i) => `${j.name.padEnd(18)}${q[i].toFixed(1).padStart(7)}°`).join("\n") +
    `\n\nКраен ефектор\nX ${p.x.toFixed(3)}  Y ${p.y.toFixed(3)}  Z ${p.z.toFixed(3)} m` +
    `\nRoll ${p.roll.toFixed(1)}°  Pitch ${p.pitch.toFixed(1)}°  Yaw ${p.yaw.toFixed(1)}°`;

  const names = ["vx", "vy", "vz", "ωx", "ωy", "ωz"];
  $("jt").innerHTML =
    "<table><tr><th></th>" +
    q.map((_, i) => `<th>q${i + 1}</th>`).join("") +
    "</tr>" +
    jacobian(T)
      .map((r, i) => `<tr><th>${names[i]}</th>${r.map((x) => `<td>${x.toFixed(2)}</td>`).join("")}</tr>`)
      .join("") +
    "</table>";

  const w = manipulability(T),
    ratio = typicalW ? w / typicalW : 1;
  $("sg").innerHTML =
    `Манипулабилност w = ${w.toExponential(2)} (${(ratio * 100).toFixed(0)}% од вообичаената)<br>` +
    (ratio < 0.05
      ? '<span class="w">Близу до сингуларитет</span>'
      : '<span class="o">Далеку од сингуларитет</span>');
});

const showAxes = () => frames.forEach((f) => (f.userData.axes.visible = $("fr").checked));
$("fr").onchange = showAxes;
$("ws").onchange = () => showShell($("ws").checked);
$("pts").onchange = () => showCloud($("pts").checked);

// ---------- Инверзна кинематика ----------
const target = [0, 0, 0, 0, 0, 0]; // X, Y, Z (m), Roll, Pitch, Yaw (степени)
const targetSet = [
  ["X (m)", "posr", ...TARGET_RANGE.x, 0.005, 3],
  ["Y (m)", "posr", ...TARGET_RANGE.y, 0.005, 3],
  ["Z (m)", "posr", ...TARGET_RANGE.z, 0.005, 3],
  ["Roll (°)", "orir", -180, 180, 1, 1],
  ["Pitch (°)", "orir", -180, 180, 1, 1],
  ["Yaw (°)", "orir", -180, 180, 1, 1],
].map(([label, box, min, max, step, digits], i) =>
  sliderRow($(box), {
    id: "t" + i,
    label,
    min,
    max,
    step,
    digits,
    apply: (v) => {
      target[i] = v;
      targetSet[i](v);
      showMarker();
    },
  }),
);
function setTarget(values) {
  values.forEach((v, i) => targetSet[i]((target[i] = v)));
}
function targetFromPose() {
  const p = endPose(q);
  setTarget([p.x, p.y, p.z, p.roll, p.pitch, p.yaw]);
}

// Целта како матрица, во координатите на кинематиката
function targetMatrix() {
  const M = new THREE.Matrix4().makeRotationFromEuler(
    new THREE.Euler(target[3] * D, target[4] * D, target[5] * D, "ZYX"),
  );
  return M.setPosition(target[0], target[1], target[2] - BASE_H);
}
function showMarker() {
  const M = targetMatrix();
  marker.position.setFromMatrixPosition(M);
  marker.quaternion.setFromRotationMatrix(M);
  marker.visible = true;
}

const ikMode = () => ($("po").checked ? "position" : $("fo").checked ? "keep" : "pose");
// „Само позиција“ и „Фиксирана ориентација“ се исклучуваат меѓусебно
function modeChanged() {
  $("orir").classList.toggle("off", ikMode() !== "pose");
  $("orir")
    .querySelectorAll("input")
    .forEach((x) => (x.disabled = ikMode() !== "pose"));
}
$("po").onchange = () => {
  if ($("po").checked) $("fo").checked = false;
  modeChanged();
};
$("fo").onchange = () => {
  if ($("fo").checked) $("po").checked = false;
  modeChanged();
};

let solutions = [];
const status = (text, kind) => {
  $("st").textContent = text;
  $("st").className = "m " + kind;
};

function solveTarget() {
  const mode = ikMode();
  if (mode === "keep") {
    // ориентацијата е тековната, се менува само позицијата
    const p = endPose(q);
    setTarget([...target.slice(0, 3), p.roll, p.pitch, p.yaw]);
  }
  showMarker();
  const M = targetMatrix(),
    goal = { p: new V3().setFromMatrixPosition(M), R: new THREE.Matrix4().extractRotation(M) },
    { found, best } = findSolutions(q, goal, mode);
  solutions = [];
  $("so").innerHTML = "";
  if (!found.length) {
    status(
      `Целта е надвор од работниот простор. Најмала грешка: ${(best.posErr * 1000).toFixed(0)} mm` +
        (mode === "pose" ? `, ${(best.angErr / D).toFixed(1)}°. Пробај „Само позиција“.` : "."),
      "e",
    );
    return;
  }
  // остануваат решенијата без судир до кои има слободна патека
  let path = null;
  for (const s of found) {
    if (solutions.length >= 12) break;
    const p = !hitTest(s.q) && route(s.q);
    if (!p) continue;
    path = path || p;
    solutions.push(s);
  }
  if (!path) {
    const hit = found.map((s) => hitTest(s.q)).find(Boolean);
    status(`Целта не може да се достигне без судир${hit ? " со " + hit : ""}.`, "e");
    return;
  }
  solutions.forEach((s, i) =>
    $("so").add(new Option(`#${i + 1}: ${s.q.map((x) => x.toFixed(0)).join(", ")}`, i)),
  );
  status(
    `Пронајдени решенија: ${solutions.length}` +
      (mode === "keep" && solutions[0].angErr > 0.01
        ? `. Ориентацијата отстапува ${(solutions[0].angErr / D).toFixed(1)}°, зашто роботот има 5 зглобови.`
        : ""),
    "o",
  );
  startMotion(path);
}
$("go").onclick = solveTarget;
$("so").onchange = () => {
  const p = route(solutions[+$("so").value].q);
  if (p) startMotion(p);
  else status("Нема слободна патека до ова решение.", "e");
};
$("cur").onclick = () => {
  targetFromPose();
  marker.visible = false;
};
// Ресетирај: почетна поза, почетна цел и почетни опции
$("rs").onclick = () => {
  $("po").checked = true;
  $("fo").checked = $("ws").checked = $("pts").checked = false;
  modeChanged();
  showShell(false);
  showCloud(false);
  solutions = [];
  $("so").innerHTML = "";
  status("", "");
  marker.visible = false;
  moveGrip(START_GRIP);
  gripSet(grip);
  const home = START_POSE.slice(0, cfg.joints.length);
  while (home.length < cfg.joints.length) home.push(0);
  const p = endPose(home);
  setTarget([p.x, p.y, p.z, p.roll, p.pitch, p.yaw]);
  const path = route(home);
  if (path) startMotion(path);
  else {
    motion = null;
    q = home;
    refresh();
  }
};

// ---------- Траекторија ----------
let track = [];
const trackStart = performance.now();
bus.addEventListener("pose", ({ detail: { pose: p } }) => {
  track.push({
    t: +((performance.now() - trackStart) / 1000).toFixed(2),
    q: q.map((x) => +x.toFixed(2)),
    pose: [p.x, p.y, p.z].map((x) => +x.toFixed(4)).concat([p.roll, p.pitch, p.yaw].map((x) => +x.toFixed(2))),
  });
  if (track.length > 3000) track.shift(); // се чуваат последните 3000 записи
});
const csvText = () =>
  ["t", ...cfg.joints.map((_, i) => "q" + (i + 1)), "x", "y", "z", "roll", "pitch", "yaw"].join(",") +
  "\n" +
  track.map((r) => [r.t, ...r.q, ...r.pose].join(",")).join("\n");
function download(name, text, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
$("tr").onclick = () => ($("cs").value = csvText());
$("dc").onclick = () => download("trajektorija.csv", csvText(), "text/csv");
$("dj").onclick = () => download("trajektorija.json", JSON.stringify(track, null, 1), "application/json");
$("tc").onclick = () => {
  track = [];
  $("cs").value = "";
};

// ---------- Конфигурација и STL делови ----------
const showConfig = () => ($("cf").value = JSON.stringify(cfg, null, 1));
$("ap").onclick = () => {
  try {
    const c = JSON.parse($("cf").value);
    if (!Array.isArray(c.joints) || c.joints.length < 3) throw Error("потребни се барем 3 зглоба во joints");
    c.joints.forEach((j) =>
      ["a", "d", "alpha", "min", "max"].forEach((k) => {
        if (typeof j[k] !== "number") throw Error("зглоб без бројка за " + k);
      }),
    );
    cfg = c;
    $("ce").textContent = "";
    start();
  } catch (x) {
    $("ce").textContent = "Грешка: " + x.message;
  }
};

function partsUI() {
  const box = $("pt");
  box.innerHTML = "";
  stl.forEach((m) => {
    const p = m.userData.p;
    p.rot = p.rot || [0, 0, 0];
    const row = document.createElement("div");
    row.innerHTML = `<div class="m"><b>${p.f}</b>${p.g ? " " + p.g : ""} (зглоб ${p.frame})</div><div class="g" style="grid-template-columns:repeat(6,1fr)"></div>`;
    const g = row.lastChild;
    ["x", "y", "z", "rx", "ry", "rz"].forEach((nm, i) => {
      const inp = document.createElement("input");
      inp.type = "number";
      inp.step = i < 3 ? 1 : 5;
      inp.title = nm;
      inp.placeholder = nm;
      inp.value = i < 3 ? (p.gl || p.pos)[i] : p.rot[i - 3];
      inp.oninput = () => {
        (i < 3 ? p.gl || p.pos : p.rot)[i < 3 ? i : i - 3] = +inp.value || 0;
        placePart(m);
        showConfig();
      };
      g.appendChild(inp);
    });
    box.appendChild(row);
  });
}

bus.addEventListener("parts", partsUI);

$("stl").onchange = (e) => {
  clearParts();
  [...e.target.files].forEach((f) => f.arrayBuffer().then((b) => addPart(f.name, b)));
};