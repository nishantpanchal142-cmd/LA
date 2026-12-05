const $ = id => document.getElementById(id);
const out = $("output"), statusEl = $("status"), lang = $("lang");
const params = new URLSearchParams(location.search);
const voiceWin = params.get("voice") === "1";
const targetTab = params.get("tab") ? Number(params.get("tab")) : null;

let current = { title: "", speak: [] };   // last generated content, used by Read aloud
let auto = "";                            // text we auto-filled from the page
let quiz = null;

const say = (msg, err) => { statusEl.textContent = msg; statusEl.className = err ? "error" : ""; };
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const btn = (label, fn, cls) => { const b = el("button", label, cls); b.onclick = fn; return b; };
const view = (title, node) => { out.hidden = false; out.replaceChildren(el("h2", title), node); };
const show = (title, node, speakItems = []) => { quiz = null; current = { title, speak: speakItems }; view(title, node); };

function list(items, ordered) {
  const l = document.createElement(ordered ? "ol" : "ul");
  items.forEach(t => l.append(el("li", t)));
  return l;
}

async function activeTab() {
  if (targetTab) return chrome.tabs.get(targetTab);
  return (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
}

// Text source: typed text, else page selection, else page body text.
async function getText() {
  const typed = $("input").value.trim();
  if (typed && typed !== auto) return typed;
  try {
    const tab = await activeTab();
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => (window.getSelection().toString().trim() || (document.querySelector("article, main") || document.body).innerText.slice(0, 20000))
    });
    if (result && result.trim()) { auto = result.trim(); $("input").value = auto; return auto; }
  } catch (e) { /* restricted page */ }
  return typed;
}

async function need() {
  const t = await getText();
  if (t.split(/\s+/).length < 25) { say("Add at least a few sentences (about 25 words) to work with.", true); return null; }
  say(""); return t;
}

/* ---------- Read aloud ---------- */
let speaking = false, speakId = 0;

function speak(items) {
  stopSpeech();
  if (!items.length) { say("Nothing to read yet. Generate a summary or questions first.", true); return; }
  const voices = speechSynthesis.getVoices(), pre = lang.value.slice(0, 2);
  const voice = voices.find(v => v.lang === lang.value) || voices.find(v => v.lang.startsWith(pre));
  const id = ++speakId; speaking = true; pauseMic();
  $("read").textContent = "Stop reading";
  items.forEach((t, i) => {
    const u = new SpeechSynthesisUtterance(t.replace(/_{3,}/g, "blank"));
    u.lang = lang.value; if (voice) u.voice = voice;
    if (i === items.length - 1) u.onend = u.onerror = () => { if (id === speakId) endSpeech(); };
    speechSynthesis.speak(u);
  });
}
function endSpeech() { speaking = false; $("read").textContent = "Read aloud"; resumeMic(); }
function stopSpeech() { speakId++; speechSynthesis.cancel(); if (speaking) endSpeech(); }

$("read").onclick = () => speaking ? stopSpeech() : speak(current.speak);

/* ---------- Actions ---------- */
const actions = {
  async summary() {
    const t = await need(); if (!t) return;
    const s = EE.summary(t);
    show("Summary", list(s), s);
  },

  async highlight() {
    const t = await need(); if (!t) return;
    const hl = EE.highlights(t), kw = EE.keywords(t, 8);
    const l = document.createElement("ul");
    hl.forEach(s => { const li = el("li"); li.append(el("mark", s)); l.append(li); });
    show("Key points", l, hl);
    try {
      const tab = await activeTab();
      const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: pageHighlight, args: [hl, kw] });
      say(result.count ? `Highlighted ${result.count} spot${result.count > 1 ? "s" : ""} on the page (${result.mode}).` : "Key points listed below. Nothing on this page matched.");
    } catch (e) { say("Key points listed below. This page does not allow highlighting (try a normal website).", true); }
  },

  async clear() {
    try {
      const tab = await activeTab();
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => { document.querySelectorAll("mark.examedge-hl").forEach(m => m.replaceWith(document.createTextNode(m.textContent))); document.body.normalize(); } });
      say("Highlights cleared.");
    } catch (e) { say("Cannot clear highlights on this page.", true); }
  },

  async qa() {
    const t = await need(); if (!t) return;
    const qs = EE.questions(t, $("qtype").value, 6);
    if (!qs.length) { say("Not enough material for that question type. Try more text or Mixed.", true); return; }
    const speakItems = qs.flatMap((x, i) => [`Question ${i + 1}. ${x.q}`, ...(x.options || []), `Answer: ${x.a}`]);
    show("Practice questions", qaNode(qs), speakItems);
  },

  async quiz() {
    const t = await need(); if (!t) return;
    const qs = EE.questions(t, $("qtype").value, 6);
    if (!qs.length) { say("Not enough material for that question type. Try more text or Mixed.", true); return; }
    startQuiz(qs);
  },

  async pdf() {
    const t = await need(); if (!t) return;
    const qs = EE.questions(t, "mixed", 8);
    const qLines = qs.flatMap((x, i) => [`Q${i + 1}. ${x.q}`, ...(x.options || []).map(o => "     " + o), `Answer: ${x.a}`]);
    const blob = makePDF("ExamEdge Study Notes", [
      { h: "Summary", items: EE.summary(t).map(s => "- " + s) },
      { h: "Key points", items: EE.highlights(t).map(s => "- " + s) },
      { h: "Practice questions", items: qLines }
    ]);
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "examedge-notes.pdf" });
    document.body.append(a); a.click(); a.remove(); say("Notes downloaded.");
  }
};
["summary", "highlight", "clear", "qa", "quiz", "pdf"].forEach(k => $(k).onclick = () => actions[k]());

function qaNode(qs) {
  const ol = document.createElement("ol");
  qs.forEach(x => {
    const li = el("li");
    li.append(el("div", x.q));
    if (x.options) { const u = el("ul", null, "opts"); x.options.forEach(o => { const o2 = el("li", o); o2.style.margin = 0; u.append(o2); }); li.append(u); }
    const d = el("details"); d.append(el("summary", "Show answer"), el("div", x.a)); li.append(d); ol.append(li);
  });
  return ol;
}

function pageHighlight(sentences, keywords) {
  document.querySelectorAll("mark.examedge-hl").forEach(m => { m.replaceWith(document.createTextNode(m.textContent)); });
  document.body.normalize();
  const nodes = [], w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT)$/.test(p.tagName)) return NodeFilter.FILTER_REJECT;
      return n.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    }
  });
  while (w.nextNode()) nodes.push(w.currentNode);
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const wrap = (node, re) => {
    const t = node.nodeValue; let m, last = 0, hit = false; const frag = document.createDocumentFragment();
    while ((m = re.exec(t))) {
      hit = true; frag.append(t.slice(last, m.index));
      const k = document.createElement("mark"); k.className = "examedge-hl";
      k.style.cssText = "background:#ffe066;color:#000;padding:0 2px;border-radius:3px";
      k.textContent = m[0]; frag.append(k); last = m.index + m[0].length;
    }
    if (hit) { frag.append(t.slice(last)); node.replaceWith(frag); }
    return hit ? 1 : 0;
  };
  const run = re => nodes.reduce((n, node) => n + (node.isConnected ? wrap(node, re) : 0), 0);
  let count = 0;
  if (sentences.length) count = run(new RegExp(sentences.map(s => esc(s).replace(/\s+/g, "\\s+")).join("|"), "gi"));
  let mode = "sentences";
  if (!count) { mode = "keywords"; count = run(new RegExp("\\b(" + keywords.map(esc).join("|") + ")\\b", "gi")); }
  return { count, mode };
}

/* ---------- Quiz mode ---------- */
function startQuiz(qs) { quiz = { qs, i: 0, score: 0, missed: [], h: {} }; say(""); renderQuiz(); }

function renderQuiz() {
  const s = quiz;
  if (s.i >= s.qs.length) return finishQuiz();
  const x = s.qs[s.i], box = el("div"), area = el("div", null, "qbtns");
  box.append(el("p", `Question ${s.i + 1} of ${s.qs.length}`, "meta"), el("p", x.q, "qtext"), area);
  let judged = false;
  const finish = ok => {
    if (judged) return; judged = true;
    if (ok) s.score++; else s.missed.push(x);
    s.h = { next: () => { s.i++; renderQuiz(); } };
    area.replaceChildren(el("p", ok ? "Correct." : "Not quite.", ok ? "good" : "bad"), el("p", "Answer: " + x.a), btn("Next question", s.h.next, "primary"));
    if (listening) speak([(ok ? "Correct. " : "Not quite. ") + "Answer: " + x.a]);
  };

  if (x.options) {
    s.h = { pick: L => { const o = x.options.find(o => o.startsWith(L.toUpperCase() + ".")); if (o) finish(o === x.a); } };
    x.options.forEach(o => area.append(btn(o, () => finish(o === x.a))));
  } else if (/^True or false/.test(x.q)) {
    s.h = { tf: v => finish(v === x.a.startsWith("True")) };
    const pair = el("div", null, "pair");
    pair.append(btn("True", () => s.h.tf(true)), btn("False", () => s.h.tf(false)));
    area.append(pair);
  } else {
    const reveal = () => {
      s.h = { got: () => finish(true), missed: () => finish(false) };
      const pair = el("div", null, "pair");
      pair.append(btn("Got it", s.h.got, "primary"), btn("Missed it", s.h.missed));
      area.replaceChildren(el("p", "Answer: " + x.a), pair);
      if (listening) speak(["Answer: " + x.a]);
    };
    s.h = { reveal };
    area.append(btn("Reveal answer", reveal, "primary"));
  }
  view("Quiz", box);
  if (listening) speak([x.q, ...(x.options || [])]);
}

function finishQuiz() {
  const s = quiz, pct = Math.round(100 * s.score / s.qs.length), box = el("div");
  box.append(el("p", `Score: ${s.score} of ${s.qs.length} (${pct}%)`, "score"), el("p", s.missed.length ? `${s.missed.length} to review.` : "Perfect run."));
  s.h = {};
  const row = el("div", null, "qbtns");
  if (s.missed.length) { s.h.retry = () => startQuiz(s.missed); row.append(btn("Retry missed", s.h.retry, "primary")); }
  row.append(btn("New quiz", () => { quiz = null; actions.quiz(); }));
  box.append(row); view("Quiz results", box);
  if (listening) speak([`You scored ${s.score} out of ${s.qs.length}.`]);
}

function quizVoice(t) {
  const h = quiz.h || {}, words = t.split(/\s+/).length;
  if (/\b(exit|end quiz|quit)\b/.test(t)) { quiz = null; stopSpeech(); out.hidden = true; say("Quiz ended."); return true; }
  const m = [
    [/\b(next|skip|continue)\b/, h.next],
    [/\b(retry|again)\b/, h.retry],
    [/(reveal|show answer|\banswer\b)/, h.reveal],
    [/(got it|correct|i know)/, h.got],
    [/(missed|wrong|don'?t know|didn'?t)/, h.missed],
    [/\btrue\b/, h.tf && (() => h.tf(true))],
    [/\bfalse\b/, h.tf && (() => h.tf(false))],
  ];
  for (const [re, fn] of m) if (fn && re.test(t)) { fn(); return true; }
  const L = t.match(/\b(?:option\s+)?([abcd])\b/);
  if (h.pick && L && words <= 3) { h.pick(L[1]); return true; }
  return false;
}

/* ---------- Voice commands ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recog = null, listening = false;

// English plus a few basic Hindi, Spanish and French words.
const CMD = [
  ["quiz", /(quiz|test me|क्विज|cuestionario|examen)/],
  ["clear", /(\bclear\b|साफ|borra|efface)/],
  ["highlight", /(highlight|हाइलाइट|resalt|surlign)/],
  ["summary", /(summar|सारांश|resumen|résumé|resume)/],
  ["qa", /(question|q and a|q&a|प्रश्न|pregunta)/],
  ["pdf", /(download|pdf|डाउनलोड|descarga|télécharg)/],
];

async function handleVoice(raw) {
  const t = raw.toLowerCase();
  say(`Heard: "${raw}"`);
  if (quiz && quizVoice(t)) return;
  if (/\b(stop|quiet|silence)\b|रुको|\bpara\b|arrête|arrete/.test(t)) { stopSpeech(); return; }
  const wantRead = /\b(read|speak|aloud)\b|पढ़|पढ|\blee\b|\blire\b/.test(t);
  const hit = CMD.find(([, re]) => re.test(t));
  if (hit) {
    await actions[hit[0]]();
    if (wantRead && ["summary", "highlight", "qa"].includes(hit[0])) speak(current.speak);
    return;
  }
  if (wantRead) {
    if (!current.speak.length) await actions.summary();
    speak(current.speak); return;
  }
  say(`Heard: "${raw}". Try "summary", "highlight", "questions", "quiz me" or "read it".`, true);
}

function setMicUI() {
  $("mic").classList.toggle("live", listening);
  $("mic-state").textContent = listening ? "Listening" : "Mic off";
  $("mic-toggle").textContent = listening ? "Pause mic" : "Start mic";
}

function startMic() {
  if (!SR) { say("Speech recognition is not available in this browser.", true); return; }
  recog = new SR(); recog.lang = lang.value; recog.continuous = true; recog.interimResults = false;
  recog.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) handleVoice(e.results[i][0].transcript.trim()); };
  recog.onerror = e => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") {
      listening = false; setMicUI();
      say("Microphone blocked. In Chrome, allow the microphone for ExamEdge (Settings, Privacy and security, Site settings, Microphone), then press Start mic.", true);
    }
  };
  recog.onend = () => { if (listening && !speaking) setTimeout(() => { try { recog.start(); } catch (e) { } }, 250); };
  listening = true; setMicUI();
  try { recog.start(); } catch (e) { }
}
function stopMic() { listening = false; try { recog && recog.stop(); } catch (e) { } setMicUI(); }
function pauseMic() { try { recog && recog.stop(); } catch (e) { } }       // keeps "listening" so it can resume
function resumeMic() { if (listening && recog) setTimeout(() => { try { recog.start(); } catch (e) { } }, 300); }

/* ---------- Language + voice window ---------- */
lang.value = localStorage.getItem("ee-lang") || "en-US";
if (!lang.value) lang.value = "en-US";
lang.onchange = () => {
  localStorage.setItem("ee-lang", lang.value);
  if (listening) { stopMic(); startMic(); }
};

$("voice").onclick = async () => {
  const tab = await activeTab();
  chrome.windows.create({ url: chrome.runtime.getURL(`popup.html?voice=1&tab=${tab.id}`), type: "popup", width: 440, height: 720 });
  window.close();
};
$("mic-toggle").onclick = () => listening ? stopMic() : startMic();

if (voiceWin) {
  document.body.classList.add("win");
  $("mic").hidden = false; $("voice").hidden = true;
  speechSynthesis.getVoices();
  startMic();
}
