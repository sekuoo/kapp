/* Kapp MVP — single-elimination bracket, no signup.
   State: rounds[] of matches. Each match: { id, label, teams: [team|null, team|null], winner: team|null, live: bool }
   Team: { name, discordId }
   Click a team card to advance them. Champion is set when the final has a winner.
   Persisted to localStorage so a refresh mid-tournament doesn't wipe the bracket.
*/

const $ = (sel) => document.querySelector(sel);
const STORAGE_KEY = "kapp-bracket-v1";
const SUPPORT_EMAIL = "kincaide020@gmail.com";

const state = {
  tournamentName: "Friday Night Scrims",
  size: 8,
  rounds: [], // rounds[roundIndex].matches[]
  champion: null,
};

const ROUND_NAMES = {
  4: ["Semifinals", "Final"],
  8: ["Quarterfinals", "Semifinals", "Final"],
};

const DEMO_TEAMS = {
  4: ["Vanguard", "Night Owls", "Pixel Kings", "Turbo Ducks"],
  8: ["Vanguard", "Night Owls", "Pixel Kings", "Turbo Ducks", "Shadow Foxes", "Iron Wolves", "Ghost Runners", "Nova Squad"],
};

// ---------- Setup form ----------

function renderTeamInputs() {
  const grid = $("#teamsGrid");
  grid.innerHTML = "";
  for (let i = 0; i < state.size; i++) {
    const wrap = document.createElement("div");
    wrap.className = "team-input";
    wrap.innerHTML = `
      <span class="team-label">Team ${i + 1} · Seed ${i + 1}</span>
      <input type="text" data-team-name="${i}" maxlength="40" placeholder="Team ${i + 1} name" value="" />
      <input type="text" data-discord-id="${i}" maxlength="19" inputmode="numeric"
        class="discord-input" placeholder="Discord User ID (optional)" value="" />
      <p class="discord-hint">17–19 digit Discord ID, e.g. from Developer Mode → Copy User ID.</p>
    `;
    grid.appendChild(wrap);
  }
}

function readTeamsFromForm() {
  const teams = [];
  for (let i = 0; i < state.size; i++) {
    const nameInput = document.querySelector(`[data-team-name="${i}"]`);
    const discordInput = document.querySelector(`[data-discord-id="${i}"]`);
    const name = (nameInput?.value || "").trim() || `Team ${i + 1}`;
    const discordId = (discordInput?.value || "").trim();
    if (discordId && !/^\d{17,19}$/.test(discordId)) {
      toast(`Team ${i + 1}: Discord ID should be 17–19 digits — saved the name, skipped the ID.`);
      teams.push({ name, discordId: "" });
    } else {
      teams.push({ name, discordId });
    }
  }
  return teams;
}

function buildBracket(teams) {
  const names = ROUND_NAMES[state.size];
  const rounds = [];
  // Round 0: pair teams in seed order (1v8, 4v5 style is overkill for MVP — keep 1v2, 3v4… in entered order)
  const first = [];
  for (let i = 0; i < teams.length; i += 2) {
    first.push({ id: `r0-m${i / 2}`, label: `Match ${i / 2 + 1}`, teams: [teams[i], teams[i + 1]], winner: null, live: false });
  }
  rounds.push({ name: names[0], matches: first });
  for (let r = 1; r < names.length; r++) {
    const count = first.length / Math.pow(2, r);
    const matches = [];
    for (let m = 0; m < count; m++) {
      matches.push({ id: `r${r}-m${m}`, label: names[r] === "Final" ? "Final" : `Match ${m + 1}`, teams: [null, null], winner: null, live: false });
    }
    rounds.push({ name: names[r], matches });
  }
  state.rounds = rounds;
  state.champion = null;
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* private mode — bracket still works this session */ }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return false;
    const saved = JSON.parse(raw);
    if (!saved || !Array.isArray(saved.rounds) || !saved.rounds.length) return false;
    Object.assign(state, saved);
    return true;
  } catch { return false; }
}

// ---------- Bracket rendering ----------

function discordLink(team) {
  if (!team.discordId) return "";
  return `<a class="discord-link" href="https://discord.com/users/${team.discordId}" target="_blank" rel="noopener">Discord: ${team.discordId}</a>`;
}

function renderBracket() {
  const bracketEl = $("#bracket");
  bracketEl.innerHTML = "";
  $("#activeTournamentName").textContent = state.tournamentName;
  $("#bracketStatus").textContent = state.champion
    ? `${state.champion.name} won ${state.tournamentName}. Start a new tournament to play again.`
    : "Click a team to advance them to the next round.";

  state.rounds.forEach((round, rIdx) => {
    const col = document.createElement("div");
    col.className = "round";
    col.innerHTML = `<div class="round-title">${round.name}</div>`;

    round.matches.forEach((match) => {
      const matchEl = document.createElement("div");
      matchEl.className = "match" + (match.live ? " is-live" : "");
      matchEl.dataset.matchId = match.id;

      const head = document.createElement("div");
      head.className = "match-head";
      head.innerHTML = `<span class="match-label">${match.label}</span><span class="live-badge">● LIVE MATCH</span>`;
      const liveBtn = document.createElement("button");
      liveBtn.type = "button";
      liveBtn.className = "live-toggle";
      liveBtn.textContent = match.live ? "LIVE ✓" : "Set LIVE";
      liveBtn.setAttribute("aria-pressed", String(match.live));
      liveBtn.addEventListener("click", () => toggleLive(rIdx, match.id));
      head.appendChild(liveBtn);
      matchEl.appendChild(head);

      match.teams.forEach((team, slot) => {
        if (!team) {
          const empty = document.createElement("div");
          empty.className = "team-card";
          empty.innerHTML = `<span class="team-name team-empty">Winner of previous match</span>`;
          matchEl.appendChild(empty);
        } else {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "team-card" + (match.winner?.name === team.name && match.winner?.discordId === team.discordId ? " is-winner" : "") +
            (match.winner && !(match.winner.name === team.name && match.winner.discordId === team.discordId) ? " is-loser" : "");
          const seed = state.rounds[0].matches.flatMap((m) => m.teams).findIndex((t) => t?.name === team.name) + 1;
          btn.innerHTML = `<span class="team-seed">${seed > 0 ? seed : "•"}</span>
            <span><span class="team-name">${escapeHtml(team.name)}</span>
            ${team.discordId ? `<span class="team-discord">Discord ID ${escapeHtml(team.discordId)}</span>` : ""}</span>`;
          btn.addEventListener("click", () => advanceTeam(rIdx, match.id, slot));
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

  // Champion box
  const champBox = $("#championBox");
  if (state.champion) {
    champBox.hidden = false;
    $("#championName").textContent = state.champion.name;
    $("#championDetail").textContent = `${state.tournamentName} · ${state.size}-team bracket · ${state.champion.discordId ? "Discord: " + state.champion.discordId : "No Discord ID linked"}`;
  } else {
    champBox.hidden = true;
  }
  $("#bracketSection").hidden = false;
}

function advanceTeam(roundIdx, matchId, slot) {
  const round = state.rounds[roundIdx];
  const match = round.matches.find((m) => m.id === matchId);
  if (!match || !match.teams[slot]) return;
  const winner = match.teams[slot];
  if (match.winner?.name === winner.name) return; // already advanced

  match.winner = winner;
  match.live = false;

  const isFinal = roundIdx === state.rounds.length - 1;
  if (isFinal) {
    state.champion = winner;
    toast(`🏆 ${winner.name} wins ${state.tournamentName}!`);
  } else {
    const nextRound = state.rounds[roundIdx + 1];
    const matchPos = round.matches.indexOf(match);
    const nextMatch = nextRound.matches[Math.floor(matchPos / 2)];
    nextMatch.teams[matchPos % 2] = winner;
  }
  save();
  renderBracket();
}

function toggleLive(roundIdx, matchId) {
  const match = state.rounds[roundIdx].matches.find((m) => m.id === matchId);
  if (!match) return;
  // Only one LIVE match at a time — clearer on stream.
  state.rounds.forEach((r) => r.matches.forEach((m) => { if (m.id !== matchId) m.live = false; }));
  match.live = !match.live;
  save();
  renderBracket();
  if (match.live) toast(`🔴 ${match.label} is now LIVE`);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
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

// ---------- Wiring ----------

function init() {
  renderTeamInputs();

  $("#bracketSize").addEventListener("change", (e) => {
    state.size = Number(e.target.value);
    renderTeamInputs();
  });

  $("#setupForm").addEventListener("submit", (e) => {
    e.preventDefault();
    state.tournamentName = $("#tournamentName").value.trim() || "Untitled Tournament";
    state.size = Number($("#bracketSize").value);
    buildBracket(readTeamsFromForm());
    save();
    renderBracket();
    $("#bracketSection").scrollIntoView({ behavior: "smooth" });
    toast("Bracket created — click a team to advance them.");
  });

  $("#loadDemoBtn").addEventListener("click", () => {
    DEMO_TEAMS[state.size].forEach((name, i) => {
      const input = document.querySelector(`[data-team-name="${i}"]`);
      if (input) input.value = name;
    });
  });

  $("#resetBtn").addEventListener("click", () => {
    if (!confirm("Reset this bracket? This clears the saved bracket in this browser.")) return;
    localStorage.removeItem(STORAGE_KEY);
    state.rounds = [];
    state.champion = null;
    $("#bracketSection").hidden = true;
    renderTeamInputs();
    toast("Bracket reset.");
  });

  $("#newTournamentBtn").addEventListener("click", () => {
    $("#setupPanel").scrollIntoView({ behavior: "smooth" });
    $("#tournamentName").focus();
  });
  $("#newChampionBtn").addEventListener("click", () => {
    $("#setupPanel").scrollIntoView({ behavior: "smooth" });
  });
  $("#editTeamsBtn").addEventListener("click", () => {
    $("#setupPanel").scrollIntoView({ behavior: "smooth" });
  });
  $("#shuffleBtn").addEventListener("click", () => {
    if (!state.rounds.length || state.rounds[0].matches.some((m) => m.winner)) {
      toast("Shuffle only works before any match is played.");
      return;
    }
    const teams = state.rounds[0].matches.flatMap((m) => m.teams).filter(Boolean);
    for (let i = teams.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [teams[i], teams[j]] = [teams[j], teams[i]];
    }
    buildBracket(teams);
    save();
    renderBracket();
    toast("Seeds shuffled.");
  });

  // OBS Overlay Mode
  $("#obsToggle").addEventListener("change", (e) => {
    document.body.classList.toggle("obs-mode", e.target.checked);
    if (e.target.checked) toast("OBS Overlay Mode on — controls hidden, background transparent.");
  });

  // Pro modal
  $("#proBtn").addEventListener("click", () => openModal("proModal"));
  $("#proNotifyBtn").addEventListener("click", () => {
    $("#proNote").hidden = false;
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("Kapp Pro — notify me at launch")}&body=${encodeURIComponent("Hi Kapp Team,\n\nPlease let me know when Kapp Pro launches.\n\nThanks!")}`;
  });

  // Feedback modal
  $("#feedbackBtn").addEventListener("click", () => openModal("feedbackModal"));
  document.querySelectorAll("[data-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => { if (e.target === backdrop) backdrop.hidden = true; });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.querySelectorAll(".modal-backdrop").forEach((m) => { m.hidden = true; });
  });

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

  // Restore a saved bracket, if any
  if (load()) {
    $("#tournamentName").value = state.tournamentName;
    $("#bracketSize").value = String(state.size);
    renderTeamInputs();
    // Re-fill team names from the saved first round for editing
    const savedTeams = state.rounds[0].matches.flatMap((m) => m.teams).filter(Boolean);
    savedTeams.forEach((t, i) => {
      const n = document.querySelector(`[data-team-name="${i}"]`);
      const d = document.querySelector(`[data-discord-id="${i}"]`);
      if (n) n.value = t.name;
      if (d) d.value = t.discordId || "";
    });
    renderBracket();
  }
}

document.addEventListener("DOMContentLoaded", init);
