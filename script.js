(function () {
  const FONT = "https://cdn.jsdelivr.net/gh/akzhy/Vara@master/fonts/Satisfy/SatisfySL.json";
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Floating hearts (fewer on small screens) ---------- */
  const heartsBox = document.getElementById("hearts");
  const heartCount = window.innerWidth < 640 ? 10 : 16;
  for (let i = 0; i < heartCount; i++) {
    const h = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    h.setAttribute("viewBox", "0 0 24 24");
    h.innerHTML = '<use href="#heart"/>';
    h.classList.add("fh");
    if (i % 3 === 0) h.style.color = "#e9b6c9";
    const size = 10 + Math.random() * 18;
    h.style.width = h.style.height = size + "px";
    h.style.left = Math.random() * 100 + "%";
    h.style.animationDuration = 14 + Math.random() * 16 + "s";
    h.style.animationDelay = -Math.random() * 25 + "s";
    heartsBox.appendChild(h);
  }

  /* ---------- Scroll reveal ---------- */
  const revealIO = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("in"); revealIO.unobserve(e.target); }
    });
  }, { threshold: 0.12, rootMargin: "0px 0px -5% 0px" });
  document.querySelectorAll(".reveal").forEach((el) => revealIO.observe(el));

  /* ---------- Handwriting helpers ---------- */
  const SMOOTH_PEN = true;   // set to false to go back to Vara's own line-by-line playback (the original behaviour)
  const START_DELAY = 500;   // ms between the text coming into view and the pen touching down

  function enableFallback(el) { el.classList.remove("pending"); el.classList.add("no-vara", "in"); }

  function wrap(text, max) {
    const lines = []; let cur = "";
    text.split(" ").forEach((w) => {
      if ((cur + " " + w).trim().length > max) { lines.push(cur); cur = w; }
      else cur = (cur + " " + w).trim();
    });
    if (cur) lines.push(cur);
    return lines;
  }

  /* Vara draws the pen strokes (hidden, in the background). Once they exist we play them
     back ourselves on ONE continuous clock, at one constant pen speed, so the writing flows
     with no gaps or speed changes between letters and lines. Playback starts START_DELAY ms
     after the reader actually reaches the spot. If anything about Vara looks unexpected
     we fall back to the plain CSS writing effect. */
  function makeWriter(container, texts, props, height) {
    container.style.height = height + "px";
    container.classList.add("pending");
    const totalDur = texts.reduce((s, t) => s + t.duration, 0);
    let state = "building", wanted = false, delayDone = false, started = false, doneCb = null, strokes = [];

    function finish() { if (doneCb) doneCb(); }

    function start() {
      if (started || !wanted || !delayDone || state === "building") return;
      started = true;
      if (state === "classic") {
        container.classList.remove("pending");
        try {
          new Vara("#" + container.id, FONT, texts, Object.assign({}, props, { autoAnimation: true, queued: true }));
        } catch (err) { enableFallback(container); }
        setTimeout(() => { if (!container.querySelector("svg path")) enableFallback(container); }, 4000);
        setTimeout(finish, totalDur * 1.05);
        return;
      }
      if (state === "fallback") { enableFallback(container); setTimeout(finish, 600); return; }
      play();
    }

    function fail() {
      if (state !== "building") return;
      state = "fallback";
      const svg = container.querySelector("svg");
      if (svg) svg.remove();
      start();
    }

    /* One constant pen speed for the whole text. The pen's travel between strokes (to the next
       letter, an i-dot, a t-bar, the next line) is timed at that same speed, so tiny strokes
       never flash by and the hand never pauses or rushes. */
    function build(paths) {
      const info = paths.map((p) => {
        let L = 0, a = null, b = null;
        try { L = p.getTotalLength(); a = p.getPointAtLength(0); b = p.getPointAtLength(L); } catch (e) {}
        return { p: p, L: L, a: a, b: b, gap: 0, s: 0, d: 1 };
      });
      if (!info.length) return false;
      const totalL = info.reduce((sum, o) => sum + o.L, 0) || 1;
      const cap = totalL / info.length;   // a pen move never costs more than one average stroke (keeps line returns brief)
      info.forEach((o, i) => {
        const prev = info[i - 1];
        if (prev && prev.b && o.a) o.gap = Math.min(cap, Math.hypot(o.a.x - prev.b.x, o.a.y - prev.b.y));
      });
      const speed = (totalL + info.reduce((sum, o) => sum + o.gap, 0)) / totalDur;   // px per ms
      let t = 0;
      info.forEach((o) => {
        o.p.style.transition = "none";      // make sure nothing from Vara eases/lags our updates
        o.p.style.animation = "none";
        o.p.style.opacity = 1;
        o.p.style.visibility = "hidden";    // hidden until its turn, so no stray round-cap dots
        t += o.gap / speed;
        o.s = t;
        if (o.L > 0.5) {
          o.p.style.strokeDasharray = o.L + " " + o.L;
          o.p.style.strokeDashoffset = o.L;
          o.d = o.L / speed;
        }
        t += o.d;
      });
      strokes = info;
      return true;
    }

    /* A single requestAnimationFrame loop drives every stroke off one clock. The clock only moves
       forward by a frame at a time (capped), so if the browser hiccups the pen simply carries on
       from where it was instead of pausing and then rushing to catch up. */
    function play() {
      const n = strokes.length;
      let i = 0, last = null, clock = 0;
      function frame(now) {
        if (last !== null) clock += Math.min(now - last, 50);
        last = now;
        const t = clock;
        while (i < n && t >= strokes[i].s + strokes[i].d) {
          const o = strokes[i++];
          o.p.style.visibility = "visible";
          o.p.style.strokeDashoffset = 0;
        }
        for (let j = i; j < n && strokes[j].s <= t; j++) {
          const o = strokes[j];
          o.p.style.visibility = "visible";
          if (o.L > 0.5) o.p.style.strokeDashoffset = o.L * (1 - (t - o.s) / o.d);
        }
        if (i < n) requestAnimationFrame(frame); else finish();
      }
      requestAnimationFrame(frame);
    }

    function settle() {
      let ok = false;
      try { ok = build(Array.from(container.querySelectorAll("svg path"))); } catch (e) { ok = false; }
      if (!ok) { fail(); return; }
      container.classList.remove("pending");
      state = "ready";
      start();
    }

    if (typeof Vara === "undefined" || reduceMotion) { state = "fallback"; }
    else if (!SMOOTH_PEN) { state = "classic"; }
    else {
      try {
        // draw once, very quickly, just to get Vara to build the stroke paths
        new Vara("#" + container.id, FONT,
          texts.map((t) => Object.assign({}, t, { duration: 1, delay: 0 })),
          Object.assign({}, props, { autoAnimation: true, queued: true }));
        const t0 = Date.now(); let last = -1, stable = 0;
        const poll = setInterval(() => {
          const n = container.querySelectorAll("svg path").length;
          stable = (n > 0 && n === last) ? stable + 1 : 0; last = n;
          if (stable >= 6) { clearInterval(poll); settle(); }
          else if (Date.now() - t0 > 6000) { clearInterval(poll); fail(); }
        }, 40);
      } catch (err) { state = "fallback"; }
    }

    return {
      reach: function (cb) {
        wanted = true; doneCb = cb || null;
        setTimeout(() => { delayDone = true; start(); }, START_DELAY);
      }
    };
  }

  function whenSeen(el, cb, margin) {
    const io = new IntersectionObserver((es) => {
      if (es[0].isIntersecting) { io.disconnect(); cb(); }
    }, { threshold: 0.01, rootMargin: margin || "0px" });
    io.observe(el);
  }

  /* ---------- Count-up rings (since November 13, 2026, local time) ---------- */
  const START = new Date(2026, 10, 13, 0, 0, 0);
  const CIRC = 2 * Math.PI * 44;
  const DAY = 86400000;
  const U = {};
  [["mo", "tMonths", "month"], ["d", "tDays", "day"], ["w", "tWeeks", "week"]].forEach(([k, id, word]) => {
    const bar = document.getElementById(id + "R");
    bar.style.strokeDasharray = CIRC;
    bar.style.strokeDashoffset = CIRC;
    U[k] = { num: document.getElementById(id), label: document.getElementById(id + "L"), bar: bar, word: word };
  });
  function setU(k, n, frac) {
    const u = U[k], txt = String(n);
    if (u.num.textContent !== txt) {
      u.num.textContent = txt;
      u.label.textContent = u.word + (n === 1 ? "" : "s");
    }
    u.bar.style.strokeDashoffset = CIRC * (1 - Math.min(1, Math.max(0, frac)));
  }
  function tick() {
    const now = new Date();
    const ms = Math.max(0, now - START);
    // whole calendar months since Nov 13, and how far through the current one
    let mo = (now.getFullYear() - 2026) * 12 + (now.getMonth() - 10);
    if (new Date(2026, 10 + mo, 13) > now) mo--;
    mo = Math.max(0, mo);
    const m0 = new Date(2026, 10 + mo, 13), m1 = new Date(2026, 11 + mo, 13);
    setU("mo", mo, (now - m0) / (m1 - m0));
    setU("d", Math.floor(ms / DAY), (ms % DAY) / DAY);
    setU("w", Math.floor(ms / (7 * DAY)), (ms % (7 * DAY)) / (7 * DAY));
  }
  tick();
  setInterval(tick, 1000);

  /* ---------- Hero title: starts half a second after it is on screen ---------- */
  const hero = document.getElementById("heroHand");
  const heroSize = Math.max(32, Math.min(86, hero.clientWidth / 9));
  hero.insertAdjacentHTML("beforeend",
    '<div class="fb" aria-hidden="true" style="color:#f6efe0;text-align:center;font-size:' + heroSize * 0.8 + 'px"><span style="--i:0">Happy One Month,</span><span style="--i:1">Grace</span></div>');
  const heroWriter = makeWriter(hero, [
    { text: "Happy One Month,", fontSize: heroSize, y: 0, fromCurrentPosition: { y: false }, duration: 2600 },
    { text: "Grace", fontSize: heroSize * 1.45, y: heroSize * 1.2, fromCurrentPosition: { y: false }, duration: 2000 }
  ], { strokeWidth: 1.6, color: "#f6efe0", textAlign: "center" }, heroSize * 3.1);
  whenSeen(hero, () => heroWriter.reach());

  /* ---------- Poem: starts half a second after the note's spot scrolls into view ---------- */
  const paragraphs = [
    "Grace, I used to think that you wouldn't want anything to do with me, and that I should move on.",
    "But when we actually started to connect, I could feel something different, something I hadn't felt, something I loved. You changed my life, Grace, and now I can't imagine it without you.",
    "May there be infinite more days, weeks, months, and years to come like this, with us, together.",
    "I love you, Grace."
  ];
  const poem = document.getElementById("poemHand");
  const heart = document.getElementById("poemHeart");

  const w = poem.clientWidth || 300;
  const fs = Math.max(15, Math.min(28, w / 17));
  const maxChars = Math.max(18, Math.floor(w / (fs * 0.47)));
  const lineGap = fs * 1.7;
  const paraGap = fs * 0.8;

  const texts = [], fbHtml = [];
  let y = 0, idx = 0;
  paragraphs.forEach((p, pi) => {
    const isLast = pi === paragraphs.length - 1;
    const size = isLast ? fs * 1.3 : fs;
    wrap(p, isLast ? 99 : maxChars).forEach((line, li) => {
      const dur = Math.max(900, line.length * 55);
      texts.push({ text: line, y: y, fontSize: size, fromCurrentPosition: { y: false }, duration: dur });
      fbHtml.push('<span style="--i:' + idx++ + '"' + (li === 0 && pi > 0 ? ' class="gap"' : '') + '>' + line + '</span>');
      y += lineGap;
    });
    y += paraGap;
  });
  poem.querySelector(".fb").innerHTML = fbHtml.join("");

  const poemWriter = makeWriter(poem, texts, { strokeWidth: 1.3, color: "#1f3563", textAlign: "center" }, y + fs);
  whenSeen(poem, () => poemWriter.reach(() => setTimeout(() => heart.classList.add("done"), reduceMotion ? 0 : 250)), "0px 0px -10% 0px");
})();
