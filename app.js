// Vocabulary flashcard app. Plain JavaScript, no libraries.
// Words are saved in the browser (localStorage), so they stay after you close the page.

const STORAGE_KEY = "vocab.words.v1";

// ---------- Saving and loading ----------

function loadWords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (err) {
    console.error("Could not read saved words", err);
    return [];
  }
}

function saveWords(words) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(words));
}

function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- Spaced repetition (Leitner boxes) ----------
// Every word sits in a box from 1 to 6. A bigger box means a longer wait before
// the word comes back. "I know it" moves the word up a box. "Don't know" sends it
// back to box 1.

const DAY = 24 * 60 * 60 * 1000;
const INTERVALS = [1, 2, 4, 7, 15, 30];   // days to wait for box 1, 2, 3, 4, 5, 6
const OFFSET_KEY = "vocab.testDayOffset"; // left over from the old testing tool; removed on start

// "Now"
function now() {
  return Date.now();
}

function startOfDay(ms) {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Words come back at the start of a day (midnight), not at the same hour
function dueDateForBox(box) {
  const d = startOfDay(now());
  d.setDate(d.getDate() + INTERVALS[box - 1]);
  return d.toISOString();
}

function isDue(word) {
  return new Date(word.nextReview).getTime() <= now();
}

function recordAnswer(id, knewIt) {
  const words = loadWords();
  const entry = words.find((w) => w.id === id);
  if (!entry) return;
  entry.box = knewIt ? Math.min((entry.box || 1) + 1, INTERVALS.length) : 1;
  entry.nextReview = dueDateForBox(entry.box);
  saveWords(words);
}

function dueCount() {
  return loadWords().filter(isDue).length;
}

// Shows how many words are due on the Review tab: "Review (5)"
function updateBadge() {
  const n = dueCount();
  const label = document.getElementById("review-tab-label");
  label.textContent = n > 0 ? "Review (" + n + ")" : "Review";
}

// ---------- Changing words ----------

function addWord({ word, meaning, example }) {
  const words = loadWords();
  const entry = {
    id: makeId(),
    language: "en",          // "en" for now; ready for more languages later
    word: word,
    meaning: meaning,
    example: example,
    box: 1,                  // spaced repetition box (used in Stage 4)
    nextReview: new Date(now()).toISOString(),  // due right away
    createdAt: new Date().toISOString(),
  };
  words.push(entry);
  saveWords(words);
  return entry;
}

function updateWord(id, { word, meaning, example }) {
  const words = loadWords();
  const entry = words.find((w) => w.id === id);
  if (!entry) return;
  entry.word = word;
  entry.meaning = meaning;
  entry.example = example;
  saveWords(words);
}

function deleteWord(id) {
  saveWords(loadWords().filter((w) => w.id !== id));
}

// Lowercase and remove accents, so "kien" finds "kiên" and "dep" finds "đẹp"
function simplify(text) {
  return text
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

// ---------- Screen: tabs ----------

const tabButtons = document.querySelectorAll(".tab");
const panels = {
  add: document.getElementById("tab-add"),
  words: document.getElementById("tab-words"),
  review: document.getElementById("tab-review"),
};

function showTab(name) {
  Object.entries(panels).forEach(([key, el]) => { el.hidden = key !== name; });
  tabButtons.forEach((btn) => {
    const active = btn.dataset.tab === name;
    btn.classList.toggle("is-active", active);
    if (active) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });
  if (name === "words") {
    editingId = null;
    confirmingId = null;
    renderList();
    updateBackupInfo();
  }
  if (name === "add") updateCount();
  if (name === "review") {
    if (session && !currentWord()) session = null;  // a finished round is over
    renderReview();
  }
  updateBadge();
}

tabButtons.forEach((btn) => {
  btn.addEventListener("click", () => showTab(btn.dataset.tab));
});

// ---------- Screen: add form ----------

const form = document.getElementById("add-form");
const wordInput = document.getElementById("f-word");
const meaningInput = document.getElementById("f-meaning");
const exampleInput = document.getElementById("f-example");
const messageEl = document.getElementById("form-message");
const countEl = document.getElementById("word-count");

function setMessage(text, kind) {
  messageEl.textContent = text;
  messageEl.className = "message" + (kind ? " is-" + kind : "");
}

function updateCount() {
  const n = loadWords().length;
  countEl.textContent = n === 1 ? "1 word saved" : n + " words saved";
}

function clearInvalid() {
  wordInput.classList.remove("is-invalid");
  meaningInput.classList.remove("is-invalid");
}

[wordInput, meaningInput, exampleInput].forEach((el) => {
  el.addEventListener("input", () => {
    clearInvalid();
    setMessage("", "");
  });
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  clearInvalid();

  const word = wordInput.value.trim();
  const meaning = meaningInput.value.trim();
  const example = exampleInput.value.trim();

  if (!word) {
    wordInput.classList.add("is-invalid");
    setMessage("Enter the word you want to learn.", "error");
    wordInput.focus();
    return;
  }
  if (!meaning) {
    meaningInput.classList.add("is-invalid");
    setMessage("Enter the meaning in Vietnamese.", "error");
    meaningInput.focus();
    return;
  }

  try {
    addWord({ word, meaning, example });
  } catch (err) {
    console.error(err);
    setMessage("Couldn't save your word. Check that your browser allows saving site data.", "error");
    return;
  }

  form.reset();
  setMessage("Saved: " + word, "ok");
  updateCount();
  updateBadge();
  wordInput.focus();
});

// ---------- Screen: word list ----------

const listEl = document.getElementById("word-list");
const searchWrap = document.getElementById("search-wrap");
const searchInput = document.getElementById("search");
const emptyEl = document.getElementById("empty-words");
const noMatchEl = document.getElementById("no-match");

let editingId = null;     // which word is open for editing
let confirmingId = null;  // which word is asking "Are you sure?"

searchInput.addEventListener("input", () => {
  editingId = null;
  confirmingId = null;
  renderList();
});

document.getElementById("empty-add").addEventListener("click", () => {
  showTab("add");
  wordInput.focus();
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderList() {
  const all = loadWords();
  const query = simplify(searchInput.value.trim());

  // newest first
  const shown = all
    .filter((w) => !query || simplify(w.word + " " + w.meaning + " " + (w.example || "")).includes(query))
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

  listEl.textContent = "";
  emptyEl.hidden = all.length > 0;
  searchWrap.hidden = all.length === 0;

  if (all.length > 0 && shown.length === 0) {
    noMatchEl.hidden = false;
    noMatchEl.textContent = "No words match \"" + searchInput.value.trim() + "\". Try a different spelling.";
  } else {
    noMatchEl.hidden = true;
  }

  shown.forEach((w) => {
    const li = el("li", "word-item");
    if (w.id === editingId) li.appendChild(buildEditor(w));
    else li.appendChild(buildRow(w));
    listEl.appendChild(li);
  });
}

function buildRow(w) {
  const row = el("button", "row");
  row.type = "button";
  row.appendChild(el("span", "row-word", w.word));
  row.appendChild(el("span", "row-meaning", w.meaning));
  if (w.example) row.appendChild(el("span", "row-example", w.example));
  row.setAttribute("aria-label", "Edit " + w.word);
  row.addEventListener("click", () => {
    editingId = w.id;
    confirmingId = null;
    renderList();
    const first = listEl.querySelector(".edit-word");
    if (first) first.focus();
  });
  return row;
}

function buildField(labelText, control) {
  const wrap = el("label", "field");
  wrap.appendChild(el("span", "label", labelText));
  wrap.appendChild(control);
  return wrap;
}

function buildEditor(w) {
  const box = el("form", "editor");
  box.noValidate = true;

  const wordIn = el("input", "input input-word edit-word");
  wordIn.type = "text";
  wordIn.value = w.word;
  wordIn.autocomplete = "off";
  wordIn.autocapitalize = "none";
  wordIn.spellcheck = false;

  const meaningIn = el("input", "input");
  meaningIn.type = "text";
  meaningIn.value = w.meaning;
  meaningIn.autocomplete = "off";

  const exampleIn = el("textarea", "input");
  exampleIn.rows = 3;
  exampleIn.value = w.example || "";

  box.appendChild(buildField("Word", wordIn));
  box.appendChild(buildField("Meaning in Vietnamese", meaningIn));
  box.appendChild(buildField("Example sentence", exampleIn));

  const msg = el("p", "message");
  msg.setAttribute("role", "status");
  box.appendChild(msg);

  [wordIn, meaningIn].forEach((input) => {
    input.addEventListener("input", () => {
      input.classList.remove("is-invalid");
      msg.textContent = "";
      msg.className = "message";
    });
  });

  box.addEventListener("submit", (event) => {
    event.preventDefault();
    const word = wordIn.value.trim();
    const meaning = meaningIn.value.trim();
    const example = exampleIn.value.trim();
    if (!word || !meaning) {
      const bad = !word ? wordIn : meaningIn;
      bad.classList.add("is-invalid");
      msg.textContent = !word ? "Enter the word." : "Enter the meaning in Vietnamese.";
      msg.className = "message is-error";
      bad.focus();
      return;
    }
    try {
      updateWord(w.id, { word, meaning, example });
    } catch (err) {
      console.error(err);
      msg.textContent = "Couldn't save your changes. Check that your browser allows saving site data.";
      msg.className = "message is-error";
      return;
    }
    editingId = null;
    renderList();
  });

  const actions = el("div", "actions");
  const saveBtn = el("button", "btn btn-primary", "Save changes");
  saveBtn.type = "submit";
  const cancelBtn = el("button", "btn btn-secondary", "Cancel");
  cancelBtn.type = "button";
  cancelBtn.addEventListener("click", () => {
    editingId = null;
    confirmingId = null;
    renderList();
  });
  actions.appendChild(saveBtn);
  actions.appendChild(cancelBtn);
  box.appendChild(actions);

  if (confirmingId === w.id) {
    const confirm = el("div", "confirm");
    confirm.setAttribute("role", "alertdialog");
    confirm.appendChild(el("p", "confirm-text", "Delete \"" + w.word + "\"? You can't undo this."));
    const row = el("div", "actions");
    const yes = el("button", "btn btn-danger", "Delete word");
    yes.type = "button";
    yes.addEventListener("click", () => {
      deleteWord(w.id);
      editingId = null;
      confirmingId = null;
      renderList();
      updateCount();
      updateBadge();
    });
    const no = el("button", "btn btn-secondary", "Keep word");
    no.type = "button";
    no.addEventListener("click", () => {
      confirmingId = null;
      renderList();
    });
    row.appendChild(yes);
    row.appendChild(no);
    confirm.appendChild(row);
    box.appendChild(confirm);
    setTimeout(() => yes.focus(), 0);
  } else {
    const del = el("button", "btn-link", "Delete this word");
    del.type = "button";
    del.addEventListener("click", () => {
      confirmingId = w.id;
      renderList();
    });
    box.appendChild(del);
  }

  return box;
}

// ---------- Screen: review ----------

const reviewEmpty = document.getElementById("review-empty");
const reviewSession = document.getElementById("review-session");
const reviewDone = document.getElementById("review-done");
const reviewCount = document.getElementById("review-count");
const flipCard = document.getElementById("flip-card");
const flipInner = document.getElementById("flip-inner");
const faceFront = document.querySelector(".face-front");
const faceBack = document.querySelector(".face-back");
const reviewActions = document.getElementById("review-actions");

let session = null;  // the round you're in: which words, where you are, how you did

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// A round contains the words that are due. Only your first answer for each
// word counts for scheduling. Words you didn't know go to the back of the
// round, so you see them again before finishing.
function startSession(dueWords) {
  const ids = shuffle(dueWords.map((w) => w.id));
  session = { ids, index: 0, known: 0, unknown: 0, flipped: false, seen: {} };
}

// The word on the current card, looked up fresh so edits show up.
// Words deleted in the meantime are skipped.
function currentWord() {
  const words = loadWords();
  while (session.index < session.ids.length) {
    const w = words.find((x) => x.id === session.ids[session.index]);
    if (w) return w;
    session.index++;
  }
  return null;
}

function setFlipped(flipped) {
  session.flipped = flipped;
  flipInner.classList.toggle("is-flipped", flipped);
  reviewActions.classList.toggle("is-waiting", !flipped);
  faceBack.setAttribute("aria-hidden", flipped ? "false" : "true");
  faceFront.setAttribute("aria-hidden", flipped ? "true" : "false");
  flipCard.setAttribute("aria-label", flipped ? "Show the word again" : "Show the meaning");
}

function nextReviewText(words) {
  const upcoming = words.filter((w) => !isDue(w)).map((w) => new Date(w.nextReview).getTime());
  if (upcoming.length === 0) return "";
  const next = Math.min.apply(null, upcoming);
  const days = Math.round((startOfDay(next).getTime() - startOfDay(now()).getTime()) / DAY);
  if (days <= 1) return "Your next words are due tomorrow.";
  const date = new Date(next).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return "Your next words are due in " + days + " days (" + date + ").";
}

function showDoneMessage(words) {
  const head = document.getElementById("done-head");
  const text = document.getElementById("done-summary");
  const next = nextReviewText(words);
  if (session) {
    const total = session.known + session.unknown;
    head.textContent = "All words reviewed";
    text.textContent =
      "You went through " + total + (total === 1 ? " word" : " words") + ". " +
      session.known + " you knew, " + session.unknown + " to practice again." +
      (next ? " " + next : "");
  } else {
    head.textContent = "You're all caught up";
    text.textContent = "No words are due today." + (next ? " " + next : "");
  }
}

function renderReview() {
  const words = loadWords();
  reviewEmpty.hidden = words.length > 0;
  if (words.length === 0) {
    reviewSession.hidden = true;
    reviewDone.hidden = true;
    session = null;
    return;
  }

  // No round yet: start one with the words that are due
  if (!session) {
    const due = words.filter(isDue);
    if (due.length > 0) startSession(due);
  }

  const w = session ? currentWord() : null;
  if (!w) {
    if (session && session.known + session.unknown === 0) session = null;
    reviewSession.hidden = true;
    reviewDone.hidden = false;
    showDoneMessage(words);
    return;
  }

  reviewDone.hidden = true;
  reviewSession.hidden = false;
  reviewCount.textContent = (session.index + 1) + " of " + session.ids.length;

  // Change the card text with no flip animation, so the next meaning never flashes
  flipInner.classList.add("no-anim");
  document.getElementById("front-word").textContent = w.word;
  document.getElementById("front-example").textContent = w.example || "";
  document.getElementById("back-word").textContent = w.word;
  document.getElementById("back-meaning").textContent = w.meaning;
  setFlipped(session.flipped);
  void flipInner.offsetWidth;  // apply the change right away
  flipInner.classList.remove("no-anim");
}

flipCard.addEventListener("click", () => {
  if (session) setFlipped(!session.flipped);
});

function answer(knewIt) {
  if (!session || !session.flipped) return;
  const id = session.ids[session.index];
  const firstTime = !session.seen[id];
  session.seen[id] = true;

  if (firstTime) {
    recordAnswer(id, knewIt);
    if (knewIt) session.known++;
    else session.unknown++;
  }
  if (!knewIt) session.ids.push(id);  // see it again before the round ends

  session.index++;
  session.flipped = false;
  renderReview();
  updateBadge();
  if (!reviewSession.hidden) flipCard.focus();
}

document.getElementById("btn-known").addEventListener("click", () => answer(true));
document.getElementById("btn-unknown").addEventListener("click", () => answer(false));

document.getElementById("review-empty-add").addEventListener("click", () => {
  showTab("add");
  wordInput.focus();
});

// ---------- Backup and restore ----------

const LAST_BACKUP_KEY = "vocab.lastBackup";

const backupMessage = document.getElementById("backup-message");
const backupLast = document.getElementById("backup-last");
const restoreFile = document.getElementById("restore-file");
const restoreChoice = document.getElementById("restore-choice");

function setBackupMessage(text, kind) {
  backupMessage.textContent = text;
  backupMessage.className = "message" + (kind ? " is-" + kind : "");
}

function plural(n, one, many) {
  return n + " " + (n === 1 ? one : many);
}

function todayStamp() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return d.getFullYear() + "-" + mm + "-" + dd;
}

function updateBackupInfo() {
  let last = null;
  try { last = localStorage.getItem(LAST_BACKUP_KEY); } catch (err) { /* ignore */ }
  backupLast.textContent = last
    ? "Last backup: " + new Date(last).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
    : "You haven't backed up yet.";
}

function downloadBackup() {
  const words = loadWords();
  restoreChoice.hidden = true;
  if (words.length === 0) {
    setBackupMessage("You have no words to back up yet.", "error");
    return;
  }

  const data = { app: "vocab-flashcards", version: 1, exportedAt: new Date().toISOString(), words: words };
  const filename = "my-vocabulary-" + todayStamp() + ".json";
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()); } catch (err) { /* ignore */ }
  updateBackupInfo();
  setBackupMessage("Backed up " + plural(words.length, "word", "words") + " to " + filename + ". Check your Downloads folder.", "ok");
}

// Turn one entry from a backup file into a safe word, or null if it can't be used
function cleanWord(raw) {
  if (!raw || typeof raw.word !== "string" || typeof raw.meaning !== "string") return null;
  const word = raw.word.trim();
  const meaning = raw.meaning.trim();
  if (!word || !meaning) return null;
  const validDate = (v) => typeof v === "string" && !isNaN(new Date(v).getTime());
  const nowIso = new Date().toISOString();
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : makeId(),
    language: typeof raw.language === "string" && raw.language ? raw.language : "en",
    word: word,
    meaning: meaning,
    example: typeof raw.example === "string" ? raw.example.trim() : "",
    box: Number.isInteger(raw.box) && raw.box >= 1 && raw.box <= INTERVALS.length ? raw.box : 1,
    nextReview: validDate(raw.nextReview) ? raw.nextReview : nowIso,
    createdAt: validDate(raw.createdAt) ? raw.createdAt : nowIso,
  };
}

function afterWordsChanged() {
  session = null;
  editingId = null;
  confirmingId = null;
  renderList();
  updateCount();
  updateBadge();
}

function addChoiceButton(parent, label, className, onClick) {
  const b = el("button", "btn " + className, label);
  b.type = "button";
  b.addEventListener("click", onClick);
  parent.appendChild(b);
  return b;
}

function showRestoreChoice(incoming, skipped) {
  const current = loadWords();
  const intro = "Found " + plural(incoming.length, "word", "words") + " in this file." +
    (skipped > 0 ? " " + plural(skipped, "entry", "entries") + " couldn't be read and will be skipped." : "") +
    (current.length > 0 ? " You have " + plural(current.length, "word", "words") + " now." : "");

  restoreChoice.textContent = "";
  restoreChoice.appendChild(el("p", "confirm-text", intro));
  const buttons = el("div", "choice-buttons");

  if (current.length === 0) {
    addChoiceButton(buttons, "Restore " + plural(incoming.length, "word", "words"), "btn-primary", () => {
      saveWords(incoming);
      finishRestore("Restored " + plural(incoming.length, "word", "words") + ".");
    });
  } else {
    addChoiceButton(buttons, "Add to my words", "btn-primary", () => {
      const have = new Set(current.map((w) => w.id));
      const fresh = incoming.filter((w) => !have.has(w.id));
      saveWords(current.concat(fresh));
      const already = incoming.length - fresh.length;
      finishRestore("Added " + plural(fresh.length, "word", "words") + ". " + already + " were already in your list.");
    });
    addChoiceButton(buttons, "Replace my words", "btn-danger", () => {
      saveWords(incoming);
      finishRestore("Replaced your words with " + plural(incoming.length, "word", "words") + " from the backup.");
    });
  }
  addChoiceButton(buttons, "Cancel", "btn-secondary", () => {
    restoreChoice.hidden = true;
    setBackupMessage("", "");
  });

  if (current.length > 0) {
    restoreChoice.appendChild(el("p", "choice-note",
      "Replace deletes your current " + plural(current.length, "word", "words") + " first. You can't undo this."));
  }
  restoreChoice.appendChild(buttons);
  restoreChoice.hidden = false;
  setBackupMessage("", "");
}

function finishRestore(message) {
  restoreChoice.hidden = true;
  afterWordsChanged();
  setBackupMessage(message, "ok");
}

async function readBackupFile(file) {
  restoreChoice.hidden = true;
  if (file.size > 10 * 1024 * 1024) {
    setBackupMessage("That file is too large to be a backup of your words.", "error");
    return;
  }
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch (err) {
    setBackupMessage("Couldn't read that file. Choose a backup file ending in .json.", "error");
    return;
  }

  const list = Array.isArray(data) ? data : data && Array.isArray(data.words) ? data.words : null;
  if (!list) {
    setBackupMessage("That file isn't a backup from this app. Choose a file made with Back up words.", "error");
    return;
  }

  const seen = new Set();
  const incoming = [];
  list.forEach((raw) => {
    const w = cleanWord(raw);
    if (w && !seen.has(w.id)) {
      seen.add(w.id);
      incoming.push(w);
    }
  });
  const skipped = list.length - incoming.length;

  if (incoming.length === 0) {
    setBackupMessage("That file has no words to restore.", "error");
    return;
  }
  showRestoreChoice(incoming, skipped);
}

document.getElementById("btn-backup").addEventListener("click", downloadBackup);
document.getElementById("btn-restore").addEventListener("click", () => restoreFile.click());
restoreFile.addEventListener("change", () => {
  const file = restoreFile.files[0];
  restoreFile.value = "";  // lets you choose the same file again later
  if (file) readBackupFile(file);
});

// ---------- Start ----------

// If the old testing tool left "pretend days" switched on, switch it off
try { localStorage.removeItem(OFFSET_KEY); } catch (err) { /* ignore */ }

updateCount();
updateBadge();
updateBackupInfo();

// ---------- Installable app and offline support ----------
// Only when the app is opened from a web address (like on your phone).
// Opening index.html by double-clicking on the Mac skips this, and still works.
if (location.protocol === "https:" || location.protocol === "http:") {
  const manifest = document.createElement("link");
  manifest.rel = "manifest";
  manifest.href = "manifest.webmanifest";
  document.head.appendChild(manifest);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch((err) => {
      console.warn("Offline support is not available:", err);
    });
  }
}
