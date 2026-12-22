import { LESSONS } from "./lessons.js";
import { CONVERSATIONS } from "./conversations.js";
import { getLatestHandLandmarks, initCamera, recordLandmarks, stopCamera } from "./camera.js";
import { createLocalTutor } from "./tutor.mjs";

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shuffle = (a) => [...a].sort(() => Math.random() - 0.5);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

async function post(url, body) {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `Something went wrong (${r.status}).`);
  return data;
}

/* ---------- progress ---------- */
let xp = load("xp", 0);
let streak = load("streak", { days: 0, last: "" });
const day = (offset = 0) => new Date(Date.now() - offset * 864e5).toISOString().slice(0, 10);

function addXp(n) {
  xp += n; save("xp", xp);
  if (streak.last !== day()) {
    streak = { days: streak.last === day(1) ? streak.days + 1 : 1, last: day() };
    save("streak", streak);
  }
  renderProgress();
}
function renderProgress() {
  $("#level").textContent = `Level ${Math.floor(xp / 50) + 1}`;
  $("#xptext").textContent = `${xp} XP`;
  $("#xpfill").style.width = `${(xp % 50) * 2}%`;
  $("#streak").textContent = `🔥 ${streak.days}`;
}

/* ---------- tabs ---------- */
const tabs = document.querySelectorAll("nav button");
tabs.forEach((b) => b.addEventListener("click", () => {
  tabs.forEach((x) => x.classList.toggle("active", x === b));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === b.dataset.tab));
  if (b.dataset.tab !== "practice") {
    typingRunning = false;
    stopCamera();
  }
  if (b.dataset.tab === "quiz") nextQuestion();
}));
const openTab = (name) => document.querySelector(`nav [data-tab="${name}"]`).click();

/* ---------- learn ---------- */
function mediaEl(lesson) {
  const wrap = document.createElement("div");
  wrap.className = "media";
  const i = document.createElement("img");
  i.src = lesson.media;
  i.alt = `ISL sign for ${lesson.word}`;
  i.loading = "lazy";
  i.onerror = () => { wrap.replaceChildren("Sign media could not be loaded."); wrap.classList.add("fallback"); };
  wrap.append(i);
  return wrap;
}

const chartDescriptions = {
  alphabet: "Tap a letter to study its ISL fingerspelling handshape.",
  numbers: "Source clips cover 0–21, 30, 50, 60, 70, and 100. The available material does not show every number from 10 to 100, so missing signs are not guessed.",
  phrases: "These are individual dictionary entries. “I / Me”, “Love”, and “You” are separate signs, not a verified combined “I love you” phrase.",
};
const chartButtons = document.querySelectorAll(".chart-tabs [data-chart]");
const chartGrid = $("#chartGrid");
const chartDescription = $("#chartDescription");
const lessonDialog = $("#lessonDialog");
const viewerMedia = $("#viewerMedia");
let activeChart = "alphabet";
let viewerLessons = [];
let viewerIndex = 0;

function renderChart() {
  const lessons = LESSONS.filter((lesson) => lesson.chart === activeChart);
  chartGrid.replaceChildren();
  chartDescription.textContent = chartDescriptions[activeChart];

  lessons.forEach((lesson, index) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "sign-tile";
    tile.setAttribute("aria-label", `Learn the ISL sign for ${lesson.word}`);

    const preview = document.createElement("span");
    preview.className = "sign-preview";
    const image = document.createElement("img");
    image.src = lesson.media;
    image.alt = "";
    image.loading = "lazy";
    image.onerror = () => { preview.replaceChildren("Sign media unavailable"); preview.classList.add("fallback"); };
    preview.append(image);

    const label = document.createElement("span");
    label.className = "sign-label";
    label.textContent = lesson.word;
    tile.append(preview, label);
    tile.addEventListener("click", () => openLesson(index, lessons));
    chartGrid.append(tile);
  });
}

function updateLessonViewer() {
  const lesson = viewerLessons[viewerIndex];
  const image = document.createElement("img");
  image.src = lesson.media;
  image.alt = `Animated ISL sign for ${lesson.word}`;
  viewerMedia.replaceChildren(image);
  $("#viewerCategory").textContent = lesson.category;
  $("#viewerTitle").textContent = lesson.word;
  $("#viewerTip").textContent = lesson.tip;
  $("#viewerPosition").textContent = `${viewerIndex + 1} of ${viewerLessons.length}`;
  const source = $("#viewerSource");
  source.href = lesson.sourceUrl;
  source.textContent = lesson.sourceLabel;
}

function openLesson(index, lessons) {
  viewerLessons = lessons;
  viewerIndex = index;
  updateLessonViewer();
  lessonDialog.showModal();
}

function moveLesson(direction) {
  viewerIndex = (viewerIndex + direction + viewerLessons.length) % viewerLessons.length;
  updateLessonViewer();
}

chartButtons.forEach((button) => button.addEventListener("click", () => {
  activeChart = button.dataset.chart;
  chartButtons.forEach((tab) => tab.setAttribute("aria-pressed", String(tab === button)));
  renderChart();
}));
$("#closeViewer").addEventListener("click", () => lessonDialog.close());
$("#previousSign").addEventListener("click", () => moveLesson(-1));
$("#nextSign").addEventListener("click", () => moveLesson(1));
lessonDialog.addEventListener("click", (event) => {
  if (event.target === lessonDialog) lessonDialog.close();
});
lessonDialog.addEventListener("close", () => viewerMedia.replaceChildren());
document.addEventListener("keydown", (event) => {
  if (!lessonDialog.open) return;
  if (event.key === "Escape") { event.preventDefault(); lessonDialog.close(); return; }
  if (event.key === "ArrowLeft") { event.preventDefault(); moveLesson(-1); }
  if (event.key === "ArrowRight") { event.preventDefault(); moveLesson(1); }
});

/* ---------- guided conversations ---------- */
const conversationModules = $("#conversationModules");
const conversationStage = $("#conversationStage");
const conversationProgressKey = "conversationProgress";
const completedConversations = new Set(load(conversationProgressKey, []));
let activeConversation = null;
let conversationTurnIndex = 0;

function lessonById(id) {
  return LESSONS.find((lesson) => lesson.id === id);
}

function renderConversationModules() {
  conversationModules.replaceChildren();
  $("#courseProgress").textContent =
    `${completedConversations.size} of ${CONVERSATIONS.length} conversations completed`;

  CONVERSATIONS.forEach((conversation, index) => {
    const unlocked = index === 0 || CONVERSATIONS
      .slice(0, index)
      .every((previous) => completedConversations.has(previous.id));
    const completed = completedConversations.has(conversation.id);
    const button = document.createElement("button");
    button.type = "button";
    button.className = "conversation-card";
    button.disabled = !unlocked;
    button.setAttribute("aria-label", `${completed ? "Replay" : "Start"} ${conversation.title}`);

    const level = document.createElement("span");
    level.className = "conversation-level";
    level.textContent = completed ? "Completed" : conversation.level;
    const title = document.createElement("strong");
    title.textContent = conversation.title;
    const summary = document.createElement("span");
    summary.textContent = unlocked ? conversation.summary : "Complete the previous conversation to unlock this one.";
    button.append(level, title, summary);
    button.addEventListener("click", () => startConversation(conversation));
    conversationModules.append(button);
  });
}

function startConversation(conversation) {
  activeConversation = conversation;
  conversationTurnIndex = 0;
  renderConversationTurn();
}

function renderCourseSign(lesson) {
  const media = mediaEl(lesson);
  media.classList.add("course-sign");
  return media;
}

function renderNameSpelling(container) {
  const section = document.createElement("section");
  section.className = "name-spelling";
  const label = document.createElement("label");
  label.htmlFor = "nameToSpell";
  label.textContent = "Optional: practise fingerspelling your first name";
  const row = document.createElement("div");
  row.className = "name-spelling-row";
  const input = document.createElement("input");
  input.id = "nameToSpell";
  input.type = "text";
  input.autocomplete = "given-name";
  input.maxLength = 16;
  input.placeholder = "Type a name (up to 16 letters)";
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Show handshapes";
  const cards = document.createElement("div");
  cards.className = "spelling-cards";
  const note = document.createElement("p");
  note.className = "spelling-note";
  note.textContent = "The name is only used on this page. These are fingerspelled letters, not a personal name sign.";

  button.addEventListener("click", () => {
    const lettersToShow = input.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 16);
    cards.replaceChildren();
    if (!lettersToShow) {
      note.textContent = "Enter a name using A–Z letters to see its fingerspelling cards.";
      return;
    }

    for (const letter of lettersToShow) {
      const lesson = lessonById(`letter-${letter.toLowerCase()}`);
      if (!lesson) continue;
      const card = document.createElement("figure");
      card.className = "spelling-card";
      const image = document.createElement("img");
      image.src = lesson.media;
      image.alt = `ISL fingerspelling handshape for ${letter}`;
      const caption = document.createElement("figcaption");
      caption.textContent = letter;
      card.append(image, caption);
      cards.append(card);
    }
    note.textContent = `Fingerspell the letters in order: ${[...lettersToShow].join(" · ")}.`;
  });

  row.append(input, button);
  section.append(label, row, cards, note);
  container.append(section);
}

function renderConversationTurn() {
  const conversation = activeConversation;
  const turn = conversation.turns[conversationTurnIndex];
  conversationStage.replaceChildren();

  const heading = document.createElement("p");
  heading.className = "conversation-turn-count";
  heading.textContent = `${conversation.title} · Turn ${conversationTurnIndex + 1} of ${conversation.turns.length}`;
  conversationStage.append(heading);

  if (turn.partnerSign) {
    const partnerLesson = lessonById(turn.partnerSign);
    const partner = document.createElement("div");
    partner.className = "conversation-partner";
    const partnerLabel = document.createElement("p");
    partnerLabel.className = "conversation-role";
    partnerLabel.textContent = "Your conversation partner signs:";
    const phrase = document.createElement("strong");
    phrase.textContent = partnerLesson.word;
    partner.append(partnerLabel, phrase, renderCourseSign(partnerLesson));
    const source = document.createElement("a");
    source.className = "course-source";
    source.href = partnerLesson.sourceUrl;
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    source.textContent = partnerLesson.sourceLabel;
    partner.append(source);
    conversationStage.append(partner);
  } else {
    const situation = document.createElement("p");
    situation.className = "conversation-role";
    situation.textContent = "Imagine this situation:";
    conversationStage.append(situation);
  }

  const question = document.createElement("h3");
  question.className = "conversation-prompt";
  question.textContent = turn.prompt;
  const options = document.createElement("div");
  options.className = "conversation-options";
  turn.options.forEach((optionId) => {
    const lesson = lessonById(optionId);
    const answer = document.createElement("button");
    answer.type = "button";
    answer.className = "course-answer";
    answer.textContent = lesson.word;
    answer.addEventListener("click", () => checkConversationAnswer(answer, options, turn, lesson));
    options.append(answer);
  });
  conversationStage.append(question, options);
}

function checkConversationAnswer(selected, options, turn, selectedLesson) {
  const correctLesson = lessonById(turn.correct);
  const correct = selectedLesson.id === turn.correct;
  options.querySelectorAll("button").forEach((button) => {
    button.disabled = true;
    if (button.textContent === correctLesson.word) button.classList.add("right");
  });
  selected.classList.add(correct ? "right" : "wrong");

  const feedback = document.createElement("div");
  feedback.className = "conversation-feedback";
  const message = document.createElement("p");
  message.textContent = correct
    ? turn.feedback
    : `Not quite for this moment. The sourced phrase to try is “${correctLesson.word}”. Watch it, then have another go.`;
  feedback.append(message, renderCourseSign(correctLesson));
  const source = document.createElement("a");
  source.className = "course-source";
  source.href = correctLesson.sourceUrl;
  source.target = "_blank";
  source.rel = "noopener noreferrer";
  source.textContent = correctLesson.sourceLabel;
  feedback.append(source);

  if (correct && turn.spellName) renderNameSpelling(feedback);

  const action = document.createElement("button");
  action.type = "button";
  action.className = "conversation-next";
  if (correct) {
    action.textContent = conversationTurnIndex + 1 < activeConversation.turns.length
      ? "Next turn →"
      : "Finish conversation";
    action.addEventListener("click", advanceConversation);
  } else {
    action.textContent = "Try again";
    action.addEventListener("click", renderConversationTurn);
  }
  feedback.append(action);
  conversationStage.append(feedback);
}

function advanceConversation() {
  conversationTurnIndex += 1;
  if (conversationTurnIndex < activeConversation.turns.length) {
    renderConversationTurn();
    return;
  }

  const finished = activeConversation;
  const firstCompletion = !completedConversations.has(finished.id);
  completedConversations.add(finished.id);
  save(conversationProgressKey, [...completedConversations]);
  activeConversation = null;
  renderConversationModules();
  conversationStage.replaceChildren();
  const message = document.createElement("h3");
  message.textContent = `Conversation complete: ${finished.title}`;
  const summary = document.createElement("p");
  summary.textContent = "Nice work. Replay the signs any time, or continue to the next conversation.";
  conversationStage.append(message, summary);
  if (firstCompletion) addXp(10);

  const nextConversation = CONVERSATIONS.find((conversation, index) =>
    !completedConversations.has(conversation.id)
    && CONVERSATIONS.slice(0, index).every((previous) => completedConversations.has(previous.id))
  );
  if (nextConversation) {
    const next = document.createElement("button");
    next.type = "button";
    next.className = "conversation-next";
    next.textContent = `Start next: ${nextConversation.title}`;
    next.addEventListener("click", () => startConversation(nextConversation));
    conversationStage.append(next);
  }
}

renderConversationModules();

/* ---------- practice ---------- */
const select = $("#target");
LESSONS.forEach((l) => select.append(new Option(l.word, l.id)));
let busy = false;

async function checkLocalModel() {
  const out = $("#result");
  try {
    const response = await fetch("/api/model-status");
    const status = await response.json().catch(() => ({}));
    if (!response.ok || typeof status.available !== "boolean") {
      throw new Error(status.error || `Couldn't check the local model (${response.status}).`);
    }
    out.textContent = status.available
      ? "A local sign model is ready. Pick a sign and start the camera to practise."
      : "Camera tracking works, but sign checking needs a trained local model.";
    return status.available;
  } catch (error) {
    out.textContent = error.message || "Couldn't check the local sign model.";
    return false;
  }
}

const localModelReady = checkLocalModel();

$("#start").addEventListener("click", async () => {
  if (busy) return;
  busy = true;
  $("#start").disabled = true;
  const lesson = LESSONS.find((l) => l.id === select.value);
  const out = $("#result"), count = $("#count");
  out.replaceChildren("Starting the camera…");
  try {
    await initCamera($("#video"), $("#overlay"), {
      onStatus: (message) => { out.textContent = message; },
      onError: (error) => { out.textContent = error.message; },
    });
    if (!await localModelReady) {
      count.textContent = "";
      out.textContent = "Camera tracking is active. This deployment has no vocabulary-sign model, so it cannot identify signs in this practice yet. A–Z fingerspelling is available in Gesture typing.";
      return;
    }
    for (let n = 3; n > 0; n--) { count.textContent = n; await sleep(800); }
    count.textContent = "Sign now!";
    const frames = await recordLandmarks(3000);
    count.textContent = "";
    out.replaceChildren("Checking hand landmarks with the local sign model…");
    await showResult(lesson, await post("/api/predict", { frames }));
  } catch (e) {
    count.textContent = "";
    out.replaceChildren(e.name === "NotAllowedError"
      ? "The camera is blocked. Allow camera access in your browser, then try again."
      : e.message);
  } finally {
    busy = false;
    $("#start").disabled = false;
  }
});

async function showResult(lesson, res) {
  const out = $("#result");
  if (!res.top.length) {
    out.replaceChildren(res.note || "I couldn't identify that sign. Try again with your hands clearly in view.");
    return;
  }
  const best = res.top[0];
  const pct = Math.round(best.confidence * 100);
  const ok = best.label.toLowerCase() === lesson.word.toLowerCase() && best.confidence >= 0.4;
  const head = document.createElement("h3");
  head.textContent = ok
    ? `That looks like ${lesson.word}! 🎉`
    : `The local model guessed “${best.label}” (${pct}% experimental score)`;
  const tip = document.createElement("p");
  tip.textContent = res.note || "This experimental guess may be wrong. Check the sign with a trusted ISL source.";
  out.replaceChildren(head, tip);
  addXp(ok ? 10 : 2);
}

/* ---------- fingerspelling input ---------- */
const gestureText = $("#gestureText");
const typingStatus = $("#typingStatus");
const typingStart = $("#typingStart");
const typingStop = $("#typingStop");
let typingRunning = false;

async function checkLetterModel() {
  try {
    const response = await fetch("/api/letter-model-status");
    const status = await response.json().catch(() => ({}));
    if (!response.ok || typeof status.available !== "boolean") {
      throw new Error(status.error || `Couldn't check the local letter model (${response.status}).`);
    }
    const labels = new Set(Array.isArray(status.classes) ? status.classes : []);
    const hasAlphabet = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].every((letter) => labels.has(letter));
    if (!status.available || !hasAlphabet) {
      typingStatus.textContent = "Letter typing needs a validated local A–Z model. The camera will not guess letters without one.";
      return false;
    }
    const metrics = [];
    if (Number.isFinite(status.test_accuracy)) {
      metrics.push(`${Math.round(status.test_accuracy * 100)}% overall test accuracy`);
    }
    if (Number.isFinite(status.test_accepted_precision) && Number.isFinite(status.test_coverage)) {
      metrics.push(`${Math.round(status.test_accepted_precision * 100)}% correctness on ${Math.round(status.test_coverage * 100)}% of high-confidence test samples`);
    }
    const evaluation = metrics.length ? ` Dataset test: ${metrics.join("; ")}.` : "";
    typingStatus.textContent = `Local A–Z model ready.${evaluation} Hold each letter steady, then lift your hand to type the next.`;
    return true;
  } catch (error) {
    typingStatus.textContent = error.message || "Couldn't check the local letter model.";
    return false;
  }
}

const letterModelReady = checkLetterModel();

letterModelReady.then((ready) => {
  typingStart.disabled = !ready;
});

function replaceGestureText(text) {
  const hasTextFocus = document.activeElement === gestureText;
  const start = hasTextFocus ? gestureText.selectionStart : gestureText.value.length;
  const end = hasTextFocus ? gestureText.selectionEnd : gestureText.value.length;
  const remaining = gestureText.maxLength - (gestureText.value.length - (end - start));
  if (text.length > remaining) {
    typingStatus.textContent = "The text box is full. Clear or edit it to keep typing.";
    return false;
  }
  gestureText.setRangeText(text, start, end, "end");
  return true;
}

function deleteGestureText() {
  const hasTextFocus = document.activeElement === gestureText;
  let start = hasTextFocus ? gestureText.selectionStart : gestureText.value.length;
  let end = hasTextFocus ? gestureText.selectionEnd : gestureText.value.length;
  if (start === end && start > 0) start -= 1;
  gestureText.setRangeText("", start, end, "end");
}

async function runGestureTyping() {
  let candidate = "";
  let stableFrames = 0;
  let missingFrames = 0;
  let waitingForRelease = false;

  while (typingRunning) {
    const hands = getLatestHandLandmarks();
    if (!hands.length) {
      missingFrames += 1;
      if (missingFrames >= 2) {
        candidate = "";
        stableFrames = 0;
        if (waitingForRelease) typingStatus.textContent = "Ready for the next letter.";
        waitingForRelease = false;
      }
      await sleep(250);
      continue;
    }

    missingFrames = 0;
    try {
      const prediction = await post("/api/predict-letter", { hands });
      if (waitingForRelease) {
        typingStatus.textContent = "Letter entered. Lift your hand briefly before showing the next one.";
      } else if (!prediction.accepted) {
        candidate = "";
        stableFrames = 0;
        typingStatus.textContent = "Not confident yet. Hold one alphabet handshape clearly in view.";
      } else {
        if (prediction.letter === candidate) stableFrames += 1;
        else {
          candidate = prediction.letter;
          stableFrames = 1;
        }
        if (stableFrames >= 3) {
          if (replaceGestureText(candidate)) {
            waitingForRelease = true;
            typingStatus.textContent = `Typed ${candidate}. Lift your hand briefly before the next letter.`;
          } else {
            waitingForRelease = true;
          }
        } else {
          typingStatus.textContent = `Steady… recognizing ${candidate}.`;
        }
      }
    } catch (error) {
      typingStatus.textContent = error.message || "Local letter recognition failed.";
      typingRunning = false;
      break;
    }
    await sleep(250);
  }
}

typingStart.addEventListener("click", async () => {
  if (typingRunning) return;
  if (busy) {
    typingStatus.textContent = "Finish the current sign practice before starting gesture typing.";
    return;
  }
  typingStart.disabled = true;
  try {
    if (!await letterModelReady) return;
    typingStatus.textContent = "Starting the camera…";
    await initCamera($("#video"), $("#overlay"), {
      onStatus: (message) => { typingStatus.textContent = message; },
      onError: (error) => { typingStatus.textContent = error.message; },
    });
    typingRunning = true;
    typingStop.disabled = false;
    typingStatus.textContent = "Show one ISL alphabet handshape and hold it steady.";
    await runGestureTyping();
  } catch (error) {
    typingStatus.textContent = error.name === "NotAllowedError"
      ? "The camera is blocked. Allow camera access, then try again."
      : error.message || "Could not start gesture typing.";
  } finally {
    typingRunning = false;
    stopCamera();
    typingStop.disabled = true;
    typingStart.disabled = !await letterModelReady;
  }
});

typingStop.addEventListener("click", () => {
  typingRunning = false;
  typingStatus.textContent = "Gesture typing stopped.";
});
$("#typingSpace").addEventListener("click", () => replaceGestureText(" "));
$("#typingBackspace").addEventListener("click", deleteGestureText);
$("#typingClear").addEventListener("click", () => {
  gestureText.value = "";
  typingStatus.textContent = "Text cleared.";
});

/* ---------- quiz ---------- */
function nextQuestion() {
  const box = $("#quizbox");
  if (LESSONS.length < 2) { box.textContent = "Add at least two lessons to play the quiz."; return; }
  const q = shuffle(LESSONS)[0];
  const options = shuffle([q, ...shuffle(LESSONS.filter((l) => l !== q)).slice(0, 3)]);
  const prompt = document.createElement("h2"); prompt.textContent = "Which word is this sign?";
  const grid = document.createElement("div"); grid.className = "options";
  const next = document.createElement("button"); next.textContent = "Next sign"; next.hidden = true; next.onclick = nextQuestion;
  options.forEach((o) => {
    const b = document.createElement("button");
    b.textContent = o.word;
    b.onclick = () => {
      grid.querySelectorAll("button").forEach((x) => (x.disabled = true));
      b.classList.add(o === q ? "right" : "wrong");
      if (o === q) addXp(5);
      else [...grid.children].find((x) => x.textContent === q.word).classList.add("right");
      next.hidden = false;
    };
    grid.append(b);
  });
  box.replaceChildren(mediaEl(q), prompt, grid, next);
}

/* ---------- tutor chat ---------- */
const localTutor = createLocalTutor(LESSONS, CONVERSATIONS);
function bubble(who, text) {
  const el = document.createElement("div");
  el.className = `bubble ${who}`; el.textContent = text;
  $("#chat").append(el); el.scrollIntoView({ block: "end" });
  return el;
}
$("#chatform").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = $("#chatinput"), text = input.value.trim();
  if (!text) return;
  input.value = "";
  bubble("me", text);
  const wait = bubble("bot", "…");
  const answer = localTutor.reply(text);
  wait.textContent = answer.text;
  if (answer.sourceUrl) {
    const source = document.createElement("a");
    source.href = answer.sourceUrl;
    source.target = "_blank";
    source.rel = "noopener noreferrer";
    source.textContent = `Source: ${answer.sourceLabel}`;
    wait.append(document.createElement("br"), source);
  }
});

bubble("bot", "Hi! I'm SignPal’s local tutor. I match your questions to the lessons and conversation examples included here. Your chat stays in this browser; I won’t invent signs. Ask about an A–Z letter, a phrase, or one of the guided conversations.");
renderChart();
renderProgress();
