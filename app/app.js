const els = {
  tableBody: document.getElementById("tableBody"),
  empty: document.getElementById("emptyState"),
  metaUpdated: document.getElementById("metaUpdated"),
  metaCount: document.getElementById("metaCount"),

  search: document.getElementById("searchInput"),
  status: document.getElementById("statusFilter"),
  stage: document.getElementById("stageFilter"),
  clear: document.getElementById("clearBtn"),
  reload: document.getElementById("reloadBtn"),
  addBtn: document.getElementById("addBtn"),

  // sort indicators
  indTitle: document.getElementById("sortInd-title"),
  indStatus: document.getElementById("sortInd-status"),
  indStage: document.getElementById("sortInd-stage"),

  modal: document.getElementById("modal"),
  modalClose: document.getElementById("modalClose"),
  cancelBtn: document.getElementById("cancelBtn"),
  deleteBtn: document.getElementById("deleteBtn"),
  modalTitle: document.getElementById("modalTitle"),
  modalSub: document.getElementById("modalSub"),

  form: document.getElementById("projectForm"),
  fTitle: document.getElementById("fTitle"),
  fSummary: document.getElementById("fSummary"),
  fStatus: document.getElementById("fStatus"),
  fStage: document.getElementById("fStage"),
  fHome: document.getElementById("fHome"),
  fNotes: document.getElementById("fNotes"),
  fIdPreview: document.getElementById("fIdPreview"),
  formError: document.getElementById("formError"),
};

let register = { version: 1, updated: null, projects: [] };
let editingId = null;

// default sort: title asc
let sortState = { key: "title", dir: "asc" };

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
function normalize(s) { return String(s ?? "").toLowerCase().trim(); }

function slugifyId(text) {
  return String(text ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9\-]/g, "")
    .replace(/\-+/g, "-")
    .replace(/^\-|\-$/g, "");
}

/* API */
async function apiGetRegister() {
  const res = await fetch("/api/register", { cache: "no-store" });
  if (!res.ok) throw new Error(`GET /api/register failed (${res.status})`);
  return res.json();
}
async function apiCreateProject(project) {
  const res = await fetch("/api/projects", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(project),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Create failed (${res.status})`);
  return data;
}
async function apiUpdateProject(id, project) {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(project),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Update failed (${res.status})`);
  return data;
}
async function apiDeleteProject(id) {
  const res = await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Delete failed (${res.status})`);
  return data;
}

/* Badges/icons */
function statusBadgeClass(status) {
  if (status === "active") return "badge badge--active";
  if (status === "paused") return "badge badge--paused";
  if (status === "archived") return "badge badge--archived";
  return "badge";
}
function iconExternal() {
  return `
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M14 5h5v5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M10 14L19 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M19 14v5H5V5h5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  `;
}

/* Filters */
function matchesFilters(p) {
  const q = normalize(els.search.value);
  const s = els.status.value;
  const st = els.stage.value;

  if (s !== "all" && normalize(p.status) !== s) return false;
  if (st !== "all" && normalize(p.stage) !== st) return false;

  if (!q) return true;
  const hay = normalize(`${p.title} ${p.summary} ${p.notes} ${p.id} ${p.stage} ${p.status} ${p.home}`);
  return hay.includes(q);
}

/* Sorting */
function compare(a, b) {
  const key = sortState.key;
  const dir = sortState.dir === "asc" ? 1 : -1;

  const av = normalize(a[key]);
  const bv = normalize(b[key]);

  if (av < bv) return -1 * dir;
  if (av > bv) return  1 * dir;

  // tie-breaker: title asc then id
  const t = normalize(a.title).localeCompare(normalize(b.title));
  if (t !== 0) return t;
  return normalize(a.id).localeCompare(normalize(b.id));
}

function updateSortIndicators() {
  const all = [
    { key: "title", el: els.indTitle },
    { key: "status", el: els.indStatus },
    { key: "stage", el: els.indStage },
  ];
  for (const item of all) item.el.textContent = "↕";

  const active = all.find(x => x.key === sortState.key);
  if (active) active.el.textContent = sortState.dir === "asc" ? "↑" : "↓";
}

function setSort(key) {
  if (sortState.key === key) {
    sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
  } else {
    sortState.key = key;
    sortState.dir = "asc";
  }
  updateSortIndicators();
  render();
}

/* Meta + render */
function setMeta() {
  els.metaUpdated.textContent = `Updated: ${register.updated ?? "—"}`;
  els.metaCount.textContent = `${register.projects.length} project${register.projects.length === 1 ? "" : "s"}`;
}

function render() {
  setMeta();
  updateSortIndicators();

  const list = register.projects.filter(matchesFilters).sort(compare);

  els.tableBody.innerHTML = list.map(rowHtml).join("");
  els.empty.hidden = list.length !== 0;

  // bind open/edit
  for (const btn of document.querySelectorAll("[data-home]")) {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const home = btn.getAttribute("data-home") || "";
      if (!home) return;
      window.open(home, "_blank", "noopener,noreferrer");
    });
  }
  for (const btn of document.querySelectorAll("[data-edit]")) {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      const id = btn.getAttribute("data-edit") || "";
      const proj = register.projects.find((x) => normalize(x.id) === normalize(id));
      if (proj) openEditModal(proj);
    });
  }
}

function rowHtml(p) {
  const id = escapeHtml(p.id);
  const title = escapeHtml(p.title);
  const summary = escapeHtml(p.summary);
  const status = normalize(p.status);
  const stage = normalize(p.stage);
  const home = escapeHtml(p.home);

  return `
    <tr>
      <td>
        <div class="namecell">
          <div class="namecell__title">${title}</div>
          <div class="namecell__id">${id}</div>
        </div>
      </td>
      <td class="muted">${summary}</td>
      <td><span class="${statusBadgeClass(status)}">${escapeHtml(status)}</span></td>
      <td><span class="badge">${escapeHtml(stage)}</span></td>
      <td>
        ${home
          ? `<a class="openlink" href="${home}" data-home="${home}">${iconExternal()} Open</a>`
          : `<span class="badge">—</span>`}
      </td>
      <td>
        <button class="openlink link-muted" data-edit="${id}" type="button">Edit</button>
      </td>
    </tr>
  `;
}

/* Modal */
function openModal() {
  els.modal.classList.add("is-open");
  els.modal.setAttribute("aria-hidden", "false");
}
function closeModal() {
  els.modal.classList.remove("is-open");
  els.modal.setAttribute("aria-hidden", "true");
  els.formError.textContent = "";
  editingId = null;
}

function setIdPreview() {
  const id = slugifyId(els.fTitle.value || "");
  els.fIdPreview.textContent = id ? id : "auto";
}

function openAddModal() {
  editingId = null;
  els.modalTitle.textContent = "Add Project";
  els.modalSub.textContent = "Creates a new entry in the register.";
  els.deleteBtn.hidden = true;

  els.fTitle.value = "";
  els.fSummary.value = "";
  els.fStatus.value = "active";
  els.fStage.value = "analysis";
  els.fHome.value = "";
  els.fNotes.value = "";
  setIdPreview();

  openModal();
  els.fTitle.focus();
}

function openEditModal(p) {
  editingId = p.id;
  els.modalTitle.textContent = "Edit Project";
  els.modalSub.textContent = "Updates this entry in the register.";
  els.deleteBtn.hidden = false;

  els.fTitle.value = p.title ?? "";
  els.fSummary.value = p.summary ?? "";
  els.fStatus.value = p.status ?? "active";
  els.fStage.value = p.stage ?? "analysis";
  els.fHome.value = p.home ?? "";
  els.fNotes.value = p.notes ?? "";
  els.fIdPreview.textContent = p.id;

  openModal();
  els.fTitle.focus();
}

async function refresh() {
  register = await apiGetRegister();
  if (!Array.isArray(register.projects)) register.projects = [];
  render();
}

function wireUI() {
  const rerender = () => render();

  els.search.addEventListener("input", rerender);
  els.status.addEventListener("change", rerender);
  els.stage.addEventListener("change", rerender);

  els.clear.addEventListener("click", () => {
    els.search.value = "";
    els.status.value = "all";
    els.stage.value = "all";
    render();
  });

  els.reload.addEventListener("click", refresh);
  els.addBtn.addEventListener("click", openAddModal);

  document.querySelectorAll("[data-close]").forEach((el) => el.addEventListener("click", closeModal));
  els.modalClose.addEventListener("click", closeModal);
  els.cancelBtn.addEventListener("click", closeModal);

  els.fTitle.addEventListener("input", () => {
    if (!editingId) setIdPreview();
  });

  els.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    els.formError.textContent = "";

    const payload = {
      title: els.fTitle.value.trim(),
      summary: els.fSummary.value.trim(),
      status: els.fStatus.value,
      stage: els.fStage.value,
      home: els.fHome.value.trim(),
      notes: els.fNotes.value.trim(),
    };

    try {
      if (editingId) await apiUpdateProject(editingId, payload);
      else await apiCreateProject(payload);

      await refresh();
      closeModal();
    } catch (err) {
      els.formError.textContent = String(err.message || err);
    }
  });

  els.deleteBtn.addEventListener("click", async () => {
    if (!editingId) return;

    const proj = register.projects.find((x) => normalize(x.id) === normalize(editingId));
    const name = proj?.title ? `"${proj.title}"` : editingId;

    const ok = confirm(`Delete ${name} from the register?\n\nThis updates open-register.json.`);
    if (!ok) return;

    els.formError.textContent = "";
    try {
      await apiDeleteProject(editingId);
      await refresh();
      closeModal();
    } catch (err) {
      els.formError.textContent = String(err.message || err);
    }
  });

  // sortable headers
  document.querySelectorAll(".th-sort").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.getAttribute("data-sort");
      if (key === "title" || key === "status" || key === "stage") setSort(key);
    });
  });

  // ESC to close
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && els.modal.classList.contains("is-open")) closeModal();
  });
}

(async function init() {
  wireUI();
  await refresh();
})();
