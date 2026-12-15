import { decodeScratchCode } from "./song-format.js";

const fileInput = document.getElementById("file-input");
const dropZone = document.getElementById("drop-zone");
const fileList = document.getElementById("file-list");
const emptyState = document.getElementById("empty-state");
const clearButton = document.getElementById("clear-button");
const convertButton = document.getElementById("convert-button");
const status = document.getElementById("status");

let selectedFiles = [];

function getOutputName(fileName) {
  const baseName = fileName.replace(/\.txt$/i, "").trim() || "song";
  return baseName + ".8bmm";
}

function renderFiles() {
  fileList.replaceChildren();
  emptyState.hidden = selectedFiles.length > 0;
  clearButton.disabled = selectedFiles.length === 0;
  convertButton.disabled = selectedFiles.length === 0;

  for (const file of selectedFiles) {
    const item = document.createElement("li");
    item.className = "file-item";

    const details = document.createElement("div");
    details.className = "file-details";

    const name = document.createElement("strong");
    name.textContent = file.name;

    const size = document.createElement("span");
    size.textContent = formatFileSize(file.size);

    details.append(name, size);

    const output = document.createElement("span");
    output.className = "file-output";
    output.textContent = getOutputName(file.name);

    item.append(details, output);
    fileList.append(item);
  }
}

function formatFileSize(bytes) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
  return (bytes / (1024 * 1024)).toFixed(1) + " MB";
}

function addFiles(fileCollection) {
  const incomingFiles = Array.from(fileCollection).filter(file =>
    file.name.toLowerCase().endsWith(".txt") || file.type === "text/plain"
  );

  if (!incomingFiles.length) {
    status.textContent = "Choose one or more .txt song-code files.";
    status.dataset.state = "error";
    return;
  }

  const knownFiles = new Set(selectedFiles.map(file => file.name + ":" + file.size + ":" + file.lastModified));
  for (const file of incomingFiles) {
    const key = file.name + ":" + file.size + ":" + file.lastModified;
    if (!knownFiles.has(key)) {
      selectedFiles.push(file);
      knownFiles.add(key);
    }
  }

  renderFiles();
  status.textContent = selectedFiles.length + " file" + (selectedFiles.length === 1 ? "" : "s") + " ready to convert.";
  status.dataset.state = "neutral";
}

function downloadFile(name, contents) {
  const blob = new Blob([contents], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function convertFiles() {
  if (!selectedFiles.length) return;

  convertButton.disabled = true;
  clearButton.disabled = true;
  fileInput.disabled = true;
  status.dataset.state = "working";

  let converted = 0;
  const failures = [];

  for (const file of selectedFiles) {
    try {
      const source = await file.text();
      const song = decodeScratchCode(source, file.name.replace(/\.txt$/i, ""));
      const output = JSON.stringify(song, null, 2);
      downloadFile(getOutputName(file.name), output);
      converted += 1;
    } catch (error) {
      failures.push(file.name + ": " + (error instanceof Error ? error.message : String(error)));
    }
  }

  const messages = [];
  if (converted) messages.push(converted + " file" + (converted === 1 ? "" : "s") + " converted and downloaded.");
  if (failures.length) messages.push(failures.length + " file" + (failures.length === 1 ? "" : "s") + " could not be converted.");

  status.textContent = messages.join(" ") + (failures.length ? " " + failures.join(" | ") : "");
  status.dataset.state = failures.length ? (converted ? "warning" : "error") : "success";

  convertButton.disabled = selectedFiles.length === 0;
  clearButton.disabled = selectedFiles.length === 0;
  fileInput.disabled = false;
}

fileInput.addEventListener("change", event => {
  addFiles(event.target.files);
  fileInput.value = "";
});

clearButton.addEventListener("click", () => {
  selectedFiles = [];
  renderFiles();
  status.textContent = "Selection cleared.";
  status.dataset.state = "neutral";
});

convertButton.addEventListener("click", convertFiles);

dropZone.addEventListener("dragover", event => {
  event.preventDefault();
  dropZone.classList.add("drag-over");
});

dropZone.addEventListener("dragleave", event => {
  if (!dropZone.contains(event.relatedTarget)) dropZone.classList.remove("drag-over");
});

dropZone.addEventListener("drop", event => {
  event.preventDefault();
  dropZone.classList.remove("drag-over");
  addFiles(event.dataTransfer.files);
});

renderFiles();
