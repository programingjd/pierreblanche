import {ui, icons, openPanorama, readRoute, downloadRoute} from "./pano-core.js";

const flags = ["", "start", "finish"];
const flagNames = {"": "normal", start: "start", finish: "finish"};
let pano, steps = [];

// A hold can be a start only if every hold before it is a start, and a finish
// only if every hold after it is a finish.
function allowed(index, flag) {
  if (flag === "start") return steps.slice(0, index).every(step => step.flag === "start");
  if (flag === "finish") return steps.slice(index + 1).every(step => step.flag === "finish");
  return true;
}
// The next flag in the cycle normal → start → finish that is allowed, or null.
function nextFlag(index) {
  const current = flags.indexOf(steps[index].flag);
  for (let i = 1; i < flags.length; i++) {
    const flag = flags[(current + i) % flags.length];
    if (allowed(index, flag)) return flag;
  }
  return null;
}

function button(icon, label, onclick, className = "icon") {
  const el = document.createElement("button");
  el.type = "button";
  el.className = className;
  if (icon) el.innerHTML = icons[icon];
  el.title = label;
  el.setAttribute("aria-label", label);
  el.onclick = onclick;
  return el;
}

// Rebuilds the list; `focus` = [row index, child index] to keep keyboard focus.
function render(focus) {
  ui.download.disabled = ui.clear.disabled = !steps.length;
  const rows = steps.map((step, index) => {
    const hold = pano.holds.get(step.id);
    const number = index + 1;
    const row = document.createElement("li");
    const move = (to, label) => () => {
      [steps[index], steps[to]] = [steps[to], steps[index]];
      changed([to, label]);
      ui.announce.textContent = "Hold " + number + " moved to position " + (to + 1) + ".";
    };
    const down = button("down", "Move hold " + number + " down", move(index + 1, 0));
    down.disabled = index === steps.length - 1;
    const swatch = button(null, "Show hold " + number, () => pano.center(step.id), "swatch");
    swatch.style.background = hold.color;
    swatch.textContent = number;
    const up = button("up", "Move hold " + number + " up", move(index - 1, 2));
    up.disabled = index === 0;
    const next = nextFlag(index);
    const flag = button({start: "run", finish: "stop"}[step.flag] || "breakpointMethodMuted",
      "Hold " + number + ": " + flagNames[step.flag] + (next === null ? "" : " (click to change)"), () => {
        if (next === null) return pano.center(step.id);
        step.flag = next;
        changed([index, 3]);
        ui.announce.textContent = "Hold " + number + " marked " + flagNames[step.flag] + ".";
      });
    flag.classList.add("flag");
    const remove = button("delete", "Remove hold " + number, () => toggle(step.id, [Math.min(index, steps.length - 2), 4]), "icon delete");
    row.append(down, swatch, up, flag, remove);
    return row;
  });
  ui.steps.replaceChildren(...rows);
  if (focus) {
    const [rowIndex, child] = focus;
    const target = ui.steps.children[rowIndex]?.children[child];
    (target && !target.disabled ? target : ui.steps.children[rowIndex]?.children[1] || ui.name).focus();
  }
}

function changed(focus) {
  pano.renumber(steps);
  render(focus);
}

function toggle(id, focus) {
  const index = steps.findIndex(step => step.id === id);
  if (index === -1) {
    steps.push({id, flag: ""});
    // The first two holds start as start holds.
    if (steps.length <= 2 && allowed(steps.length - 1, "start")) steps.at(-1).flag = "start";
  } else {
    steps.splice(index, 1);
  }
  pano.setSelected(id, index === -1);
  changed(focus);
  // Keep the newly added hold in view when the list scrolls.
  if (index === -1) ui.holds.scrollTo({top: ui.holds.scrollHeight, behavior: "smooth"});
  ui.announce.textContent = index === -1 ? "Hold " + steps.length + " added." : "Hold removed.";
}

ui.clear.onclick = () => {
  steps = [];
  pano.draw(pano.holds.values(), steps);
  render();
  ui.announce.textContent = "All holds removed.";
  ui.name.focus();
};
ui.download.onclick = () => downloadRoute({name: ui.name.value, grade: ui.grade.value, marking, color: ui.color.value, steps});

// The route is marked either by coloured holds or by coloured tape.
let marking = "holds";
function setMarking(value) {
  marking = value;
  const tape = marking === "tape";
  ui.marking.innerHTML = icons[tape ? "tape" : "colors"];
  ui.marking.setAttribute("aria-pressed", String(tape));
  ui.marking.title = tape ? "Tape (click for coloured holds)" : "Coloured holds (click for tape)";
  ui.color.setAttribute("aria-label", tape ? "Tape colour" : "Hold colour");
}
ui.marking.onclick = () => setMarking(marking === "tape" ? "holds" : "tape");
ui.load.onclick = () => ui.file.click();
ui.file.onchange = async () => {
  const file = ui.file.files[0];
  if (!file) return;
  ui.file.value = "";
  try {
    const route = readRoute(await file.text(), pano.holds);
    ui.name.value = route.name;
    ui.grade.value = route.grade;
    setMarking(route.marking);
    ui.color.value = route.color;
    steps = route.steps;
    ui.error.textContent = "";
    pano.draw(pano.holds.values(), steps);
    render();
    if (steps.length) await pano.center(steps[0].id);
  } catch (e) { ui.error.textContent = e.message; }
};

// The panel slides out to the right, leaving a single chevron to bring it back.
function setCollapsed(collapsed) {
  ui.holds.classList.toggle("collapsed", collapsed);
  ui.holds.inert = collapsed;
  ui.expand.classList.toggle("shown", collapsed);
  ui.expand.inert = !collapsed;
  ui.collapse.setAttribute("aria-expanded", String(!collapsed));
  ui.expand.setAttribute("aria-expanded", String(!collapsed));
  (collapsed ? ui.expand : ui.collapse).focus();
}
ui.collapse.onclick = () => setCollapsed(true);
ui.expand.onclick = () => setCollapsed(false);

// A panel wider than half the screen covers too much: cap its height at 50vh.
const panel = ui.holds;
const fitPanel = () => panel.classList.toggle("wide", panel.getBoundingClientRect().width > innerWidth / 2);
new ResizeObserver(fitPanel).observe(panel);
addEventListener("resize", fitPanel);

try {
  pano = await openPanorama(ui.viewer);
  pano.draw(pano.holds.values(), steps);
  pano.markers.addEventListener("select-marker", ({marker}) => toggle(marker.data));
  ui.load.disabled = false;
  render();
} catch (e) {
  ui.error.textContent = e.message;
}
