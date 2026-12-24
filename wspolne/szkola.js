/* Monika szkoła – shared exercise engine.
 *
 * An exercise is a page that calls Szkola.start({...}) with data only. Optional parts, shown as tabs in this order:
 *
 *   zasada:   "<html>"                         – explanation of the rule
 *   dyktando: { zdania:[...], kawalki:[[...]], podpowiedzi:{word:"..."} }   – also creates the pen-and-paper tab
 *   quiz:     { tytul:"Brakujące litery", pytania:[...] }
 *   gra:      { pytania:[...], final:"<html>" } – a game: every answer hangs a toy on the Christmas tree
 *   sciaga:   "<html>"                         – cheat sheet
 *
 * A quiz question is one of:
 *   { zdanie:"Mały wół idzie.", wyraz:"w_ł", odp:"ó", opcje:["ó","u"], zasada:"wół – woły" }
 *   { wyraz:"w_ł", odp:"ó", opcje:["ó","u"] }            – a word with a gap, no sentence
 *   { pytanie:"Litera <b>a</b> to…", odp:"samogłoska", opcje:["samogłoska","spółgłoska"], powiedz:"a" }
 *
 * Practised words land in the garden (localStorage) and come back in powtorka/ after growing intervals.
 * Details and the reasons behind the design: CLAUDE.md in the repository root.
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

/* ---------- reading aloud ---------- */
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
/* Turns punctuation into words, the way a teacher dictates. */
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

/* ---------- text comparison ---------- */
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
const strip = w => w.replace(PUNCT,"");         // keeps the case: names must never be shown in lower case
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

/* ---------- Polish letter keys ---------- */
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
const plural = (n, one, few, many) => n===1 ? one : (n%10>=2 && n%10<=4 && (n%100<12 || n%100>14)) ? few : many;

/* ---------- garden: spaced repetition shared by all exercises ----------
 * One card per word (or per missed question). box = growth stage 0–5; a card grows only when it is recalled
 * on or after its due day, so cramming the same day changes nothing. A mistake costs two stages, once a day. */
const GARDEN_KEY = "szkola:ogrod";
const INTERVAL = [1, 1, 3, 7, 14, 30];          // days until the next review, by box
const STAGES = ["nasionko","kiełek","listki","pąk","kwiat","złoty kwiat"];
const TOP = INTERVAL.length - 1;
const day = (shift=0) => { const d = new Date(); d.setDate(d.getDate()+shift);
  return [d.getFullYear(), String(d.getMonth()+1).padStart(2,"0"), String(d.getDate()).padStart(2,"0")].join("-"); };
const daysTo = iso => Math.round((new Date(iso+"T12:00") - new Date(day()+"T12:00")) / 864e5);
const wordId = w => "w:" + bare(w);
const garden = {
  load(){ try{ const g = JSON.parse(localStorage.getItem(GARDEN_KEY)); if(g && g.cards) return {cards:g.cards, days:g.days||[]}; }catch(e){} return {cards:{}, days:[]}; },
  edit(fn){ const g = garden.load(), out = fn(g.cards);
    if(!g.days.includes(day())) g.days = [...g.days, day()].slice(-60);
    try{ localStorage.setItem(GARDEN_KEY, JSON.stringify(g)); }catch(e){}
    return out; },
  /* Correct answer. A new card is created only when `data` is given. Returns true when the plant grew. */
  hit(id, data){ return garden.edit(cards => {
    const c = cards[id];
    if(!c){ if(data) cards[id] = {...data, box:2, due:day(INTERVAL[2]), bad:0}; return false; }
    if(data) Object.assign(c, data);
    if(c.due > day()) return false;
    const grew = c.box < TOP; c.box = Math.min(c.box+1, TOP); c.due = day(INTERVAL[c.box]); return grew;
  }); },
  miss(id, data){ garden.edit(cards => {
    const c = cards[id] ||= {...data, box:0, bad:0};
    if(data) Object.assign(c, data);
    if(c.lastMiss !== day()){ c.box = Math.max(0, c.box-2); c.bad++; c.lastMiss = day(); }
    c.due = day(1);
  }); },
  /* Answered with help: neither grows nor shrinks, comes back tomorrow. */
  defer(id){ garden.edit(cards => { if(cards[id]) cards[id].due = day(1); }); },
  due(g){ return Object.entries(g.cards).filter(([,c]) => c.due <= day()).sort(([,a],[,b]) => a.box-b.box || a.due.localeCompare(b.due)).map(([id]) => id); }
};
const HUES = [340, 265, 205, 20, 300];
function plant(box, seed=""){
  const hue = HUES[[...seed].reduce((n,ch)=>n+ch.codePointAt(0),0) % HUES.length];
  const petal = box===TOP ? "var(--star)" : `hsl(${hue} 65% 62%)`, top = [0,36,24,17,16,16][box];
  const leaf = (y, dir, k) => `<path class="leaf" d="M24 ${y}q${dir*k} ${-k} ${dir*2*k} ${-.6*k}q${-dir*k} ${1.1*k} ${-dir*2*k} ${.6*k}z"/>`;
  let g = '<ellipse class="soil" cx="24" cy="52" rx="15" ry="4.5"/>';
  if(box===0) g += '<ellipse class="seed" cx="24" cy="46" rx="4" ry="5.5"/>';
  else {
    g += `<path class="stem" d="M24 51V${top}"/>`;
    g += box===1 ? leaf(38,1,6)+leaf(38,-1,6) : leaf(45,1,8)+leaf(41,-1,8);
    if(box===2) g += leaf(28,1,6)+leaf(28,-1,6);
    if(box===3) g += `<ellipse cx="24" cy="15" rx="5.5" ry="8" fill="${petal}"/><path class="leaf" d="M18 17q6 10 12 0q-1 8-6 8t-6-8z"/>`;
    if(box>=4) g += [0,60,120,180,240,300].map(a=>`<circle cx="24" cy="8" r="5.6" fill="${petal}" transform="rotate(${a} 24 16)"/>`).join("")
      + `<circle cx="24" cy="16" r="5" fill="${box===TOP?"#8a5a1c":"#ffd75e"}"/>`;
  }
  return `<svg class="plant" viewBox="0 0 48 58" aria-hidden="true">${g}</svg>`;
}
function weekDots(days){
  const back = (new Date().getDay()+6) % 7;      // days since Monday
  return `<div class="week" aria-label="Dni nauki w tym tygodniu">${["pn","wt","śr","cz","pt","so","nd"].map((n,i) => {
    const on = days.includes(day(i-back)); return `<span class="${on?"on":""}${i===back?" now":""}">${n}${on?'<span class="sr"> – nauka</span>':""}</span>`; }).join("")}</div>`;
}

/* ---------- tab: dictation ---------- */
function buildDyktando(pane, cfg, hints, words, openPaper){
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

  const showNote = () => { const p = voiceProblem(); r("note").hidden = !p;
    r("note").textContent = p + " Rodzic może przeczytać zdanie na głos: kliknij „Pokaż zdanie (dla rodzica)”."; };
  voiceListeners.push(showNote); showNote();

  const drawPicker = () => { picker.innerHTML = Z.map((_,i)=>
    `<button class="pick" data-i="${i}" aria-current="${i===cur}" aria-label="Zdanie ${i+1}">${i+1}${stars[i]?'<span class="st">★</span>':""}</button>`).join(""); };
  const chunkLabel = () => { r("chunk").textContent = `Po kawałku (${chunkPos % CH[cur].length + 1}/${CH[cur].length})`; };
  const select = i => { cur=i; chunkPos=0; ta.value=""; r("result").hidden=true; r("next").hidden=true; r("reveal").textContent=Z[i]; cover(); chunkLabel(); drawPicker(); };
  picker.addEventListener("click", e => { const b=e.target.closest(".pick"); if(b) select(+b.dataset.i); });

  // Cover and write from memory: typing hides the correction and the revealed sentence, so it cannot be copied.
  const cover = () => { r("reveal").hidden = true; r("revealBtn").textContent = "Pokaż zdanie (dla rodzica)"; };
  ta.addEventListener("input", () => { r("result").hidden = true; if(!voiceProblem()) cover(); });
  polishKeys($(".keys", pane), ta);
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
    const exp = Z[cur].split(/\s+/), got = typed.replace(/\s+(?=[.,!?;:])/g, "").split(/\s+/);
    let errors=0, small=0; const tips=new Set(), html=[];
    for(const o of alignSeq(exp, got, wordCost)){
      if(o.t==="m"){
        const e=exp[o.i], g=got[o.j];
        if(bare(e)===bare(g)) garden.hit(wordId(e)); else garden.miss(wordId(e), words[wordId(e)]);
        if(e===g){ html.push(`<span class="w ok">${esc(e)}</span>`); continue; }
        if(bare(e)===bare(g)){
          small++;
          if(e.replace(PUNCT,"")!==g.replace(PUNCT,"")) tips.add(o.i===0 ? "Zdanie zaczynamy <b>wielką literą</b>." : "Sprawdź, czy ten wyraz piszemy <b>wielką</b> czy <b>małą literą</b>.");
          const te=tail(e), tg=tail(g);
          if(te!==tg) tips.add(te ? `Po wyrazie <b>${esc(strip(e))}</b> postaw ${PUNCT_NAME[te[0]]||"znak „"+esc(te)+"”"}.` : `Po wyrazie <b>${esc(strip(e))}</b> nie ma znaku interpunkcyjnego.`);
          html.push(`<span class="w warn"><span>${markLetters(e,g)}</span><span class="typed">${esc(g)}</span></span>`);
          continue;
        }
        errors++;
        if(tail(e) && tail(e)!==tail(g)) tips.add(`Po wyrazie <b>${esc(strip(e))}</b> postaw ${PUNCT_NAME[tail(e)[0]]||"znak „"+esc(tail(e))+"”"}.`);
        (hints[bare(e)]||[]).forEach(h=>tips.add(`<b>${esc(strip(e))}</b>: ${esc(h)}`));
        html.push(`<span class="w bad"><span>${markLetters(e,g)}</span><span class="typed">${esc(g)}</span></span>`);
      } else if(o.t==="d"){
        errors++; html.push(`<span class="w bad">${esc(exp[o.i])}<span class="typed missing">brakuje</span></span>`);
      } else {
        errors++; html.push(`<span class="w extra">${esc(got[o.j])}</span>`);
      }
    }
    let verdict;
    if(!errors && !small){ verdict=`<div class="verdict good">★ Bezbłędnie! Brawo!</div>`; stars[cur]=true; store.set("stars",stars); drawPicker();
      if(stars.every(Boolean)) verdict += `<div class="row"><b>Masz już wszystkie gwiazdki!</b> <button class="btn" data-r="paper">✎ Teraz napisz w zeszycie</button></div>`; }
    else if(!errors) verdict=`<div class="verdict meh">Prawie idealnie! Popraw tylko drobiazg.</div>`;
    else verdict=`<div class="verdict meh">Błędów: ${errors}${small?` (i drobiazgów: ${small})`:""}. </div><div>Przyjrzyj się i napisz jeszcze raz z pamięci. Gdy zaczniesz pisać, podpowiedź się schowa.</div>`;
    res.innerHTML = verdict + `<div class="words">${html.join("")}</div>` +
      (tips.size?`<div><div class="label">Zapamiętaj</div><ul class="tips">${[...tips].map(t=>`<li>${t}</li>`).join("")}</ul></div>`:"");
    if(res.scrollIntoView) res.scrollIntoView({block:"nearest"});
    if(r("paper")) r("paper").onclick = openPaper;
    r("next").hidden = false;
  };
  select(0);
}

/* ---------- tab: the whole dictation on paper, as at school ---------- */
function buildZeszyt(pane, cfg, words){
  const Z = cfg.zdania;
  const r = n => pane.querySelector(`[data-r="${n}"]`);
  const intro = () => {
    pane.innerHTML = `<div class="verdict">Dyktando jak w szkole</div>
      <div>Weź zeszyt i ołówek. Słuchaj zdań i pisz je ręcznie, bez podpowiedzi. Na końcu sprawdzisz całość.</div>
      <div class="row"><button class="btn primary" data-r="go">Zaczynamy</button></div>`;
    r("go").onclick = () => step(0);
  };
  const step = i => {
    const parts = (cfg.kawalki && cfg.kawalki[i]) || autoChunks(Z[i]); let pos = 0;
    const problem = voiceProblem();
    pane.innerHTML = `<div class="label">Zdanie ${i+1} z ${Z.length}</div>
      <div class="bar"><i style="width:${i/Z.length*100}%"></i></div>
      ${problem?`<div class="note">${problem} Poproś kogoś, żeby przeczytał Ci to zdanie.</div>
        <div><button class="btn dashed" data-r="show">Pokaż zdanie (dla rodzica)</button></div><div class="reveal" data-r="text" hidden>${esc(Z[i])}</div>`:""}
      <div class="row" ${problem?"hidden":""}><button class="btn primary" data-r="play">▶ Posłuchaj</button><button class="btn" data-r="chunk"></button></div>
      <div class="row"><button class="btn" data-r="next">${i+1<Z.length?"Napisane, dalej →":"Napisane, sprawdzam →"}</button></div>`;
    const label = () => { r("chunk").textContent = `Po kawałku (${pos%parts.length+1}/${parts.length})`; };
    label();
    r("play").onclick = () => speak([spoken(Z[i])], 0.8);
    r("chunk").onclick = () => { speak([spoken(parts[pos%parts.length])], 0.6); pos++; label(); };
    if(problem) r("show").onclick = () => { r("text").hidden = !r("text").hidden; };
    r("next").onclick = () => i+1<Z.length ? step(i+1) : check();
    if(!problem) r("play").click();
  };
  const check = () => {
    if(hasTTS) speechSynthesis.cancel();
    pane.innerHTML = `<div class="verdict">Sprawdź swój zeszyt</div>
      <div>Porównaj każdy wyraz litera po literze. <b>Dotknij wyrazów, w których był błąd.</b> Możesz poprosić o pomoc rodzica.</div>
      <ol class="sent-list">${Z.map(z=>`<li><span class="words">${z.split(/\s+/).map(w=>`<button class="w mark" aria-pressed="false" data-w="${esc(w)}">${esc(w)}</button>`).join("")}</span></li>`).join("")}</ol>
      <div class="row"><button class="btn primary" data-r="done">Gotowe</button></div>`;
    pane.querySelectorAll(".mark").forEach(b => b.onclick = () => b.setAttribute("aria-pressed", b.getAttribute("aria-pressed")!=="true"));
    r("done").onclick = () => {
      const all = [...pane.querySelectorAll(".mark")], ids = bs => [...new Set(bs.map(b=>wordId(b.dataset.w)))];
      const wrong = ids(all.filter(b=>b.getAttribute("aria-pressed")==="true"));
      wrong.filter(id=>words[id]).forEach(id => garden.miss(id, words[id]));
      ids(all).filter(id=>!wrong.includes(id)).forEach(id => garden.hit(id));
      if(!wrong.length) store.set("paper", true);
      pane.innerHTML = (wrong.length
        ? `<div class="verdict meh">Wyrazów do poprawy: ${wrong.length}</div><div>Napisz je teraz w zeszycie poprawnie, z pamięci. Jutro wrócą w powtórce.</div>
           <div class="words">${wrong.map(id=>`<span class="w ok">${esc(words[id] ? words[id].w : id.slice(2))}</span>`).join("")}</div>`
        : `<div class="verdict good">★ Całe dyktando bezbłędnie! Brawo!</div>`)
        + `<div class="row"><button class="btn" data-r="again">Jeszcze raz</button></div>`;
      r("again").onclick = intro;
    };
  };
  intro();
}

/* ---------- one multiple-choice question (quiz and review) ----------
 * A wrong letter is never written into the word: the pupil should only see the correct spelling. */
function choiceCard(body, q, {label, keepOrder, nextLabel, onMiss, onRight, onNext}){
  const r = n => body.querySelector(`[data-r="${n}"]`);
  const prompt = (fill, cls) => {
    if(!q.wyraz) return q.pytanie;
    const word = `<span class="q-word">${esc(q.wyraz).replace("_", `<span class="hole ${cls||""}">${fill?esc(fill):"&nbsp;"}</span>`)}</span>`;
    const full = quizWordFull(q), i = q.zdanie ? q.zdanie.indexOf(full) : -1;
    return i>=0 ? esc(q.zdanie.slice(0,i))+word+esc(q.zdanie.slice(i+full.length)) : (q.pytanie ? q.pytanie+"<br>" : "") + word;
  };
  let answered = false, missed = false;
  body.innerHTML = `<div class="label">${esc(q.polecenie || label || "Wybierz dobrą odpowiedź")}</div>
    <div class="q-text" data-r="q">${prompt()}</div>
    <div class="opts${q.opcje.some(o=>o.length>14)?" long":""}">${(keepOrder ? q.opcje : shuffle(q.opcje)).map(o=>`<button class="opt" data-o="${esc(o)}">${esc(o)}</button>`).join("")}</div>
    <div class="feedback" data-r="fb" aria-live="polite"></div>
    ${q.nagroda?`<div class="fun" data-r="fun" hidden><span aria-hidden="true">${esc(q.ikona||"")}</span> ${esc(q.nagroda)}</div>`:""}
    <div class="row"><button class="btn primary" data-r="next" hidden>${esc(nextLabel || "Dalej →")}</button></div>`;
  r("next").onclick = onNext;
  body.querySelectorAll(".opt").forEach(btn => btn.onclick = () => {
    if(answered) return;
    const fb = r("fb");
    if(btn.dataset.o === q.odp){
      answered = true; btn.classList.add("ok");
      if(q.wyraz) r("q").innerHTML = prompt(q.odp, "ok");
      fb.className = "feedback ok"; fb.textContent = "Dobrze!" + (q.zasada ? " " + q.zasada : "");
      const say = q.powiedz || quizWordFull(q); if(say) speak([say], 0.8);
      onRight(!missed);
      if(r("fun")) r("fun").hidden = false;
      r("next").hidden = false; r("next").focus();
    } else {
      btn.classList.add("bad","shake"); btn.disabled = true;
      fb.className = "feedback bad"; fb.textContent = "Spróbuj jeszcze raz." + (q.zasada ? " Podpowiedź: " + q.zasada : "");
      onMiss(!missed); missed = true;
    }
  });
}

/* Garden card behind a question: the whole word, or the question itself when it has no word. */
function cardOf(q, label, words){
  const id = q.wyraz ? wordId(quizWordFull(q)) : "p:"+q.pytanie+"|"+q.odp;
  return {id, data: q.wyraz ? words[id] : {p:{polecenie:q.polecenie||label, pytanie:q.pytanie, odp:q.odp, opcje:q.opcje, zasada:q.zasada, powiedz:q.powiedz}}};
}

/* ---------- tab: quiz ---------- */
const ROUND = 10;                                // questions between two breaks
function buildQuiz(pane, cfg, words, reviewUrl){
  const P = cfg.pytania;
  let queue=[], done=0, mistakes=0, lastBreak=0, back=new Set();
  pane.innerHTML = `
    <div class="row between"><span class="label" data-r="count"></span><span class="label" data-r="score"></span></div>
    <div class="bar"><i data-r="bar"></i></div>
    <div class="stack" data-r="body"></div>`;
  const r = n => pane.querySelector(`[data-r="${n}"]`), body = r("body");
  const save = () => store.set("quiz", queue.length ? {n:P.length, queue, done, mistakes, back:[...back]} : null);
  const start = () => { queue = P.map((_,i)=>i); if(cfg.mieszaj!==false) queue = shuffle(queue); done=0; mistakes=0; lastBreak=0; back.clear(); save(); draw(); };
  const stats = () => { r("count").textContent=`Zrobione: ${done} / ${P.length}`; r("score").textContent=`Wróci jeszcze raz: ${back.size}`; r("bar").style.width=(done/P.length*100)+"%"; };
  const draw = () => {
    stats();
    if(!queue.length){
      store.set("quizDone", true);
      body.innerHTML = `<div class="verdict good">${mistakes?"Wszystko zrobione!":"★ Wszystko dobrze za pierwszym razem!"}</div>
        <div>${mistakes?`Pomyłek po drodze: <b>${mistakes}</b>. Trudne rzeczy wrócą jutro w powtórce, żeby lepiej się zapamiętały.`:"Za kilka dni sprawdzimy w powtórce, co pamiętasz."}</div>
        <div class="row"><a class="btn primary" href="${esc(reviewUrl)}">Mój ogród słów</a><button class="btn" data-r="again">Jeszcze raz</button></div>`;
      r("again").onclick = start; return;
    }
    if(done && done%ROUND===0 && done!==lastBreak){
      lastBreak = done;
      body.innerHTML = `<div class="verdict good">Runda zrobiona! ${done} z ${P.length}</div>
        <div>Możesz grać dalej albo odpocząć. Zapamiętam, gdzie skończyliśmy.</div>
        <div class="row"><button class="btn primary" data-r="next">Gram dalej →</button></div>`;
      r("next").onclick = draw; r("next").focus(); return;
    }
    const i = queue[0], q = P[i], {id, data} = cardOf(q, cfg.polecenie, words);
    choiceCard(body, q, {label:cfg.polecenie, keepOrder:cfg.mieszajOpcje===false, onNext:draw,
      onMiss(first){ mistakes++; if(first){ garden.miss(id, data); if(!queue.slice(1).includes(i)) queue.push(i); back.add(i); } save(); stats(); },
      // A missed question returns at the end of the queue and counts as done only when it will not come back.
      onRight(clean){ if(clean) garden.hit(id, q.wyraz ? data : undefined); queue.shift(); if(!queue.includes(i)){ done++; back.delete(i); } save(); stats(); }});
  };
  const saved = store.get("quiz", null);
  if(saved && saved.n===P.length && saved.queue.length){ ({queue, done, mistakes} = saved); back = new Set(saved.back); lastBreak = done; draw(); } else start();
}

/* ---------- tab: game "dress the Christmas tree" ----------
 * The pupil picks any bauble, answers, and the bauble turns into a toy. Mistakes cost nothing here:
 * they only send the word to the garden. Up to 14 questions (rows of 2, 3, 4 and 5). */
const TREE_ROWS = [[2,24],[3,43],[4,61],[5,81]];  // [baubles, y in the 100×108 drawing]
function buildGra(pane, cfg, words){
  const P = cfg.pytania, r = n => pane.querySelector(`[data-r="${n}"]`);
  const spots = TREE_ROWS.flatMap(([n,y]) => Array.from({length:n}, (_,i) => [50+(i-(n-1)/2)*18.5, y/1.08]));
  let hung = store.get("gra", []).filter(i => i<P.length), lit = false;
  const tree = fresh => {
    const all = hung.length===P.length, left = P.length-hung.length;
    pane.innerHTML = `<div class="verdict ${lit?"good":""}" data-r="msg" aria-live="polite">${lit ? "Choinka świeci! Brawo!" : all ? "Wszystkie zabawki wiszą. Dotknij gwiazdy!" : hung.length ? `Jeszcze ${left} ${plural(left,"bombka","bombki","bombek")}. Którą wybierasz?` : "Wybierz dowolną bombkę!"}</div>
      <div class="tree${lit?" lit":""}">
        <svg viewBox="0 0 100 108" aria-hidden="true"><rect class="trunk" x="44" y="88" width="12" height="16" rx="1.5"/>
          <path class="t4" d="M20 66h60L99 90q-49 7-98 0z"/><path class="t3" d="M28 48h44L93 70q-43 6-86 0z"/><path class="t2" d="M36 29h28L84 51q-34 5-68 0z"/><path class="t1" d="M50 7L77 33q-27 4-54 0z"/></svg>
        <button class="star" data-r="star" ${all&&!lit?"":"disabled"} aria-label="Zapal gwiazdę">★</button>
        ${P.map((q,i)=>{ const on = hung.includes(i); return `<button class="bauble${on?" on":""}${i===fresh?" fresh":""}" data-i="${i}" style="left:${spots[i][0]}%;top:${spots[i][1]}%;--d:${i%5*.3}s" aria-label="${on?"Zabawka: "+esc(q.nagroda||""):"Bombka "+(i+1)}">${on?esc(q.ikona||"●"):i+1}</button>`; }).join("")}
      </div>
      ${lit ? `<div class="snow" aria-hidden="true">${Array.from({length:22},(_,i)=>`<i style="left:${(i*37)%100}%;--d:${(i*7%50)/10}s;--t:${5+i%4}s">❄</i>`).join("")}</div>
        <div class="final">${cfg.final||""}</div><div class="row"><button class="btn" data-r="again">Ubieram jeszcze raz</button></div>` : ""}`;
    pane.querySelectorAll(".bauble").forEach(b => b.onclick = () => { const i = +b.dataset.i;
      if(!hung.includes(i)) return ask(i);
      if(P[i].nagroda){ r("msg").textContent = P[i].nagroda; speak([P[i].nagroda], 0.85); } });
    r("star").onclick = () => { lit = true; store.set("quizDone", true); tree(); if(cfg.powiedz) speak([cfg.powiedz], 0.85); };
    if(lit) r("again").onclick = () => { hung = []; lit = false; store.set("gra", hung); tree(); };
  };
  const ask = i => {
    const q = P[i], {id, data} = cardOf(q, cfg.polecenie, words);
    // An existing card keeps its own sentence and gaps: a holiday sentence must not replace them.
    const once = () => garden.load().cards[id] ? undefined : data;
    pane.innerHTML = '<div class="stack" data-r="body"></div>';
    choiceCard(r("body"), q, {label:cfg.polecenie, nextLabel:"Wieszam na choince!",
      onMiss(first){ if(first) garden.miss(id, once()); },
      onRight(clean){ if(clean) garden.hit(id, q.wyraz ? once() : undefined); hung.push(i); store.set("gra", hung); },
      onNext(){ tree(i); if(pane.scrollIntoView) pane.scrollIntoView({block:"nearest"}); }});
  };
  tree();
}

/* ---------- review page: due cards from every exercise, mixed ---------- */
const SESSION = 10;                              // short sessions on purpose
/* Hear the word and write it whole. After a mistake: look, cover, write again. */
function typedCard(body, c, {onFirst, onNext}){
  const r = n => body.querySelector(`[data-r="${n}"]`);
  const say = () => speak(c.z ? [c.w, c.z, c.w] : [c.w], 0.75);
  let tokens = c.z ? c.z.split(/\s+/) : [];
  if(!tokens.some(t => bare(t)===bare(c.w))) tokens = [c.w];
  const sentence = inner => tokens.map(t => bare(t)===bare(c.w) ? `<span class="q-word">${inner}</span>${esc(tail(t))}` : esc(t)).join(" ");
  const blank = '<span class="hole wide">&nbsp;</span>';
  let first = true, peeked = false;
  const report = v => { if(first) onFirst(v); first = false; };
  const ask = () => {
    const problem = voiceProblem();
    body.innerHTML = `<div class="label">Posłuchaj i napisz brakujący wyraz</div>
      <div class="q-text" data-r="q">${sentence(blank)}</div>
      ${problem?`<div class="note">${problem} Kliknij „Pokaż na chwilę”, zapamiętaj wyraz i napisz go z pamięci.</div>`:""}
      <div class="row"><button class="btn primary" data-r="play" ${problem?"hidden":""}>▶ Posłuchaj</button><button class="btn" data-r="peek">Pokaż na chwilę</button></div>
      <form class="stack" data-r="form"><input class="word-input" data-r="in" aria-label="Brakujący wyraz" placeholder="Tu pisz…" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false">
        <div class="keys" aria-label="Polskie litery"></div>
        <div class="row"><button class="btn primary" type="submit" data-r="check">Sprawdź</button></div></form>
      <div class="feedback" data-r="fb" aria-live="polite"></div>
      <div class="row"><button class="btn primary" data-r="next" hidden>Dalej →</button></div>`;
    const input = r("in"); polishKeys($(".keys", body), input);
    r("play").onclick = say;
    r("peek").onclick = () => { peeked = !problem; input.value = ""; input.disabled = r("peek").disabled = true; r("q").innerHTML = sentence(esc(c.w));
      setTimeout(() => { if(!input.isConnected) return; r("q").innerHTML = sentence(blank); input.disabled = r("peek").disabled = false; input.focus(); }, 3000); };
    r("next").onclick = onNext;
    r("form").onsubmit = e => { e.preventDefault(); answer(input.value.trim()); };
    if(!problem) say();
  };
  const answer = typed => {
    const fb = r("fb");
    if(!typed){ fb.className = "feedback"; fb.textContent = "Najpierw napisz wyraz."; return; }
    const tips = [...new Set(c.h || [])];
    if(bare(typed)===bare(c.w)){
      report(peeked ? "help" : "hit");
      r("q").innerHTML = sentence(`<span class="hole ok">${esc(c.w)}</span>`); r("form").hidden = true; r("peek").hidden = true;
      fb.className = "feedback ok"; fb.textContent = "Dobrze!" + (typed.replace(PUNCT,"")!==c.w ? ` Zwróć uwagę na wielkość liter: ${c.w}.` : "");
      r("next").hidden = false; r("next").focus();
    } else {
      report("miss");
      body.innerHTML = `<div class="label">Przyjrzyj się i zapamiętaj</div>
        <div class="words"><span class="w bad big"><span>${markLetters(c.w, typed)}</span></span></div>
        ${tips.length?`<ul class="tips">${tips.map(t=>`<li>${esc(t)}</li>`).join("")}</ul>`:""}
        <div class="row"><button class="btn primary" data-r="cover">Zasłoń i napisz z pamięci</button></div>`;
      r("cover").onclick = ask; r("cover").focus();
    }
  };
  ask();
}
function gardenView(g){
  const list = Object.entries(g.cards).sort(([,a],[,b]) => b.box-a.box || (a.w||"~").localeCompare(b.w||"~","pl")), today = day();
  const hard = list.map(([,c])=>c).filter(c=>c.bad && c.w).sort((a,b)=>b.bad-a.bad).slice(0,8);
  return `<ul class="garden">${list.map(([id,c]) => `<li class="${c.due<=today?"dry":""}">${plant(c.box, id)}<span>${c.w?esc(c.w):"pytanie"}</span><span class="sr">${STAGES[c.box]}${c.due<=today?", do podlania":""}</span></li>`).join("")}</ul>
    <div class="legend">${STAGES.map((n,i)=>`<span>${plant(i)}${n}</span>`).join("")}</div>
    <details><summary>Dla rodzica: jak to działa</summary>
      <p>Każdy ćwiczony wyraz to roślina. Rośnie tylko wtedy, gdy dziecko przypomni go sobie po przerwie: po 1, 3, 7, 14 i 30 dniach. Po błędzie roślina maleje i wraca następnego dnia. Najlepiej działa kilka minut dziennie.</p>
      ${hard.length?`<p><b>Najtrudniejsze wyrazy:</b> ${hard.map(c=>`${esc(c.w)} (${c.bad})`).join(", ")}. W nawiasie liczba dni z pomyłką.</p>`:""}
      <p>Ogród jest zapisany tylko w tej przeglądarce. Wyczyszczenie danych przeglądarki go usuwa.</p></details>`;
}
function powtorka(app){
  const screen = (inner) => { app.innerHTML = `<a class="back" href="../">← Wszystkie ćwiczenia</a>
    <header class="top"><h1>Mój ogród słów</h1><span class="sub">powtórka</span></header>${inner}`; };
  const nextInfo = g => { const dates = Object.values(g.cards).map(c=>c.due).filter(d=>d>day()).sort(); return dates.length ? when(dates[0]) : ""; };
  const home = (grown) => {
    const g = garden.load(), due = garden.due(g).length, n = Object.keys(g.cards).length;
    if(!n){ screen(`<section class="card"><div class="verdict">Tu urosną Twoje słowa</div><div>Zrób dowolne ćwiczenie. Każdy wyraz, który ćwiczysz, zakiełkuje w ogrodzie.</div><div><a class="btn primary" href="../">Wybierz ćwiczenie</a></div></section>`); return; }
    screen(`<section class="card">
      ${grown ? `<div class="verdict good">Powtórka zrobiona!</div>${grown.length?`<div><b>Urosło: ${grown.length}</b></div><ul class="garden pop">${grown.map(id=>`<li>${plant(g.cards[id].box,id)}<span>${esc(g.cards[id].w||"pytanie")}</span></li>`).join("")}</ul>`:""}` : ""}
      ${due ? `<div class="verdict">${due} ${plural(due,"roślina czeka","rośliny czekają","roślin czeka")} na podlanie</div><div><button class="btn primary" data-r="go">Podlewam (${Math.min(due,SESSION)})</button></div>`
            : `<div class="verdict">Na dziś wszystko podlane</div><div>${nextInfo(g)?`Następna powtórka: <b>${nextInfo(g)}</b>. `:""}Przerwa pomaga pamięci.</div>`}
      ${weekDots(g.days)}</section>
      <section class="card">${gardenView(g)}</section>`);
    const go = app.querySelector('[data-r="go"]'); if(go) go.onclick = play;
  };
  const play = () => {
    const g = garden.load(), queue = shuffle(garden.due(g).slice(0, SESSION)), total = queue.length, grown = [], again = new Set();
    screen('<section class="card"><div class="label" data-r="left"></div><div class="bar"><i data-r="bar"></i></div><div class="stack" data-r="body"></div></section>');
    const r = n => app.querySelector(`[data-r="${n}"]`);
    const next = () => {
      const left = new Set(queue).size;
      if(!left){ if(hasTTS) speechSynthesis.cancel(); home(grown); scrollTo(0,0); return; }
      r("left").textContent = `Zostało: ${left}`; r("bar").style.width = (total-left)/total*100+"%";
      const id = queue.shift(), c = g.cards[id];
      const result = v => {
        if(v==="miss"){ garden.miss(id); if(!again.has(id)){ again.add(id); queue.push(id); } }
        else if(v==="help") garden.defer(id);
        else if(garden.hit(id)) grown.push(id);
      };
      const q = c.p || (c.box<2 && c.q && c.q.length ? c.q[Math.floor(Math.random()*c.q.length)] : null);
      if(q) choiceCard(r("body"), q, {label:"Jaka litera pasuje?", onMiss:first=>{ if(first) result("miss"); }, onRight:clean=>{ if(clean) result("hit"); }, onNext:next});
      else typedCard(r("body"), c, {onFirst:result, onNext:next});
    };
    next();
  };
  home();
}
const when = iso => { const n = daysTo(iso); return n===0 ? "dziś" : n===1 ? "jutro" : `za ${n} dni`; };
/* Small garden panel on the main page. */
function ogrod(el){
  const g = garden.load(), cards = Object.values(g.cards), due = garden.due(g).length;
  const count = STAGES.map((_,i)=>cards.filter(c=>c.box===i).length);
  el.innerHTML = `<section class="card garden-card"><div class="verdict">Mój ogród słów</div>` + (cards.length
    ? `<div class="legend">${count.map((n,i)=>n?`<span>${plant(i)}${n}<span class="sr"> – ${STAGES[i]}</span></span>`:"").join("")}</div>${weekDots(g.days)}
       <div class="row"><a class="btn ${due?"primary":""}" href="powtorka/">${due?`Podlej słowa (${due})`:"Zobacz ogród"}</a>${due?"":"<span>Na dziś wszystko podlane.</span>"}</div>`
    : `<div class="legend">${STAGES.map((_,i)=>`<span>${plant(i)}</span>`).join("")}</div><div>Każdy wyraz, który ćwiczysz, rośnie tu jak roślina. Zacznij od dowolnego ćwiczenia.</div>`) + "</section>";
}

/* ---------- exercise page ---------- */
function highlight(s, re){ return esc(s).replace(re, m=>`<span class="hl">${m}</span>`); }

function start(cfg){
  const app = document.getElementById("app");
  const hints = {};
  const gaps = [...(cfg.quiz && cfg.quiz.pytania) || [], ...(cfg.gra && cfg.gra.pytania) || []].filter(q => q.wyraz);
  for(const q of gaps) if(q.zasada){ (hints[quizWordFull(q).toLowerCase()] ||= []).push(q.zasada); }
  for(const [w,h] of Object.entries((cfg.dyktando && cfg.dyktando.podpowiedzi) || {})) (hints[w.toLowerCase()] ||= []).push(h);

  // Garden data of every word in this exercise: w – word, z – sentence, q – gap questions, h – hints.
  const words = {};
  const addWord = (w, z) => words[wordId(w)] ||= {w, z, q:[], h:hints[bare(w)] || []};
  for(const q of gaps) addWord(quizWordFull(q), q.zdanie).q.push(q);
  for(const z of (cfg.dyktando && cfg.dyktando.zdania) || []) for(const t of z.split(/\s+/)){ const w = t.replace(PUNCT,""); if(w.length>2) addWord(w, z); }
  const root = cfg.powrot || "../../";

  const tabs = [];
  if(cfg.zasada) tabs.push(["zasada","Zasada"]);
  if(cfg.dyktando) tabs.push(["dyktando","Dyktando"], ["zeszyt","✎ W zeszycie"]);
  if(cfg.gra) tabs.push(["gra", cfg.gra.tytul || "Gra"]);
  if(cfg.quiz) tabs.push(["quiz", cfg.quiz.tytul || "Ćwiczenie"]);
  if(cfg.sciaga || cfg.dyktando) tabs.push(["sciaga","Ściąga"]);

  app.innerHTML = `
    <a class="back" href="${esc(root)}">← Wszystkie ćwiczenia</a>
    <header class="top"><h1>${esc(cfg.tytul)}</h1>${cfg.podtytul?`<span class="sub">${esc(cfg.podtytul)}</span>`:""}</header>
    ${tabs.length>1?`<div class="tabs" role="tablist">${tabs.map(([k,n])=>`<button class="tab" role="tab" data-tab="${k}">${esc(n)}</button>`).join("")}</div>`:""}
    ${tabs.map(([k])=>`<section class="card" data-pane="${k}"></section>`).join("")}`;
  const pane = k => app.querySelector(`[data-pane="${k}"]`);

  if(cfg.zasada) pane("zasada").innerHTML = `<div class="prose">${cfg.zasada}</div>`;
  if(cfg.dyktando) { buildDyktando(pane("dyktando"), cfg.dyktando, hints, words, () => { show("zeszyt"); scrollTo(0,0); }); buildZeszyt(pane("zeszyt"), cfg.dyktando, words); }
  if(cfg.gra) buildGra(pane("gra"), cfg.gra, words);
  if(cfg.quiz) buildQuiz(pane("quiz"), cfg.quiz, words, root + "powtorka/");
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

/* ---------- catalogue on the main page ---------- */
const KATEGORIE = [
  ["dyktanda","Dyktanda"],
  ["ortografia","Ortografia: ó/u, rz/ż, ch/h"],
  ["gramatyka","Gramatyka: głoski, sylaby, części mowy"],
  ["interpunkcja","Interpunkcja: kropki, przecinki"],
  ["czytanie","Czytanie"],
  ["matematyka","Matematyka"],
  ["inne","Inne"]
];
/* Progress of one exercise, read from the storage of its own page. */
function progress(c){
  const get = k => { try{ return JSON.parse(localStorage.getItem("szkola:"+new URL(c.sciezka, location.href).pathname+":"+k)); }catch(e){ return null; } };
  const stars = get("stars") || [], out = [];
  if(stars.some(Boolean)) out.push(`★ ${stars.filter(Boolean).length}/${stars.length}`);
  if(get("paper")) out.push("✎ w zeszycie");
  if(get("quizDone")) out.push("✓ ćwiczenia");
  return out.join("  ");
}
function katalog(el, lista){
  const soon = c => c.kategoria==="dyktanda" && c.data && daysTo(c.data)>=0 ? `<span class="soon">${when(c.data)}</span>` : "";
  // A page restored from the back/forward cache would show old progress.
  addEventListener("pageshow", e => { if(e.persisted) location.reload(); });
  const by = {};
  for(const c of lista) (by[c.kategoria] ||= []).push(c);
  const known = KATEGORIE.map(k=>k[0]);
  const extra = Object.keys(by).filter(k=>!known.includes(k)).map(k=>[k,k]);
  el.innerHTML = [...KATEGORIE, ...extra].filter(([k])=>by[k]).map(([k,n]) => `
    <section class="kat"><h2>${esc(n)}</h2><ul>${by[k].sort((a,b)=>(b.data||"").localeCompare(a.data||"")).map(c=>`
      <li><a href="${esc(c.sciezka)}">${esc(c.tytul)} ${soon(c)}<small>${esc([c.opis, c.klasa?("klasa "+c.klasa):"", (c.data||"").split("-").reverse().join(".")].filter(Boolean).join(" · "))}</small>${progress(c)?`<small class="done">${progress(c)}</small>`:""}</a></li>`).join("")}
    </ul></section>`).join("") || "<p>Na razie nie ma ćwiczeń.</p>";
}

window.Szkola = { start, speak, katalog, ogrod, powtorka };
})();
