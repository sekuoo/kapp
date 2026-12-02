/* Kapp v2 — professional single-elimination bracket.
   Fixes over v1: stable team IDs (no name matching), proper seeding
   (1v8, 4v5, 2v7, 3v6), changing a winner clears downstream rounds,
   per-match Clear + global Undo, shareable links, live stats.
   State: { tournamentName, game, size, rounds, championId }
   Match: { id, label, teams: [team|null, team|null], winnerId, live }
   Team:  { id, name, discordId, seed }
   Persisted to localStorage (kapp-bracket-v2). Share link in URL hash.
*/

const $ = (sel) => document.querySelector(sel);
const STORAGE_KEY = "kapp-bracket-v2";
const SUPPORT_EMAIL = "kincaide020@gmail.com";

const state = {
  tournamentName: "Friday Night Scrims",
  game: "",
  size: 8,
  rounds: [],
  championId: null,
};

const ROUND_NAMES = {
  4: ["Semifinals", "Final"],
  8: ["Quarterfinals", "Semifinals", "Final"],
};
// Seed order: who plays whom in round 1, by seed (1-based).
const SEED_ORDER = { 4: [1, 4, 2, 3], 8: [1, 8, 4, 5, 2, 7, 3, 6] };

const DEMO_TEAMS = {
  4: ["Vanguard", "Night Owls", "Pixel Kings", "Turbo Ducks"],
  8: ["Vanguard", "Night Owls", "Pixel Kings", "Turbo Ducks", "Shadow Foxes", "Iron Wolves", "Ghost Runners", "Nova Squad"],
};
const AVATAR_COLORS = ["#7c5cff", "#00b8a9", "#ff5470", "#ffb020", "#5a8cff", "#e85cff", "#00c2ff", "#7dd069"];

let history = []; // snapshots for Undo, newest last

const uid = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const avatarColor = (name) => AVATAR_COLORS[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % AVATAR_COLORS.length];
const initials = (name) => (name.trim()[0] || "?").toUpperCase();
const teamById = (id) => state.rounds.flatMap((r) => r.matches).flatMap((m) => m.teams).find((t) => t?.id === id) || null;
const allTeams = () => state.rounds.length ? state.rounds[0].matches.flatMap((m) => m.teams).filter(Boolean) : [];

// ---------- History / persistence ----------

function snapshot() {
  history.push(JSON.stringify(state));
  if (history.length > 25) history.shift();
  $("#undoBtn").disabled = false;
}
function undo() {
  const prev = history.pop();
  if (!prev) return;
  Object.assign(state, JSON.parse(prev));
  $("#undoBtn").disabled = history.length === 0;
  save();
  renderBracket();
  toast("Undid that result.");
}
function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* private mode — still works this session */ }
}
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    if (!saved || !Array.isArray(saved.rounds) || !saved.rounds.length) return false;
    // Migrate v1 saves (winner was a team object, no team ids)
    saved.rounds.forEach((round) => round.matches.forEach((m) => {
      m.teams.forEach((t) => { if (t && !t.id) t.id = uid(); });
      if (m.winner && typeof m.winner === "object") { m.winnerId = m.winner.id || null; delete m.winner; }
      if (m.winnerId === undefined) m.winnerId = null;
    }));
    if (saved.champion && typeof saved.champion === "object") { saved.championId = saved.champion.id || null; delete saved.champion; }
    Object.assign(state, saved);
    return true;
  } catch { return false; }
}

// ---------- Share link (URL hash) ----------

function encodeShare() {
  const teams = allTeams().map((t) => ({ n: t.name, d: t.discordId || "", s: t.seed }));
  const results = state.rounds.map((r) => r.matches.map((m) => m.winnerId || ""));
  const live = state.rounds.flatMap((r) => r.matches).find((m) => m.live)?.id || "";
  const payload = { n: state.tournamentName, g: state.game || "", s: state.size, t: teams, r: results, l: live };
  return `${location.origin}${location.pathname}#b=${btoa(unescape(encodeURIComponent(JSON.stringify(payload))))}`;
}
function decodeShare() {
  try {
    const m = location.hash.match(/#b=([A-Za-z0-9+/=]+)/);
    if (!m) return false;
    const data = JSON.parse(decodeURIComponent(escape(atob(m[1]))));
    if (!data || !Array.isArray(data.t) || ![4, 8].includes(data.s)) return false;
    state.tournamentName = data.n || "Untitled Tournament";
    state.game = data.g || "";
    state.size = data.s;
    const teams = data.t.map((t, i) => ({ id: `s${i}`, name: t.n, discordId: t.d || "", seed: t.s || i + 1 }));
    buildBracket(teams);
    data.r?.forEach((roundWinners, ri) => roundWinners?.forEach((winnerId, mi) => {
      const match = state.rounds[ri]?.matches[mi];
      if (!match || !winnerId) return;
      const team = match.teams.find((t) => t?.id === winnerId) || allTeams().find((t) => t.id === winnerId);
      if (team) applyWinner(ri, match.id, team.id, { silent: true });
    }));
    if (data.l) {
      const liveMatch = state.rounds.flatMap((r) => r.matches).find((m) => m.id === data.l);
      if (liveMatch) liveMatch.live = true;
    }
    state.championId = state.rounds.at(-1)?.matches[0]?.winnerId || null;
    return true;
  } catch { return false; }
}

// ---------- Setup ----------

function renderTeamInputs() {
  const grid = $("#teamsGrid");
  grid.innerHTML = "";
  for (let i = 0; i < state.size; i++) {
    const wrap = document.createElement("div");
    wrap.className = "team-input";
    wrap.innerHTML = `
      <span class="team-label"><span>Team ${i + 1}</span><span class="seed">Seed ${i + 1}</span></span>
      <input type="text" data-team-name="${i}" maxlength="40" placeholder="Team ${i + 1} name" value="" autocomplete="off" aria-label="Team ${i + 1} name" />
      <input type="text" data-discord-id="${i}" maxlength="19" inputmode="numeric" class="discord-input"
        placeholder="Discord User ID (optional)" value="" autocomplete="off" aria-label="Team ${i + 1} Discord User ID" />
      <p class="discord-hint">17–19 digits. Discord → Settings → Advanced → Developer Mode, then right-click a user → Copy User ID.</p>
    `;
    grid.appendChild(wrap);
  }
  grid.querySelectorAll("[data-discord-id]").forEach((input) => {
    input.addEventListener("input", () => validateDiscordInput(input));
  });
}

function validateDiscordInput(input) {
  const hint = input.parentElement.querySelector(".discord-hint, .discord-ok");
  const val = input.value.trim();
  if (!val) { input.removeAttribute("aria-invalid"); if (hint) { hint.className = "discord-hint"; hint.textContent = "17–19 digits. Discord → Settings → Advanced → Developer Mode, then right-click a user → Copy User ID."; } return true; }
  const ok = /^\d{17,19}$/.test(val);
  input.setAttribute("aria-invalid", String(!ok));
  if (hint) {
    hint.className = ok ? "discord-ok" : "discord-hint";
    hint.textContent = ok ? "✓ Valid Discord ID — links to discord.com/users/" + val : "That doesn't look like a Discord ID — it should be 17–19 digits.";
  }
  return ok;
}

function readTeamsFromForm() {
  const teams = [];
  const seen = new Set();
  let error = "";
  for (let i = 0; i < state.size; i++) {
    const nameInput = document.querySelector(`[data-team-name="${i}"]`);
    const discordInput = document.querySelector(`[data-discord-id="${i}"]`);
    const name = (nameInput?.value || "").trim() || `Team ${i + 1}`;
    const discordId = (discordInput?.value || "").trim();
    const key = name.toLowerCase();
    if (seen.has(key)) error = `Two teams are both called “${name}”. Give each team a different name.`;
    seen.add(key);
    if (discordId && !/^\d{17,19}$/.test(discordId)) error = `Team ${i + 1}: that Discord ID should be 17–19 digits. Fix it or leave it blank.`;
    nameInput?.removeAttribute("aria-invalid");
    teams.push({ id: uid(), name, discordId: /^\d{17,19}$/.test(discordId) ? discordId : "", seed: i + 1 });
  }
  return { teams, error };
}

function buildBracket(teamsInSeedOrder) {
  const names = ROUND_NAMES[state.size];
  const order = SEED_ORDER[state.size];
  const ordered = order.map((seed) => teamsInSeedOrder.find((t) => t.seed === seed) || teamsInSeedOrder[seed - 1]).filter(Boolean);
  const rounds = [];
  const first = [];
  for (let i = 0; i < ordered.length; i += 2) {
    first.push({ id: `r0-m${i / 2}`, label: `Match ${i / 2 + 1}`, teams: [ordered[i], ordered[i + 1]], winnerId: null, live: false });
  }
  rounds.push({ name: names[0], matches: first });
  for (let r = 1; r < names.length; r++) {
    const count = first.length / Math.pow(2, r);
    const matches = [];
    for (let m = 0; m < count; m++) {
      matches.push({ id: `r${r}-m${m}`, label: names[r] === "Final" ? "Final" : `Match ${m + 1}`, teams: [null, null], winnerId: null, live: false });
    }
    rounds.push({ name: names[r], matches });
  }
  state.rounds = rounds;
  state.championId = null;
  history = [];
}

// ---------- Bracket logic ----------

function clearDownstream(fromRoundIdx, fromMatchIdx) {
  // Clear every result that depended on this match, round by round.
  for (let r = fromRoundIdx + 1; r < state.rounds.length; r++) {
    state.rounds[r].matches.forEach((m) => { m.winnerId = null; m.live = false; });
  }
  // Also clear the slot this match feeds into in the next round.
  if (fromRoundIdx + 1 < state.rounds.length) {
    const next = state.rounds[fromRoundIdx + 1].matches[Math.floor(fromMatchIdx / 2)];
    if (next) next.teams[fromMatchIdx % 2] = null;
  }
  state.championId = null;
}

function applyWinner(roundIdx, matchId, teamId, opts = {}) {
  const round = state.rounds[roundIdx];
  const match = round.matches.find((m) => m.id === matchId);
  if (!match) return;
  const team = match.teams.find((t) => t?.id === teamId);
  if (!team) return;
  if (match.winnerId === teamId) return;
  if (!opts.silent) snapshot();
  if (match.winnerId) clearDownstream(roundIdx, round.matches.indexOf(match));
  match.winnerId = teamId;
  match.live = false;
  const isFinal = roundIdx === state.rounds.length - 1;
  if (isFinal) {
    state.championId = teamId;
    if (!opts.silent) toast(`🏆 ${team.name} wins ${state.tournamentName}!`);
  } else {
    const nextRound = state.rounds[roundIdx + 1];
    const matchPos = round.matches.indexOf(match);
    nextRound.matches[Math.floor(matchPos / 2)].teams[matchPos % 2] = team;
  }
  save();
  renderBracket();
}

function clearMatch(roundIdx, matchId) {
  const round = state.rounds[roundIdx];
  const match = round.matches.find((m) => m.id === matchId);
  if (!match || !match.winnerId) return;
  snapshot();
  clearDownstream(roundIdx, round.matches.indexOf(match));
  match.winnerId = null;
  save();
  renderBracket();
  toast("Result cleared — play that match again.");
}

function toggleLive(roundIdx, matchId) {
  const match = state.rounds[roundIdx].matches.find((m) => m.id === matchId);
  if (!match || match.teams.some((t) => !t)) { toast("That match needs both teams first."); return; }
  if (match.winnerId) { toast("That match is already finished."); return; }
  snapshot();
  state.rounds.forEach((r) => r.matches.forEach((m) => { if (m.id !== matchId) m.live = false; }));
  match.live = !match.live;
  save();
  renderBracket();
  if (match.live) toast(`🔴 ${match.label} is now LIVE`);
}

// ---------- Rendering ----------

function renderBracket() {
  const bracketEl = $("#bracket");
  bracketEl.innerHTML = "";
  const champion = state.championId ? teamById(state.championId) : null;
  $("#activeTournamentName").textContent = state.tournamentName + (state.game ? ` · ${state.game}` : "");
  $("#bracketStatus").textContent = champion
    ? `${champion.name} won ${state.tournamentName}. Start a new tournament to play again.`
    : "Click a team to advance them to the next round.";

  state.rounds.forEach((round, rIdx) => {
    const col = document.createElement("div");
    col.className = "round";
    col.innerHTML = `<div class="round-title">${round.name}</div>`;
    round.matches.forEach((match) => {
      const matchEl = document.createElement("div");
      matchEl.className = "match" + (match.live ? " is-live" : "") + (match.winnerId ? " is-done" : "");
      matchEl.dataset.matchId = match.id;

      const head = document.createElement("div");
      head.className = "match-head";
      const actions = document.createElement("div");
      actions.className = "match-actions";
      const badge = document.createElement("span");
      badge.className = "live-badge";
      badge.textContent = "● LIVE";
      const liveBtn = document.createElement("button");
      liveBtn.type = "button";
      liveBtn.className = "live-toggle";
      liveBtn.textContent = match.live ? "LIVE ✓" : "Set LIVE";
      liveBtn.setAttribute("aria-pressed", String(match.live));
      liveBtn.addEventListener("click", () => toggleLive(rIdx, match.id));
      actions.append(badge, liveBtn);
      if (match.winnerId) {
        const clearBtn = document.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "clear-btn";
        clearBtn.textContent = "Clear";
        clearBtn.title = "Clear this result";
        clearBtn.addEventListener("click", () => clearMatch(rIdx, match.id));
        actions.appendChild(clearBtn);
      }
      head.innerHTML = `<span class="match-label">${match.label}</span>`;
      head.appendChild(actions);
      matchEl.appendChild(head);

      match.teams.forEach((team, slot) => {
        if (!team) {
          const empty = document.createElement("div");
          empty.className = "team-card";
          empty.innerHTML = `<span class="avatar" style="--av:#2a3348">?</span><span class="team-name team-empty">Winner of previous match</span>`;
          matchEl.appendChild(empty);
        } else {
          const btn = document.createElement("button");
          btn.type = "button";
          const isWinner = match.winnerId === team.id;
          btn.className = "team-card" + (isWinner ? " is-winner" : "") + (match.winnerId && !isWinner ? " is-loser" : "");
          btn.setAttribute("aria-label", `${team.name}, seed ${team.seed}. Click to advance ${team.name}.`);
          btn.innerHTML = `<span class="avatar" style="--av:${avatarColor(team.name)}">${escapeHtml(initials(team.name))}</span>
            <span class="team-meta"><span class="team-name">${escapeHtml(team.name)}</span>
            ${team.discordId ? `<span class="team-discord">Discord · ${escapeHtml(team.discordId)}</span>` : `<span class="team-discord">Seed ${team.seed}</span>`}</span>
            <span class="winner-check" aria-hidden="true">✓</span>`;
          btn.addEventListener("click", () => applyWinner(rIdx, match.id, team.id));
          matchEl.appendChild(btn);
        }
        if (slot === 0) {
          const vs = document.createElement("div");
          vs.className = "team-vs";
          vs.textContent = "VS";
          matchEl.appendChild(vs);
        }
      });
      col.appendChild(matchEl);
    });
    bracketEl.appendChild(col);
  });

  // Stats
  const total = state.rounds.flatMap((r) => r.matches).length;
  const played = state.rounds.flatMap((r) => r.matches).filter((m) => m.winnerId).length;
  const live = state.rounds.flatMap((r) => r.matches).find((m) => m.live);
  $("#statTeams").textContent = allTeams().length;
  $("#statPlayed").textContent = `${played} / ${total}`;
  $("#statLive").textContent = live ? live.label : "—";
  $("#statLeft").textContent = allTeams().length - played;
  const pct = total ? Math.round((played / total) * 100) : 0;
  $("#progressFill").style.width = pct + "%";
  $("#progressLabel").textContent = pct + "% complete";
  $("#undoBtn").disabled = history.length === 0;

  const champBox = $("#championBox");
  if (champion) {
    champBox.hidden = false;
    $("#championName").textContent = champion.name;
    $("#championDetail").textContent = `${state.tournamentName}${state.game ? " · " + state.game : ""} · ${state.size}-team bracket${champion.discordId ? " · Discord: " + champion.discordId : ""}`;
  } else {
    champBox.hidden = true;
  }
  $("#bracketSection").hidden = false;
}

function resultsText() {
  const lines = [`${state.tournamentName}${state.game ? " — " + state.game : ""}`, ""];
  state.rounds.forEach((round) => {
    lines.push(round.name.toUpperCase());
    round.matches.forEach((m) => {
      const [a, b] = m.teams;
      const winner = m.winnerId ? teamById(m.winnerId) : null;
      lines.push(`  ${m.label}: ${a?.name || "?"} vs ${b?.name || "?"}${winner ? ` → ${winner.name} wins` : ""}${m.live ? " (LIVE)" : ""}`);
    });
    lines.push("");
  });
  const champ = state.championId ? teamById(state.championId) : null;
  if (champ) lines.push(`🏆 Champion: ${champ.name}`);
  lines.push("Powered by Kapp • kappapp.com");
  return lines.join("\n");
}

// ---------- Modals / toast / OBS ----------

function openModal(id) { document.getElementById(id).hidden = false; }
function closeModal(id) { document.getElementById(id).hidden = true; }
let toastTimer;
function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
}
async function copyText(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand("copy"); toast(okMsg); } catch { toast("Copy didn't work — select the link manually."); }
    ta.remove();
  }
}

// ---------- Wiring ----------

function init() {
  renderTeamInputs();

  $("#bracketSize").addEventListener("change", (e) => {
    state.size = Number(e.target.value);
    renderTeamInputs();
  });

  $("#setupForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const { teams, error } = readTeamsFromForm();
    const errEl = $("#formError");
    if (error) { errEl.textContent = error; errEl.hidden = false; return; }
    errEl.hidden = true;
    state.tournamentName = $("#tournamentName").value.trim() || "Untitled Tournament";
    state.game = $("#gameName").value.trim();
    state.size = Number($("#bracketSize").value);
    history = [];
    buildBracket(teams);
    save();
    renderBracket();
    $("#bracketSection").scrollIntoView({ behavior: "smooth" });
    toast("Bracket created — click a team to advance them.");
  });

  const loadDemo = (autoCreate = false) => {
    DEMO_TEAMS[state.size].forEach((name, i) => {
      const input = document.querySelector(`[data-team-name="${i}"]`);
      if (input) input.value = name;
    });
    if (autoCreate) $("#setupForm").requestSubmit();
  };
  $("#loadDemoBtn").addEventListener("click", () => loadDemo(false));
  $("#demoHeroBtn").addEventListener("click", () => { loadDemo(true); });
  $("#clearTeamsBtn").addEventListener("click", () => {
    document.querySelectorAll("[data-team-name], [data-discord-id]").forEach((i) => { i.value = ""; });
  });

  const resetAll = () => {
    if (!confirm("Reset this bracket? This clears the saved bracket in this browser.")) return;
    localStorage.removeItem(STORAGE_KEY);
    history = [];
    state.rounds = [];
    state.championId = null;
    $("#bracketSection").hidden = true;
    renderTeamInputs();
    toast("Bracket reset.");
  };
  $("#resetBtn").addEventListener("click", resetAll);

  $("#newTournamentBtn").addEventListener("click", () => { $("#setupPanel").scrollIntoView({ behavior: "smooth" }); $("#tournamentName").focus(); });
  $("#newChampionBtn").addEventListener("click", () => { $("#setupPanel").scrollIntoView({ behavior: "smooth" }); });
  $("#editTeamsBtn").addEventListener("click", () => { $("#setupPanel").scrollIntoView({ behavior: "smooth" }); });
  $("#undoBtn").addEventListener("click", undo);
  $("#shareBtn").addEventListener("click", () => copyText(encodeShare(), "Share link copied — send it to Discord or chat."));
  $("#shareChampionBtn").addEventListener("click", () => copyText(encodeShare(), "Share link copied — send it to Discord or chat."));
  $("#copyResultsBtn").addEventListener("click", () => copyText(resultsText(), "Results copied — paste them anywhere."));
  $("#shuffleBtn").addEventListener("click", () => {
    if (!state.rounds.length || state.rounds[0].matches.some((m) => m.winnerId)) { toast("Shuffle only works before any match is played."); return; }
    snapshot();
    const teams = allTeams();
    for (let i = teams.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [teams[i], teams[j]] = [teams[j], teams[i]]; }
    // Re-seed in shuffled order, then rebuild.
    teams.forEach((t, i) => { t.seed = i + 1; });
    buildBracket(teams);
    save();
    renderBracket();
    toast("Seeds shuffled.");
  });

  // OBS Overlay Mode — also ?obs=1 in the URL
  const obsToggle = $("#obsToggle");
  const setObs = (on) => { document.body.classList.toggle("obs-mode", on); obsToggle.checked = on; };
  obsToggle.addEventListener("change", (e) => { setObs(e.target.checked); if (e.target.checked) toast("OBS Overlay Mode on — controls hidden, background transparent."); });
  if (new URLSearchParams(location.search).get("obs") === "1") setObs(true);

  // Pro modal
  $("#proBtn").addEventListener("click", () => openModal("proModal"));
  $("#proNotifyBtn").addEventListener("click", () => {
    $("#proNote").hidden = false;
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Kapp Pro — notify me at launch")}&body=${encodeURIComponent("Hi Kapp Team,\n\nPlease let me know when Kapp Pro launches.\n\nThanks!")}`;
  });

  // Feedback modal
  $("#feedbackBtn").addEventListener("click", () => openModal("feedbackModal"));
  document.querySelectorAll("[data-close]").forEach((btn) => btn.addEventListener("click", () => closeModal(btn.dataset.close)));
  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.hidden = true; }));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.querySelectorAll(".modal-backdrop").forEach((m) => { m.hidden = true; }); });

  $("#feedbackForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const type = $("#feedbackType").value;
    const body = $("#feedbackBody").value.trim();
    const name = $("#feedbackName").value.trim();
    if (!body) return;
    const subject = `[Kapp - ${type}] ${body.slice(0, 60)}${body.length > 60 ? "…" : ""}`;
    const emailBody = `${body}\n\n— ${name || "Anonymous Kapp user"}\nSent from kappapp.com`;
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(emailBody)}`;
    closeModal("feedbackModal");
    toast("Opening your email to the Kapp Team — thanks!");
    e.target.reset();
  });

  // Restore: shared link first, then saved bracket.
  if (decodeShare()) {
    $("#tournamentName").value = state.tournamentName;
    $("#gameName").value = state.game || "";
    $("#bracketSize").value = String(state.size);
    renderTeamInputs();
    const savedTeams = allTeams();
    savedTeams.forEach((t) => {
      const n = document.querySelector(`[data-team-name="${t.seed - 1}"]`);
      const d = document.querySelector(`[data-discord-id="${t.seed - 1}"]`);
      if (n) n.value = t.name;
      if (d) d.value = t.discordId || "";
    });
    save();
    renderBracket();
  } else if (load()) {
    $("#tournamentName").value = state.tournamentName;
    $("#gameName").value = state.game || "";
    $("#bracketSize").value = String(state.size);
    renderTeamInputs();
    const savedTeams = allTeams();
    savedTeams.forEach((t) => {
      const n = document.querySelector(`[data-team-name="${t.seed - 1}"]`);
      const d = document.querySelector(`[data-discord-id="${t.seed - 1}"]`);
      if (n) n.value = t.name;
      if (d) d.value = t.discordId || "";
    });
    renderBracket();
  }
}

document.addEventListener("DOMContentLoaded", init);
