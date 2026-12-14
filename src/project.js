export const PROJECT_FORMAT = "8-bit-music-maker";
export const PROJECT_VERSION = 1;
export const DEFAULT_STEPS = 24;
export const ROW_COUNT = 16;

export function createPage(stepCount = DEFAULT_STEPS) {
  return {
    steps: stepCount,
    notes: Array.from({ length: ROW_COUNT }, () => Array(stepCount).fill(false))
  };
}

export function createProject() {
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    name: "Untitled song",
    bpm: 150,
    loop: false,
    instrument: "1-piano",
    octave: 4,
    currentPage: 0,
    pages: [createPage()]
  };
}

export function validateProject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("The imported file must contain a project object.");
  }
  if (value.format !== PROJECT_FORMAT) {
    throw new Error(`Unsupported project format: ${String(value.format || "missing format")}.`);
  }
  if (!Array.isArray(value.pages) || value.pages.length === 0) {
    throw new Error("A project must contain at least one page.");
  }

  const pages = value.pages.map((page, pageIndex) => {
    const steps = Number(page.steps);
    if (![16, 24, 32].includes(steps) || !Array.isArray(page.notes) || page.notes.length !== ROW_COUNT) {
      throw new Error(`Page ${pageIndex + 1} has an invalid note grid.`);
    }
    const notes = page.notes.map((row, rowIndex) => {
      if (!Array.isArray(row) || row.length !== steps || row.some(note => typeof note !== "boolean")) {
        throw new Error(`Page ${pageIndex + 1}, row ${rowIndex + 1} contains invalid notes.`);
      }
      return [...row];
    });
    return { steps, notes };
  });

  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    name: typeof value.name === "string" && value.name.trim() ? value.name.trim().slice(0, 100) : "Imported song",
    bpm: Math.min(300, Math.max(30, Number(value.bpm) || 150)),
    loop: Boolean(value.loop),
    instrument: typeof value.instrument === "string" ? value.instrument : "1-piano",
    octave: Math.min(6, Math.max(2, Number(value.octave) || 4)),
    currentPage: Math.min(pages.length - 1, Math.max(0, Number(value.currentPage) || 0)),
    pages
  };
}

export function serializeProject(project) {
  return JSON.stringify(project, null, 2);
}
