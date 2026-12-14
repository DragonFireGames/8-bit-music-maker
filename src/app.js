import { AudioEngine } from "./audio.js";
import { createPage, createProject, serializeProject, validateProject } from "./project.js";

const audioEngine = new AudioEngine();
let project = createProject();
let selectedTool = "draw";
let isPlaying = false;
let playbackTimer = null;
let playbackStep = 0;
let painting = false;
let paintValue = true;
let instrumentWidth = 220;
let detailsHeight = 150;
const $ = selector => document.querySelector(selector);

const elements = {
  instrumentPanel: $("#instrument-panel"), detailsPanel: $("#details-panel"),
  workspace: $("#workspace"), instrumentSplitter: $("#instrument-splitter"),
  detailsSplitter: $("#details-splitter"), noteLabels: $("#note-labels"),
  noteGrid: $("#note-grid"), stepRuler: $("#step-ruler"),
  instrumentSelect: $("#instrument-select"), bpmInput: $("#bpm-input"),
  loopToggle: $("#loop-toggle"), playButton: $("#play-button"),
  status: $("#status-message"), fileInput: $("#file-input")
};

function setStatus(message) {
  elements.status.textContent = message;
}

function getCurrentPage() {
  return project.pages[project.currentPage];
}

function getMidiNote(row) {
  return (Number(project.octave) + 1) * 12 - 1 - row;
}

function renderGrid() {
  const page = getCurrentPage();
  const noteNames = ["B", "A♯", "A", "G♯", "G", "F♯", "F", "E", "D♯", "D", "C♯", "C", "B", "A♯", "A", "G♯"];
  elements.noteLabels.replaceChildren();
  elements.stepRuler.replaceChildren();
  elements.noteGrid.replaceChildren();
  elements.stepRuler.style.setProperty("--steps", page.steps);
  elements.noteGrid.style.setProperty("--steps", page.steps);

  const spacer = document.createElement("div");
  spacer.className = "note-label";
  spacer.textContent = "";
  elements.noteLabels.append(spacer);

  noteNames.forEach((name, row) => {
    const label = document.createElement("div");
    label.className = `note-label ${name.includes("♯") ? "black-key" : ""}`;
    label.textContent = name;
    elements.noteLabels.append(label);
  });

  for (let step = 0; step < page.steps; step += 1) {
    const number = document.createElement("div");
    number.className = `step-number ${step % 4 === 0 ? "measure" : ""}`;
    number.textContent = step % 4 === 0 ? String(step + 1) : "·";
    elements.stepRuler.append(number);
  }

  for (let row = 0; row < page.notes.length; row += 1) {
    for (let step = 0; step < page.steps; step += 1) {
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = [
        "note-cell",
        page.notes[row][step] ? "filled" : "",
        row % 2 === 1 ? "black-row" : "",
        step % 4 === 0 ? "measure-start" : ""
      ].filter(Boolean).join(" ");
      cell.dataset.row = row;
      cell.dataset.step = step;
      cell.setAttribute("aria-label", `${noteNames[row]} row, step ${step + 1}`);
      cell.setAttribute("aria-pressed", String(page.notes[row][step]));
      elements.noteGrid.append(cell);
    }
  }
  updateDetails();
  updatePageControls();
}

function updateDetails() {
  $("#detail-pages").textContent = project.pages.length;
  $("#detail-notes").textContent = getCurrentPage().notes.flat().filter(Boolean).length;
  $("#page-title").textContent = `Page ${project.currentPage + 1}`;
  $("#page-counter").textContent = `${project.currentPage + 1} / ${project.pages.length}`;
  $("#playback-position").textContent = `Page ${project.currentPage + 1} · Step ${playbackStep + 1}`;
  $("#project-name").textContent = project.name;
}

function updatePageControls() {
  $("#first-page").disabled = project.currentPage === 0;
  $("#previous-page").disabled = project.currentPage === 0;
  $("#next-page").disabled = project.currentPage >= project.pages.length - 1;
  $("#last-page").disabled = project.currentPage >= project.pages.length - 1;
  $("#remove-page").disabled = project.pages.length <= 1;
}

function updateCell(row, step, value) {
  const page = getCurrentPage();
  if (!page.notes[row] || step >= page.steps) return;
  page.notes[row][step] = value;
  const cell = elements.noteGrid.querySelector(`[data-row="${row}"][data-step="${step}"]`);
  if (cell) {
    cell.classList.toggle("filled", value);
    cell.setAttribute("aria-pressed", String(value));
  }
  updateDetails();
}

function setTool(tool) {
  selectedTool = tool;
  document.querySelectorAll("[data-tool]").forEach(button => button.classList.toggle("active", button.dataset.tool === tool));
}

function changePage(index) {
  stopPlayback();
  project.currentPage = Math.max(0, Math.min(project.pages.length - 1, index));
  playbackStep = 0;
  renderGrid();
}

function addPage() {
  const steps = getCurrentPage().steps;
  project.pages.splice(project.currentPage + 1, 0, createPage(steps));
  changePage(project.currentPage + 1);
}

function removePage() {
  if (project.pages.length <= 1) return;
  project.pages.splice(project.currentPage, 1);
  changePage(Math.min(project.currentPage, project.pages.length - 1));
}

async function playStep(step) {
  const page = getCurrentPage();
  const secondsPerStep = 60 / project.bpm / 4;
  const when = audioEngine.context.currentTime + 0.015;
  const notes = [];
  page.notes.forEach((row, rowIndex) => {
    if (row[step]) notes.push(audioEngine.playNote(project.instrument, getMidiNote(rowIndex), when, secondsPerStep * 0.92));
  });
  await Promise.all(notes);
  elements.noteGrid.querySelectorAll(".playing").forEach(cell => cell.classList.remove("playing"));
  elements.noteGrid.querySelectorAll(`[data-step="${step}"]`).forEach(cell => cell.classList.add("playing"));
}

async function startPlayback() {
  if (isPlaying) return;
  try {
    await audioEngine.initialize(true);
    isPlaying = true;
    elements.playButton.textContent = "Ⅱ";
    elements.playButton.setAttribute("aria-label", "Pause");
    setStatus("Playing");
    playbackStep = 0;
    const tick = async () => {
      if (!isPlaying) return;
      await playStep(playbackStep);
      playbackStep += 1;
      if (playbackStep >= getCurrentPage().steps) {
        playbackStep = 0;
        if (!project.loop) {
          stopPlayback();
          return;
        }
      }
      playbackTimer = window.setTimeout(tick, 60000 / project.bpm / 4);
      updateDetails();
    };
    tick();
  } catch (error) {
    stopPlayback();
    setStatus(error.message);
    console.error(error);
  }
}

function stopPlayback() {
  isPlaying = false;
  window.clearTimeout(playbackTimer);
  playbackTimer = null;
  audioEngine.stopAll();
  elements.playButton.textContent = "▶";
  elements.playButton.setAttribute("aria-label", "Play");
  elements.noteGrid.querySelectorAll(".playing").forEach(cell => cell.classList.remove("playing"));
  setStatus("Ready");
}

function downloadFile(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function exportProject() {
  downloadFile(`${project.name.replace(/[^a-z0-9-_]+/gi, "-") || "song"}.json`, serializeProject(project), "application/json");
  setStatus("JSON project exported");
}

function importProjectText(source) {
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch (error) {
    throw new Error("The template must be valid JSON. JavaScript execution is intentionally not enabled for imports.");
  }
  project = validateProject(parsed);
  stopPlayback();
  syncControls();
  renderGrid();
  setStatus("Project imported");
}

function syncControls() {
  elements.bpmInput.value = project.bpm;
  elements.loopToggle.checked = project.loop;
  $("#octave-select").value = String(project.octave);
  $("#step-count").value = String(getCurrentPage().steps);
  $("#project-name").textContent = project.name;
}

function configureInstrumentList(files) {
  const instruments = [...new Set(files
    .filter(file => file.path.includes("/instruments/"))
    .map(file => file.path.split("/")[3]))]
    .sort((a, b) => Number(a.split("-")[0]) - Number(b.split("-")[0]));
  elements.instrumentSelect.replaceChildren();
  instruments.forEach(instrument => {
    const option = document.createElement("option");
    option.value = instrument;
    option.textContent = instrument.replace(/^d+-/, "").replace(/-/g, " ").replace(/w/g, letter => letter.toUpperCase());
    elements.instrumentSelect.append(option);
  });
  elements.instrumentSelect.value = project.instrument;
  $("#asset-status").textContent = `${files.length} original samples ready`;
}

function resizeWorkspace() {
  elements.workspace.style.gridTemplateColumns = `${instrumentWidth}px 7px minmax(0,1fr)`;
  elements.detailsPanel.style.height = `${detailsHeight}px`;
  document.querySelector(".app-shell").style.gridTemplateRows = `58px 58px minmax(120px,1fr) 7px ${detailsHeight}px`;
}

function makeSplitterDraggable(splitter, orientation) {
  let startPosition = 0;
  let startSize = 0;
  splitter.addEventListener("pointerdown", event => {
    event.preventDefault();
    startPosition = orientation === "vertical" ? event.clientX : event.clientY;
    startSize = orientation === "vertical" ? instrumentWidth : detailsHeight;
    splitter.classList.add("dragging");
    document.body.classList.add("dragging-splitter");
    if (orientation === "horizontal") document.body.classList.add("horizontal-drag");
    splitter.setPointerCapture(event.pointerId);
  });
  splitter.addEventListener("pointermove", event => {
    if (!splitter.hasPointerCapture(event.pointerId)) return;
    const delta = (orientation === "vertical" ? event.clientX : event.clientY) - startPosition;
    if (orientation === "vertical") {
      instrumentWidth = Math.max(0, Math.min(420, startSize + delta));
      elements.instrumentPanel.classList.toggle("is-collapsed", instrumentWidth < 50);
    } else {
      detailsHeight = Math.max(0, Math.min(window.innerHeight * 0.55, startSize - delta));
      elements.detailsPanel.classList.toggle("is-collapsed", detailsHeight < 35);
    }
    resizeWorkspace();
  });
  const finish = () => {
    splitter.classList.remove("dragging");
    document.body.classList.remove("dragging-splitter", "horizontal-drag");
  };
  splitter.addEventListener("pointerup", finish);
  splitter.addEventListener("pointercancel", finish);
  splitter.addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    event.preventDefault();
    const delta = event.key === "ArrowLeft" || event.key === "ArrowUp" ? -12 : 12;
    if (orientation === "vertical") instrumentWidth = Math.max(0, Math.min(420, instrumentWidth + delta));
    else detailsHeight = Math.max(0, Math.min(window.innerHeight * 0.55, detailsHeight + delta));
    resizeWorkspace();
  });
}

elements.noteGrid.addEventListener("pointerdown", event => {
  const cell = event.target.closest(".note-cell");
  if (!cell) return;
  event.preventDefault();
  painting = true;
  const row = Number(cell.dataset.row);
  const step = Number(cell.dataset.step);
  paintValue = selectedTool === "erase" ? false : !getCurrentPage().notes[row][step];
  updateCell(row, step, paintValue);
});
elements.noteGrid.addEventListener("pointerover", event => {
  if (!painting) return;
  const cell = event.target.closest(".note-cell");
  if (cell) updateCell(Number(cell.dataset.row), Number(cell.dataset.step), paintValue);
});
window.addEventListener("pointerup", () => { painting = false; });

$("#play-button").addEventListener("click", () => isPlaying ? stopPlayback() : startPlayback());
$("#stop-button").addEventListener("click", stopPlayback);
$("#bpm-input").addEventListener("change", event => { project.bpm = Math.min(300, Math.max(30, Number(event.target.value) || 150)); event.target.value = project.bpm; });
$("#loop-toggle").addEventListener("change", event => { project.loop = event.target.checked; });
elements.instrumentSelect.addEventListener("change", event => { project.instrument = event.target.value; });
$("#octave-select").addEventListener("change", event => { project.octave = Number(event.target.value); });
$("#step-count").addEventListener("change", event => {
  const nextSteps = Number(event.target.value);
  const page = getCurrentPage();
  page.notes = page.notes.map(row => Array.from({ length: nextSteps }, (_, index) => row[index] || false));
  page.steps = nextSteps;
  renderGrid();
});
$("#clear-page").addEventListener("click", () => { getCurrentPage().notes.forEach(row => row.fill(false)); renderGrid(); });
document.querySelectorAll("[data-tool]").forEach(button => button.addEventListener("click", () => setTool(button.dataset.tool)));
$("#add-page").addEventListener("click", addPage);
$("#remove-page").addEventListener("click", removePage);
$("#first-page").addEventListener("click", () => changePage(0));
$("#previous-page").addEventListener("click", () => changePage(project.currentPage - 1));
$("#next-page").addEventListener("click", () => changePage(project.currentPage + 1));
$("#last-page").addEventListener("click", () => changePage(project.pages.length - 1));
$("#export-json").addEventListener("click", exportProject);
$("#import-json").addEventListener("click", () => elements.fileInput.click());
elements.fileInput.addEventListener("change", async event => {
  const [file] = event.target.files;
  if (!file) return;
  try { importProjectText(await file.text()); }
  catch (error) { setStatus(error.message); alert(error.message); }
  event.target.value = "";
});
$("#import-template").addEventListener("click", () => {
  const template = window.prompt("Paste a JSON song template to import:");
  if (template === null || !template.trim()) return;
  try { importProjectText(template); }
  catch (error) { setStatus(error.message); alert(error.message); }
});
$("#new-project").addEventListener("click", () => {
  if (!window.confirm("Create a new song? Unsaved changes will be lost.")) return;
  project = createProject();
  syncControls();
  renderGrid();
  stopPlayback();
});
$("#collapse-instruments").addEventListener("click", () => {
  instrumentWidth = instrumentWidth > 0 ? 0 : 220;
  elements.instrumentPanel.classList.toggle("is-collapsed", instrumentWidth === 0);
  resizeWorkspace();
});
$("#collapse-details").addEventListener("click", () => {
  detailsHeight = detailsHeight > 35 ? 0 : 150;
  elements.detailsPanel.classList.toggle("is-collapsed", detailsHeight === 0);
  resizeWorkspace();
});
makeSplitterDraggable(elements.instrumentSplitter, "vertical");
makeSplitterDraggable(elements.detailsSplitter, "horizontal");

async function initialize() {
  renderGrid();
  syncControls();
  resizeWorkspace();
  try {
    const files = await audioEngine.initialize();
    configureInstrumentList(files);
    setStatus("Original samples loaded");
  } catch (error) {
    $("#asset-status").textContent = "Sample loading failed";
    setStatus(error.message);
    console.error(error);
  }
}

initialize();
