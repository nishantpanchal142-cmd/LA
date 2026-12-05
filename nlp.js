// ExamEdge NLP: runs fully offline in the browser (extractive, frequency-based).
const EE = (() => {
  const STOP = new Set(("a an the and or but if then else of to in on at by for with about against between into through during before after above below from up down out off over under again further once here there when where why how all any both each few more most other some such no nor not only own same so than too very can will just should now is are was were be been being have has had do does did this that these those it its they them their we our you your he she his her i me my as also which who whom what while may might must could would shall using used use one two like many much").split(" "));

  const words = s => (s.toLowerCase().match(/[a-z][a-z'-]+/g) || []);
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function sentences(text) {
    const out = [];
    text.replace(/\r/g, "").split(/\n+/).forEach(line => {
      const m = line.match(/[^.!?]+[.!?]+(?:["')\]]+)?|[^.!?]+$/g) || [];
      m.forEach(s => { s = s.replace(/\s+/g, " ").trim(); if (s.length > 25 && words(s).length >= 5) out.push(s); });
    });
    return out;
  }

  function freq(text) {
    const f = {};
    words(text).forEach(w => { if (!STOP.has(w) && w.length > 2) f[w] = (f[w] || 0) + 1; });
    return f;
  }

  function keywords(text, n = 10) {
    const f = freq(text);
    return Object.keys(f).filter(w => w.length > 3).sort((a, b) => f[b] - f[a]).slice(0, n);
  }

  const DEF = /\b(is|are|refers to|means|is defined as|can be defined as|is called|is known as)\b/i;

  function rank(text) {
    const sents = sentences(text), f = freq(text);
    return sents.map((s, i) => {
      const w = words(s).filter(x => !STOP.has(x));
      let score = w.reduce((a, x) => a + (f[x] || 0), 0) / Math.sqrt(w.length || 1);
      if (i < 2) score *= 1.25;
      if (DEF.test(s)) score *= 1.2;
      if (/\d/.test(s)) score *= 1.1;
      if (words(s).length > 45) score *= 0.7;
      return { s, i, score };
    });
  }

  function top(text, n) {
    return rank(text).sort((a, b) => b.score - a.score).slice(0, n).sort((a, b) => a.i - b.i).map(x => x.s);
  }

  function summary(text) {
    const total = sentences(text).length;
    return top(text, Math.max(2, Math.min(8, Math.round(total * 0.25))));
  }

  function highlights(text) {
    const total = sentences(text).length;
    return top(text, Math.max(3, Math.min(10, Math.round(total * 0.3))));
  }

  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function pickTarget(sentence, f) {
    const c = words(sentence).filter(w => !STOP.has(w) && w.length > 4);
    if (!c.length) return null;
    return c.sort((a, b) => (f[b] || 0) - (f[a] || 0))[0];
  }
  const blank = (s, w) => s.replace(new RegExp("\\b" + esc(w) + "\\b", "i"), "_____");

  function questions(text, type, count = 6) {
    const f = freq(text), kws = keywords(text, 30);
    const pool = top(text, Math.max(count * 2, 6));
    const types = type === "mixed" ? ["short", "blank", "mcq", "tf"] : [type];
    const qs = []; let t = 0;
    for (const s of pool) {
      if (qs.length >= count) break;
      let kind = types[t++ % types.length];
      const d = s.match(/^(?:the\s+)?([\w'-]+(?:\s+[\w'-]+){0,4}?)\s+(is|are|refers to|means|is called|is known as)\s+(.{15,})$/i);
      const target = pickTarget(s, f);
      if (kind === "short") {
        if (d && !/^(it|this|that|these|those|there|they)$/i.test(d[1])) {
          const verb = /^are$/i.test(d[2]) ? "are" : "is";
          qs.push({ q: `What ${verb} ${d[1]}?`, a: s });
        } else if (target) { qs.push({ q: `Explain the role of "${target}" in this context.`, a: s }); }
        continue;
      }
      if (!target) continue;
      if (kind === "mcq") {
        const dist = shuffle(kws.filter(k => k !== target && !s.toLowerCase().includes(k))).slice(0, 3);
        if (dist.length < 3) kind = "blank";
        else {
          const opts = shuffle([target, ...dist]), L = "ABCD";
          qs.push({ q: blank(s, target), options: opts.map((o, i) => `${L[i]}. ${o}`), a: `${L[opts.indexOf(target)]}. ${target}` });
          continue;
        }
      }
      if (kind === "blank") { qs.push({ q: blank(s, target), a: target }); continue; }
      if (kind === "tf") {
        const alt = shuffle(kws.filter(k => k !== target && !s.toLowerCase().includes(k)))[0];
        if (qs.length % 2 && alt) qs.push({ q: "True or false: " + s.replace(new RegExp("\\b" + esc(target) + "\\b", "i"), alt), a: "False. Original: " + s });
        else qs.push({ q: "True or false: " + s, a: "True" });
      }
    }
    return qs;
  }

  return { sentences, keywords, summary, highlights, questions, esc };
})();
if (typeof module !== "undefined") module.exports = EE;
