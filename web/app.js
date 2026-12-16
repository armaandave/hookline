// Hookline's reviewer page, in Preact and htm, so there is no build step. Text from emails and models only goes in as
// text nodes, so the page shows it as plain text, and no link from an email can be clicked.
import { html, render, useEffect, useRef, useState } from "./preact.js";

const FIRST = "HL-030"; // the case the page opens on
const TABS = { // each tab, and the statuses it holds
  All: () => true,
  New: status => !/^(Waiting|Closed)/.test(status),
  Review: status => status.startsWith("Waiting"),
  Done: status => status === "Closed",
};
const STAGES = { // the step that runs next, and what the reviewer reads meanwhile
  supervisor: ["Reading", "Choosing who should check this email."],
  check: ["Checking", "Specialists are looking up the evidence."],
  adjudicator: ["Deciding", "Weighing all 12 rules and similar past emails."],
};
const AGENTS = { // each agent that answers rules: its name in the picture, and the tier of its rules
  "Sender specialist": ["Sender", "2"], "Link specialist": ["Links", "3"], "Attachment specialist": ["Files", "4"], Adjudicator: ["Adjudicator", "1"],
};
const SOURCES = {
  email: "The email", lookup_directory: "Larkfield directory", lookup_registry: "Business registry", whois_domain: "Domain registration",
  trace_link: "Link trace", scan_attachment: "Attachment scan", apply_action: "Mail system",
};
const OUTCOMES = { // what each outcome does to the email
  Allow: "Leave it in the inbox", Warn: "Add a warning on top", "Disable links": "Make its links unclickable", Quarantine: "Take it out of the inbox",
};
const ICONS = { // from Lucide, https://lucide.dev (ISC)
  search: "m21 21-4.34-4.34M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
  side: "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 3v18",
  up: "m18 15-6-6-6 6",
  down: "m6 9 6 6 6-6",
  more: "m9 18 6-6-6-6",
  check: "M20 6 9 17l-5-5",
  link: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  file: "m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551",
};
const Icon = ({ name }) => html`<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d=${ICONS[name]} /></svg>`;
const Tool = ({ icon, label, hotkey, ...rest }) => html`
  <button class="tool" aria-label=${label} title=${`${label} (${hotkey.toUpperCase()})`} data-key=${hotkey} ...${rest}><${Icon} name=${icon} /></button>`;
const sentAt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/New_York" });
const small = matchMedia("(max-width: 1100px)"); // the sidebar covers the case here, so it starts closed

async function api(path, body) {
  const response = await fetch(`api/${path}`, body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.detail === "string" ? data.detail : "Hookline could not do that. Try again.");
  return data;
}

function App() {
  const [fixed, setFixed] = useState(null); // the emails, the rule titles and the outcomes, which never change
  const [queue, setQueue] = useState(null); // every case's status, verdict, proposed action and outcome
  const [found, setFound] = useState({}); // what Hookline found, for each case loaded so far
  const [hash, setHash] = useState(location.hash.slice(1));
  const [side, setSide] = useState(!small.matches);
  const [tab, setTab] = useState("All");
  const [query, setQuery] = useState("");
  const [kept, setKept] = useState(""); // a case opened from a tab stays in it until the reviewer leaves the case
  const [asked, setAsked] = useState({}); // what the reviewer last asked for: the case, the outcome, and any problem
  const [offline, setOffline] = useState(false);
  const id = fixed && !fixed.emails[hash] ? FIRST : hash || FIRST;
  const running = queue?.[id].status === "Running";

  const load = async cid => {
    const data = await api(`cases/${cid}`);
    setQueue(data.queue);
    setFound(all => ({ ...all, [cid]: data.case }));
  };
  const peek = cid => { // load a case before the reviewer opens it, so it opens at once
    if (cid && !found[cid] && queue[cid].status !== "New") load(cid).catch(() => {});
  };
  const open = cid => {
    setKept(shown.includes(cid) ? cid : "");
    setHash(cid);
    location.hash = cid;
    if (small.matches) setSide(false);
  };
  const send = async (path, body = {}) => {
    setAsked({ id, outcome: body.outcome, busy: true });
    const problem = await api(`cases/${id}/${path}`, body).then(() => load(id)).catch(err => err.message);
    setAsked({ id, outcome: body.outcome, problem });
  };

  useEffect(() => {
    api("cases").then(setFixed);
    addEventListener("hashchange", () => setHash(location.hash.slice(1)));
    addEventListener("keydown", e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target.matches("input, textarea") || document.querySelector("[popover]:popover-open")) return;
      document.querySelector(`[data-key="${CSS.escape(e.key.toLowerCase())}"]:enabled`)?.click();
    });
  }, []);
  useEffect(() => { // load the open case again every few seconds, and faster while it runs
    let timer, live = true;
    const loop = async () => {
      if (!document.hidden) await load(id).then(() => setOffline(false), () => setOffline(true));
      if (live) timer = setTimeout(loop, running ? 700 : 3000);
    };
    loop();
    return () => { live = false; clearTimeout(timer); };
  }, [id, running]);

  if (!fixed || !queue) return null;
  const all = Object.keys(fixed.emails);
  const matches = all.filter(cid => `${cid} ${fixed.emails[cid].subject} ${fixed.emails[cid].from_name}`.toLowerCase().includes(query.trim().toLowerCase()));
  const shown = matches.filter(cid => TABS[tab](queue[cid].status) || cid === kept);
  const at = shown.indexOf(id), todo = cid => cid !== id && !/^(Closed|Running)/.test(queue[cid].status);
  const next = [...shown.slice(at + 1), ...shown, ...all].find(todo); // the next email that needs the reviewer
  const q = queue[id], mine = asked.id === id ? asked : {};
  const status = q.status === "New" && found[id]?.trace.length ? "Stopped" : q.status; // the server restarted during the run
  return html`
    <div class="app" data-side=${side ? "open" : "closed"}>
      <header class="brand"><img src="logo.svg" alt="Hookline" />
        <${Tool} icon="side" label=${side ? "Hide the queue" : "Show the queue"} hotkey="[" aria-expanded=${side} onClick=${() => setSide(!side)} /></header>
      <${Queue} emails=${fixed.emails} queue=${queue} id=${id} tab=${tab} query=${query} matches=${matches} shown=${shown} peek=${peek} open=${open}
        setQuery=${setQuery} setTab=${name => { setTab(name); setKept(""); }} />
      <main>
        <header class="bar">
          <${Tool} icon="up" label="Previous in the list" hotkey="k" disabled=${at < 1} onClick=${() => open(shown[at - 1])} />
          <${Tool} icon="down" label="Next in the list" hotkey="j" disabled=${at < 0 || at === shown.length - 1} onClick=${() => open(shown[at + 1])} />
          <p><b>${id}</b>${at >= 0 && html`<span>${at + 1} of ${shown.length}</span>`}</p>
          <p role="status">${offline && "Can't reach Hookline. Trying again."}</p>
          <${Actions} key=${id} q=${q} status=${status} trace=${found[id]?.trace || []} next=${next} asked=${mine} ladder=${fixed.ladder} send=${send} open=${open} />
        </header>
        <${Case} key=${id} id=${id} queue=${queue} status=${status} found=${found[id]} asked=${mine} fixed=${fixed} peek=${peek} open=${open} />
      </main>
    </div>`;
}

function Queue({ emails, queue, id, tab, query, matches, shown, peek, open, setQuery, setTab }) {
  const listed = shown.includes(id), scrolled = useRef(false);
  useEffect(() => { // a case opened from outside this tab or search brings the whole queue back
    if (!listed) setTab("All"), setQuery("");
  }, [id]);
  useEffect(() => { // keep the open case in view
    document.querySelector(".row[aria-current=true]")?.scrollIntoView({ block: scrolled.current ? "nearest" : "center" });
    scrolled.current = true;
  }, [id, listed]);
  return html`
    <nav aria-label="Queue">
      <label class="search"><${Icon} name="search" />
        <input type="search" placeholder="Search" aria-label="Search the queue" value=${query} onInput=${e => setQuery(e.target.value)} />
      </label>
      <div class="tabs">${Object.entries(TABS).map(([name, test]) => html`
        <button aria-pressed=${tab === name} onClick=${() => setTab(name)}>${name} <span>${matches.filter(cid => test(queue[cid].status)).length}</span></button>`)}
      </div>
      <ul>${shown.map(cid => html`<li key=${cid}>
        <button class="row" aria-current=${cid === id} data-status=${queue[cid].status.split(" ")[0]} onClick=${() => open(cid)} onPointerEnter=${() => peek(cid)}>
          <b>${emails[cid].from_name}</b><${Tag} q=${queue[cid]} />
          <span>${emails[cid].subject}</span><small>${cid}</small>
        </button></li>`)}
        ${!shown.length && html`<li class="empty">No ${tab === "All" ? "" : tab.toLowerCase()} emails match.</li>`}
      </ul>
      <footer>Larkfield University · Simulated mailbox</footer>
    </nav>`;
}

/** A case's status in the queue. A closed case shows its outcome. */
function Tag({ q }) {
  const word = q.status.split(" ")[0];
  return word !== "New" && html`<span class="tag" data-status=${word} data-tone=${q.outcome || q.proposed}>${{ Waiting: "Review", Closed: q.outcome }[word] || word}</span>`;
}

/** The main button always holds the reviewer's next step. */
function Actions({ q, status, trace, next, asked, ladder, send, open }) {
  const sure = ladder.includes(q.proposed), waiting = status.startsWith("Waiting");
  const [text, hotkey, act] = waiting ? (sure ? [`Approve and ${q.proposed.toLowerCase()}`, "a", () => send("decide", { outcome: q.proposed })] : ["Choose an outcome", "c"])
    : status === "Running" ? [asked.outcome ? "Applying" : "Running"]
    : status === "Closed" ? (next ? ["Next email", "n", () => open(next)] : ["All done"])
    : [status === "New" ? "Run Hookline" : "Run again", "r", () => send("run")];
  const choose = e => {
    e.preventDefault();
    e.target.hidePopover();
    send("decide", Object.fromEntries(new FormData(e.target)));
  };
  const done = trace.map(t => t.text.split(" → Done: ")[1]).find(Boolean);
  return html`
    ${done && html`<p class="applied" data-tone=${q.outcome}><${Icon} name="check" />${done}</p>`}
    ${waiting && sure && html`<button class="plain" data-key="c" popovertarget="choose">Choose another</button>`}
    <button class="main" data-key=${hotkey} data-busy=${status === "Running" || null} disabled=${asked.busy || !hotkey} onClick=${act} popovertarget=${waiting && !sure ? "choose" : null}>${text}</button>
    ${waiting && html`<form id="choose" popover="auto" onSubmit=${choose}>
      <fieldset><legend>${sure ? "Choose another outcome" : "Choose an outcome"}</legend>${ladder.filter(o => o !== q.proposed).map((o, i) => html`
        <label data-tone=${o}><input type="radio" name="outcome" value=${o} required autofocus=${!i} /><b>${o}</b><span>${OUTCOMES[o]}</span></label>`)}</fieldset>
      <label>Why?<textarea name="reason" rows="3" required placeholder="Hookline reads this when a similar email arrives"></textarea></label>
      <button class="main">Apply</button>
    </form>`}`;
}

const rulesOf = (tier, titles) => Object.keys(titles).filter(rule => rule.startsWith(`R${tier}`));
const agentOf = rule => Object.keys(AGENTS).find(name => AGENTS[name][1] === rule[1]);
/** The rules that are broken or unclear, from the decision once there is one. */
const broken = ({ findings, decision }) => (decision?.answers || findings).filter(a => a.answer !== "no").map(a => a.rule);
/** A rule's answer, with the evidence and source from its specialist. The adjudicator judges T1 from the email itself. */
function answerTo(rule, { findings, decision }) {
  const check = findings.findLast(f => f.rule === rule), final = decision?.answers.find(a => a.rule === rule);
  return (check || final) && { source: "email", evidence: final?.why, ...check, answer: (final || check).answer };
}
/** Everything an agent did, as lines: its lookups, its answers and what it said. */
const linesOf = (agent, { trace, decision }) => [
  ...(agent === "Adjudicator" && decision ? [...decision.answers.map(a => `${a.rule}: ${a.answer}. ${a.why}`), decision.rationale] : []),
  ...trace.filter(t => t.agent === agent).map(t => t.text)];
const LOOKUP = /^(\w+)\((.*?)\) → (.*)$/s;
const lookupsOf = (agent, found) => linesOf(agent, found).filter(text => LOOKUP.test(text));
/** Lookups without the ones that only repeat a result, and only those about `text` if there are any. */
function exact(lookups, text) {
  const result = lookup => lookup.match(LOOKUP)[3], about = lookups.filter(lookup => lookup.match(LOOKUP)[2] === text);
  return (about.length ? about : lookups).filter((lookup, i, all) => all.findIndex(other => result(other) === result(lookup)) === i);
}

/** One case: the email, and what Hookline found. Pointing at evidence in either shows the trace behind it. */
function Case({ id, queue, status, found = { checks: [], findings: [], trace: [], next: [] }, asked, fixed, peek, open }) {
  const [over, setOver] = useState(null); // what the reviewer points at: the rules, agent or past case, its text, and where its card goes
  const watched = useRef(false);
  watched.current ||= status === "Running"; // only a run that the reviewer is watching moves
  const q = queue[id], { decision, note, saved, error } = found, { ladder, titles, emails } = fixed;
  const running = status === "Running", closed = status === "Closed";
  const outcome = q.outcome || (running && asked.outcome) || q.proposed;
  const told = outcome && (!running || note || asked.outcome); // a new verdict waits for its note
  const lit = rules => over && over.tip.split(" ").some(tip => rules.includes(tip)) ? " lit" : "";

  const point = e => {
    const at = e.target.closest("[data-tip], [data-lit]");
    if (!at) return setOver(null);
    const boxes = [...at.getClientRects()], box = boxes.find(b => b.top <= e.clientY && e.clientY <= b.bottom) || boxes[0];
    const low = box.bottom > innerHeight - 320, left = Math.max(12, Math.min(box.left - 8, innerWidth - 372));
    const place = at.matches(".past, .line .bead") // beside a list or a line, so that the rest of it stays in view, and under anything else
      ? { left: Math.max(12, box.left - 372), ...(low ? { bottom: innerHeight - box.bottom - 20 } : { top: box.top - 40 }) }
      : { left, ...(low ? { bottom: innerHeight - box.top + 8 } : { top: box.bottom + 8 }) };
    setOver({ tip: at.dataset.tip || at.dataset.lit, text: at.textContent, place: at.dataset.tip && place });
  };
  const [stage, doing] = decision ? ["Writing it up", "Putting the verdict in plain words."] : STAGES[found.next[0]] || STAGES.supervisor;
  const how = !told ? status : running ? "Applying" : closed ? (q.proposed === "Allow" ? "Closed by Hookline" : q.outcome === q.proposed ? "Approved" : ladder.includes(q.proposed) ? `Changed from ${q.proposed.toLowerCase()}` : "Decided by the reviewer")
    : ladder.includes(q.proposed) ? "Hookline suggests" : "Hookline isn't sure";
  const [word, text] = told ? [ladder.includes(outcome) ? outcome : "Your call", note?.summary || decision?.rationale || saved?.reason]
    : running ? [stage, doing] : status === "New" ? ["Not checked yet", "Hookline checks the sender, links and files against the policy, then suggests what to do. Nothing happens to the email until you approve it."]
    : ["Interrupted", `${error || "The server restarted."} Run it again to continue from where it stopped.`];
  return html`
    <div class="case" data-tone=${told ? q.proposed : null} onPointerOver=${point} onfocusin=${point} onPointerLeave=${e => e.pointerType === "mouse" && setOver(null)} onfocusout=${() => setOver(null)} onScrollCapture=${() => setOver(null)}>
      <${Mail} mail=${emails[id]} found=${found} lit=${lit} />
      <section class="findings" aria-label="What Hookline found">
        <header aria-live="polite" data-status=${status}>
          <p class="how"><span>${how}</span><span>${told && ({ none: "No rule broken", unclear: "Verdict unclear" }[q.verdict] || q.verdict)}</span></p>
          <h1 data-tone=${told ? outcome : null}>${word}</h1>
          <p>${text}</p>
          ${asked.problem && html`<p class="problem" role="alert">${asked.problem}</p>`}
        </header>
        ${(found.trace.length > 0 || !closed) && html`<${Water} found=${found} status=${status} titles=${titles} lit=${lit} live=${watched.current} />`}
        ${found.saved && !found.trace.length && html`<p class="aside">This is one of the starting past decisions, so it has no trace.</p>`}
        ${told && html`<${Findings} found=${found} changed=${closed && q.outcome !== q.proposed} fixed=${fixed} lit=${lit} peek=${peek} open=${open} />`}
      </section>
      ${over?.place && html`<${Card} ...${over} found=${found} titles=${titles} queue=${queue} />`}
    </div>`;
}

function Mail({ mail, found, lit }) {
  const caught = broken(found), evidence = caught.map(rule => answerTo(rule, found).evidence).join("\n");
  const quotes = {}; // each phrase that Hookline quoted, in lower case, and the rules it is evidence for
  const quote = (text, rule) => text.split(/\.\.\.|…/).map(part => part.trim().replace(/[.,;:]$/, "").toLowerCase()).filter(part => part.length > 5)
    .forEach(part => (quotes[part] ||= new Set()).add(rule));
  for (const rule of caught) {
    const why = [...found.findings, ...(found.decision?.answers || [])].filter(a => a.rule === rule).map(a => a.evidence || a.why).join("\n");
    for (const [, words] of why.matchAll(/["“]([^"”\n]+)["”]/g)) quote(words, rule);
    for (const p of found.note?.points || []) if (p.rule === rule) quote(p.quote, rule);
  }
  const any = Object.keys(quotes).sort((a, b) => b.length - a.length).map(q => q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const mark = (text, rules) => html`<mark class=${lit(rules)} tabindex="0" data-tip=${rules.join(" ")}>${text}</mark>`;
  const marked = text => any ? text.split(new RegExp(`(${any})`, "i")).map((part, i) => i % 2 ? mark(part, [...quotes[part.toLowerCase()]]) : part) : text;
  const checked = (text, agent, sure = true) => { // an address, link or file: marked if it broke a rule, and underlined if it was only checked
    const rules = caught.filter(rule => agentOf(rule) === agent);
    return sure && rules.length ? mark(text, rules) : lookupsOf(agent, found).length ? html`<span class="checked" tabindex="0" data-tip=${agent}>${text}</span>` : text;
  };
  const links = mail.links || [];
  return html`
    <article tabindex="0" aria-label="Email"><div>
      <h2>${marked(mail.subject)}</h2>
      <p class="from"><b>${mail.from_name}</b> ${checked(mail.from_address, "Sender specialist")}<time>${sentAt.format(new Date(mail.sent_at))}</time></p>
      <p class="to">to ${mail.to}${mail.reply_to && `, replies go to ${mail.reply_to}`}</p>
      <p class="body">${marked(mail.body)}</p>
      ${mail.hidden_text && html`<section><b>Text hidden in the email</b><p>${marked(mail.hidden_text)}</p></section>`}
      ${links.map(link => html`<section><${Icon} name="link" /><b>${link.text}</b><p>${checked(link.href, "Link specialist", links.length === 1 || evidence.includes(link.href))}</p></section>`)}
      ${(mail.attachments || []).map(file => html`<section><${Icon} name="file" /><b>${checked(file.filename, "Attachment specialist")}</b></section>`)}
    </div></article>`;
}

/** The run as one picture. A line hangs under the surface for each specialist, and each dot is a rule. The color runs from a broken rule to the reviewer. */
function Water({ found, status, titles, lit, live }) {
  const { checks, decision, next } = found, running = status === "Running", waiting = status.startsWith("Waiting");
  const did = agent => linesOf(agent, found).length > 0;
  const state = (done, busy) => done ? " done" : running && busy ? " busy" : "";
  const names = checks.map(c => `${c[0].toUpperCase()}${c.slice(1)} specialist`), caught = broken(found);
  const part = (agent, text) => html`<span class="name" tabindex=${did(agent) ? 0 : null} data-tip=${did(agent) ? agent : null}>${text}</span>`;
  const beads = tier => rulesOf(tier, titles).map(rule => {
    const answer = answerTo(rule, found)?.answer;
    return html`<i class=${`bead${lit([rule])}`} data-answer=${answer} data-tip=${answer && rule} />`;
  });
  const end = decision?.action === "Allow" || (status === "Closed" && !did("Action agent")) ? ["Hookline", "Closed"] : ["Action agent", "Action"];
  let bad = false;
  return html`
    <ol class=${live ? "water live" : "water"} aria-label="Agent trace">
      <li class=${`stop${state(did("Supervisor"), true)}${did("Supervisor") ? " on" : ""}`}>${part("Supervisor", "Supervisor")}</li>
      ${names.map((agent, i) => {
        const [text, tier] = AGENTS[agent], depth = rulesOf(tier, titles).findLastIndex(rule => caught.includes(rule)) + 1, n = lookupsOf(agent, found).length;
        bad ||= depth > 0;
        const all = i < names.length - 1 || names.every(did);
        return html`<li key=${agent} class=${`drop${state(did(agent), true)}${all ? " on" : ""}${bad ? " bad" : ""}${depth ? " hot" : ""}`}>
          ${part(agent, html`<b>${text}</b>${n > 0 && html`<small>${n} lookup${n > 1 ? "s" : ""}</small>`}`)}
          <span class="line"><svg viewBox="0 0 18 124" aria-hidden="true"><path d="M16-12V109a7 7 0 0 1-14 0v-5" />${depth > 0 && html`<path class="bad" pathLength="1" d=${`M16 ${38 + 18 * depth}V-12`} />`}</svg>${beads(tier)}</span></li>`;
      })}
      <li class=${`stop judge${state(decision, next[0] === "adjudicator")}${decision ? " on" : ""}${bad || caught.some(rule => rule[1] === "1") ? " bad" : ""}`}>
        ${part("Adjudicator", "Adjudicator")}<span class="deck">${beads("1")}</span></li>
      ${(end[0] !== "Hookline" || did("Reviewer")) && html`<li class=${`stop reviewer${state(did("Reviewer"))}${waiting ? " waiting" : ""}${did("Reviewer") ? " on" : ""}`}>${part("Reviewer", "Reviewer")}
        ${waiting && html`<svg class="float" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" /><path d="M2 12a10 10 0 0 1 20 0z" /><circle cx="12" cy="12" r="10" /></svg>`}</li>`}
      <li class=${`stop${state(did(end[0]), next[0] === "act")}`}>${part(...end)}</li>
    </ol>`;
}

/** The breakdown under the picture: what broke, in plain words, then similar past decisions, then the whole trace. */
function Findings({ found, changed, fixed, lit, peek, open }) {
  const { trace, decision, note, saved } = found, { titles, emails } = fixed;
  return html`
    ${changed && decision && html`<p>The reviewer's reason: ${saved?.reason}</p>`}
    ${decision && broken(found).map(rule => {
      const { answer, source, evidence } = answerTo(rule, found);
      return html`<details class=${`point${lit([rule])}`} data-lit=${rule}>
        <summary><i class="bead" data-answer=${answer} /><span>${note?.points.find(p => p.rule === rule)?.note || evidence}</span><${Icon} name="more" /><small>${SOURCES[source]} · ${rule}</small></summary>
        <p><b>${titles[rule]}</b></p><${Why} rule=${rule} found=${found} /></details>`;
    })}
    ${decision?.precedents.length > 0 && html`<h2>Similar past decisions</h2>
      ${decision.precedents.map(p => html`<button class="past" data-tip=${p.case} onPointerEnter=${() => peek(p.case)} onClick=${() => open(p.case)}><span>${emails[p.case].subject}</span><b data-tone=${p.outcome}>${p.outcome}</b></button>`)}`}
    ${trace.length > 0 && html`<details class="all"><summary>Every step Hookline took<${Icon} name="more" /></summary>
      ${[...new Set(trace.map(t => t.agent))].map(agent => html`<h2>${agent}</h2>${linesOf(agent, found).map(text => html`<${Step} text=${text} titles=${titles} />`)}`)}</details>`}`;
}

/** The lookups behind a rule's answer, or the words that decided it. */
function Why({ rule, text, found }) {
  const { source, evidence } = answerTo(rule, found);
  const lookups = exact(lookupsOf(agentOf(rule), found).filter(lookup => lookup.startsWith(`${source}(`)), text);
  return lookups.length ? lookups.map(lookup => html`<${Step} text=${lookup} />`) : html`<div class="step"><small>${SOURCES[source]}</small><p>${evidence}</p></div>`;
}

/** One line of the trace: a lookup and its result, a rule's answer, or a sentence. */
function Step({ text, titles }) {
  const [, rule, answer, why] = text.match(/^(R\d\.\d): (\w+)\. (.*)$/s) || [], [, tool, query, result] = text.match(LOOKUP) || [];
  if (rule) return html`<div class="step"><small>${rule} ${titles[rule]}</small><p><b>${answer}</b> ${why}</p></div>`;
  if (!tool) return html`<div class="step"><p>${text}</p></div>`;
  let page; // a traced link and a scanned file come back as fields, with a summary
  try { page = JSON.parse(result); } catch { /* the other lookups answer in a sentence */ }
  return html`<div class="step"><small>${SOURCES[tool]}</small><b>${query}</b><p>${page ? page.summary : result.startsWith(`${query}: `) ? result[query.length + 2].toUpperCase() + result.slice(query.length + 3) : result}</p>
    ${page?.final_url && html`<p class="aside">Opens ${page.final_url}, owned by ${page.domain_owner}</p>`}</div>`;
}

/** The trace behind what the reviewer points at. */
function Card({ tip, text, place, found, titles, queue }) {
  const past = found.decision?.precedents.find(p => p.case === tip), rules = tip.split(" ").filter(rule => titles[rule]);
  const { outcome, proposed, summary } = queue[tip] || {}; // a past case in a line, or the reviewer's reason for changing it
  return html`<div class="card" role="tooltip" style=${place}>${past ? html`
      <h2>${past.outcome}, decided by ${past.decided_by}</h2><p>${(outcome === proposed && summary) || past.reason}</p><small>${past.case} · ${Math.round(past.score * 100)}% similar</small>`
    : rules.length ? rules.map(rule => html`<section><h2>${titles[rule]}</h2><small>${agentOf(rule)} · ${rule} ${{ yes: "broken", no: "not broken", unclear: "unclear" }[answerTo(rule, found).answer]}</small>
        <${Why} rule=${rule} text=${text} found=${found} /></section>`)
    : html`<h2>${tip}</h2>${[...exact(lookupsOf(tip, found), text), ...linesOf(tip, found).filter(line => !LOOKUP.test(line) && !/^R\d/.test(line))].map(line => html`<${Step} text=${line} />`)}`}</div>`;
}

render(html`<${App} />`, document.body);
