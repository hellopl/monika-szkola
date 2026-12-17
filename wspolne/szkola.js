/* Monika szkoła – wspólny silnik ćwiczeń.
 *
 * Każde ćwiczenie to strona, która wywołuje Szkola.start({...}) z samymi danymi.
 * Dostępne części (każda opcjonalna, pokazują się jako zakładki w tej kolejności):
 *
 *   zasada:   "<html>"                         – wyjaśnienie reguły (zakładka „Zasada”)
 *   dyktando: { zdania:[...], kawalki:[[...]], podpowiedzi:{wyraz:"..."} }
 *   quiz:     { tytul:"Brakujące litery", pytania:[...] }
 *   sciaga:   "<html>"                         – ściąga z regułami
 *
 * Pytanie quizu ma jedną z postaci:
 *   { zdanie:"Mały wół idzie.", wyraz:"w_ł", odp:"ó", opcje:["ó","u"], zasada:"wół – woły" }
 *   { wyraz:"w_ł", odp:"ó", opcje:["ó","u"] }            – sam wyraz z luką
 *   { pytanie:"Litera <b>a</b> to…", odp:"samogłoska", opcje:["samogłoska","spółgłoska"], powiedz:"a" }
 * Szczegóły: CLAUDE.md w katalogu głównym repozytorium.
 */
(function(){
"use strict";
const $ = (s, r=document) => r.querySelector(s);
// Fisher–Yates shuffle; returns a new array.
const shuffle = a => { a=[...a]; for(let i=a.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; };
const esc = s => String(s).replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const KEY = "szkola:" + location.pathname + ":";
const store = {
  get(k,d){ try{ const v = localStorage.getItem(KEY+k); return v===null?d:JSON.parse(v);}catch(e){return d;} },
  set(k,v){ try{ localStorage.setItem(KEY+k, JSON.stringify(v)); }catch(e){} }
};

/* ---------- czytanie na głos ---------- */
const hasTTS = "speechSynthesis" in window;
let plVoice = null, voicesKnown = false;
const voiceListeners = [];
function loadVoices(){
  if(!hasTTS) return;
  const vs = speechSynthesis.getVoices();
  voicesKnown = vs.length > 0;
  plVoice = vs.find(v => /^pl/i.test(v.lang)) || null;
  voiceListeners.forEach(f => f());
}
if (hasTTS){ loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
function voiceProblem(){
  if(!hasTTS) return "Ta przeglądarka nie umie czytać na głos.";
  if(voicesKnown && !plVoice) return "To urządzenie nie ma polskiego głosu.";
  return "";
}
/* Zamienia znaki interpunkcyjne na słowa, tak jak dyktuje nauczyciel. */
function spoken(t){
  return t.replace(/\s*,\s*/g, ", przecinek, ")
          .replace(/\.\s*$/, ", kropka.")
          .replace(/\?\s*$/, ", znak zapytania.")
          .replace(/!\s*$/, ", wykrzyknik.");
}
function speak(parts, rate=0.8){
  if(!hasTTS) return;
  speechSynthesis.cancel();
  (Array.isArray(parts)?parts:[parts]).forEach(t => {
    const u = new SpeechSynthesisUtterance(t);
    u.lang = "pl-PL"; if (plVoice) u.voice = plVoice; u.rate = rate;
    speechSynthesis.speak(u);
  });
}

/* ---------- porównywanie tekstu ---------- */
function alignSeq(a, b, sub){
  const n=a.length, m=b.length, D=[];
  for(let i=0;i<=n;i++){ D[i]=[]; for(let j=0;j<=m;j++){
    D[i][j] = !i ? j*10 : !j ? i*10 : Math.min(D[i-1][j]+10, D[i][j-1]+10, D[i-1][j-1]+sub(a[i-1],b[j-1]));
  }}
  const ops=[]; let i=n, j=m;
  while(i>0||j>0){
    if(i>0&&j>0&&D[i][j]===D[i-1][j-1]+sub(a[i-1],b[j-1])){ ops.push({t:"m",i:i-1,j:j-1}); i--; j--; }
    else if(i>0&&D[i][j]===D[i-1][j]+10){ ops.push({t:"d",i:i-1}); i--; }
    else { ops.push({t:"i",j:j-1}); j--; }
  }
  return ops.reverse();
}
const PUNCT = /[.,!?;:„”"«»()–-]/g;
const bare = w => w.toLowerCase().replace(PUNCT,"");
const tail = w => (w.match(/[.,!?;:]+$/)||[""])[0];
function lev(a,b){ const A=[...a],B=[...b]; return alignSeq(A,B,(x,y)=>x===y?0:10).reduce((s,o)=>s+(o.t==="m"&&A[o.i]===B[o.j]?0:1),0); }
function wordCost(x,y){
  const a=bare(x), b=bare(y); if(a===b) return 0;
  const d = lev(a,b)/Math.max(a.length,b.length,1);
  return d > .6 ? 25 : 2 + Math.round(d*14);
}
function markLetters(correct, typed){
  const c=[...correct], t=[...typed]; const bad = new Set();
  for(const o of alignSeq(c,t,(x,y)=>x===y?0:10)){
    if(o.t==="d" || (o.t==="m" && c[o.i]!==t[o.j])) bad.add(o.i);
    if(o.t==="i") bad.add(Math.min(o.j, c.length-1));
  }
  return c.map((ch,i)=> bad.has(i) ? `<mark>${esc(ch)}</mark>` : esc(ch)).join("");
}
const PUNCT_NAME = {".":"kropkę", ",":"przecinek", "?":"znak zapytania", "!":"wykrzyknik", ":":"dwukropek", ";":"średnik"};

/* ---------- polskie litery ---------- */
function polishKeys(box, ta){
  let shift = false;
  const L = "ąćęłńóśźż";
  const draw = () => {
    box.innerHTML = [...L].map(c => { const x = shift?c.toUpperCase():c; return `<button type="button" class="key" data-c="${x}">${x}</button>`; }).join("")
      + `<button type="button" class="key shift" data-shift="1" aria-pressed="${shift}">⇧ wielkie</button>`;
  };
  box.addEventListener("pointerdown", e => { if (e.target.closest(".key")) e.preventDefault(); });
  box.addEventListener("click", e => {
    const k = e.target.closest(".key"); if(!k) return;
    if (k.dataset.shift){ shift = !shift; draw(); return; }
    const s = ta.selectionStart ?? ta.value.length, en = ta.selectionEnd ?? s;
    ta.value = ta.value.slice(0,s) + k.dataset.c + ta.value.slice(en);
    ta.selectionStart = ta.selectionEnd = s + k.dataset.c.length; ta.focus();
    if (shift){ shift = false; draw(); }
  });
  draw();
}

function autoChunks(s){
  const w = s.split(/\s+/), out = [];
  for(let i=0;i<w.length;){ const left=w.length-i; const n = left===4?2:Math.min(3,left); out.push(w.slice(i,i+n).join(" ")); i+=n; }
  return out;
}
function quizWordFull(q){ return q.wyraz ? q.wyraz.replace("_", q.odp) : ""; }

/* ---------- zakładka: dyktando ---------- */
function buildDyktando(pane, cfg, hints){
  const Z = cfg.zdania;
  const CH = Z.map((z,i) => (cfg.kawalki && cfg.kawalki[i]) || autoChunks(z));
  let cur = 0, chunkPos = 0;
  let stars = store.get("stars", Z.map(()=>false));
  pane.innerHTML = `
    <div class="picker" aria-label="Wybierz zdanie"></div>
    <div class="note" data-r="note" hidden></div>
    <div class="row">
      <button class="btn primary" data-r="play">▶ Posłuchaj</button>
      <button class="btn" data-r="slow">Wolniej</button>
      <button class="btn" data-r="chunk">Po kawałku</button>
    </div>
    <div class="row"><button class="btn dashed" data-r="revealBtn">Pokaż zdanie (dla rodzica)</button></div>
    <div class="reveal" data-r="reveal" hidden></div>
    <div><label class="label" for="answer">Napisz zdanie</label>
      <textarea id="answer" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Tu pisz…"></textarea></div>
    <div class="keys" aria-label="Polskie litery"></div>
    <div class="row">
      <button class="btn primary" data-r="check">Sprawdź</button>
      <button class="btn" data-r="clear">Wyczyść</button>
      <button class="btn" data-r="next" hidden>Następne zdanie →</button>
    </div>
    <div class="result" data-r="result" aria-live="polite" hidden></div>`;
  const r = n => pane.querySelector(`[data-r="${n}"]`);
  const ta = $("#answer", pane), picker = $(".picker", pane);
  polishKeys($(".keys", pane), ta);

  const showNote = () => { const p = voiceProblem(); r("note").hidden = !p;
    r("note").textContent = p + " Rodzic może przeczytać zdanie na głos: kliknij „Pokaż zdanie (dla rodzica)”."; };
  voiceListeners.push(showNote); showNote();

  const drawPicker = () => { picker.innerHTML = Z.map((_,i)=>
    `<button class="pick" data-i="${i}" aria-current="${i===cur}" aria-label="Zdanie ${i+1}">${i+1}${stars[i]?'<span class="st">★</span>':""}</button>`).join(""); };
  const chunkLabel = () => { r("chunk").textContent = `Po kawałku (${chunkPos % CH[cur].length + 1}/${CH[cur].length})`; };
  const select = i => { cur=i; chunkPos=0; ta.value=""; r("result").hidden=true; r("next").hidden=true; r("reveal").textContent=Z[i]; chunkLabel(); drawPicker(); };
  picker.addEventListener("click", e => { const b=e.target.closest(".pick"); if(b) select(+b.dataset.i); });

  r("play").onclick = () => speak([spoken(Z[cur])], 0.8);
  r("slow").onclick = () => speak(CH[cur].map(spoken), 0.55);
  r("chunk").onclick = () => { const i = chunkPos % CH[cur].length; speak([spoken(CH[cur][i])], 0.6); chunkPos++; chunkLabel(); };
  r("revealBtn").onclick = () => { const v=r("reveal"); v.hidden=!v.hidden; r("revealBtn").textContent = v.hidden?"Pokaż zdanie (dla rodzica)":"Ukryj zdanie"; };
  r("clear").onclick = () => { ta.value=""; r("result").hidden=true; ta.focus(); };
  r("next").onclick = () => { select((cur+1)%Z.length); r("play").focus(); };
  r("check").onclick = () => {
    const res = r("result"), typed = ta.value.trim();
    res.hidden = false;
    if(!typed){ res.innerHTML = `<div class="verdict meh">Najpierw posłuchaj i napisz zdanie.</div>`; return; }
    const exp = Z[cur].split(/\s+/), got = typed.split(/\s+/);
    let errors=0, small=0; const tips=new Set(), html=[];
    for(const o of alignSeq(exp, got, wordCost)){
      if(o.t==="m"){
        const e=exp[o.i], g=got[o.j];
        if(e===g){ html.push(`<span class="w ok">${esc(e)}</span>`); continue; }
        if(bare(e)===bare(g)){
          small++;
          if(e.replace(PUNCT,"")!==g.replace(PUNCT,"")) tips.add(o.i===0 ? "Zdanie zaczynamy <b>wielką literą</b>." : "Sprawdź, czy ten wyraz piszemy <b>wielką</b> czy <b>małą literą</b>.");
          const te=tail(e), tg=tail(g);
          if(te!==tg) tips.add(te ? `Po wyrazie <b>${esc(bare(e))}</b> postaw ${PUNCT_NAME[te[0]]||"znak „"+esc(te)+"”"}.` : `Po wyrazie <b>${esc(bare(e))}</b> nie ma znaku interpunkcyjnego.`);
          html.push(`<span class="w warn"><span>${markLetters(e,g)}</span><span class="typed">${esc(g)}</span></span>`);
          continue;
        }
        errors++;
        if(tail(e) && tail(e)!==tail(g)) tips.add(`Po wyrazie <b>${esc(bare(e))}</b> postaw ${PUNCT_NAME[tail(e)[0]]||"znak „"+esc(tail(e))+"”"}.`);
        (hints[bare(e)]||[]).forEach(h=>tips.add(`<b>${esc(bare(e))}</b>: ${esc(h)}`));
        html.push(`<span class="w bad"><span>${markLetters(e,g)}</span><span class="typed">${esc(g)}</span></span>`);
      } else if(o.t==="d"){
        errors++; html.push(`<span class="w bad">${esc(exp[o.i])}<span class="typed missing">brakuje</span></span>`);
      } else {
        errors++; html.push(`<span class="w extra">${esc(got[o.j])}</span>`);
      }
    }
    let verdict;
    if(!errors && !small){ verdict=`<div class="verdict good">★ Bezbłędnie! Brawo!</div>`; stars[cur]=true; store.set("stars",stars); drawPicker(); }
    else if(!errors) verdict=`<div class="verdict meh">Prawie idealnie! Popraw tylko drobiazg.</div>`;
    else verdict=`<div class="verdict meh">Błędów: ${errors}${small?` (i drobiazgów: ${small})`:""}. Zobacz, co poprawić:</div>`;
    res.innerHTML = verdict + `<div class="words">${html.join("")}</div>` +
      (tips.size?`<div><div class="label">Zapamiętaj</div><ul class="tips">${[...tips].map(t=>`<li>${t}</li>`).join("")}</ul></div>`:"");
    r("next").hidden = false;
  };
  select(0);
}

/* ---------- zakładka: quiz ---------- */
function buildQuiz(pane, cfg){
  const P = cfg.pytania;
  let queue=[], done=0, mistakes=0, answered=false;
  pane.innerHTML = `
    <div class="row between"><span class="label" data-r="count"></span><span class="label" data-r="score"></span></div>
    <div class="bar"><i data-r="bar"></i></div>
    <div data-r="body" style="display:grid;gap:18px"></div>`;
  const r = n => pane.querySelector(`[data-r="${n}"]`);

  const prompt = (q, fill, cls) => {
    if(q.wyraz){
      const hole = `<span class="hole ${cls||""}">${fill?esc(fill):"&nbsp;"}</span>`;
      const word = `<span class="q-word">${esc(q.wyraz).replace("_", hole)}</span>`;
      const full = quizWordFull(q);
      if(q.zdanie && q.zdanie.includes(full)){ const i=q.zdanie.indexOf(full); return esc(q.zdanie.slice(0,i))+word+esc(q.zdanie.slice(i+full.length)); }
      return (q.pytanie ? q.pytanie+"<br>" : "") + word;
    }
    return q.pytanie + (fill ? ` <span class="hole ${cls||""}">${esc(fill)}</span>` : "");
  };
  const start = () => { queue = P.map((_,i)=>i); if(cfg.mieszaj!==false) queue = shuffle(queue); done=0; mistakes=0; draw(); };
  const stats = () => { r("count").textContent=`Zrobione: ${done} / ${P.length}`; r("score").textContent=`Pomyłki: ${mistakes}`; r("bar").style.width=(done/P.length*100)+"%"; };
  const draw = () => {
    stats();
    const body = r("body");
    if(!queue.length){
      body.innerHTML = `<div class="verdict good" style="font-size:26px">${mistakes?"Wszystko zrobione!":"★ Wszystko dobrze za pierwszym razem!"}</div>
        <div>Pomyłek po drodze: <b>${mistakes}</b></div>
        <div class="row"><button class="btn primary" data-r="again">Jeszcze raz</button></div>`;
      r("again").onclick = start; r("again").focus(); return;
    }
    const q = P[queue[0]]; answered=false;
    body.innerHTML = `<div class="label">${esc(q.polecenie || cfg.polecenie || "Wybierz dobrą odpowiedź")}</div>
      <div class="q-text" data-r="q">${prompt(q)}</div>
      <div class="opts">${(cfg.mieszajOpcje===false ? q.opcje : shuffle(q.opcje)).map(o=>`<button class="opt" data-o="${esc(o)}">${esc(o)}</button>`).join("")}</div>
      <div class="feedback" data-r="fb" aria-live="polite"></div>
      <div class="row"><button class="btn primary" data-r="next" hidden>Dalej →</button></div>`;
    body.querySelectorAll(".opt").forEach(b => b.onclick = () => answer(b,q));
    r("next").onclick = draw;
  };
  const answer = (btn, q) => {
    if(answered) return;
    const fb = r("fb");
    if(btn.dataset.o === q.odp){
      answered=true; btn.classList.add("ok");
      if(q.wyraz) r("q").innerHTML = prompt(q, q.odp, "ok");
      fb.className="feedback ok"; fb.textContent = "Dobrze!" + (q.zasada ? " " + q.zasada : "");
      const say = q.powiedz || quizWordFull(q); if(say) speak([say], 0.8);
      // pytanie z pomyłką wraca na koniec kolejki; liczymy je dopiero, gdy już nie wróci
      queue.shift(); if(!queue.includes(P.indexOf(q))) done++; stats();
      r("next").hidden=false; r("next").focus();
    } else {
      if(!btn.classList.contains("bad")) mistakes++;
      btn.classList.add("bad"); btn.classList.remove("shake"); void btn.offsetWidth; btn.classList.add("shake");
      if(q.wyraz) r("q").innerHTML = prompt(q, btn.dataset.o, "bad");
      fb.className="feedback bad"; fb.textContent = "Spróbuj jeszcze raz." + (q.zasada ? " Podpowiedź: " + q.zasada : "");
      if(!queue.slice(1).includes(queue[0])) queue.push(queue[0]);
      stats();
    }
  };
  start();
}

/* ---------- strona ---------- */
function highlight(s, re){ return esc(s).replace(re, m=>`<span class="hl">${m}</span>`); }

function start(cfg){
  const app = document.getElementById("app");
  const hints = {};
  for(const q of (cfg.quiz && cfg.quiz.pytania) || []) if(q.wyraz && q.zasada){ (hints[quizWordFull(q).toLowerCase()] ||= []).push(q.zasada); }
  for(const [w,h] of Object.entries((cfg.dyktando && cfg.dyktando.podpowiedzi) || {})) (hints[w.toLowerCase()] ||= []).push(h);

  const tabs = [];
  if(cfg.zasada) tabs.push(["zasada","Zasada"]);
  if(cfg.dyktando) tabs.push(["dyktando","Dyktando"]);
  if(cfg.quiz) tabs.push(["quiz", cfg.quiz.tytul || "Ćwiczenie"]);
  if(cfg.sciaga || cfg.dyktando) tabs.push(["sciaga","Ściąga"]);

  app.innerHTML = `
    <a class="back" href="${esc(cfg.powrot || "../../")}">← Wszystkie ćwiczenia</a>
    <header class="top"><h1>${esc(cfg.tytul)}</h1>${cfg.podtytul?`<span class="sub">${esc(cfg.podtytul)}</span>`:""}</header>
    ${tabs.length>1?`<div class="tabs" role="tablist">${tabs.map(([k,n])=>`<button class="tab" role="tab" data-tab="${k}">${esc(n)}</button>`).join("")}</div>`:""}
    ${tabs.map(([k])=>`<section class="card" data-pane="${k}"></section>`).join("")}`;
  const pane = k => app.querySelector(`[data-pane="${k}"]`);

  if(cfg.zasada) pane("zasada").innerHTML = `<div class="prose">${cfg.zasada}</div>`;
  if(cfg.dyktando) buildDyktando(pane("dyktando"), cfg.dyktando, hints);
  if(cfg.quiz) buildQuiz(pane("quiz"), cfg.quiz);
  if(cfg.sciaga || cfg.dyktando){
    let h = "";
    if(cfg.dyktando){
      const re = new RegExp(cfg.dyktando.wyroznij || "[óÓłŁżŻźŹąęćĆśŚńŃ]|rz|Rz|ch|Ch", "g");
      h += `<div><div class="label">Zdania z dyktanda</div><ol class="sent-list">${cfg.dyktando.zdania.map(s=>`<li>${highlight(s,re)}</li>`).join("")}</ol>
        <div class="row" style="margin-top:10px"><button class="btn" data-r="playAll">▶ Posłuchaj całego dyktanda</button></div></div>`;
    }
    h += cfg.sciaga || "";
    pane("sciaga").innerHTML = h;
    const pa = pane("sciaga").querySelector('[data-r="playAll"]');
    if(pa) pa.onclick = () => speak(cfg.dyktando.zdania.map(spoken), 0.75);
  }

  const show = k => {
    app.querySelectorAll(".tab").forEach(b => b.setAttribute("aria-selected", b.dataset.tab===k));
    app.querySelectorAll("[data-pane]").forEach(p => p.hidden = p.dataset.pane!==k);
    if(hasTTS) speechSynthesis.cancel();
    store.set("tab", k);
  };
  app.querySelectorAll(".tab").forEach(b => b.onclick = () => show(b.dataset.tab));
  const saved = store.get("tab", null);
  show(tabs.some(t=>t[0]===saved) ? saved : tabs[0][0]);
}

/* ---------- katalog na stronie głównej ---------- */
const KATEGORIE = [
  ["dyktanda","Dyktanda"],
  ["ortografia","Ortografia: ó/u, rz/ż, ch/h"],
  ["gramatyka","Gramatyka: głoski, sylaby, części mowy"],
  ["interpunkcja","Interpunkcja: kropki, przecinki"],
  ["czytanie","Czytanie"],
  ["matematyka","Matematyka"],
  ["inne","Inne"]
];
function katalog(el, lista){
  const by = {};
  for(const c of lista) (by[c.kategoria] ||= []).push(c);
  const known = KATEGORIE.map(k=>k[0]);
  const extra = Object.keys(by).filter(k=>!known.includes(k)).map(k=>[k,k]);
  el.innerHTML = [...KATEGORIE, ...extra].filter(([k])=>by[k]).map(([k,n]) => `
    <section class="kat"><h2>${esc(n)}</h2><ul>${by[k].sort((a,b)=>(b.data||"").localeCompare(a.data||"")).map(c=>`
      <li><a href="${esc(c.sciezka)}">${esc(c.tytul)}<small>${esc([c.opis, c.klasa?("klasa "+c.klasa):"", c.data].filter(Boolean).join(" · "))}</small></a></li>`).join("")}
    </ul></section>`).join("") || "<p>Na razie nie ma ćwiczeń.</p>";
}

window.Szkola = { start, speak, katalog };
})();
