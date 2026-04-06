const STORAGE_KEY = "paradamed-v1";
const SETTINGS = {
  cprCycleMs: 2 * 60 * 1000,
  medicationIntervalMs: 3 * 60 * 1000,
  alertGraceMs: 15000,
};

const EVENT_LABELS = {
  arrest_start: "Início da parada",
  rcp_start: "Início da RCP",
  pulse_check: "Checagem de pulso/ritmo",
  medication: "Medicação",
  shock: "Choque",
  rescuer_change: "Troca de reanimador",
  rosc: "Retorno da circulação",
  note: "Evento livre",
  case_end: "Encerramento do atendimento",
};

const state = loadState();

const elements = {
  elapsedDisplay: document.getElementById("elapsedDisplay"),
  cycleDisplay: document.getElementById("cycleDisplay"),
  nextAlertDisplay: document.getElementById("nextAlertDisplay"),
  caseTitle: document.getElementById("caseTitle"),
  caseStatusBadge: document.getElementById("caseStatusBadge"),
  startedAtDisplay: document.getElementById("startedAtDisplay"),
  nextMedicationDisplay: document.getElementById("nextMedicationDisplay"),
  nextPulseDisplay: document.getElementById("nextPulseDisplay"),
  shockCountDisplay: document.getElementById("shockCountDisplay"),
  alertStrip: document.getElementById("alertStrip"),
  timelineList: document.getElementById("timelineList"),
  timelineEmpty: document.getElementById("timelineEmpty"),
  summaryDuration: document.getElementById("summaryDuration"),
  summaryCycles: document.getElementById("summaryCycles"),
  summaryMeds: document.getElementById("summaryMeds"),
  summaryShocks: document.getElementById("summaryShocks"),
  summaryRosc: document.getElementById("summaryRosc"),
  historyList: document.getElementById("historyList"),
  historyCount: document.getElementById("historyCount"),
  eventType: document.getElementById("eventType"),
  eventLabel: document.getElementById("eventLabel"),
  eventValue: document.getElementById("eventValue"),
  eventBy: document.getElementById("eventBy"),
  eventNotes: document.getElementById("eventNotes"),
  detailForm: document.getElementById("detailForm"),
  startCaseBtn: document.getElementById("startCaseBtn"),
  endCaseBtn: document.getElementById("endCaseBtn"),
  markRoscBtn: document.getElementById("markRoscBtn"),
  copyReportBtn: document.getElementById("copyReportBtn"),
  downloadJsonBtn: document.getElementById("downloadJsonBtn"),
  clearHistoryBtn: document.getElementById("clearHistoryBtn"),
  timelineItemTemplate: document.getElementById("timelineItemTemplate"),
};

let intervalId = null;
let lastAlertKey = "";

bindEvents();
render();
startTicker();

function bindEvents() {
  elements.startCaseBtn.addEventListener("click", startCase);
  elements.endCaseBtn.addEventListener("click", endCase);
  elements.markRoscBtn.addEventListener("click", markRosc);
  elements.detailForm.addEventListener("submit", handleDetailSubmit);
  elements.copyReportBtn.addEventListener("click", copyReport);
  elements.downloadJsonBtn.addEventListener("click", downloadJson);
  elements.clearHistoryBtn.addEventListener("click", clearHistory);

  document.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => handleQuickAction(button.dataset.action));
  });
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { currentCase: null, history: [] };
    }
    const parsed = JSON.parse(raw);
    return {
      currentCase: parsed.currentCase || null,
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch (error) {
    console.error("Falha ao carregar estado local", error);
    return { currentCase: null, history: [] };
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function startCase() {
  if (state.currentCase?.status === "active") {
    flashAlert("Atendimento já está em andamento.", "critical");
    return;
  }

  const startedAt = Date.now();
  state.currentCase = {
    id: crypto.randomUUID(),
    status: "active",
    startedAt,
    endedAt: null,
    roscAt: null,
    events: [],
  };

  addEvent("arrest_start", {
    timestamp: startedAt,
    label: EVENT_LABELS.arrest_start,
    notes: "Cronômetro da parada iniciado.",
  });

  saveState();
  render();
  vibrate([120, 50, 120]);
  requestNotificationPermission();
}

function endCase() {
  const currentCase = state.currentCase;
  if (!currentCase) {
    flashAlert("Nenhum atendimento ativo para encerrar.", "critical");
    return;
  }

  if (currentCase.status !== "active") {
    flashAlert("Este atendimento já foi encerrado.", "critical");
    return;
  }

  const endedAt = Date.now();
  addEvent("case_end", {
    timestamp: endedAt,
    label: EVENT_LABELS.case_end,
    notes: "Atendimento finalizado no dispositivo.",
  });

  currentCase.status = "closed";
  currentCase.endedAt = endedAt;
  state.history.unshift(structuredClone(currentCase));
  state.currentCase = null;
  saveState();
  render();
  flashAlert("Atendimento encerrado e salvo localmente.", "ok");
}

function markRosc() {
  const currentCase = state.currentCase;
  if (!currentCase || currentCase.status !== "active") {
    flashAlert("Inicie um atendimento antes de registrar RCE.", "critical");
    return;
  }

  if (!currentCase.roscAt) {
    currentCase.roscAt = Date.now();
  }

  addEvent("rosc", {
    label: EVENT_LABELS.rosc,
    notes: "Retorno da circulação espontânea registrado.",
  });

  saveState();
  render();
  flashAlert("RCE registrada.", "ok");
}

function handleQuickAction(type) {
  if (!ensureActiveCase()) {
    return;
  }

  const presets = {
    rcp_start: {
      label: EVENT_LABELS.rcp_start,
      notes: "Ciclo de compressões iniciado.",
    },
    pulse_check: {
      label: EVENT_LABELS.pulse_check,
      notes: "Checagem rápida conforme protocolo.",
    },
    rescuer_change: {
      label: EVENT_LABELS.rescuer_change,
      notes: "Troca de reanimador realizada.",
    },
    note: {
      label: EVENT_LABELS.note,
      notes: "Evento livre registrado em ação rápida.",
    },
  };

  addEvent(type, presets[type]);
  saveState();
  render();
}

function handleDetailSubmit(event) {
  event.preventDefault();

  if (!ensureActiveCase()) {
    return;
  }

  const type = elements.eventType.value;
  const labelInput = elements.eventLabel.value.trim();
  const value = elements.eventValue.value.trim();
  const performedBy = elements.eventBy.value.trim();
  const notesInput = elements.eventNotes.value.trim();

  const label = labelInput || EVENT_LABELS[type];
  const notesParts = [];

  if (value) {
    notesParts.push(type === "shock" ? `Energia: ${value}` : `Valor: ${value}`);
  }

  if (notesInput) {
    notesParts.push(notesInput);
  }

  addEvent(type, {
    label,
    value,
    performedBy,
    notes: notesParts.join(" | "),
  });

  elements.detailForm.reset();
  saveState();
  render();
}

function addEvent(type, payload = {}) {
  const currentCase = state.currentCase;
  if (!currentCase) {
    return;
  }

  const timestamp = payload.timestamp || Date.now();
  const event = {
    id: crypto.randomUUID(),
    type,
    timestamp,
    relativeMs: timestamp - currentCase.startedAt,
    label: payload.label || EVENT_LABELS[type] || "Evento",
    value: payload.value || "",
    performedBy: payload.performedBy || "",
    notes: payload.notes || "",
  };

  currentCase.events.push(event);
  currentCase.events.sort((a, b) => a.timestamp - b.timestamp);
}

function ensureActiveCase() {
  if (!state.currentCase || state.currentCase.status !== "active") {
    flashAlert("Inicie a parada antes de registrar eventos.", "critical");
    return false;
  }
  return true;
}

function getMetrics(currentCase) {
  if (!currentCase) {
    return {
      durationMs: 0,
      cycles: 0,
      meds: 0,
      shocks: 0,
      roscMs: null,
      nextMedicationAt: null,
      nextPulseAt: null,
    };
  }

  const now = currentCase.status === "active" ? Date.now() : currentCase.endedAt || Date.now();
  const durationMs = now - currentCase.startedAt;
  const rcpStarts = currentCase.events.filter((entry) => entry.type === "rcp_start");
  const meds = currentCase.events.filter((entry) => entry.type === "medication");
  const shocks = currentCase.events.filter((entry) => entry.type === "shock");
  const latestRcp = rcpStarts.at(-1);
  const latestMed = meds.at(-1);

  let cycles = 0;
  if (latestRcp) {
    cycles = Math.max(1, Math.floor((now - latestRcp.timestamp) / SETTINGS.cprCycleMs) + 1);
  }

  return {
    durationMs,
    cycles,
    meds: meds.length,
    shocks: shocks.length,
    roscMs: currentCase.roscAt ? currentCase.roscAt - currentCase.startedAt : null,
    nextMedicationAt: latestMed ? latestMed.timestamp + SETTINGS.medicationIntervalMs : null,
    nextPulseAt: latestRcp ? latestRcp.timestamp + cycles * SETTINGS.cprCycleMs : null,
  };
}

function getAlertInfo(currentCase, metrics) {
  if (!currentCase || currentCase.status !== "active") {
    return {
      text: "Sem atendimento",
      detail: "Inicie um atendimento para monitorar ciclos, doses e ritmo.",
      tone: "",
      nextLabel: "Sem atendimento",
    };
  }

  const now = Date.now();
  const candidates = [];

  if (metrics.nextPulseAt) {
    candidates.push({
      key: `pulse-${metrics.nextPulseAt}`,
      time: metrics.nextPulseAt,
      label: "Checagem de pulso",
      detail: "Fim do ciclo de 2 minutos e troca de reanimador.",
      overdueText: "Checagem de pulso atrasada",
    });
  }

  if (metrics.nextMedicationAt) {
    candidates.push({
      key: `med-${metrics.nextMedicationAt}`,
      time: metrics.nextMedicationAt,
      label: "Nova medicação sugerida",
      detail: "Reavaliar administração da adrenalina.",
      overdueText: "Próxima medicação atrasada",
    });
  }

  if (!candidates.length) {
    return {
      text: "Aguardando marcos do protocolo",
      detail: "Registre RCP e medicação para habilitar os alertas automáticos.",
      tone: "",
      nextLabel: "Sem próximo marco",
    };
  }

  candidates.sort((a, b) => a.time - b.time);
  const next = candidates[0];
  const diff = next.time - now;

  if (diff <= 0) {
    maybeNotify(next.key, next.overdueText);
    return {
      text: next.overdueText,
      detail: next.detail,
      tone: "critical",
      nextLabel: next.overdueText,
    };
  }

  if (diff <= SETTINGS.alertGraceMs) {
    return {
      text: `${next.label} em ${formatDuration(diff)}`,
      detail: next.detail,
      tone: "ok",
      nextLabel: `${next.label} em ${formatDuration(diff)}`,
    };
  }

  return {
    text: `${next.label} às ${formatClock(next.time)}`,
    detail: next.detail,
    tone: "",
    nextLabel: `${next.label} às ${formatClock(next.time)}`,
  };
}

function maybeNotify(key, text) {
  if (lastAlertKey === key) {
    return;
  }

  lastAlertKey = key;
  vibrate([180, 80, 180]);

  if ("Notification" in window && Notification.permission === "granted") {
    new Notification("ParadaMed Timeline", { body: text });
  }
}

function vibrate(pattern) {
  if ("vibrate" in navigator) {
    navigator.vibrate(pattern);
  }
}

function requestNotificationPermission() {
  if (!("Notification" in window)) {
    return;
  }

  if (Notification.permission === "default") {
    Notification.requestPermission().catch(() => {});
  }
}

function render() {
  const currentCase = state.currentCase;
  const snapshot = currentCase || state.history[0] || null;
  const metrics = getMetrics(snapshot);
  const alertInfo = getAlertInfo(currentCase, getMetrics(currentCase));

  elements.elapsedDisplay.textContent = currentCase ? formatDuration(metrics.durationMs) : "00:00";
  elements.cycleDisplay.textContent = String(getMetrics(currentCase).cycles || 0);
  elements.nextAlertDisplay.textContent = alertInfo.nextLabel;
  elements.caseTitle.textContent = currentCase
    ? `Parada iniciada às ${formatClock(currentCase.startedAt)}`
    : "Nenhuma parada ativa";
  elements.caseStatusBadge.textContent = currentCase ? "Em andamento" : "Pronto";
  elements.startedAtDisplay.textContent = snapshot ? formatClock(snapshot.startedAt) : "--:--";
  elements.nextMedicationDisplay.textContent = currentCase && getMetrics(currentCase).nextMedicationAt
    ? formatClock(getMetrics(currentCase).nextMedicationAt)
    : "--";
  elements.nextPulseDisplay.textContent = currentCase && getMetrics(currentCase).nextPulseAt
    ? formatClock(getMetrics(currentCase).nextPulseAt)
    : "--";
  elements.shockCountDisplay.textContent = String(metrics.shocks || 0);

  elements.alertStrip.className = `alert-strip ${alertInfo.tone}`.trim();
  elements.alertStrip.innerHTML = `<strong>${alertInfo.text}</strong><span>${alertInfo.detail}</span>`;

  renderTimeline(snapshot);
  renderSummary(snapshot, metrics);
  renderHistory();
}

function renderTimeline(caseData) {
  elements.timelineList.innerHTML = "";

  if (!caseData?.events?.length) {
    elements.timelineEmpty.hidden = false;
    return;
  }

  elements.timelineEmpty.hidden = true;

  caseData.events.forEach((entry) => {
    const node = elements.timelineItemTemplate.content.cloneNode(true);
    node.querySelector(".timeline-time").textContent = formatClock(entry.timestamp);
    node.querySelector(".timeline-title").textContent = entry.label;
    node.querySelector(".timeline-relative").textContent = `+${formatDuration(entry.relativeMs)}`;

    const meta = [];
    meta.push(EVENT_LABELS[entry.type] || entry.type);
    if (entry.value) meta.push(entry.value);
    if (entry.performedBy) meta.push(`Por: ${entry.performedBy}`);
    node.querySelector(".timeline-meta").textContent = meta.join(" • ");

    const notesElement = node.querySelector(".timeline-notes");
    if (entry.notes) {
      notesElement.textContent = entry.notes;
    } else {
      notesElement.remove();
    }

    elements.timelineList.appendChild(node);
  });
}

function renderSummary(caseData, metrics) {
  elements.summaryDuration.textContent = caseData ? formatDuration(metrics.durationMs) : "--";
  elements.summaryCycles.textContent = String(metrics.cycles || 0);
  elements.summaryMeds.textContent = String(metrics.meds || 0);
  elements.summaryShocks.textContent = String(metrics.shocks || 0);
  elements.summaryRosc.textContent = metrics.roscMs ? formatDuration(metrics.roscMs) : "--";
}

function renderHistory() {
  elements.historyList.innerHTML = "";
  elements.historyCount.textContent = `${state.history.length} atendimento${state.history.length === 1 ? "" : "s"}`;

  if (!state.history.length) {
    elements.historyList.innerHTML = '<div class="empty-state">Nenhum caso encerrado foi salvo ainda.</div>';
    return;
  }

  state.history.slice(0, 8).forEach((item) => {
    const metrics = getMetrics(item);
    const card = document.createElement("article");
    card.className = "history-card";
    card.innerHTML = `
      <strong>${formatDate(item.startedAt)} ${formatClock(item.startedAt)}</strong>
      <p>Duração ${formatDuration(metrics.durationMs)} • ${metrics.cycles} ciclos • ${metrics.meds} medicações • ${metrics.shocks} choques</p>
      <small>${item.roscAt ? `RCE em ${formatDuration(item.roscAt - item.startedAt)}` : "Sem RCE registrada"}</small>
    `;
    elements.historyList.appendChild(card);
  });
}

function startTicker() {
  if (intervalId) {
    clearInterval(intervalId);
  }

  intervalId = setInterval(() => {
    render();
  }, 1000);
}

async function copyReport() {
  const caseData = state.currentCase || state.history[0];
  if (!caseData) {
    flashAlert("Não há relatório para copiar.", "critical");
    return;
  }

  const report = buildTextReport(caseData);
  try {
    await navigator.clipboard.writeText(report);
    flashAlert("Relatório copiado para a área de transferência.", "ok");
  } catch (error) {
    console.error(error);
    flashAlert("Falha ao copiar relatório neste navegador.", "critical");
  }
}

function downloadJson() {
  const payload = JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      currentCase: state.currentCase,
      history: state.history,
    },
    null,
    2
  );

  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `paradamed-log-${Date.now()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function clearHistory() {
  state.history = [];
  saveState();
  render();
  flashAlert("Histórico local removido.", "ok");
}

function buildTextReport(caseData) {
  const metrics = getMetrics(caseData);
  const lines = [
    "RELATORIO DE PARADA MEDICA",
    `Inicio: ${formatDate(caseData.startedAt)} ${formatClock(caseData.startedAt)}`,
    `Fim: ${caseData.endedAt ? `${formatDate(caseData.endedAt)} ${formatClock(caseData.endedAt)}` : "Em andamento"}`,
    `Duracao total: ${formatDuration(metrics.durationMs)}`,
    `Ciclos: ${metrics.cycles}`,
    `Medicacoes: ${metrics.meds}`,
    `Choques: ${metrics.shocks}`,
    `RCE: ${metrics.roscMs ? formatDuration(metrics.roscMs) : "Nao registrada"}`,
    "",
    "TIMELINE",
  ];

  caseData.events.forEach((entry) => {
    const detail = [entry.label, entry.value, entry.performedBy && `por ${entry.performedBy}`, entry.notes]
      .filter(Boolean)
      .join(" | ");
    lines.push(`${formatClock(entry.timestamp)} (+${formatDuration(entry.relativeMs)}) - ${detail}`);
  });

  return lines.join("\n");
}

function flashAlert(message, tone) {
  elements.alertStrip.className = `alert-strip ${tone}`.trim();
  elements.alertStrip.innerHTML = `<strong>${message}</strong><span>Ação registrada no dispositivo.</span>`;
}

function formatClock(timestamp) {
  return new Intl.DateTimeFormat("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(timestamp);
}

function formatDate(timestamp) {
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(timestamp);
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "00:00";
  }

  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
