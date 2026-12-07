import {
  WEEKDAYS, WEEKDAYS_LONG, addDays, formatDuration, formatHours, parseDuration, parseYMD, shortDate,
  sortRecent, todayYMD, weekAfterLastFull, weekByDay, weekDays, weekLabel, weekMatrix, weekStart,
} from '../lib/time.js';
import { cardChoices, editPatches, enteredAt, myRecords, normaliseRecord } from '../lib/everhour.js';
import { History, makeGroup, makeStep } from '../lib/history.js';
import { QUARTER_HOUR, suggestDay } from '../lib/pattern.js';

const RECENT_PAGE = 15;
const MAX_ENTRY = 24 * 3600;
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const $ = (id) => document.getElementById(id);
const history = new History(); // this board's writes from this panel, for Undo / Redo
const IS_MAC = /Mac/.test(navigator.platform);
const KEYS = IS_MAC ? { undo: '⌘Z', redo: '⇧⌘Z' } : { undo: 'Ctrl+Z', redo: 'Ctrl+Y' };

const state = {
  windowId: null,
  tabId: null,
  ctx: null, // {boardId, member: {id, fullName}, board: {name}}
  cards: new Map(), // cardId -> {name, url, closed}
  mine: [], // my normalised records on this board
  monday: weekStart(todayYMD()),
  patternMonday: null, // Suggested Weekly Logs's week; null follows the week after the last full one
  suggestWeeks: 3, // weeks suggestDay looks back; see SUGGEST_WEEKS
  plan: new Map(), // Suggested Weekly Logs's changes to suggestions: `${date}|${cardId}` -> {text} | {removed: true}
  target: 35,
  recentShown: RECENT_PAGE,
  freshId: null, // id to flash once in the recent list
  editing: null, // {id, mode: 'edit' | 'delete'} while an editor is open
  loadSeq: 0,
};

// ---------------------------------------------------------------- tiny DOM helper
function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

// Top line for loading and load errors: kind 'info' or 'error'. The next successful load clears it.
function setStatus(text, kind = 'info') {
  const el = $('status');
  el.hidden = !text;
  el.className = `status ${kind}`;
  el.replaceChildren();
  if (!text) return;
  el.append(h('span', {}, text));
  if (kind === 'error') el.append(h('button', { class: 'link dismiss', title: 'Dismiss', 'aria-label': 'Dismiss', onClick: () => setStatus('') }, '✕'));
}

// Floating bar at the bottom for the outcome of a write, so it is in view wherever the panel is scrolled.
// It offers Undo / Redo whenever the history has something; the keyboard shortcuts work even after it hides.
let toastTimer = null;
function toast(text, { kind = 'note', sticky = false } = {}) {
  const el = $('toast');
  clearTimeout(toastTimer);
  el.hidden = !text;
  el.className = `toast ${kind}`;
  el.replaceChildren();
  if (!text) return;
  el.append(h('span', {}, text));
  const busy = sticky && kind !== 'error';
  if (!busy && history.undo.length) el.append(h('button', { class: 'link', title: `Undo (${KEYS.undo})`, onClick: () => travel('undo') }, 'Undo'));
  if (!busy && history.redo.length) el.append(h('button', { class: 'link', title: `Redo (${KEYS.redo})`, onClick: () => travel('redo') }, 'Redo'));
  el.append(h('button', { class: 'link dismiss', title: 'Dismiss', 'aria-label': 'Dismiss', onClick: () => toast('') }, '✕'));
  if (!sticky) toastTimer = setTimeout(() => toast(''), history.undo.length || history.redo.length ? 30000 : 6000);
}

// Undo or redo the latest step. A "changed somewhere else" refusal from the hook can never succeed, so that
// step is dropped; any other failure keeps it for another try.
let travelling = false;
async function travel(direction) {
  if (travelling) return;
  const undoing = direction === 'undo';
  if (!(undoing ? history.undo : history.redo).length) {
    toast(undoing ? 'Nothing to undo.' : 'Nothing to redo.');
    return;
  }
  travelling = true;
  toast(undoing ? 'Undoing…' : 'Redoing…', { sticky: true });
  try {
    const step = await history.move(direction, async (request) => {
      try {
        await op('updateTime', request);
      } catch (err) {
        if (/changed somewhere else/.test(err?.message ?? '')) err.permanent = true;
        throw err;
      }
    });
    state.freshId = step.id ?? null;
    const what = step.parts ? `${step.parts.length} ${step.parts.length === 1 ? 'entry' : 'entries'} ${step.what}` : step.what;
    toast(`${undoing ? 'Undid' : 'Redid'} ${step.noun}: ${what}.`);
  } catch (err) {
    toast(`${undoing ? 'Undo' : 'Redo'} failed: ${err.message ?? err}`, { kind: 'error', sticky: true });
  } finally {
    travelling = false;
  }
  await load({ quiet: true });
}

// ---------------------------------------------------------------- talking to the Everhour frame
async function op(name, args = {}) {
  if (state.tabId == null) throw new Error('No Trello tab');
  let res;
  try {
    res = await chrome.tabs.sendMessage(state.tabId, { type: 'everhour-op', op: name, args });
  } catch (err) {
    if (/Receiving end does not exist|Could not establish connection/i.test(String(err?.message))) {
      throw new Error('Everhour is not loaded in this tab. Open a board that has the Everhour Power-Up; if you just installed or updated this extension, reload the Trello tab once. If that doesn’t help, check that the extension is allowed on app.everhour.com.');
    }
    throw err;
  }
  if (!res) throw new Error('No answer from Everhour in this tab. Reload the Trello tab.');
  // After an update the panel is already new, but an open Trello tab keeps the old page scripts until it reloads.
  if (!res.ok && /^Unknown request /.test(res.error ?? '')) {
    throw new Error('This Trello tab is still running the previous version of the extension. Reload the Trello tab.');
  }
  if (!res.ok) throw new Error(res.error || 'Everhour request failed');
  return res.data;
}

const isTrelloBoardUrl = (url) => /^https:\/\/trello\.com\/[bc]\//.test(url ?? '');
// tab.url is only visible on sites we may access, so a missing url means either another site or that the
// user withheld trello.com (Firefox: about:addons → Permissions; Chrome: Site access).
const hasTrelloAccess = () => chrome.permissions.contains({ origins: ['https://trello.com/*'] }).catch(() => true);
const NO_ACCESS = 'This extension isn’t allowed on trello.com, so it can’t see which tab is a board. Allow it on trello.com and app.everhour.com in the extension’s site access settings (Firefox: about:addons → Permissions), then reload the Trello tab.';

async function bindActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, windowId: state.windowId });
  const tabId = tab && isTrelloBoardUrl(tab.url) ? tab.id : null;
  if (tabId !== state.tabId) {
    state.tabId = tabId;
    state.ctx = null;
    state.editing = null;
    state.patternMonday = null;
    state.plan.clear();
    expandedChips.clear();
    history.clear();
  }
  if (tabId == null) {
    state.mine = [];
    render();
    const blocked = tab && tab.url === undefined && !(await hasTrelloAccess());
    setStatus(blocked ? NO_ACCESS : 'Open a Trello board that uses Everhour in this window.');
    return false;
  }
  return true;
}

// ---------------------------------------------------------------- loading
// Resolves true once Everhour has been read; false if it could not be, or a newer load took over.
async function load({ quiet = false } = {}) {
  const seq = ++state.loadSeq;
  if (!(await bindActiveTab())) return false;
  let ok = false;
  if (!quiet) setStatus('Loading from Everhour…');
  $('refresh').disabled = $('p-refresh').disabled = true;
  try {
    const [ctx, cards, records] = await Promise.all([
      state.ctx ? Promise.resolve(state.ctx) : op('context'),
      op('cards'),
      op('listTime'),
    ]);
    if (seq !== state.loadSeq) return false; // a newer load started
    if (state.ctx?.boardId && ctx.boardId !== state.ctx.boardId) history.clear(); // same tab, another board
    state.ctx = ctx;
    state.cards = new Map((cards ?? []).map((c) => [c.id, c]));
    state.mine = myRecords(records.map(normaliseRecord), ctx.member.id);
    setStatus('');
    ok = true;
  } catch (err) {
    if (seq !== state.loadSeq) return false;
    setStatus(String(err.message ?? err), 'error');
  } finally {
    if (seq === state.loadSeq) $('refresh').disabled = $('p-refresh').disabled = false;
  }
  render();
  return ok;
}

let reloadTimer = null;
function scheduleReload(delay = 400) {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => load({ quiet: true }), delay);
}

// ---------------------------------------------------------------- rendering
const cardName = (cardId) => {
  const c = state.cards.get(cardId);
  if (!c) return 'Archived or hidden card';
  return c.closed ? `${c.name} (archived)` : c.name;
};
const openCard = (cardId) => op('openCard', { cardId }).catch((err) => setStatus(String(err.message ?? err), 'error'));

function render() {
  $('week-label').textContent = weekLabel(state.monday, Number(todayYMD().slice(0, 4)));
  $('week-label').title = weekLabel(state.monday);
  $('target').value = String(state.target);
  $('who').textContent = state.ctx ? `${state.ctx.member.fullName} · ${state.ctx.board.name}` : '';
  renderAdd();
  renderWeek();
  renderRecent();
  renderPattern();
}

// ---------------------------------------------------------------- suggested weekly logs
// Opens on the week after the last full one and follows it as weeks fill, until the user picks another week.
const gapWeek = () => weekAfterLastFull(state.mine, { today: todayYMD(), targetSeconds: state.target * 3600 });
const patternMonday = () => state.patternMonday ?? gapWeek();

// Suggested entries per day come from the same weekday in the weeks before (suggestDay), plus any card the user
// added from the day's dropdown. The user's changes live in state.plan, keyed `${date}|${cardId}`:
// {text, comment} as edited, {added: true, ...} for a card picked from the dropdown, {removed: true} for a removed one.
// Only Confirm and Confirm All write to Everhour.
const SUGGEST_WEEKS = 3; // default for "Pull from last [X] weeks"; the panel always opens on it
const planKey = (date, cardId) => `${date}|${cardId}`;
// Merge into a suggestion's plan entry, so editing its time keeps its comment and the other way round.
const setPlan = (key, patch) => {
  const { removed, ...prev } = state.plan.get(key) ?? {};
  state.plan.set(key, { ...prev, ...patch });
};
const expandedChips = new Set(); // plan keys of suggestions whose comment field is open
// Confirm needs a day or week to add up to its target. Compare to the minute: Everhour's timer logs seconds,
// and a time typed here is whole minutes, so an exact match in seconds could never be reached.
const fills = (sum, target) => Math.abs(sum - target) < 60;
// A suggestion's time as its field shows it: decimal hours for quarter hours (1.25), h:mm otherwise (3:40).
// parseDuration reads both, like the log form.
const timeText = (seconds) => (seconds % QUARTER_HOUR
  ? `${Math.floor(seconds / 3600)}:${String(Math.round((seconds % 3600) / 60)).padStart(2, '0')}`
  : formatHours(seconds) || '0');

// Open cards this member has ever logged time on, by name: the dropdown's choices.
function myProjects() {
  const ids = new Set(state.mine.map((r) => r.cardId));
  return [...ids].filter((id) => isOpenCard(id)).sort((a, b) => cardName(a).localeCompare(cardName(b)));
}

function patternModel(monday) {
  const day = fullDay(); // 7h of a 35h week: a day already holding that gets no suggestions
  const days = weekByDay(state.mine, monday).map((d) => {
    const logged = new Set(d.items.map((it) => it.cardId));
    const full = d.total >= day;
    const base = full ? [] : suggestDay(state.mine, d.date, state.suggestWeeks).filter((s) => isOpenCard(s.cardId)); // archived cards can't take time
    const baseIds = new Set(base.map((s) => s.cardId));
    const added = [...state.plan]
      .filter(([k, p]) => p.added && k.startsWith(`${d.date}|`))
      .map(([k]) => k.slice(d.date.length + 1))
      .filter((cardId) => !baseIds.has(cardId) && !logged.has(cardId))
      .map((cardId) => ({ cardId, seconds: 0, days: 0, added: true }));
    const suggestions = [...base, ...added]
      .filter((s) => !state.plan.get(planKey(d.date, s.cardId))?.removed)
      .map((s) => {
        const text = state.plan.get(planKey(d.date, s.cardId))?.text ?? (formatHours(s.seconds) || '0');
        const parsed = /^\s*0*(\.0*)?\s*h?\s*$/i.test(text) ? 0 : parseDuration(text); // '0' and '' are a valid 0h
        const valid = parsed !== null && parsed <= MAX_ENTRY;
        // Typed times count as typed, like the log form; only suggestDay's own times are in quarter hours.
        // Rounding typed times too would lock Confirm on any day already holding odd minutes.
        const planned = valid ? parsed : 0;
        const comment = state.plan.get(planKey(d.date, s.cardId))?.comment ?? '';
        return { ...s, text, comment, valid, planned };
      });
    const planned = suggestions.reduce((sum, s) => sum + s.planned, 0);
    // Confirm logs a day's suggestions only when they bring it to exactly a full day and every time is readable.
    const canConfirm = !full && fills(d.total + planned, day) && planned > 0 && suggestions.every((s) => s.valid);
    return { ...d, full, suggestions, planned, sum: d.total + planned, canConfirm };
  });
  const logged = days.reduce((s, d) => s + d.total, 0);
  const planned = days.reduce((s, d) => s + d.planned, 0);
  // Confirm All logs the whole week's suggestions when logged plus suggested is exactly the weekly target;
  // single days needn't be full days.
  const canConfirm = fills(logged + planned, state.target * 3600) && planned > 0 && days.every((d) => d.suggestions.every((x) => x.valid));
  return { days, logged, planned, sum: logged + planned, canConfirm };
}

// Rebuilding the list would take the caret out of a time being typed, so a refresh waits until focus leaves it.
let patternRenderPending = false;
const typingInPattern = () => document.activeElement?.matches?.('#pattern input');
$('pattern').addEventListener('focusout', () => setTimeout(() => {
  if (patternRenderPending && !typingInPattern()) renderPattern();
}, 0));

function patternTotals(model) {
  // Same wording as Log & Edit's week line for what is really logged, then the suggestions beside it.
  const targetSeconds = state.target * 3600;
  const left = targetSeconds - model.logged;
  $('p-logged').textContent = `${formatHours(model.logged) || '0'}h`;
  $('p-of').textContent = `of ${state.target}h`;
  $('p-left').textContent = left > 0 ? `· ${formatDuration(left)} to go` : left < 0 ? `· ${formatDuration(-left)} over` : '· done';
  $('p-suggested').textContent = `${formatHours(model.planned) || '0'}h`;
  // the meter shows logged time only, like Log & Edit's
  const pct = targetSeconds ? Math.min(100, (model.logged / targetSeconds) * 100) : 0;
  $('p-meter').className = `meter ${left === 0 ? 'full' : left < 0 ? 'over' : ''}`;
  $('p-meter').firstChild.style.width = `${pct}%`;
  const all = $('p-confirm-week');
  if (all) {
    all.disabled = !model.canConfirm || confirming !== null;
    all.title = model.canConfirm ? 'Log every suggestion in this week in Everhour'
      : `The week must add up to exactly ${formatDuration(targetSeconds)} to confirm (now ${formatDuration(model.sum)})`;
  }
  for (const d of model.days) {
    const el = document.getElementById(`p-day-${d.date}`);
    if (el) el.textContent = d.sum ? formatDuration(d.sum) : '';
    const btn = document.getElementById(`p-confirm-${d.date}`);
    if (btn) {
      btn.disabled = !d.canConfirm || confirming !== null;
      btn.title = d.canConfirm ? `Log these entries in Everhour for ${shortDate(d.date)}`
        : `The day must add up to exactly ${formatDuration(fullDay())} to confirm (now ${formatDuration(d.sum)})`;
    }
  }
}

// ---- Confirm (one day) and Confirm All (the week): log suggestions in Everhour, then reload so they show as logged
const fullDay = () => (state.target * 3600) / 5;
let confirming = null; // the date, or 'week', being logged, so a refresh meanwhile keeps the buttons busy

// Logs each suggestion above 0h of one day (`busy` is its date) or of the whole week (`busy` is 'week'), one after
// another, as one undo step. It reads Everhour again first and writes only if the same entries still bring the
// day or week to its target: time logged elsewhere since the panel last loaded (another tab, Everhour's own UI)
// would otherwise be logged twice. Stops at the first failure; what went through stays logged and the rest stay
// as suggestions.
async function logSuggestions(busy, label) {
  if (confirming) return;
  const monday = patternMonday();
  const scope = (model) => (busy === 'week' ? model : model.days.find((d) => d.date === busy));
  const entriesOf = (model) => (busy === 'week' ? model.days : model.days.filter((d) => d.date === busy))
    .flatMap((d) => d.suggestions.filter((s) => s.planned > 0).map((s) => ({ ...s, date: d.date })));
  const same = (a, b) => JSON.stringify(a.map((s) => [s.date, s.cardId, s.planned, s.comment.trim()]))
    === JSON.stringify(b.map((s) => [s.date, s.cardId, s.planned, s.comment.trim()]));
  const shown = patternModel(monday);
  if (!scope(shown)?.canConfirm) return;
  confirming = busy;
  clearTimeout(reloadTimer); // the reload below replaces any that was waiting
  renderPattern();
  const fresh = (await load({ quiet: true })) ? patternModel(monday) : null;
  if (!fresh || !scope(fresh)?.canConfirm || !same(entriesOf(fresh), entriesOf(shown))) {
    confirming = null;
    renderPattern();
    toast(fresh ? `Nothing logged: your time ${label} changed in Everhour since it was shown. Check the suggestions and confirm again.`
      : 'Nothing logged: Everhour could not be read again. Try again.', { kind: 'error', sticky: true });
    return;
  }
  const entries = entriesOf(fresh);
  const seconds = entries.reduce((sum, s) => sum + s.planned, 0);
  const steps = [];
  let done = 0;
  let failure = null;
  try {
    for (const s of entries) {
      const comment = s.comment.trim();
      const rec = await op('addTime', { cardId: s.cardId, date: s.date, time: s.planned, comment });
      done++;
      state.plan.delete(planKey(s.date, s.cardId));
      const id = Number(rec?.id) || null;
      const logged = { date: s.date, comment, seconds: s.planned };
      if (id) steps.push(makeStep(id, { ...logged, seconds: 0 }, logged, { noun: 'log', what: `${cardName(s.cardId)}, ${shortDate(s.date)}` }));
    }
  } catch (err) {
    failure = err;
  }
  // One Undo takes back the whole Confirm, or what went through of it.
  if (steps.length) history.push(steps.length === 1 ? steps[0] : makeGroup(steps, { noun: 'confirm', what: label }));
  if (failure) {
    toast(`Logged ${done} of ${entries.length} ${label}, then failed: ${failure.message ?? failure}`, { kind: 'error', sticky: true });
  } else {
    const dates = new Set(busy === 'week' ? weekDays(monday) : [busy]);
    for (const k of [...state.plan.keys()]) if (dates.has(k.slice(0, 10))) state.plan.delete(k);
    for (const k of [...expandedChips]) if (dates.has(k.slice(0, 10))) expandedChips.delete(k);
    toast(`Logged ${formatDuration(seconds)} ${label} (${done} ${done === 1 ? 'entry' : 'entries'}).`);
  }
  confirming = null;
  await load({ quiet: true });
}

function confirmDay(date) {
  return logSuggestions(date, `on ${shortDate(date)}`);
}

function confirmWeek() {
  return logSuggestions('week', `for ${weekLabel(patternMonday(), Number(todayYMD().slice(0, 4)))}`);
}

function renderPattern() {
  const root = $('pattern');
  const ready = state.tabId != null && !!state.ctx;
  const today = todayYMD();
  const monday = patternMonday();
  const gap = ready ? gapWeek() : null;
  $('p-week-label').textContent = weekLabel(monday, Number(today.slice(0, 4)));
  $('p-week-label').title = weekLabel(monday);
  $('p-gap').disabled = !ready || monday === gap;
  if (typingInPattern()) { patternRenderPending = true; return; }
  patternRenderPending = false;
  if (!ready) {
    root.replaceChildren(h('p', { class: 'empty placeholder' }, 'Open a Trello board that uses Everhour to see your weeks.'));
    return;
  }
  const model = patternModel(monday);
  const shown = model.days.filter((d, i) => i < 5 || d.total > 0 || d.suggestions.length); // weekends only when they hold something
  const weekday = (date) => WEEKDAYS_LONG[(parseYMD(date).getUTCDay() + 6) % 7];

  const chip = (d, s) => {
    const key = planKey(d.date, s.cardId);
    const input = h('input', {
      class: `chip-time${s.valid ? '' : ' invalid'}`, value: s.text, inputmode: 'decimal', size: '4',
      'aria-label': `Hours for ${cardName(s.cardId)} on ${shortDate(d.date)}`, title: 'Hours: 1.5, 1:30, 90m or 1h 30m',
      'data-key': key,
      onInput: (e) => {
        setPlan(key, { added: s.added || undefined, text: e.target.value });
        const m = patternModel(monday);
        e.target.classList.toggle('invalid', !m.days.find((x) => x.date === d.date).suggestions.find((x) => x.cardId === s.cardId).valid);
        patternTotals(m);
      },
      // leaving the field shows the time as it will be logged
      onChange: (e) => {
        const now = patternModel(monday).days.find((x) => x.date === d.date).suggestions.find((x) => x.cardId === s.cardId);
        if (!now?.valid) return;
        e.target.value = timeText(now.planned);
        setPlan(key, { added: s.added || undefined, text: e.target.value });
      },
    });
    const open = expandedChips.has(key);
    const toggle = () => {
      if (open) expandedChips.delete(key); else expandedChips.add(key);
      renderPattern();
      if (!open) document.querySelector(`#pattern input[data-comment-key="${CSS.escape(key)}"]`)?.focus();
    };
    const title = s.added ? 'Added by you' : `On ${s.days} of the last ${state.suggestWeeks} ${weekday(d.date)}s; median ${formatDuration(s.seconds)}`;
    const comment = s.comment.trim();
    return h('li', {
      class: `chip suggestion${open ? ' expanded' : ''}`, title: `${title}. Click to ${open ? 'close' : 'add a comment'}.`,
      // clicking the chip itself, not its time, comment or buttons, opens and closes the comment
      onClick: (e) => { if (!e.target.closest('input, button')) toggle(); },
    },
    h('span', { class: 'name' }, cardName(s.cardId)),
    input, h('span', { class: 'muted unit' }, 'h'),
    // a chevron hints that the chip opens; once it holds a comment, the comment icon takes its place
    comment && !open
      ? h('span', { class: 'comment-icon', title: `Comment: ${comment}`, 'aria-label': `Comment: ${comment}` }, '💬')
      : h('span', { class: 'chevron', 'aria-hidden': 'true' }, open ? '▴' : '▾'),
    h('button', {
      class: 'link remove', title: 'Remove', 'aria-label': `Remove ${cardName(s.cardId)} from ${shortDate(d.date)}`,
      onClick: () => { state.plan.set(key, { removed: true }); expandedChips.delete(key); renderPattern(); },
    }, '✕'),
    open ? h('input', {
      class: 'chip-comment', value: s.comment, maxlength: '2000', placeholder: 'Comment (optional)',
      'aria-label': `Comment for ${cardName(s.cardId)} on ${shortDate(d.date)}`, 'data-comment-key': key,
      onInput: (e) => setPlan(key, { added: s.added || undefined, comment: e.target.value }),
      onKeydown: (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); toggle(); } },
    }) : null);
  };

  root.replaceChildren(
    h('div', { class: 'pattern-head' },
      pullControl(),
      h('div', { class: 'total-line' },
        h('span', { class: 'big', id: 'p-logged' }), h('span', { class: 'muted', id: 'p-of' }), h('span', { class: 'muted', id: 'p-left' }),
        h('span', { class: 'suggested-total' },
          h('span', { class: 'big suggested', id: 'p-suggested' }), h('span', { class: 'muted' }, 'suggested'))),
      h('div', { class: 'meter', id: 'p-meter' }, h('div'))),
    h('ol', { class: 'pattern-days' }, shown.map((d) =>
      h('li', { class: d.date === today ? 'today' : null },
        h('div', { class: 'day-head' },
          h('span', { class: 'day-name' }, weekday(d.date)),
          h('span', { class: 'day-date' }, shortDate(d.date).split(' ').slice(1).join(' ')),
          h('span', { class: 'day-total', id: `p-day-${d.date}` })),
        h('ul', { class: 'chips' },
          d.items.map((it) => h('li', {
            class: 'chip locked',
            // one line per entry comment, the same wording as a suggestion's 💬
            title: it.comments.length ? it.comments.map((c) => `Comment: ${c}`).join('\n') : 'Logged in Everhour, no comment',
          },
            h('span', { class: 'name' }, cardName(it.cardId)),
            h('span', { class: 'chip-time' }, `${formatHours(it.seconds)}h`),
            h('span', { class: 'lock', 'aria-label': 'Logged' }, '🔒'))),
          d.suggestions.map((s) => chip(d, s)),
          addChip(d)),
        d.full ? null : h('div', { class: 'confirm-row' },
          h('button', {
            id: `p-confirm-${d.date}`, class: 'primary confirm-all',
            onClick: () => confirmDay(d.date),
          }, confirming === d.date ? 'Logging…' : 'Confirm'))))),
    h('div', { class: 'confirm-row confirm-week' },
      h('button', { id: 'p-confirm-week', class: 'primary confirm-all', onClick: confirmWeek },
        confirming === 'week' ? 'Logging…' : 'Confirm All')),
  );
  patternTotals(model);
}

// "Pull from last [X] weeks [⟳]": how many weeks back suggestDay looks. Pressing the button (or Enter) applies
// the number, clamped to 1–100, and rebuilds the week's suggestions from scratch.
const PULL_MIN = 1;
const PULL_MAX = 100;
function pullControl() {
  // The go arrow turns blue while the field holds a number other than the one in use, i.e. pressing it pulls new data.
  const markPending = () => {
    const n = Math.round(Number(field.value));
    go.classList.toggle('pending', Number.isFinite(n) && n !== state.suggestWeeks);
  };
  const field = h('input', {
    id: 'p-weeks', type: 'number', min: String(PULL_MIN), max: String(PULL_MAX), step: '1', value: String(state.suggestWeeks),
    inputmode: 'numeric', 'aria-label': 'Weeks to pull suggestions from',
    onKeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); applyPull(); } },
    onInput: () => markPending(),
  });
  // Our own ▴▾ instead of the native spin arrows, which Firefox can't space away from the number.
  const step = (by) => {
    const n = Math.round(Number(field.value)) || state.suggestWeeks;
    field.value = String(Math.min(PULL_MAX, Math.max(PULL_MIN, n + by)));
    markPending();
  };
  const go = h('button', { class: 'icon pull-go', title: 'Pull suggestions again from this many weeks', 'aria-label': 'Pull suggestions', onClick: applyPull }, '⟳');
  return h('div', { class: 'pull' },
    h('label', { for: 'p-weeks' }, 'Pull from last'),
    h('span', { class: 'stepper' },
      field,
      h('span', { class: 'steps' },
        h('button', { type: 'button', tabindex: '-1', title: 'One more week', 'aria-label': 'One more week', onClick: () => step(1) }, '▴'),
        h('button', { type: 'button', tabindex: '-1', title: 'One fewer week', 'aria-label': 'One fewer week', onClick: () => step(-1) }, '▾'))),
    h('span', {}, 'weeks'),
    go);
}
function applyPull() {
  const n = Math.round(Number($('p-weeks').value));
  state.suggestWeeks = Number.isFinite(n) ? Math.min(PULL_MAX, Math.max(PULL_MIN, n)) : SUGGEST_WEEKS;
  // start the shown week over: drop its edits, added cards, comments and open chips
  const dates = new Set(weekDays(patternMonday()));
  for (const k of [...state.plan.keys()]) if (dates.has(k.slice(0, 10))) state.plan.delete(k);
  for (const k of [...expandedChips]) if (dates.has(k.slice(0, 10))) expandedChips.delete(k);
  $('p-weeks').blur();
  renderPattern();
}

// Last item of each day that isn't already full: a dropdown of the member's projects not already on that day.
// Picking one adds it at 0h and puts the caret in its time.
function addChip(d) {
  if (d.full) return null;
  const taken = new Set([...d.items, ...d.suggestions].map((x) => x.cardId));
  const choices = myProjects().filter((id) => !taken.has(id));
  if (!choices.length) return null;
  const select = h('select', {
    'aria-label': `Add a project to ${shortDate(d.date)}`,
    onChange: (e) => {
      const key = planKey(d.date, e.target.value);
      state.plan.set(key, { added: true, text: '0' });
      renderPattern();
      const input = document.querySelector(`#pattern input[data-key="${CSS.escape(key)}"]`);
      input?.focus();
      input?.select();
    },
  },
  h('option', { value: '', selected: true, disabled: true }, '+ Add project…'),
  choices.map((id) => h('option', { value: id }, cardName(id))));
  return h('li', { class: 'chip add-chip' }, select);
}

// ---------------------------------------------------------------- log new time
const add = {
  form: $('add'), card: $('add-card'), date: $('add-date'), time: $('add-time'), comment: $('add-comment'), error: $('add-error'),
};
let cardOptionsKey = '';

// Today when looking at this week, otherwise the Monday of the week on screen.
const defaultAddDate = () => (weekStart(todayYMD()) === state.monday ? todayYMD() : state.monday);
const isOpenCard = (id) => !!id && state.cards.has(id) && !state.cards.get(id).closed;

// The <select> is rebuilt only when the card list changes, so a refresh doesn't close it or lose the choice.
function renderAdd() {
  const ready = state.tabId != null && !!state.ctx;
  add.form.hidden = !ready;
  if (!ready) return;
  const { recent, groups } = cardChoices([...state.cards.values()], state.mine);
  const key = JSON.stringify([recent.map((c) => c.id), groups.map((g) => [g.list, g.cards.map((c) => [c.id, c.name])])]);
  if (key === cardOptionsKey) return;
  cardOptionsKey = key;
  const keep = add.card.value;
  const option = (c) => h('option', { value: c.id }, c.name);
  add.card.replaceChildren(
    h('option', { value: '', disabled: true }, 'Choose a card…'),
    ...(recent.length ? [h('optgroup', { label: 'Recently used' }, recent.map(option))] : []),
    ...groups.map((g) => h('optgroup', { label: g.list }, g.cards.map(option))));
  add.card.value = isOpenCard(keep) ? keep : recent[0]?.id ?? '';
}

function prefillAdd(cardId, date) {
  if (isOpenCard(cardId)) add.card.value = cardId;
  add.date.value = date;
  add.error.hidden = true;
  add.form.scrollIntoView({ block: 'nearest' });
  add.time.focus();
  add.time.select();
}

add.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const cardId = add.card.value;
  const seconds = parseDuration(add.time.value);
  const date = add.date.value;
  const comment = add.comment.value.trim();
  const fail = (message, field) => {
    add.error.textContent = message;
    add.error.hidden = false;
    field?.focus();
  };
  if (!isOpenCard(cardId)) return fail('Choose a card.', add.card);
  if (seconds == null) return fail('Time not understood. Try 1.5, 1:30, 90m or 1h 30m.', add.time);
  if (seconds > MAX_ENTRY) return fail('At most 24 h in one entry.', add.time);
  if (!YMD.test(date)) return fail('Pick a date.', add.date);
  add.error.hidden = true;
  const controls = [...add.form.elements];
  controls.forEach((el) => { el.disabled = true; });
  let rec;
  try {
    rec = await op('addTime', { cardId, date, time: seconds, comment });
  } catch (err) {
    controls.forEach((el) => { el.disabled = false; });
    return fail(String(err.message ?? err));
  }
  controls.forEach((el) => { el.disabled = false; });
  add.time.value = '';
  add.comment.value = '';
  add.time.focus();
  const id = Number(rec?.id) || null;
  state.freshId = id;
  if (weekStart(date) !== state.monday) { state.monday = weekStart(date); saveSettings(); }
  const logged = { date, comment, seconds };
  if (id) history.push(makeStep(id, { ...logged, seconds: 0 }, logged, { noun: 'log', what: `${cardName(cardId)}, ${shortDate(date)}` }));
  toast(`Logged ${formatDuration(seconds)} on ${cardName(cardId)}, ${shortDate(date)}.`);
  await load({ quiet: true });
});

function renderWeek() {
  const box = $('week');
  box.replaceChildren();
  if (state.tabId == null || !state.ctx) return;
  const m = weekMatrix(state.mine.map((r) => ({ ...r, cardName: cardName(r.cardId) })), state.monday);
  const today = todayYMD();
  const targetSec = state.target * 3600;
  const pct = targetSec ? Math.min(100, (m.total / targetSec) * 100) : 0;
  const left = targetSec - m.total;
  box.append(
    h('div', { class: 'total-line' },
      h('span', { class: 'big' }, `${formatHours(m.total) || '0'}h`),
      h('span', { class: 'muted' }, `of ${state.target}h`),
      h('span', { class: 'muted' }, left > 0 ? `· ${formatDuration(left)} to go` : left < 0 ? `· ${formatDuration(-left)} over` : '· done')),
    h('div', { class: `meter ${left === 0 ? 'full' : left < 0 ? 'over' : ''}` }, h('div', { style: `width:${pct}%` })),
  );
  if (!m.rows.length) {
    box.append(h('div', { class: 'empty' }, 'No time logged by you this week.'));
    return;
  }
  const dayHead = m.days.map((d, i) => h('th', { class: d === today ? 'today' : null, title: shortDate(d) },
    WEEKDAYS[i].slice(0, 2), h('br'), String(parseYMD(d).getUTCDate())));
  const body = m.rows.map((row) => h('tr', {},
    h('td', { class: 'card' }, h('button', { title: `${row.cardName} — open card`, onClick: () => openCard(row.cardId) }, row.cardName)),
    row.perDay.map((s, i) => {
      const loggable = isOpenCard(row.cardId);
      return h('td', {
        class: [s ? '' : 'zero', m.days[i] === today ? 'today' : '', loggable ? 'cell' : ''].join(' ').trim() || null,
        title: loggable ? `Log time on ${row.cardName}, ${shortDate(m.days[i])}` : null,
        onClick: loggable ? () => prefillAdd(row.cardId, m.days[i]) : null,
      }, formatHours(s) || '·');
    }),
    h('td', { class: 'sum' }, formatHours(row.total))));
  box.append(h('table', {},
    h('thead', {}, h('tr', {}, h('th', { class: 'card' }, 'Card'), dayHead, h('th', { class: 'sum' }, 'Σ'))),
    h('tbody', {}, body),
    h('tfoot', {}, h('tr', {},
      h('td', { class: 'card' }, 'Total'),
      m.dayTotals.map((s, i) => h('td', { class: m.days[i] === today ? 'today' : null }, formatHours(s) || '·')),
      h('td', { class: 'sum' }, formatHours(m.total) || '0')))));
}

// While an editor is open the list is left alone, so a background refresh can't wipe what is being typed.
function renderRecent({ force = false } = {}) {
  if (state.editing && !force) return;
  const list = $('recent');
  list.replaceChildren();
  const recent = sortRecent(state.mine);
  $('more').hidden = recent.length <= state.recentShown;
  if (state.tabId == null || !state.ctx) return;
  if (!recent.length) {
    list.append(h('li', { class: 'empty' }, 'You have no time on this board yet.'));
    return;
  }
  for (const rec of recent.slice(0, state.recentShown)) list.append(recentItem(rec));
  state.freshId = null; // flash once
}

function recentItem(rec) {
  const ed = state.editing?.id === rec.id ? state.editing : null;
  const entered = enteredAt(rec.createdAt);
  const li = h('li', {
    class: [rec.id === state.freshId ? 'fresh' : '', ed ? 'open' : ''].join(' ').trim() || null,
    'data-id': rec.id,
    title: ed ? null : 'Click to edit',
    onClick: (e) => { if (!e.target.closest('button, input, form, .confirm')) openEditor(rec.id, 'edit'); },
  });
  li.append(h('div', { class: 'row' },
    h('div', { class: 'what' },
      h('span', { class: 'name' }, cardName(rec.cardId)),
      h('span', { class: 'meta' }, `${shortDate(rec.date)}${entered ? ` · entered ${entered}` : ''}`)),
    h('span', { class: 'dur' }, formatDuration(rec.seconds)),
    h('span', { class: 'actions' },
      h('button', { title: 'Edit', 'aria-label': 'Edit entry', onClick: () => openEditor(rec.id, 'edit') }, '✎'),
      h('button', { class: 'danger', title: 'Delete', 'aria-label': 'Delete entry', onClick: () => openEditor(rec.id, 'delete') }, '🗑'))));
  if (rec.comment) li.append(h('div', { class: 'comment' }, rec.comment));
  if (ed?.mode === 'edit') li.append(editForm(rec));
  if (ed?.mode === 'delete') li.append(deleteConfirm(rec));
  return li;
}

// ---------------------------------------------------------------- edit and delete
function openEditor(id, mode) {
  state.editing = { id, mode };
  renderRecent({ force: true });
}

function closeEditor() {
  state.editing = null;
  renderRecent({ force: true });
}

const onEscape = (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closeEditor(); }
};

function editForm(rec) {
  const dur = h('input', { id: 'ed-dur', value: formatDuration(rec.seconds), autocomplete: 'off', placeholder: '1.5 · 1:30 · 90m' });
  const date = h('input', { id: 'ed-date', type: 'date', value: rec.date, required: true });
  const comment = h('input', { id: 'ed-comment', value: rec.comment, maxlength: 2000, autocomplete: 'off' });
  const error = h('div', { class: 'error', hidden: true });
  const form = h('form', { class: 'edit', onKeydown: onEscape },
    h('label', { for: 'ed-dur' }, 'Time'), dur,
    h('label', { for: 'ed-date' }, 'Date'), date,
    h('label', { for: 'ed-comment' }, 'Comment'), comment,
    error,
    h('div', { class: 'buttons' },
      h('button', { type: 'button', class: 'link', onClick: () => openCard(rec.cardId) }, 'Open card ↗'),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', onClick: closeEditor }, 'Cancel'),
      h('button', { type: 'submit', class: 'primary' }, 'Save')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const seconds = parseDuration(dur.value);
    if (seconds == null) return showError(form, 'Time not understood. Try 1.5, 1:30, 90m or 1h 30m.');
    if (seconds > MAX_ENTRY) return showError(form, 'At most 24 h in one entry.');
    if (!YMD.test(date.value)) return showError(form, 'Pick a date.');
    const text = comment.value.trim();
    const patches = editPatches(rec, { seconds, date: date.value, comment: text === rec.comment.trim() ? undefined : text });
    if (!patches.length) return closeEditor();
    write(rec, patches, form, 'Saved');
  });
  requestAnimationFrame(() => { dur.focus(); dur.select(); });
  return form;
}

function deleteConfirm(rec) {
  const yes = h('button', { class: 'danger', onClick: () => write(rec, [{ time: 0 }], box, 'Deleted') }, 'Delete');
  const box = h('div', { class: 'confirm', onKeydown: onEscape },
    h('span', {}, `Delete ${formatDuration(rec.seconds)} on ${shortDate(rec.date)}?`),
    h('button', { onClick: closeEditor }, 'Cancel'),
    yes,
    h('div', { class: 'error', hidden: true }));
  requestAnimationFrame(() => yes.focus());
  return box;
}

function showError(box, message) {
  const el = box.querySelector('.error');
  el.textContent = message;
  el.hidden = false;
}

const applyPatches = (rec, patches) => patches.reduce((r, p) => ({
  ...r,
  ...('date' in p && { date: p.date }),
  ...('comment' in p && { comment: p.comment }),
  ...('time' in p && { seconds: p.time }),
}), rec);

// Send the PUTs, record the step for Undo / Redo, and refresh. A delete is time 0, so the record survives.
async function write(rec, patches, box, verb) {
  const controls = [...box.querySelectorAll('input, button')];
  controls.forEach((el) => { el.disabled = true; });
  box.querySelector('.error').hidden = true;
  try {
    await op('updateTime', { id: rec.id, patches });
  } catch (err) {
    controls.forEach((el) => { el.disabled = false; });
    showError(box, String(err.message ?? err));
    return;
  }
  const after = applyPatches(rec, patches);
  state.editing = null;
  state.freshId = rec.id;
  history.push(makeStep(rec.id, rec, after, { noun: verb === 'Deleted' ? 'delete' : 'edit', what: `${cardName(rec.cardId)}, ${shortDate(after.date)}` }));
  toast(`${verb}: ${cardName(rec.cardId)}, ${formatDuration(after.seconds || rec.seconds)} on ${shortDate(after.date)}.`);
  await load({ quiet: true });
}

// ---------------------------------------------------------------- wiring
async function saveSettings() {
  await chrome.storage.local.set({ monday: state.monday, target: state.target });
}
function goWeek(monday) {
  state.monday = monday;
  add.date.value = defaultAddDate();
  saveSettings();
  render();
}

// ---------------------------------------------------------------- tabs
const TABS = ['log', 'pattern'];
let currentView = 'log';
function showView(name, { focus = false, save = true } = {}) {
  if (!TABS.includes(name)) name = 'log';
  currentView = name;
  for (const t of TABS) {
    const tab = $(`tab-${t}`);
    const on = t === name;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $(`view-${t}`).hidden = !on;
    if (on && focus) tab.focus();
  }
  for (const el of document.querySelectorAll('[data-view]')) el.hidden = el.dataset.view !== name;
  if (save) chrome.storage.local.set({ view: name });
}
for (const t of TABS) $(`tab-${t}`).addEventListener('click', () => showView(t));
document.querySelector('.tabs').addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (!step) return;
  e.preventDefault();
  showView(TABS[(TABS.indexOf(currentView) + step + TABS.length) % TABS.length], { focus: true });
});

$('prev').addEventListener('click', () => goWeek(addDays(state.monday, -7)));
$('next').addEventListener('click', () => goWeek(addDays(state.monday, 7)));
$('this-week').addEventListener('click', () => goWeek(weekStart(todayYMD())));
$('refresh').addEventListener('click', () => load());
function goPatternWeek(monday) {
  state.patternMonday = monday;
  renderPattern();
}
$('p-prev').addEventListener('click', () => goPatternWeek(addDays(patternMonday(), -7)));
$('p-next').addEventListener('click', () => goPatternWeek(addDays(patternMonday(), 7)));
$('p-gap').addEventListener('click', () => goPatternWeek(null));
$('p-refresh').addEventListener('click', () => load());
$('more').addEventListener('click', () => { state.recentShown += RECENT_PAGE; renderRecent({ force: true }); });
$('target').addEventListener('change', () => {
  const v = Number($('target').value);
  if (v > 0 && v <= 80) { state.target = v; saveSettings(); }
  render();
});

chrome.runtime.onMessage.addListener((msg, sender) => {
  if (sender.tab?.id !== state.tabId) return;
  if (msg?.type === 'time-changed') {
    // Confirm and Undo write one entry after another and reload once when done; a reload per entry would
    // fetch the board's whole time history each time.
    if (confirming || travelling) return;
    if (msg.method === 'POST' && msg.id) state.freshId = Number(msg.id);
    scheduleReload(400);
  } else if (msg?.type === 'everhour-ready') {
    state.ctx = null; // board may have changed
    scheduleReload(600);
  }
});
chrome.tabs.onActivated.addListener(({ windowId }) => { if (windowId === state.windowId) load(); });
chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (tab.windowId !== state.windowId || !tab.active) return;
  if (info.url && !isTrelloBoardUrl(info.url)) load();
});
// ⌘Z / Ctrl+Z undo; ⇧⌘Z / Ctrl+Shift+Z / Ctrl+Y redo.
document.addEventListener('keydown', (e) => {
  if (currentView !== 'log') return;
  const key = e.key.toLowerCase();
  let direction = null;
  if ((e.metaKey || e.ctrlKey) && !e.altKey && key === 'z') direction = e.shiftKey ? 'redo' : 'undo';
  else if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && key === 'y') direction = 'redo';
  if (!direction) return;
  const field = e.target.closest?.('input, textarea, select');
  if (field && field.value !== '') return; // a field with text keeps its own undo; an empty one (e.g. time after Log) doesn't need it
  e.preventDefault();
  travel(direction);
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') scheduleReload(0); });

(async function init() {
  state.windowId = (await chrome.windows.getCurrent()).id;
  const saved = await chrome.storage.local.get(['monday', 'target', 'view']);
  showView(saved.view, { save: false });
  if (typeof saved.monday === 'string' && YMD.test(saved.monday)) state.monday = weekStart(saved.monday);
  if (Number(saved.target) > 0) state.target = Number(saved.target);
  add.date.value = defaultAddDate();
  render();
  await load();
})();
