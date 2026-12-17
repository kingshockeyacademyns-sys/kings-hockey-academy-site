import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const root = document.querySelector('.general-schedule-page');
if (root) {
  const configured = window.KHA_SUPABASE_URL?.startsWith('https://') && window.KHA_SUPABASE_PUBLISHABLE_KEY;
  const client = configured ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
  const $ = selector => document.querySelector(selector);
  const status = $('[data-schedule-status]');
  const calendarView = $('[data-calendar-view]');
  const listView = $('[data-list-view]');
  const emptyState = $('[data-schedule-empty]');
  const programFilter = $('[data-filter-program]');
  const ageFilter = $('[data-filter-age]');
  const monthGrid = $('[data-month-grid]');
  const miniGrid = $('[data-mini-calendar]');
  const dialog = $('[data-session-dialog]');
  const today = new Date();
  const todayKey = dateKey(today);
  let programs = [];
  let sessions = [];
  let visibleSessions = [];
  let view = 'calendar';
  let monthCursor = new Date(today.getFullYear(), today.getMonth(), 1);
  let miniCursor = new Date(today.getFullYear(), today.getMonth(), 1);
  let selectedDate = todayKey;

  function dateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  function dateFromKey(key) {
    const [y, m, d] = String(key).split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function esc(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  }
  function formatDate(key, options = { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) {
    return dateFromKey(key).toLocaleDateString('en-CA', options);
  }
  function formatTime(value) {
    if (!value) return 'Time to be confirmed';
    const [hour, minute] = value.split(':').map(Number);
    const date = new Date(2000, 0, 1, hour, minute || 0);
    return date.toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' }).replace(' ', ' ').toLowerCase();
  }
  function getProgram(id) { return programs.find(program => String(program.id) === String(id)); }
  function registrationIsOpen(program) {
    if (!program?.is_open) return false;
    if (program.registration_closes_on && program.registration_closes_on < todayKey) return false;
    return true;
  }
  function programAgeGroups(program) {
    return String(program?.age_groups || '').split(/[,;|]/).map(item => item.trim()).filter(Boolean);
  }
  function sessionLocation(session) {
    return session.location || getProgram(session.program_id)?.location || 'Location to be confirmed';
  }
  function sessionTime(session) {
    return session.end_time ? `${formatTime(session.start_time)} – ${formatTime(session.end_time)}` : formatTime(session.start_time);
  }
  function sortSessions(rows) {
    return [...rows].sort((a, b) => `${a.session_date}T${a.start_time || '00:00'}`.localeCompare(`${b.session_date}T${b.start_time || '00:00'}`));
  }
  function applyFilters() {
    const selectedProgram = programFilter.value;
    const selectedAge = ageFilter.value;
    visibleSessions = sortSessions(sessions.filter(session => {
      const program = getProgram(session.program_id);
      if (!program) return false;
      if (selectedProgram !== 'all' && String(program.id) !== selectedProgram) return false;
      if (selectedAge !== 'all' && !programAgeGroups(program).includes(selectedAge)) return false;
      return true;
    }));
    renderCalendar();
    renderList();
    renderSelectedDay();
    const filtered = visibleSessions.length;
    if (programs.length === 0) {
      status.textContent = 'No approved academy sessions are currently published.';
    } else {
      status.textContent = filtered
        ? `${filtered} approved session${filtered === 1 ? '' : 's'} across ${new Set(visibleSessions.map(row => row.program_id)).size} approved program${new Set(visibleSessions.map(row => row.program_id)).size === 1 ? '' : 's'}.`
        : 'No sessions match the selected filters.';
    }
  }
  function renderProgramFilters() {
    const sortedPrograms = [...programs].sort((a, b) => String(a.title).localeCompare(String(b.title)));
    programFilter.innerHTML = '<option value="all">All programs</option>' + sortedPrograms.map(program => `<option value="${esc(program.id)}">${esc(program.title)}</option>`).join('');
    const ages = [...new Set(programs.flatMap(programAgeGroups))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    ageFilter.innerHTML = '<option value="all">All age groups</option>' + ages.map(age => `<option value="${esc(age)}">${esc(age)}</option>`).join('');
  }
  function monthSessions(year, month) {
    return visibleSessions.filter(session => {
      const date = dateFromKey(session.session_date);
      return date.getFullYear() === year && date.getMonth() === month;
    });
  }
  function renderMiniCalendar() {
    const year = miniCursor.getFullYear();
    const month = miniCursor.getMonth();
    $('[data-mini-month-label]').textContent = miniCursor.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const previousDays = new Date(year, month, 0).getDate();
    const sessionDates = new Map();
    visibleSessions.forEach(session => {
      if (!sessionDates.has(session.session_date)) sessionDates.set(session.session_date, []);
      sessionDates.get(session.session_date).push(session);
    });
    let html = '';
    for (let index = 0; index < 42; index++) {
      let day, date, outside = false;
      if (index < firstDay) { day = previousDays - firstDay + index + 1; date = new Date(year, month - 1, day); outside = true; }
      else if (index >= firstDay + daysInMonth) { day = index - firstDay - daysInMonth + 1; date = new Date(year, month + 1, day); outside = true; }
      else { day = index - firstDay + 1; date = new Date(year, month, day); }
      const key = dateKey(date);
      const rows = sessionDates.get(key) || [];
      const hasPast = rows.some(session => session.session_date < todayKey);
      const hasUpcoming = rows.some(session => session.session_date >= todayKey);
      html += `<button type="button" class="${outside ? 'is-outside ' : ''}${key === selectedDate ? 'is-selected ' : ''}${key === todayKey ? 'is-today ' : ''}${rows.length ? 'has-sessions ' : ''}${hasPast ? 'has-past-sessions ' : ''}${hasUpcoming ? 'has-upcoming-sessions' : ''}" data-pick-date="${key}" aria-label="${esc(formatDate(key))}${rows.length ? `, ${rows.length} session${rows.length === 1 ? '' : 's'}` : ''}">${day}</button>`;
    }
    miniGrid.innerHTML = html;
    miniGrid.querySelectorAll('[data-pick-date]').forEach(button => button.addEventListener('click', () => {
      selectedDate = button.dataset.pickDate;
      const picked = dateFromKey(selectedDate);
      monthCursor = new Date(picked.getFullYear(), picked.getMonth(), 1);
      miniCursor = new Date(picked.getFullYear(), picked.getMonth(), 1);
      renderCalendar(); renderMiniCalendar(); renderSelectedDay();
    }));
  }
  function renderCalendar() {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    $('[data-month-label]').textContent = monthCursor.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' });
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const previousDays = new Date(year, month, 0).getDate();
    const sessionDates = new Map();
    monthSessions(year, month).forEach(session => {
      if (!sessionDates.has(session.session_date)) sessionDates.set(session.session_date, []);
      sessionDates.get(session.session_date).push(session);
    });
    let html = '';
    for (let index = 0; index < 42; index++) {
      let day, date, outside = false;
      if (index < firstDay) { day = previousDays - firstDay + index + 1; date = new Date(year, month - 1, day); outside = true; }
      else if (index >= firstDay + daysInMonth) { day = index - firstDay - daysInMonth + 1; date = new Date(year, month + 1, day); outside = true; }
      else { day = index - firstDay + 1; date = new Date(year, month, day); }
      const key = dateKey(date);
      const rows = sessionDates.get(key) || [];
      const visible = rows.slice(0, 2);
      const chips = visible.map(session => {
        const program = getProgram(session.program_id);
        const sessionState = key < todayKey ? 'is-past' : key === todayKey ? 'is-today' : 'is-upcoming';
        return `<span class="month-event-chip ${sessionState}" title="${esc(program?.title)} — ${esc(sessionTime(session))}">${esc(program?.title || 'Program')}<small>${esc(formatTime(session.start_time))}</small></span>`;
      }).join('');
      const more = rows.length > 2 ? `<span class="month-event-more">+${rows.length - 2} more</span>` : '';
      const hasPast = rows.some(session => session.session_date < todayKey);
      const hasUpcoming = rows.some(session => session.session_date > todayKey);
      const dayState = key < todayKey ? 'is-past ' : key === todayKey ? 'is-today ' : 'is-upcoming ';
      html += `<button type="button" class="month-day ${dayState}${outside ? 'is-outside ' : ''}${key === selectedDate ? 'is-selected ' : ''}${key === todayKey ? 'is-today ' : ''}${rows.length ? 'has-session-indicator ' : ''}${hasPast ? 'has-past-sessions ' : ''}${hasUpcoming ? 'has-upcoming-sessions' : ''}" data-pick-month-date="${key}" aria-label="${esc(formatDate(key))}, ${rows.length} session${rows.length === 1 ? '' : 's'}"><span class="month-day-number"><span>${day}</span><span>${rows.length || ''}</span></span><span class="month-day-events">${chips}${more}</span></button>`;
    }
    monthGrid.innerHTML = html;
    monthGrid.querySelectorAll('[data-pick-month-date]').forEach(button => button.addEventListener('click', () => {
      selectedDate = button.dataset.pickMonthDate;
      const picked = dateFromKey(selectedDate);
      miniCursor = new Date(picked.getFullYear(), picked.getMonth(), 1);
      renderCalendar(); renderMiniCalendar(); renderSelectedDay();
    }));
    renderMiniCalendar();
  }
  function sessionCard(session, compact = false) {
    const program = getProgram(session.program_id);
    if (!program) return '';
    return `<article class="selected-day-event ${compact ? 'is-compact' : ''}"><div class="selected-day-event-time">${esc(sessionTime(session))}</div><div class="selected-day-event-copy"><strong>${esc(program.title)}</strong><small>${esc(sessionLocation(session))}${programAgeGroups(program).length ? ` · ${esc(programAgeGroups(program).join(', '))}` : ''}</small></div><button type="button" class="schedule-small-button" data-session-details="${esc(session.id)}">Details</button></article>`;
  }
  function renderSelectedDay() {
    const dayRows = visibleSessions.filter(session => session.session_date === selectedDate);
    $('[data-selected-day-title]').textContent = formatDate(selectedDate);
    $('[data-selected-day-count]').textContent = `${dayRows.length} session${dayRows.length === 1 ? '' : 's'}`;
    $('[data-selected-day-events]').innerHTML = dayRows.length ? dayRows.map(row => sessionCard(row)).join('') : '<p class="schedule-empty-inline">No approved academy sessions are scheduled for this date.</p>';
    $('[data-selected-day-events]').querySelectorAll('[data-session-details]').forEach(button => button.addEventListener('click', () => openDetails(button.dataset.sessionDetails)));
  }
  function renderList() {
    const rows = visibleSessions.filter(session => session.session_date >= todayKey);
    $('[data-list-count]').textContent = `${rows.length} upcoming session${rows.length === 1 ? '' : 's'}`;
    if (!rows.length) {
      const message = sessions.length === 0
        ? 'No approved academy sessions are currently published.'
        : 'No upcoming sessions match the selected filters.';
      $('[data-schedule-list]').innerHTML = `<p class="schedule-empty-inline">${message}</p>`;
      return;
    }
    $('[data-schedule-list]').innerHTML = rows.map(session => {
      const program = getProgram(session.program_id);
      const date = dateFromKey(session.session_date);
      const register = registrationIsOpen(program)
        ? `<a class="schedule-register-link" href="program-registration.html?id=${encodeURIComponent(program.id)}">Register</a>`
        : '<span class="schedule-registration-closed">Registration closed</span>';
      return `<article class="schedule-list-item"><div class="schedule-list-date"><strong>${date.getDate()}</strong><span>${date.toLocaleDateString('en-CA', { month: 'short' })}</span></div><div class="schedule-list-copy"><h3>${esc(program.title)}</h3><p>${esc(formatDate(session.session_date, { weekday: 'long', year: 'numeric' }))} · ${esc(sessionTime(session))} · ${esc(sessionLocation(session))}</p><p>${esc(program.season || 'Academy program')}${programAgeGroups(program).length ? ` · ${esc(programAgeGroups(program).join(', '))}` : ''}</p></div><div class="schedule-list-actions"><button type="button" data-session-details="${esc(session.id)}">Details</button>${register}</div></article>`;
    }).join('');
    $('[data-schedule-list]').querySelectorAll('[data-session-details]').forEach(button => button.addEventListener('click', () => openDetails(button.dataset.sessionDetails)));
  }
  function openDetails(sessionId) {
    const session = sessions.find(row => String(row.id) === String(sessionId));
    const program = session ? getProgram(session.program_id) : null;
    if (!session || !program) return;
    $('[data-dialog-title]').textContent = program.title;
    $('[data-dialog-date]').textContent = `${formatDate(session.session_date)} · ${sessionTime(session)}`;
    const facts = [
      ['LOCATION', sessionLocation(session)],
      ['AGE GROUPS', programAgeGroups(program).join(', ') || 'To be confirmed'],
      ['SEASON', program.season || '—'],
      ['PROGRAM FEE', program.fee ? `CAD $${Number(program.fee).toFixed(2)}` : 'Contact the academy']
    ];
    $('[data-dialog-facts]').innerHTML = facts.map(([label, value]) => `<div class="schedule-dialog-fact"><small>${esc(label)}</small><strong>${esc(value)}</strong></div>`).join('');
    $('[data-dialog-description]').textContent = program.description || 'Contact Kings Hockey Academy for more information about this program.';
    $('[data-dialog-actions]').innerHTML = registrationIsOpen(program)
      ? `<a href="program-registration.html?id=${encodeURIComponent(program.id)}">REGISTER FOR FULL PROGRAM OR SINGLE SESSION ↗</a>`
      : '<span>Registration is currently closed.</span>';
    if (typeof dialog.showModal === 'function') dialog.showModal();
    else dialog.setAttribute('open', '');
  }
  function setView(nextView) {
    view = nextView;
    calendarView.hidden = view !== 'calendar';
    listView.hidden = view !== 'list';
    document.querySelectorAll('[data-view-choice]').forEach(button => {
      const active = button.dataset.viewChoice === view;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }
  function wireControls() {
    document.querySelectorAll('[data-view-choice]').forEach(button => button.addEventListener('click', () => setView(button.dataset.viewChoice)));
    programFilter.addEventListener('change', applyFilters);
    ageFilter.addEventListener('change', applyFilters);
    $('[data-month-prev]').addEventListener('click', () => { monthCursor.setMonth(monthCursor.getMonth() - 1); miniCursor = new Date(monthCursor); renderCalendar(); });
    $('[data-month-next]').addEventListener('click', () => { monthCursor.setMonth(monthCursor.getMonth() + 1); miniCursor = new Date(monthCursor); renderCalendar(); });
    $('[data-month-today]').addEventListener('click', () => { monthCursor = new Date(today.getFullYear(), today.getMonth(), 1); miniCursor = new Date(monthCursor); selectedDate = todayKey; renderCalendar(); renderSelectedDay(); });
    $('[data-mini-prev]').addEventListener('click', () => { miniCursor.setMonth(miniCursor.getMonth() - 1); renderMiniCalendar(); });
    $('[data-mini-next]').addEventListener('click', () => { miniCursor.setMonth(miniCursor.getMonth() + 1); renderMiniCalendar(); });
    $('[data-dialog-close]').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  }
  async function initialize() {
    // Wire the view controls and render an empty calendar immediately. The public
    // schedule must remain usable even before the first program is approved.
    wireControls();
    renderProgramFilters();
    setView('calendar');
    emptyState.hidden = true;

    if (!client) {
      status.textContent = 'The schedule is temporarily unavailable. Please try again later.';
      renderCalendar();
      renderList();
      renderSelectedDay();
      return;
    }
    try {
      const { data: programRows, error: programError } = await client.from('programs')
        .select('id,title,season,description,location,age_groups,fee,is_open,registration_closes_on')
        .eq('is_schedule_approved', true)
        .order('title', { ascending: true });
      if (programError) throw programError;
      programs = programRows || [];

      if (programs.length) {
        const ids = programs.map(program => program.id);
        const { data: sessionRows, error: sessionError } = await client.from('program_sessions')
          .select('id,program_id,session_date,start_time,end_time,location,is_cancelled')
          .in('program_id', ids)
          .eq('is_cancelled', false)
          .order('session_date', { ascending: true })
          .order('start_time', { ascending: true });
        if (sessionError) throw sessionError;
        sessions = (sessionRows || []).filter(row => row.session_date);
      } else {
        sessions = [];
      }

      renderProgramFilters();
      emptyState.hidden = true;
      applyFilters();
    } catch (error) {
      console.error('General Schedule could not be loaded:', error);
      status.textContent = 'We could not load the General Schedule. Please refresh the page or try again later.';
      programs = [];
      sessions = [];
      renderCalendar();
      renderList();
      renderSelectedDay();
    }
  }
  initialize();
}
