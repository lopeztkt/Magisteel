const STORAGE = {
  session: "ojeda_maquisteel_session",
  history: "ojeda_maquisteel_history"
};

const origins = [
  { name: "Capacidad interna", supply: 80, key: "I" },
  { name: "Horas extra", supply: 25, key: "E" },
  { name: "Maquila externa", supply: 35, key: "M" }
];
const destinations = [
  { name: "Pedido A", demand: 50 },
  { name: "Pedido B", demand: 45 },
  { name: "Pedido C", demand: 40 },
  { name: "No asignada", demand: 5 }
];
const baseCosts = [
  [1, 2, 3, 0],
  [2, 3, 4, 0],
  [3, 1.5, 2.5, 0]
];
const baseAllocation = [
  [30, 45, 5, 0],
  [20, 0, 0, 5],
  [0, 0, 35, 0]
];

let session = null;
let costs = clone(baseCosts);
let allocation = clone(baseAllocation);
let history = [];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function money(value) {
  return `$${Number(value).toFixed(2)}`;
}

function load() {
  try {
    session = JSON.parse(localStorage.getItem(STORAGE.session));
    const storedHistory = JSON.parse(localStorage.getItem(STORAGE.history)) || [];
    const resolutions = storedHistory.filter(item => item.action === "Resolución");
    history = resolutions.slice(0, 1);
    if (history.length) {
      localStorage.setItem(STORAGE.history, JSON.stringify(history));
    } else {
      localStorage.removeItem(STORAGE.history);
    }
  } catch (_) {
    session = null;
    history = [];
  }
  if (session) showApp();
  renderHistory();
}

function showApp() {
  document.getElementById("login-view").classList.add("hidden");
  document.getElementById("app-view").classList.remove("hidden");
  const fullName = `${session.nombre} ${session.apellido}`;
  document.getElementById("session-name").textContent = fullName;
  document.getElementById("session-detail").textContent = `${session.matricula} · ${session.carrera}`;
  document.getElementById("avatar").textContent = fullName.split(" ").map(v => v[0]).join("").slice(0, 2).toUpperCase();
  renderMatrix();
  updateResults();
  renderHistory();
}

function record(action, detail) {
  history.unshift({
    date: new Date().toLocaleString("es-MX"),
    user: session ? `${session.nombre} ${session.apellido}` : "Invitado",
    action,
    detail
  });
  history = history.slice(0, 100);
  localStorage.setItem(STORAGE.history, JSON.stringify(history));
  renderHistory();
}

function renderMatrix() {
  const head = document.getElementById("matrix-head");
  head.innerHTML = `<th>Origen / Oferta</th>` +
    destinations.map(d => `<th>${d.name}<br><small>${d.demand} h</small></th>`).join("") +
    `<th>Total asignado</th>`;

  const body = document.getElementById("matrix-body");
  body.innerHTML = origins.map((origin, r) => {
    const total = allocation[r].reduce((sum, v) => sum + v, 0);
    const cells = destinations.map((_, c) => `
      <td>
        <span class="cost-label">${money(costs[r][c])} / h</span>
        <input class="allocation-input" type="number" min="0" step="1" value="${allocation[r][c]}" data-row="${r}" data-col="${c}">
      </td>`).join("");
    return `<tr><td><span class="source-name">${origin.name}</span><span class="source-supply">${origin.supply} h disponibles</span></td>${cells}<td>${total} h</td></tr>`;
  }).join("");

  body.querySelectorAll(".allocation-input").forEach(input => {
    input.addEventListener("change", event => {
      const r = Number(event.target.dataset.row);
      const c = Number(event.target.dataset.col);
      allocation[r][c] = Math.max(0, Number(event.target.value) || 0);
      event.target.value = allocation[r][c];
      renderMatrix();
      updateResults();
    });
  });
}

function updateResults() {
  let totalCost = 0;
  let demandCovered = 0;
  let idle = 0;
  const violations = [];

  origins.forEach((origin, r) => {
    const rowTotal = allocation[r].reduce((sum, v) => sum + v, 0);
    if (rowTotal > origin.supply) violations.push(`${origin.name} excede ${origin.supply} h`);
    allocation[r].forEach((value, c) => {
      totalCost += value * costs[r][c];
      if (c < 3) demandCovered += value;
      else idle += value;
    });
  });

  destinations.forEach((destination, c) => {
    const columnTotal = allocation.reduce((sum, row) => sum + row[c], 0);
    if (columnTotal !== destination.demand) violations.push(`${destination.name}: ${columnTotal} de ${destination.demand} h`);
  });

  const totalSupply = origins.reduce((sum, origin) => sum + origin.supply, 0);
  const utilization = totalSupply ? demandCovered / totalSupply * 100 : 0;
  document.getElementById("kpi-cost").textContent = money(totalCost);
  document.getElementById("kpi-demand").textContent = `${demandCovered} h`;
  document.getElementById("kpi-util").textContent = `${utilization.toFixed(2)}%`;
  document.getElementById("util-bar").style.width = `${Math.min(utilization, 100)}%`;
  document.getElementById("kpi-idle").textContent = `${idle} h`;

  const validation = document.getElementById("validation");
  validation.classList.toggle("error", violations.length > 0);
  validation.textContent = violations.length
    ? `Revisar: ${violations.join(" · ")}`
    : "Modelo balanceado · La demanda de los tres pedidos está cubierta.";

  renderAllocationChart();
  updateSensitivity();
  return { totalCost, demandCovered, idle, violations };
}

function renderAllocationChart() {
  const chart = document.getElementById("allocation-chart");
  chart.innerHTML = destinations.map((destination, c) => {
    const segments = origins.map((origin, r) => {
      const value = allocation[r][c];
      return value ? `<i class="bar-segment bar-${origin.key}" style="width:${value / destination.demand * 100}%"></i>` : "";
    }).join("");
    const assigned = allocation.reduce((sum, row) => sum + row[c], 0);
    return `<div class="chart-row"><label>${destination.name}<small>${assigned} de ${destination.demand} h</small></label><div class="bar-track">${segments || '<span class="bar-empty">Sin asignación</span>'}</div></div>`;
  }).join("");
}

function solveTransport() {
  const supplies = origins.map(origin => origin.supply);
  const demands = destinations.map(destination => destination.demand);
  const remainingSupplies = [...supplies];
  const remainingDemands = [...demands];
  const result = Array.from({ length: 3 }, () => Array(4).fill(0));

  while (true) {
    let best = null;
    for (let r = 0; r < 3; r++) {
      if (remainingSupplies[r] <= 1e-9) continue;
      for (let c = 0; c < 4; c++) {
        if (remainingDemands[c] <= 1e-9) continue;
        if (!best || costs[r][c] < best.cost) best = { r, c, cost: costs[r][c] };
      }
    }
    if (!best) break;
    const amount = Math.min(remainingSupplies[best.r], remainingDemands[best.c]);
    result[best.r][best.c] = amount;
    remainingSupplies[best.r] -= amount;
    remainingDemands[best.c] -= amount;
  }

  allocation = result;
  renderMatrix();
  const resultSummary = updateResults();
  history = [{
    date: new Date().toLocaleString("es-MX"),
    user: session ? `${session.nombre} ${session.apellido}` : "Invitado",
    action: "Resolución",
    detail: `Costo mínimo: ${money(resultSummary.totalCost)} · Demanda cubierta: ${resultSummary.demandCovered} h · Capacidad ociosa: ${resultSummary.idle} h`
  }];
  localStorage.setItem(STORAGE.history, JSON.stringify(history));
  renderHistory();
  showToast("Asignación resuelta");
}

function updateSensitivity() {
  const slider = document.getElementById("sensitivity-range");
  const cents = Number(slider.value);
  costs[2][2] = cents / 100;
  document.getElementById("sensitivity-value").textContent = `${money(cents / 100)}/h`;
  const scenarioCost = allocation.reduce((total, row, r) => total +
    row.reduce((rowTotal, value, c) => rowTotal + value * costs[r][c], 0), 0);
  document.getElementById("scenario-cost").textContent = money(scenarioCost);
  const difference = scenarioCost - 262.5;
  document.getElementById("scenario-change").textContent = difference === 0
    ? "Sin cambio respecto a la base"
    : `${difference > 0 ? "+" : ""}${money(difference)} respecto a la base`;
}

function resetBase() {
  costs = clone(baseCosts);
  allocation = clone(baseAllocation);
  document.getElementById("sensitivity-range").value = 250;
  renderMatrix();
  updateResults();
  showToast("Escenario base restaurado");
}

function exportCsv() {
  const rows = [["Origen", "Pedido A", "Pedido B", "Pedido C", "No asignada", "Costo subtotal"]];
  origins.forEach((origin, r) => {
    let subtotal = 0;
    allocation[r].forEach((value, c) => subtotal += value * costs[r][c]);
    rows.push([origin.name, ...allocation[r], subtotal.toFixed(2)]);
  });
  const csv = rows.map(row => row.map(value => `"${value}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "asignacion-maquisteel.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function renderHistory() {
  const body = document.getElementById("history-body");
  if (!body) return;
  body.innerHTML = history.length ? history.map(item => `
    <tr><td>${item.date}</td><td><strong>${item.user}</strong></td><td>${item.action}</td><td>${item.detail}</td></tr>
  `).join("") : `<tr><td colspan="4">Sin movimientos registrados.</td></tr>`;
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  window.setTimeout(() => toast.classList.remove("show"), 2200);
}

document.getElementById("login-form").addEventListener("submit", event => {
  event.preventDefault();
  session = {
    nombre: document.getElementById("nombre").value.trim(),
    apellido: document.getElementById("apellido").value.trim(),
    matricula: document.getElementById("matricula").value.trim(),
    carrera: document.getElementById("carrera").value
  };
  localStorage.setItem(STORAGE.session, JSON.stringify(session));
  showApp();
});

document.getElementById("logout-btn").addEventListener("click", () => {
  localStorage.removeItem(STORAGE.session);
  session = null;
  document.getElementById("app-view").classList.add("hidden");
  document.getElementById("login-view").classList.remove("hidden");
});

document.getElementById("solve-btn").addEventListener("click", solveTransport);
document.getElementById("reset-btn").addEventListener("click", resetBase);
document.getElementById("download-btn").addEventListener("click", exportCsv);
document.getElementById("clear-history-btn").addEventListener("click", () => {
  history = [];
  localStorage.removeItem(STORAGE.history);
  renderHistory();
  showToast("Historial limpiado");
});

document.getElementById("sensitivity-range").addEventListener("input", () => {
  updateSensitivity();
  renderMatrix();
  updateResults();
});

document.querySelectorAll(".side-nav a").forEach(link => {
  link.addEventListener("click", () => {
    document.querySelectorAll(".side-nav a").forEach(item => item.classList.remove("active"));
    link.classList.add("active");
  });
});

load();
