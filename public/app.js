"use strict";
/* STSMS frontend. Talks to the Node.js backend through the REST API (/api/*).
   No inline handlers are used (the server's Content-Security-Policy forbids them),
   so all clicks and form submits go through the delegated listeners at the bottom. */

const $ = (sel) => document.querySelector(sel);
const state = {
  user: null,
  config: { maxFileBytes: 5 * 1024 * 1024, allowedExtensions: [] },
  tab: "",
  selectedActivityId: "",
  activities: [],   // last list loaded from the server
  review: null      // { activity, rows } for the submissions screen
};

/* ---------- API helper ---------- */
async function api(path, { method = "GET", body } = {}) {
  const headers = {};
  const opts = { method, headers, credentials: "same-origin" };
  if (method !== "GET") headers["X-Requested-With"] = "stsms";
  if (method === "POST" || method === "PUT") {
    headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body ?? {});
  }
  const res = await fetch("/api" + path, opts);
  let data = null;
  try { data = await res.json(); } catch (e) { /* no JSON body */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || "Something went wrong. Please try again.");
    err.status = res.status;
    throw err;
  }
  return data;
}

/* ---------- Small helpers ---------- */
function esc(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function fmtDate(iso) {
  return iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "-";
}
function toLocalInput(iso) {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}
function fmtSize(bytes) {
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";
}
const badge = (st) => `<span class="badge ${esc(st.key)}">${esc(st.label)}</span>`;
const fileLink = (sub) => `<a href="/api/submissions/${esc(sub.id)}/file">${esc(sub.fileName)}</a>`;
const hasGrade = (sub) => sub && sub.grade !== null && sub.grade !== undefined;

let toastTimer;
function toast(message, kind = "success") {
  const el = $("#toast");
  el.textContent = message;
  el.className = "toast" + (kind === "error" ? " error" : "");
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
}

function handleError(err) {
  if (err.status === 401 && state.user) showLogin("Your session expired. Please log in again.");
  else toast(err.message, "error");
}

/* ---------- Dialog ---------- */
function openDialog(html) {
  $("#dlg-body").innerHTML = html;
  $("#dlg").showModal();
}
function closeDialog() {
  if ($("#dlg").open) $("#dlg").close();
}
function setDialogError(msg) {
  const el = $("#dlg-error");
  if (el) el.textContent = msg;
}

/* ---------- Auth screens ---------- */
function showLogin(message) {
  state.user = null;
  closeDialog();
  $("#app-view").hidden = true;
  $("#login-view").hidden = false;
  $("#login-error").textContent = message || "";
}

document.querySelectorAll("#auth-tabs .tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("#auth-tabs .tab").forEach((b) => b.classList.toggle("active", b === btn));
    const signup = btn.dataset.mode === "signup";
    $("#login-form").hidden = signup;
    $("#signup-form").hidden = !signup;
  });
});

$("#login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.target.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const { user } = await api("/login", {
      method: "POST",
      body: {
        role: e.target.querySelector("input[name=role]:checked").value,
        username: $("#login-username").value,
        password: $("#login-password").value
      }
    });
    state.user = user;
    e.target.reset();
    $("#login-error").textContent = "";
    showApp();
  } catch (err) {
    $("#login-error").textContent = err.message;
  } finally {
    button.disabled = false;
  }
});

$("#signup-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = e.target.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const { user } = await api("/signup", {
      method: "POST",
      body: { name: $("#signup-name").value, username: $("#signup-username").value, password: $("#signup-password").value }
    });
    state.user = user;
    e.target.reset();
    $("#signup-error").textContent = "";
    showApp();
  } catch (err) {
    $("#signup-error").textContent = err.message;
  } finally {
    button.disabled = false;
  }
});

$("#logout-btn").addEventListener("click", async () => {
  try { await api("/logout", { method: "POST" }); } catch (e) { /* log out locally anyway */ }
  showLogin();
});

/* ---------- App shell ---------- */
function showApp() {
  const user = state.user;
  $("#login-view").hidden = true;
  $("#app-view").hidden = false;
  $("#user-label").textContent = `${user.name} (${user.role})`;
  $("#content").classList.toggle("narrow", user.role === "student");
  const tabs = user.role === "teacher"
    ? [["dashboard", "Dashboard"], ["activities", "Activities"], ["submissions", "Submissions"]]
    : [["tasks", "My Tasks"]];
  state.tab = tabs[0][0];
  $("#nav").innerHTML = tabs.map(([k, l]) => `<button type="button" class="nav-btn" data-action="nav" data-tab="${k}">${l}</button>`).join("");
  render();
}

async function render() {
  if (!state.user) return;
  document.querySelectorAll("#nav .nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === state.tab));
  try {
    if (state.user.role === "student") await renderStudentTasks();
    else if (state.tab === "dashboard") await renderTeacherDashboard();
    else if (state.tab === "activities") await renderTeacherActivities();
    else await renderTeacherSubmissions();
  } catch (err) {
    handleError(err);
  }
}

/* ---------- Teacher: dashboard ---------- */
async function renderTeacherDashboard() {
  const s = await api("/stats");
  $("#content").innerHTML = `
    <div class="section-head"><h2>Dashboard</h2></div>
    <div class="stats">
      <div class="card stat"><div class="num">${s.activities}</div>Activities</div>
      <div class="card stat"><div class="num">${s.students}</div>Students</div>
      <div class="card stat"><div class="num">${s.submissions}/${s.expectedSubmissions}</div>Submissions</div>
      <div class="card stat"><div class="num">${s.awaitingGrade}</div>Awaiting grade</div>
      <div class="card stat"><div class="num">${s.missing}</div>Missing</div>
    </div>
    <div class="card">
      <h3>Where to start</h3>
      <p class="muted">Use <strong>Activities</strong> to create or edit tasks. Use <strong>Submissions</strong> to open student work, give a grade, and write feedback.</p>
    </div>`;
}

/* ---------- Teacher: activities ---------- */
async function renderTeacherActivities() {
  const { activities } = await api("/activities");
  state.activities = activities;
  const items = activities.map((a) => `
    <div class="card item">
      <div class="item-main">
        <h3>${esc(a.title)}</h3>
        <p>${a.description ? esc(a.description) : '<span class="muted">No description</span>'}</p>
        <div class="meta">Due ${fmtDate(a.dueDate)} &middot; ${a.points} points &middot; ${a.submittedCount}/${a.studentCount} submitted &middot; ${a.gradedCount} graded</div>
      </div>
      <div class="actions">
        <button type="button" class="btn small" data-action="edit-activity" data-id="${esc(a.id)}">Edit</button>
        <button type="button" class="btn small danger" data-action="delete-activity" data-id="${esc(a.id)}">Delete</button>
      </div>
    </div>`).join("");

  $("#content").innerHTML = `
    <div class="section-head">
      <h2>Activities</h2>
      <button type="button" class="btn primary" data-action="new-activity">New Activity</button>
    </div>
    <div class="list">${items || '<div class="card empty">No activities yet. Create your first one.</div>'}</div>`;
}

function openActivityForm(id) {
  const a = id ? state.activities.find((x) => x.id === id) : null;
  const defaultDue = new Date();
  defaultDue.setDate(defaultDue.getDate() + 7);
  defaultDue.setHours(23, 59, 0, 0);
  openDialog(`
    <h2>${a ? "Edit activity" : "New activity"}</h2>
    <form data-form="activity" data-id="${a ? esc(a.id) : ""}">
      <label class="field">Title <input name="title" required maxlength="120" value="${esc(a ? a.title : "")}"></label>
      <label class="field">Description <textarea name="description" maxlength="2000">${esc(a ? a.description : "")}</textarea></label>
      <div class="row">
        <label class="field">Due date <input name="due" type="datetime-local" required value="${toLocalInput(a ? a.dueDate : defaultDue.toISOString())}"></label>
        <label class="field">Points <input name="points" type="number" min="1" max="1000" step="1" required value="${a ? a.points : 100}"></label>
      </div>
      <p class="error" id="dlg-error" role="alert"></p>
      <div class="dlg-actions">
        <button type="button" class="btn" data-action="close-dialog">Cancel</button>
        <button type="submit" class="btn primary">Save</button>
      </div>
    </form>`);
}

async function saveActivity(form) {
  const id = form.dataset.id;
  const payload = {
    title: form.elements.title.value,
    description: form.elements.description.value,
    dueDate: new Date(form.elements.due.value).toISOString(),
    points: Number(form.elements.points.value)
  };
  await api(id ? `/activities/${id}` : "/activities", { method: id ? "PUT" : "POST", body: payload });
  closeDialog();
  toast(id ? "Activity updated." : "Activity created.");
  render();
}

function openDeleteConfirm(id) {
  const a = state.activities.find((x) => x.id === id);
  if (!a) return;
  openDialog(`
    <h2>Delete this activity?</h2>
    <p><strong>${esc(a.title)}</strong> and all of its submissions will be removed for good.</p>
    <p class="error" id="dlg-error" role="alert"></p>
    <div class="dlg-actions">
      <button type="button" class="btn" data-action="close-dialog">Keep it</button>
      <button type="button" class="btn danger-solid" data-action="confirm-delete" data-id="${esc(id)}">Delete</button>
    </div>`);
}

/* ---------- Teacher: submissions ---------- */
async function renderTeacherSubmissions() {
  const { activities } = await api("/activities");
  state.activities = activities;
  if (!activities.some((a) => a.id === state.selectedActivityId)) {
    state.selectedActivityId = activities.length ? activities[0].id : "";
  }

  let table = '<div class="card empty">Create an activity first to see submissions.</div>';
  state.review = null;
  if (state.selectedActivityId) {
    const data = await api(`/activities/${state.selectedActivityId}/submissions`);
    state.review = data;
    const points = data.activity.points;
    const rows = data.rows.map((r) => {
      const sub = r.submission;
      return `
        <tr>
          <td><strong>${esc(r.student.name)}</strong></td>
          <td>${badge(r.status)}</td>
          <td>${sub ? fmtDate(sub.submittedAt) : "-"}</td>
          <td>${sub ? fileLink(sub) : "-"}</td>
          <td>${hasGrade(sub) ? `${sub.grade}/${points}` : "-"}</td>
          <td>${sub ? `<button type="button" class="btn small primary" data-action="review" data-id="${esc(sub.id)}">${hasGrade(sub) ? "Edit review" : "Review"}</button>` : ""}</td>
        </tr>`;
    }).join("");
    table = `
      <div class="table-wrap"><table>
        <thead><tr><th>Student</th><th>Status</th><th>Submitted</th><th>File</th><th>Grade</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" class="empty">No students registered yet.</td></tr>'}</tbody>
      </table></div>`;
  }

  const options = activities.map((a) =>
    `<option value="${esc(a.id)}"${a.id === state.selectedActivityId ? " selected" : ""}>${esc(a.title)}</option>`).join("");
  $("#content").innerHTML = `
    <div class="section-head">
      <h2>Submissions</h2>
      ${activities.length ? `<select id="act-select" class="select-inline" aria-label="Choose activity">${options}</select>` : ""}
    </div>
    ${table}`;
}

function openReview(subId) {
  if (!state.review) return;
  const row = state.review.rows.find((r) => r.submission && r.submission.id === subId);
  if (!row) return;
  const sub = row.submission;
  const activity = state.review.activity;
  openDialog(`
    <h2>Review: ${esc(activity.title)}</h2>
    <p><strong>${esc(row.student.name)}</strong> &middot; submitted ${fmtDate(sub.submittedAt)}</p>
    <p>File: ${fileLink(sub)} <span class="meta">(${fmtSize(sub.fileSize)})</span></p>
    ${sub.note ? `<p><em>Student note:</em> ${esc(sub.note)}</p>` : ""}
    <form data-form="review" data-id="${esc(sub.id)}">
      <label class="field">Grade (out of ${activity.points})
        <input name="grade" type="number" min="0" max="${activity.points}" step="0.01" required value="${hasGrade(sub) ? sub.grade : ""}">
      </label>
      <label class="field">Feedback <textarea name="feedback" maxlength="2000">${esc(sub.feedback)}</textarea></label>
      <p class="error" id="dlg-error" role="alert"></p>
      <div class="dlg-actions">
        <button type="button" class="btn" data-action="close-dialog">Cancel</button>
        <button type="submit" class="btn success">Save review</button>
      </div>
    </form>`);
}

async function saveReview(form) {
  await api(`/submissions/${form.dataset.id}/review`, {
    method: "PUT",
    body: { grade: form.elements.grade.value, feedback: form.elements.feedback.value }
  });
  closeDialog();
  toast("Review saved.");
  render();
}

/* ---------- Student ---------- */
async function renderStudentTasks() {
  const { activities } = await api("/activities");
  state.activities = activities;
  const total = activities.length;
  const submitted = activities.filter((a) => a.submission).length;
  const pct = total ? Math.round((submitted / total) * 100) : 0;
  const summary = !total ? "No tasks yet"
    : submitted === total ? "All caught up. Great work!"
    : `${submitted} of ${total} tasks submitted`;

  const items = activities.map((a) => {
    const sub = a.submission;
    const graded = a.status.key === "graded";
    return `
      <div class="card">
        <div class="item">
          <div class="item-main">
            <h3>${esc(a.title)} ${badge(a.status)}</h3>
            <p>${esc(a.description)}</p>
            <div class="meta">Due ${fmtDate(a.dueDate)} &middot; ${a.points} points</div>
            ${sub ? `<div class="meta">Your file: ${fileLink(sub)} &middot; sent ${fmtDate(sub.submittedAt)}</div>` : ""}
          </div>
          <div class="actions">
            ${graded ? "" : `<button type="button" class="btn small primary" data-action="submit-form" data-id="${esc(a.id)}">${sub ? "Resubmit" : "Submit work"}</button>`}
          </div>
        </div>
        ${graded ? `<div class="feedback-box"><strong>Grade: ${sub.grade}/${a.points}</strong>${sub.feedback ? `<br>${esc(sub.feedback)}` : ""}</div>` : ""}
      </div>`;
  }).join("");

  $("#content").innerHTML = `
    <div class="section-head"><h2>My Tasks</h2></div>
    <div class="card progress-card">
      <div class="progress-label"><span>${esc(summary)}</span><span>${pct}%</span></div>
      <div class="progress" role="progressbar" aria-label="Submission progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
        <div class="progress-fill" data-pct="${pct}"></div>
      </div>
    </div>
    <div class="list">${items || '<div class="card empty">No tasks assigned yet.</div>'}</div>`;

  // Set the bar width from JS (inline style attributes are blocked by the CSP); animates from 0.
  requestAnimationFrame(() => {
    document.querySelectorAll(".progress-fill").forEach((el) => { el.style.width = el.dataset.pct + "%"; });
  });
}

function openSubmitForm(activityId) {
  const a = state.activities.find((x) => x.id === activityId);
  if (!a) return;
  const overdue = new Date(a.dueDate) < new Date();
  const exts = state.config.allowedExtensions;
  openDialog(`
    <h2>${a.submission ? "Resubmit" : "Submit"}: ${esc(a.title)}</h2>
    ${overdue ? '<p class="error">This task is past its due date, so your submission will be marked late.</p>' : ""}
    <form data-form="submit" data-id="${esc(a.id)}">
      <label class="field">File (up to ${fmtSize(state.config.maxFileBytes)})
        <input name="file" type="file" required${exts.length ? ` accept="${esc(exts.join(","))}"` : ""}>
      </label>
      ${exts.length ? `<p class="meta">Allowed: ${esc(exts.join(" "))}</p>` : ""}
      <label class="field">Note to teacher (optional) <textarea name="note" maxlength="1000">${esc(a.submission ? a.submission.note : "")}</textarea></label>
      <p class="error" id="dlg-error" role="alert"></p>
      <div class="dlg-actions">
        <button type="button" class="btn" data-action="close-dialog">Cancel</button>
        <button type="submit" class="btn primary">Submit</button>
      </div>
    </form>`);
}

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
    reader.onerror = () => reject(new Error("Could not read the file. Please try again."));
    reader.readAsDataURL(file);
  });
}

async function submitWork(form) {
  const file = form.elements.file.files[0];
  if (!file) throw new Error("Please choose a file.");
  if (file.size > state.config.maxFileBytes) throw new Error(`File is too large. The limit is ${fmtSize(state.config.maxFileBytes)}.`);
  const fileData = await readAsBase64(file);
  await api(`/activities/${form.dataset.id}/submission`, {
    method: "POST",
    body: { fileName: file.name, fileData, note: form.elements.note.value }
  });
  closeDialog();
  toast("Nice work! Your file was submitted.");
  render();
}

/* ---------- Delegated events ---------- */
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-action]");
  if (!el) return;
  const { action, id, tab } = el.dataset;
  try {
    switch (action) {
      case "nav": state.tab = tab; render(); break;
      case "new-activity": openActivityForm(); break;
      case "edit-activity": openActivityForm(id); break;
      case "delete-activity": openDeleteConfirm(id); break;
      case "confirm-delete":
        el.disabled = true;
        try {
          await api(`/activities/${id}`, { method: "DELETE" });
          closeDialog();
          toast("Activity deleted.");
          render();
        } catch (err) {
          el.disabled = false;
          setDialogError(err.message);
        }
        break;
      case "review": openReview(id); break;
      case "submit-form": openSubmitForm(id); break;
      case "close-dialog": closeDialog(); break;
    }
  } catch (err) {
    handleError(err);
  }
});

document.addEventListener("change", (e) => {
  if (e.target.id === "act-select") {
    state.selectedActivityId = e.target.value;
    render();
  }
});

const formHandlers = { activity: saveActivity, review: saveReview, submit: submitWork };
document.addEventListener("submit", async (e) => {
  const form = e.target.closest("[data-form]");
  if (!form) return;
  e.preventDefault();
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  setDialogError("");
  try {
    await formHandlers[form.dataset.form](form);
  } catch (err) {
    if (err.status === 401) handleError(err);
    else setDialogError(err.message);
  } finally {
    button.disabled = false;
  }
});

/* ---------- Start ---------- */
(async function boot() {
  try { state.config = await api("/config"); } catch (e) { /* keep defaults */ }
  try {
    const { user } = await api("/me");
    state.user = user;
    showApp();
  } catch (e) {
    showLogin();
  }
})();
