import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ageGroupForBirthDate } from './age-groups.js';

const configured = window.KHA_SUPABASE_URL?.startsWith('https://') && window.KHA_SUPABASE_PUBLISHABLE_KEY && !window.KHA_SUPABASE_PUBLISHABLE_KEY.includes('PASTE_');
const client = configured ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY) : null;
const adminPage = document.body.dataset.adminPage || 'login';
const isDashboardPage = adminPage === 'dashboard';
const isSubmissionsPage = adminPage === 'submissions';
const isProgramsPage = adminPage === 'programs';
const isWaiversPage = adminPage === 'waivers';
const isLoginPage = adminPage === 'login';
const isAuthenticatedAdminPage = isDashboardPage || isSubmissionsPage || isProgramsPage || isWaiversPage;
const submissionProgramId = new URLSearchParams(window.location.search).get('program_id');
const login = document.querySelector('[data-admin-login]');
const notice = document.querySelector('[data-admin-message]');
const setMessage = text => {
  if (!notice) return;
  notice.textContent = text;
  notice.hidden = !text;
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

async function loadExportPrograms() {
  const select = document.querySelector('[data-export-program]');
  const button = document.querySelector('[data-admin-export]');
  if (!select || !button) return;

  // Load every program record, open or closed. Programs are hard-deleted from
  // this table, so every returned row is a program that still exists.
  const { data: programs, error: programsError } = await client.from('programs')
    .select('id,title')
    .order('title', { ascending: true });
  if (programsError) {
    setMessage('Could not load programs for CSV export.');
    return;
  }

  const availablePrograms = programs || [];
  const { data: registrationRows, error: registrationsError } = await client.from('registrations')
    .select('program_id,program_type');
  if (registrationsError) {
    setMessage('Active programs loaded, but submission counts could not be retrieved.');
  }

  const counts = new Map();
  (registrationRows || []).forEach(row => {
    const key = row.program_id ? `program:${row.program_id}` : `legacy:${row.program_type || 'other'}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  });

  const options = availablePrograms.map(program => {
    const key = `program:${program.id}`;
    return { key, title: program.title || 'Untitled program', count: counts.get(key) || 0 };
  });

  // Keep legacy unlinked submissions available as separate selectable options.
  const legacyTypes = new Set((registrationRows || []).filter(row => !row.program_id).map(row => row.program_type || 'other'));
  [...legacyTypes].sort((a, b) => String(a).localeCompare(String(b))).forEach(type => {
    const key = `legacy:${type}`;
    options.push({ key, title: `Legacy: ${type}`, count: counts.get(key) || 0 });
  });

  select.innerHTML = '<option value="">Select one program…</option>' + options.map(item =>
    `<option value="${esc(item.key)}">${esc(item.title)} (${item.count} submission${item.count === 1 ? '' : 's'})</option>`
  ).join('');

  if (submissionProgramId && availablePrograms.some(program => String(program.id) === String(submissionProgramId))) {
    select.value = `program:${submissionProgramId}`;
  }
  button.disabled = !select.value;
  select.addEventListener('change', () => { button.disabled = !select.value; });
}

async function loadRows() {
  let query = client.from('registrations')
    .select('id,program_id,program_type,player_first,player_last,date_of_birth,birth_year,guardian_first,guardian_last,guardian_name,email,created_at,admin_approved,selected_session_ids,programs(title,season)')
    .order('created_at', { ascending: false });
  if (submissionProgramId) query = query.eq('program_id', submissionProgramId);
  const { data, error } = await query;
  if (error) {
    setMessage('This account is not approved to see registrations. Contact the site administrator.');
    return;
  }

  const selectedIds = [...new Set((data || []).flatMap(row => Array.isArray(row.selected_session_ids) ? row.selected_session_ids : []))];
  let sessionDetails = new Map();
  if (selectedIds.length) {
    const { data: sessions } = await client.from('program_sessions')
      .select('id,session_date,start_time,location')
      .in('id', selectedIds);
    sessionDetails = new Map((sessions || []).map(session => [session.id, session]));
  }

  setMessage('');
  const renderRow = row => {
    const guardianName = [row.guardian_first, row.guardian_last].filter(Boolean).join(' ') || row.guardian_name || '';
    const ageGroup = row.date_of_birth ? ageGroupForBirthDate(row.date_of_birth) : (row.birth_year ? 'Full DOB needed' : '—');
    const chosenSessions = Array.isArray(row.selected_session_ids) ? row.selected_session_ids.map(id => sessionDetails.get(id)).filter(Boolean) : null;
    const sessionSummary = chosenSessions
      ? `<small class="admin-registration-session-list">Individual sessions: ${chosenSessions.map(session => `${esc(session.session_date)}${session.start_time ? ` · ${esc(session.start_time.slice(0, 5))}` : ''}${session.location ? ` · ${esc(session.location)}` : ''}`).join('; ')}</small>`
      : '<small class="admin-registration-session-list">Full program</small>';
    return `<tr><td>${esc(new Date(row.created_at).toLocaleString())}</td><td><strong>${esc(`${row.player_first || ''} ${row.player_last || ''}`.trim())}</strong>${sessionSummary}</td><td>${esc(row.date_of_birth || row.birth_year || '')}</td><td>${esc(ageGroup || '—')}</td><td>${esc(guardianName)}</td><td><a href="mailto:${esc(row.email)}">${esc(row.email)}</a></td><td><span class="account-status ${row.admin_approved ? '' : 'is-disabled'}">${row.admin_approved ? 'APPROVED' : 'PENDING'}</span><button class="account-action-button" data-registration-approval="${esc(row.id)}" data-next-approved="${row.admin_approved ? 'false' : 'true'}" type="button">${row.admin_approved ? 'REMOVE APPROVAL' : 'APPROVE FOR MY PROGRAMS'}</button></td><td><button class="admin-delete-button" data-delete="${esc(row.id)}" type="button">Delete</button></td></tr>`;
  };
  document.querySelector('[data-registration-count]').textContent = `${data.length} submission${data.length === 1 ? '' : 's'} received`;
  const seasonNames = new Map([
    ['fall-winter', 'FALL / WINTER'],
    ['spring-summer', 'SPRING / SUMMER'],
    ['other', 'OTHER SUBMISSIONS']
  ]);
  const seasonGroups = new Map([...seasonNames.keys()].map(key => [key, new Map()]));
  data.forEach(row => {
    const seasonText = `${row.programs?.season || ''} ${row.program_type || ''}`.toLowerCase();
    const season = /fall|winter/.test(seasonText) ? 'fall-winter' : /spring|summer/.test(seasonText) ? 'spring-summer' : 'other';
    const programs = seasonGroups.get(season);
    const key = row.program_id || `legacy:${row.program_type || 'other'}`;
    if (!programs.has(key)) programs.set(key, { title: row.programs?.title || row.program_type || 'Other submissions', rows: [] });
    programs.get(key).rows.push(row);
  });
  const groupRoot = document.querySelector('[data-registration-groups]');
  groupRoot.innerHTML = [...seasonGroups.entries()].filter(([key, programs]) => key !== 'other' || programs.size).map(([season, programs]) => {
    const count = [...programs.values()].reduce((total, program) => total + program.rows.length, 0);
    const content = programs.size ? [...programs.values()].map(program => `
      <section class="submission-program">
        <div class="submission-group-heading"><div><p class="eyebrow red">PROGRAM SUBMISSIONS</p><h3>${esc(program.title)}</h3></div><span>${program.rows.length} submission${program.rows.length === 1 ? '' : 's'}</span></div>
        <div class="table-wrap"><table><thead><tr><th>Received</th><th>Player</th><th>Date of birth</th><th>Age group<br><small>July 31 cutoff</small></th><th>Parent / guardian name</th><th>Contact email</th><th>My Programs</th><th>Action</th></tr></thead><tbody>${program.rows.map(renderRow).join('')}</tbody></table></div>
      </section>`).join('') : '<p class="empty">No submissions in this season yet.</p>';
    return `<section class="submission-season"><div class="submission-season-heading"><h2>${seasonNames.get(season)}</h2><span>${count} submission${count === 1 ? '' : 's'}</span></div>${content}</section>`;
  }).join('') || '<p class="empty">No registration submissions have been received yet.</p>';
  groupRoot.querySelectorAll('[data-registration-approval]').forEach(button => button.addEventListener('click', async () => {
    const nextApproved = button.dataset.nextApproved === 'true';
    button.disabled = true;
    const { data, error: approvalError } = await client.from('registrations')
      .update({ admin_approved: nextApproved })
      .eq('id', button.dataset.registrationApproval)
      .select('id')
      .maybeSingle();
    if (approvalError || !data) {
      setMessage('The registration approval could not be changed. Confirm the approval migration is installed and try again.');
      button.disabled = false;
      return;
    }
    setMessage(nextApproved ? 'Registration approved for My Programs.' : 'Registration approval removed.');
    await loadRows();
  }));
  groupRoot.querySelectorAll('[data-delete]').forEach(button => button.addEventListener('click', async () => {
    if (!confirm('Delete this registration inquiry? This cannot be undone.')) return;
    const { error: deleteError } = await client.from('registrations').delete().eq('id', button.dataset.delete);
    if (deleteError) {
      setMessage('This inquiry could not be deleted.');
      return;
    }
    await loadRows();
  }));
}

// Program library tabs are local views of the same loaded records.
const programTabs = [...document.querySelectorAll('[data-program-tab]')];
function selectProgramTab(tab) {
  programTabs.forEach(button => {
    const selected = button === tab;
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    const panel = document.getElementById(button.getAttribute('aria-controls'));
    if (panel) panel.hidden = !selected;
  });
}
programTabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectProgramTab(tab));
  tab.addEventListener('keydown', event => {
    const next = event.key === 'ArrowRight' ? (index + 1) % programTabs.length
      : event.key === 'ArrowLeft' ? (index + programTabs.length - 1) % programTabs.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? programTabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    selectProgramTab(programTabs[next]);
    programTabs[next].focus();
  });
});

async function loadPrograms() {
  const list = document.querySelector('[data-program-list]');
  if (!list) return;
  const { data, error } = await client.from('programs').select('*').order('created_at', { ascending: false });
  if (error) {
    list.innerHTML = '<p class="admin-program-empty">Program management is ready after the dynamic programs database update is applied.</p>';
    return;
  }

  const openPrograms = data.filter(isProgramOpen);
  const closedPrograms = data.filter(program => !isProgramOpen(program));
  const openCount = document.querySelector('[data-open-program-count]');
  const closedCount = document.querySelector('[data-closed-program-count]');
  if (openCount) openCount.textContent = String(openPrograms.length);
  if (closedCount) closedCount.textContent = String(closedPrograms.length);
  if (!openPrograms.length) list.innerHTML = '<p class="admin-program-empty">There are no open program registrations yet. Create a form to get started.</p>';
  else {
    const cards = await Promise.all(openPrograms.map(async program => {
      const { count } = await client.from('registrations').select('id', { count: 'exact', head: true }).eq('program_id', program.id);
      return programCard(program, count ?? 0);
    }));
    list.innerHTML = cards.join('');
  }

  const closedSection = document.querySelector('[data-closed-programs]');
  const closedList = document.querySelector('[data-closed-program-list]');
  if (closedSection && closedList) {
    closedList.innerHTML = closedPrograms.length
      ? closedPrograms.map(program => programCard(program, null)).join('')
      : '<p class="admin-program-empty">There are no closed programs yet.</p>';
  }

  document.querySelectorAll('[data-program-toggle]').forEach(button => button.addEventListener('click', async () => {
    const update = { is_open: button.dataset.nextState === 'true' };
    if (update.is_open && button.dataset.closedByDeadline === 'true') update.registration_closes_on = null;
    const { error: updateError } = await client.from('programs').update(update).eq('id', button.dataset.programToggle);
    if (updateError) {
      setProgramMessage('The program status could not be changed.', 'error');
      return;
    }
    setProgramMessage('Program registration status updated.');
    await loadPrograms();
  }));

  document.querySelectorAll('[data-program-approval]').forEach(button => button.addEventListener('click', async () => {
    const programId = button.dataset.programApproval;
    const nextApproved = button.dataset.nextApproved === 'true';
    if (nextApproved) {
      const { count, error: countError } = await client.from('program_sessions')
        .select('id', { count: 'exact', head: true })
        .eq('program_id', programId).eq('is_cancelled', false);
      if (countError || !count) {
        setProgramMessage('Add at least one active calendar session before approving this program.', 'error');
        return;
      }
    }
    const { error: approvalError } = await client.from('programs').update({
      is_schedule_approved: nextApproved,
      schedule_approved_at: nextApproved ? new Date().toISOString() : null
    }).eq('id', programId);
    if (approvalError) {
      setProgramMessage(approvalError.message || 'The schedule approval could not be changed.', 'error');
      return;
    }
    setProgramMessage(nextApproved ? 'Program approved for the General Schedule.' : 'Program removed from the General Schedule.');
    await loadPrograms();
  }));

  document.querySelectorAll('[data-manage-program-schedule]').forEach(button => button.addEventListener('click', async () => {
    const card = button.closest('[data-program-card]');
    const panel = card?.querySelector('[data-program-schedule-editor]');
    if (!panel) return;
    const opening = panel.hidden;
    panel.hidden = !opening;
    button.textContent = opening ? 'Hide schedule manager' : 'Manage schedule';
    if (opening) await loadProgramSessionManager(panel, button.dataset.manageProgramSchedule);
  }));
}

const weekdayLabels = [
  ['0', 'Sunday'], ['1', 'Monday'], ['2', 'Tuesday'], ['3', 'Wednesday'],
  ['4', 'Thursday'], ['5', 'Friday'], ['6', 'Saturday']
];

function dateOnlyLocal(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysLocal(date, days) {
  const next = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  next.setDate(next.getDate() + days);
  return next;
}

function formatSessionDate(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-CA', { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
}

function formatSessionTime(value) {
  if (!value) return '';
  const [hour, minute] = value.slice(0, 5).split(':').map(Number);
  return new Date(2000, 0, 1, hour, minute).toLocaleTimeString('en-CA', { hour: 'numeric', minute: '2-digit' });
}

async function refreshProgramSessionManager(panel, programId) {
  // Refresh only the session list. Rebuilding all program cards with loadPrograms()
  // collapses the currently open schedule manager and returns the admin to the top.
  if (!panel || !panel.isConnected) return;
  const card = panel.closest('[data-program-card]');
  const manageButton = card?.querySelector('[data-manage-program-schedule]');
  panel.hidden = false;
  if (manageButton) manageButton.textContent = 'Hide schedule manager';
  const scrollPosition = window.scrollY;
  await loadProgramSessionManager(panel, programId);
  window.scrollTo({ top: scrollPosition, behavior: 'instant' });
}

async function loadProgramSessionManager(panel, programId) {
  const list = panel.querySelector('[data-program-session-list]');
  list.innerHTML = '<p>Loading sessions…</p>';
  const { data, error } = await client.from('program_sessions').select('*')
    .eq('program_id', programId)
    .order('session_date', { ascending: true })
    .order('start_time', { ascending: true });

  if (error) {
    list.innerHTML = `<p class="schedule-admin-error">${esc(error.message)}</p>`;
    return;
  }

  if (!data?.length) {
    list.innerHTML = '<p class="schedule-admin-empty">No calendar sessions have been added yet.</p>';
  } else {
    const recurringSeries = new Map();
    data.filter(session => session.series_id).forEach(session => {
      if (!recurringSeries.has(session.series_id)) recurringSeries.set(session.series_id, []);
      recurringSeries.get(session.series_id).push(session);
    });
    const seriesControls = [...recurringSeries.entries()].map(([seriesId, sessions]) => {
      const standardSessions = sessions.filter(session => session.series_override !== true);
      const individuallyEditedCount = sessions.length - standardSessions.length;
      const allStandardCancelled = standardSessions.length > 0 && standardSessions.every(session => session.is_cancelled);
      const sessionCount = sessions.length;
      const dateRange = `${formatSessionDate(sessions[0].session_date)} – ${formatSessionDate(sessions[sessions.length - 1].session_date)}`;
      return `<section class="schedule-series-bulk-card" data-series-bulk-card="${esc(seriesId)}">
        <div class="schedule-series-bulk-summary"><strong>Recurring series</strong><span>${sessionCount} session${sessionCount === 1 ? '' : 's'} · ${sessions.filter(session => !session.is_cancelled).length} scheduled · ${sessions.filter(session => session.is_cancelled).length} cancelled</span><small>${esc(dateRange)}${individuallyEditedCount ? ` · ${individuallyEditedCount} individually edited` : ''}</small></div>
        <div class="schedule-series-bulk-actions">
          <label><input type="checkbox" data-series-include-overrides="${esc(seriesId)}"> Include individually edited sessions</label>
          <small class="schedule-series-bulk-status"></small>
          <button type="button" class="schedule-series-bulk-button" data-series-bulk-toggle="${esc(seriesId)}">${allStandardCancelled ? 'RESTORE ENTIRE SERIES' : 'CANCEL ENTIRE SERIES'}</button>
        </div>
      </section>`;
    }).join('');

    list.innerHTML = `${seriesControls ? `<div class="schedule-series-bulk-list"><h6>RECURRING SERIES ACTIONS</h6>${seriesControls}</div>` : ''}<div class="schedule-session-table">
      <div class="schedule-session-heading"><span>DATE</span><span>TIME</span><span>LOCATION</span><span>STATUS / ACTION</span></div>
      ${data.map(session => `
        <div class="schedule-session-row ${session.is_cancelled ? 'is-cancelled' : ''}">
          <span>${esc(formatSessionDate(session.session_date))}</span>
          <span>${esc(formatSessionTime(session.start_time))}${session.end_time ? ` – ${esc(formatSessionTime(session.end_time))}` : ''}</span>
          <span>${esc(session.location || 'Program location')}</span>
          <span>
            <b>${session.is_cancelled ? 'CANCELLED' : 'SCHEDULED'}</b>
            <button type="button" class="schedule-session-action" data-session-edit-toggle="${esc(session.id)}">Edit</button>
            <button type="button" class="schedule-session-action" data-session-cancel="${esc(session.id)}" data-next-cancelled="${session.is_cancelled ? 'false' : 'true'}">${session.is_cancelled ? 'Restore' : 'Cancel'}</button>
            <button type="button" class="schedule-session-action is-delete" data-session-delete="${esc(session.id)}">Delete</button>
          </span>
        </div>
        <form class="schedule-session-edit-form" data-session-edit-form="${esc(session.id)}" hidden>
          <div class="schedule-session-edit-fields">
            <label>Date<input type="date" name="session_date" value="${esc(session.session_date)}" required></label>
            <label>Start time<input type="time" name="start_time" value="${esc(String(session.start_time || '').slice(0, 5))}" required></label>
            <label>End time<input type="time" name="end_time" value="${esc(String(session.end_time || '').slice(0, 5))}"></label>
            <label>Location<input type="text" name="location" maxlength="160" value="${esc(session.location || '')}" placeholder="Use program location"></label>
            <label class="schedule-session-scope-field">Apply changes to
              <select name="scope" ${session.series_id ? '' : 'disabled'}>
                <option value="single">This session only</option>
                ${session.series_id ? '<option value="following">This session and following sessions</option><option value="series">Entire recurring series</option>' : ''}
              </select>
            </label>
            ${session.series_id ? '<label class="schedule-session-override-option" hidden><span><input type="checkbox" name="include_overrides"> Include individually edited sessions</span></label>' : '<p class="schedule-session-series-note">This is not linked to a recurring series, so only this session can be edited.</p>'}
          </div>
          <div class="schedule-session-edit-actions">
            <button type="submit" class="button button-gold">SAVE CHANGES</button>
            <button type="button" class="button button-light" data-session-edit-cancel="${esc(session.id)}">CANCEL EDITING</button>
          </div>
          <p class="schedule-session-edit-message" data-session-edit-message hidden></p>
        </form>
      `).join('')}
    </div>`;
  }

  panel.querySelectorAll('[data-series-bulk-card]').forEach(card => {
    const seriesId = card.dataset.seriesBulkCard;
    const includeOverrides = card.querySelector(`[data-series-include-overrides="${CSS.escape(seriesId)}"]`);
    const actionButton = card.querySelector(`[data-series-bulk-toggle="${CSS.escape(seriesId)}"]`);
    const seriesSessions = data.filter(session => session.series_id === seriesId);

    const syncBulkAction = () => {
      const eligible = includeOverrides?.checked
        ? seriesSessions
        : seriesSessions.filter(session => session.series_override !== true);
      const shouldCancel = eligible.some(session => !session.is_cancelled);
      if (actionButton) {
        actionButton.disabled = eligible.length === 0;
        actionButton.dataset.nextCancelled = String(shouldCancel);
        actionButton.textContent = shouldCancel ? 'CANCEL ENTIRE SERIES' : 'RESTORE ENTIRE SERIES';
      }
      const status = card.querySelector('.schedule-series-bulk-status');
      if (status) status.textContent = eligible.length
        ? `${eligible.length} session${eligible.length === 1 ? '' : 's'} selected for this action.`
        : 'All sessions are individually edited. Select the checkbox to include them.';
    };

    includeOverrides?.addEventListener('change', syncBulkAction);
    syncBulkAction();

    actionButton?.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      const includeEdited = Boolean(includeOverrides?.checked);
      const eligible = includeEdited
        ? seriesSessions
        : seriesSessions.filter(session => session.series_override !== true);
      if (!eligible.length) return;
      const nextCancelled = actionButton.dataset.nextCancelled === 'true';
      const actionLabel = nextCancelled ? 'cancel' : 'restore';
      const overrideNote = includeEdited
        ? 'This will include individually edited sessions.'
        : 'Individually edited sessions will be left unchanged.';
      if (!confirm(`Are you sure you want to ${actionLabel} ${eligible.length} session${eligible.length === 1 ? '' : 's'} in this recurring series?\n\n${overrideNote}`)) return;

      actionButton.disabled = true;
      actionButton.textContent = nextCancelled ? 'CANCELLING…' : 'RESTORING…';
      let updateQuery = client.from('program_sessions')
        .update({ is_cancelled: nextCancelled })
        .eq('program_id', programId)
        .eq('series_id', seriesId);
      if (!includeEdited) updateQuery = updateQuery.or('series_override.eq.false,series_override.is.null');
      const { data: updatedRows, error: bulkError } = await updateQuery.select('id');

      if (bulkError) {
        actionButton.disabled = false;
        actionButton.textContent = nextCancelled ? 'CANCEL ENTIRE SERIES' : 'RESTORE ENTIRE SERIES';
        return setProgramMessage(bulkError.message || 'The recurring series could not be updated.', 'error');
      }

      const changedCount = updatedRows?.length || 0;
      setProgramMessage(changedCount
        ? `${changedCount} session${changedCount === 1 ? '' : 's'} ${nextCancelled ? 'cancelled' : 'restored'} successfully${includeEdited ? ', including individually edited sessions' : '. Individually edited sessions were left unchanged.'}`
        : 'No sessions needed to be changed.');
      await refreshProgramSessionManager(panel, programId);
    });
  });

  panel.querySelectorAll('[data-session-edit-toggle]').forEach(button => button.addEventListener('click', () => {
    const form = panel.querySelector(`[data-session-edit-form="${CSS.escape(button.dataset.sessionEditToggle)}"]`);
    if (!form) return;
    const willOpen = form.hidden;
    panel.querySelectorAll('[data-session-edit-form]').forEach(other => { other.hidden = true; });
    form.hidden = !willOpen;
    if (willOpen) form.querySelector('input[name="session_date"]')?.focus();
  }));

  panel.querySelectorAll('[data-session-edit-cancel]').forEach(button => button.addEventListener('click', () => {
    const form = panel.querySelector(`[data-session-edit-form="${CSS.escape(button.dataset.sessionEditCancel)}"]`);
    if (form) form.hidden = true;
  }));

  panel.querySelectorAll('[data-session-edit-form]').forEach(form => {
    const scopeSelect = form.querySelector('select[name="scope"]');
    const overrideOption = form.querySelector('.schedule-session-override-option');
    if (scopeSelect && overrideOption) {
      scopeSelect.addEventListener('change', () => {
        overrideOption.hidden = scopeSelect.value !== 'series';
      });
    }

    form.addEventListener('submit', async event => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(form).entries());
      const message = form.querySelector('[data-session-edit-message]');
      const showEditError = text => {
        if (!message) return;
        message.textContent = text;
        message.hidden = false;
        message.classList.add('is-error');
      };

      if (!values.session_date || !values.start_time) {
        return showEditError('Enter a session date and start time.');
      }
      if (values.end_time && values.end_time <= values.start_time) {
        return showEditError('The end time must be later than the start time.');
      }

      const saveButton = form.querySelector('button[type="submit"]');
      if (saveButton) {
        saveButton.disabled = true;
        saveButton.textContent = 'SAVING…';
      }

      const { error: updateError } = await client.rpc('admin_update_program_session_scope', {
        p_session_id: form.dataset.sessionEditForm,
        p_scope: values.scope || 'single',
        p_session_date: values.session_date,
        p_start_time: values.start_time,
        p_end_time: values.end_time || null,
        p_location: values.location.trim() || null,
        p_include_overrides: values.include_overrides === 'on'
      });

      if (saveButton) {
        saveButton.disabled = false;
        saveButton.textContent = 'SAVE CHANGES';
      }

      if (updateError) {
        const duplicate = updateError.code === '23505' || /unique_program_session|duplicate key/i.test(updateError.message || '');
        return showEditError(duplicate
          ? 'The change would create a duplicate session. No sessions were changed. Choose a different date or time.'
          : (updateError.message || 'The session could not be updated.'));
      }

      const scopeLabel = values.scope === 'series' ? 'recurring series' : values.scope === 'following' ? 'this and following sessions' : 'session';
      setProgramMessage(`Updated ${scopeLabel} successfully.`);
      await refreshProgramSessionManager(panel, programId);
    });
  });

  panel.querySelectorAll('[data-session-cancel]').forEach(button => button.addEventListener('click', async event => {
    event.preventDefault();
    event.stopPropagation();
    const session = data.find(item => item.id === button.dataset.sessionCancel);
    const update = { is_cancelled: button.dataset.nextCancelled === 'true' };
    // A one-session change within a recurring series is an intentional override.
    if (session?.series_id) update.series_override = true;
    button.disabled = true;
    const { error: updateError } = await client.from('program_sessions')
      .update(update)
      .eq('id', button.dataset.sessionCancel);
    if (updateError) {
      button.disabled = false;
      return setProgramMessage(updateError.message, 'error');
    }
    setProgramMessage(update.is_cancelled ? 'Session cancelled.' : 'Session restored.');
    await refreshProgramSessionManager(panel, programId);
  }));

  panel.querySelectorAll('[data-session-delete]').forEach(button => button.addEventListener('click', async event => {
    event.preventDefault();
    event.stopPropagation();
    if (!confirm('Permanently delete this session?')) return;
    button.disabled = true;
    const { error: deleteError } = await client.from('program_sessions').delete().eq('id', button.dataset.sessionDelete);
    if (deleteError) {
      button.disabled = false;
      return setProgramMessage(deleteError.message, 'error');
    }
    await refreshProgramSessionManager(panel, programId);
    setProgramMessage('Session deleted successfully.');
  }));

  const recurringForm = panel.querySelector('[data-recurring-session-form]');
  recurringForm.onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    const weekdays = [...form.querySelectorAll('[name="weekdays"]:checked')].map(input => Number(input.value));
    if (!weekdays.length) return setProgramMessage('Select at least one weekday.', 'error');
    if (values.end_time && values.end_time <= values.start_time) {
      return setProgramMessage('The end time must be later than the start time.', 'error');
    }
    const start = new Date(`${values.start_date}T12:00:00`);
    const end = new Date(`${values.end_date}T12:00:00`);
    if (!values.start_date || !values.end_date || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
      return setProgramMessage('Choose a valid start date and an end date on or after it.', 'error');
    }
    const sessions = [];
    const seriesId = crypto.randomUUID();
    for (let cursor = start; cursor <= end; cursor = addDaysLocal(cursor, 1)) {
      if (weekdays.includes(cursor.getDay())) sessions.push({
        program_id: programId, series_id: seriesId, session_date: dateOnlyLocal(cursor), start_time: values.start_time,
        end_time: values.end_time || null, location: values.location.trim() || null
      });
      if (sessions.length > 400) return setProgramMessage('That recurring range creates more than 400 sessions. Split it into smaller date ranges.', 'error');
    }
    if (!sessions.length) return setProgramMessage('No dates match the selected weekdays in that range.', 'error');
    const { error: insertError } = await client.from('program_sessions').upsert(sessions, { onConflict: 'program_id,session_date,start_time', ignoreDuplicates: true });
    if (insertError) return setProgramMessage(insertError.message, 'error');
    setProgramMessage(`${sessions.length} recurring session date${sessions.length === 1 ? '' : 's'} processed. Existing matching sessions were left unchanged.`);
    form.reset();
    await refreshProgramSessionManager(panel, programId);
  };

  const singleForm = panel.querySelector('[data-single-session-form]');
  singleForm.onsubmit = async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form).entries());
    if (values.end_time && values.end_time <= values.start_time) {
      return setProgramMessage('The end time must be later than the start time.', 'error');
    }
    const { error: insertError } = await client.from('program_sessions').insert({
      program_id: programId, session_date: values.session_date, start_time: values.start_time,
      end_time: values.end_time || null, location: values.location.trim() || null
    });
    if (insertError) return setProgramMessage(insertError.message.includes('unique_program_session') ? 'A session already exists for this program at that date and start time.' : insertError.message, 'error');
    setProgramMessage('Individual session added.');
    form.reset();
    await refreshProgramSessionManager(panel, programId);
  };
}

const waiverMessage = text => {
  const box = document.querySelector('[data-waiver-message]');
  if (!box) return;
  box.textContent = text;
  box.hidden = !text;
};

async function loadWaivers() {
  if (!waiverAdminList) return;
  const { data, error } = await client.from('waivers').select('*').order('created_at', { ascending: true });
  if (error) {
    waiverAdminList.innerHTML = '<p class="admin-program-empty">Waiver management is ready after the reusable waivers database update is applied.</p>';
    return;
  }
  if (!data?.length) {
    waiverAdminList.innerHTML = '<p class="admin-program-empty">No waivers yet. Create a waiver above and it will appear on all open registration forms.</p>';
    return;
  }
  waiverAdminList.innerHTML = data.map(waiver => `<article class="waiver-admin-card"><form class="waiver-editor" data-waiver-edit="${esc(waiver.id)}"><div class="waiver-admin-card-heading"><h3>${esc(waiver.title)}</h3><span class="admin-program-status ${waiver.is_active ? 'is-open' : ''}">${waiver.is_active ? 'ACTIVE ON OPEN FORMS' : 'INACTIVE'}</span></div><label>Waiver name <b>*</b><input name="title" maxlength="120" value="${esc(waiver.title)}" required></label><label>Waiver wording <b>*</b><textarea name="body" rows="8" maxlength="6000" required>${esc(waiver.body)}</textarea></label><label class="waiver-active-toggle"><input name="is_active" type="checkbox" ${waiver.is_active ? 'checked' : ''}><span>Include on open registration forms</span></label><button class="button button-gold" type="submit">SAVE CHANGES <b>↗</b></button><p class="waiver-save-message" data-waiver-status="${esc(waiver.id)}" role="status" hidden></p></form></article>`).join('');
  waiverAdminList.querySelectorAll('[data-waiver-edit]').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    const values = new FormData(form);
    const id = form.dataset.waiverEdit;
    const status = form.querySelector('[data-waiver-status]');
    const { error: updateError } = await client.from('waivers').update({
      title: String(values.get('title') || '').trim(),
      body: String(values.get('body') || '').trim(),
      is_active: values.get('is_active') === 'on',
      updated_at: new Date().toISOString()
    }).eq('id', id);
    if (updateError) {
      if (status) { status.textContent = updateError.message || 'The waiver could not be updated.'; status.hidden = false; }
      return;
    }
    waiverMessage('Waiver updated. The change now appears on open registration forms.');
    await loadWaivers();
  }));
}

function programCard(program, submissionCount) {
  const isOpen = isProgramOpen(program);
  const closedByDeadline = program.registration_closes_on && program.registration_closes_on < localDateString();
  const action = isOpen
    ? `<a class="program-submissions-link" href="admin-submissions.html?program_id=${encodeURIComponent(program.id)}">VIEW SUBMISSIONS${submissionCount === null ? '' : ` (${submissionCount})`} ↗</a>`
    : `<span class="program-closed-label">CLOSED</span>`;
  const startDate = program.program_start_date ? `Starts ${formatProgramDate(program.program_start_date)}` : '';
  const closes = program.registration_closes_on ? `Registration closes ${formatProgramDate(program.registration_closes_on)}` : '';
  const perSession = singleSessionPrice(program);
  const facts = [program.dates, startDate, closes, program.session_schedule, program.session_count ? `${program.session_count} sessions` : '', program.single_session_available ? `Single sessions available${perSession === null ? ' · Add session count to calculate price' : ` · ${formatCAD(perSession)} per session`}` : '', program.location, program.age_groups, program.fee ? `Full program CAD $${Number(program.fee).toFixed(2)}` : ''].filter(Boolean);
  const scheduleApproved = Boolean(program.is_schedule_approved);
  return `<article class="admin-program-card" data-program-card="${esc(program.id)}">
    <div class="admin-program-card-main">
      <div class="program-card-badges"><span class="admin-program-status ${isOpen ? 'is-open' : ''}">${isOpen ? 'OPEN' : 'CLOSED'}</span><span class="admin-program-schedule-status ${scheduleApproved ? 'is-approved' : ''}">${scheduleApproved ? 'ON GENERAL SCHEDULE' : 'NOT ON GENERAL SCHEDULE'}</span></div>
      <h3>${esc(program.title)}</h3><p class="program-card-season">${esc(program.season || 'Program')}</p>
      <div class="program-card-facts">${[Array.isArray(program.age_groups) ? program.age_groups.join(', ') : program.age_groups, program.location, program.fee != null ? formatCAD(Number(program.fee)) + ' full program' : ''].filter(Boolean).map(value => `<span>${esc(value)}</span>`).join('')}</div>
      <details class="program-card-details"><summary>Program details</summary>
        ${facts.length ? `<ul>${facts.map(value => `<li>${esc(value)}</li>`).join('')}</ul>` : '<p>No additional details.</p>'}
        ${program.jersey_size_enabled ? '<p>Jersey size field included</p>' : ''}${program.jersey_number_enabled ? '<p>Jersey number field included</p>' : ''}${program.questions?.length ? `<p>${program.questions.length} extra questions on the form</p>` : ''}
      </details>
    </div>
    <div class="admin-program-actions">${action}
      <button class="schedule-manage-button" type="button" data-manage-program-schedule="${esc(program.id)}">Manage schedule</button>
      <details class="program-card-more"><summary>More actions</summary><div>
        <a href="program-registration.html?id=${encodeURIComponent(program.id)}" target="_blank" rel="noopener">Preview form ↗</a>
        <button class="admin-delete-button" type="button" data-program-toggle="${esc(program.id)}" data-next-state="${isOpen ? 'false' : 'true'}" data-closed-by-deadline="${closedByDeadline ? 'true' : 'false'}">${isOpen ? 'Close registration' : 'Open registration'}</button>
        <button class="schedule-approval-button ${scheduleApproved ? 'is-approved' : ''}" type="button" data-program-approval="${esc(program.id)}" data-next-approved="${scheduleApproved ? 'false' : 'true'}">${scheduleApproved ? 'Unpublish from General Schedule' : 'Approve for General Schedule'}</button>
      </div></details>
    </div><section class="program-schedule-admin" data-program-schedule-editor hidden><div class="program-schedule-admin-heading"><div><p class="eyebrow red">CALENDAR SESSIONS</p><h4>Manage program sessions</h4><p>Sessions added here appear on the public calendar only after this program is approved.</p></div></div><div class="schedule-admin-forms"><form class="schedule-admin-form" data-recurring-session-form><h5>Generate recurring sessions</h5><div class="schedule-admin-fields"><label>First date<input type="date" name="start_date" required></label><label>Last date<input type="date" name="end_date" required></label><label>Start time<input type="time" name="start_time" required></label><label>End time<input type="time" name="end_time"></label><label class="schedule-admin-wide">Location<input name="location" maxlength="160" value="${esc(program.location || '')}" placeholder="Use program location"></label><fieldset class="schedule-weekdays schedule-admin-wide"><legend>Repeat on</legend>${weekdayLabels.map(([value,label]) => `<label><input type="checkbox" name="weekdays" value="${value}" ${value === '6' ? 'checked' : ''}><span>${label}</span></label>`).join('')}</fieldset></div><button class="button button-gold" type="submit">GENERATE SESSIONS</button></form><form class="schedule-admin-form" data-single-session-form><h5>Add one session</h5><div class="schedule-admin-fields"><label>Date<input type="date" name="session_date" required></label><label>Start time<input type="time" name="start_time" required></label><label>End time<input type="time" name="end_time"></label><label class="schedule-admin-wide">Location<input name="location" maxlength="160" value="${esc(program.location || '')}" placeholder="Use program location"></label></div><button class="button button-light" type="submit">ADD INDIVIDUAL SESSION</button></form></div><div class="schedule-admin-session-list"><h5>Scheduled dates</h5><div data-program-session-list><p>Loading sessions…</p></div></div></section></article>`;
}

function localDateString() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Halifax', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = type => parts.find(item => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function formatProgramDate(value) {
  if (!value) return '';
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatCAD(value) {
  return new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(value);
}

function singleSessionPrice(program) {
  const fee = Number(String(program?.fee ?? '').replace(/,/g, ''));
  const count = Number(program?.session_count);
  return program?.single_session_available && Number.isFinite(fee) && Number.isFinite(count) && count > 0
    ? Math.round((fee / count + Number.EPSILON) * 100) / 100
    : null;
}

function isProgramOpen(program) {
  return Boolean(program.is_open) && (!program.registration_closes_on || program.registration_closes_on >= localDateString());
}

let programMessageTimerId = null;

function setProgramMessage(text, kind = 'success') {
  const box = document.querySelector('[data-program-message]');
  if (!box) return;

  if (programMessageTimerId) {
    window.clearTimeout(programMessageTimerId);
    programMessageTimerId = null;
  }

  box.textContent = text;
  box.className = `alert ${text ? kind : ''}`;
  box.hidden = !text;

  // Keep successful confirmations visible briefly, then dismiss them.
  // Errors remain visible until the user takes another action.
  if (text && kind === 'success') {
    programMessageTimerId = window.setTimeout(() => {
      box.hidden = true;
      box.textContent = '';
      box.className = 'alert';
      programMessageTimerId = null;
    }, 4000);
  }
}

async function loadAdminOverview() {
  const errorBox = document.querySelector('[data-admin-overview-error]');
  const showError = message => { if (errorBox) { errorBox.textContent = message; errorBox.hidden = !message; } };
  const setValue = (selector, value) => { const node = document.querySelector(selector); if (node) node.textContent = String(value); };
  const recentRoot = document.querySelector('[data-overview-recent]');

  const [registrationResult, programsResult, waiversResult, recentResult] = await Promise.all([
    client.from('registrations').select('id', { count: 'exact', head: true }),
    client.from('programs').select('id,title,is_open,registration_closes_on'),
    client.from('waivers').select('id', { count: 'exact', head: true }).eq('is_active', true),
    client.from('registrations').select('id,player_first,player_last,created_at,programs(title)').order('created_at', { ascending: false }).limit(6)
  ]);

  if (registrationResult.error) showError('Registration totals could not be loaded. Check administrator database access.');
  else setValue('[data-overview-registrations]', registrationResult.count ?? 0);

  if (programsResult.error) showError('Program totals could not be loaded.');
  else {
    const programs = programsResult.data || [];
    const today = localDateString();
    const openCount = programs.filter(program => Boolean(program.is_open) && (!program.registration_closes_on || program.registration_closes_on >= today)).length;
    setValue('[data-overview-open-programs]', openCount);
    setValue('[data-overview-all-programs]', programs.length);
  }

  if (waiversResult.error) setValue('[data-overview-waivers]', '—');
  else setValue('[data-overview-waivers]', waiversResult.count ?? 0);

  if (recentRoot) {
    if (recentResult.error) {
      recentRoot.innerHTML = '<p class="admin-recent-empty">Recent registration activity is temporarily unavailable.</p>';
    } else if (!recentResult.data?.length) {
      recentRoot.innerHTML = '<p class="admin-recent-empty">No registrations have been received yet. New submissions will appear here.</p>';
    } else {
      recentRoot.innerHTML = recentResult.data.map(row => {
        const player = `${row.player_first || ''} ${row.player_last || ''}`.trim() || 'Player name not provided';
        const program = row.programs?.title || 'Registration';
        const date = row.created_at ? new Date(row.created_at).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'Date unavailable';
        return `<div class="admin-recent-row"><div><strong class="admin-recent-player">${esc(player)}</strong><span class="admin-recent-program">${esc(program)}</span></div><time class="admin-recent-date">${esc(date)}</time></div>`;
      }).join('');
    }
  }
}

async function initializePage() {
  if (!client) {
    setMessage('Admin sign-in is not connected to Supabase yet.');
    return;
  }

  const { data: { session }, error } = await client.auth.getSession();
  if (error) {
    setMessage('Could not verify your sign-in. Please reload and try again.');
    return;
  }

  if (isLoginPage) {
    if (session) window.location.replace('parent-account.html?view=dashboard');
    return;
  }

  if (!isAuthenticatedAdminPage || !session) {
    window.location.replace('parent-account.html');
    return;
  }

  const { data: access, error: roleError } = await client.rpc('kha_my_access');
  const permissions = new Set(Array.isArray(access?.admin_permissions) ? access.admin_permissions : []);
  const requiredPermission = isProgramsPage ? 'programs.manage' : isWaiversPage ? 'waivers.manage' : 'registrations.view';
  const permitted = !roleError && access && (
    access.is_master_admin === true
    || permissions.has(requiredPermission)
    || (requiredPermission === 'registrations.view' && permissions.has('registrations.manage'))
  );
  if (!permitted) {
    window.location.replace('parent-account.html');
    return;
  }

  document.querySelector('[data-admin-email]').textContent = session.user.email;
  if (isProgramsPage) await loadPrograms();
  if (isWaiversPage) await loadWaivers();
  if (isDashboardPage) {
    await loadAdminOverview();
  }
  if (isSubmissionsPage) {
    if (submissionProgramId) {
      const { data: program } = await client.from('programs').select('title').eq('id', submissionProgramId).maybeSingle();
      const filter = document.querySelector('[data-registration-filter]');
      const filterName = document.querySelector('[data-registration-filter-name]');
      if (filter && filterName) {
        filterName.textContent = program?.title || 'Selected program';
        filter.hidden = false;
      }
    }
    await loadExportPrograms();
    await loadRows();
  }
}

const programWizard = document.querySelector('[data-program-wizard]');
const programForm = document.querySelector('[data-program-form]');
const waiverAdminList = document.querySelector('[data-waiver-admin-list]');
function showProgramStep(step) {
  programWizard?.querySelectorAll('[data-program-step]').forEach(section => {
    section.hidden = section.dataset.programStep !== step;
  });
}

document.querySelector('[data-show-program-wizard]')?.addEventListener('click', () => {
  setProgramMessage('');
  if (programWizard) programWizard.hidden = false;
  showProgramStep('season');
  programWizard?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  programWizard?.querySelector('input[name="season"]')?.focus({ preventScroll: true });
});

document.querySelector('[data-waiver-create]')?.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = new FormData(form);
  const { error } = await client.from('waivers').insert({
    title: String(values.get('title') || '').trim(),
    body: String(values.get('body') || '').trim(),
    is_active: true
  });
  if (error) { waiverMessage(error.message || 'The waiver could not be created.'); return; }
  form.reset();
  waiverMessage('Waiver created and added to all open registration forms.');
  await loadWaivers();
});

document.querySelector('[data-next-program-step]')?.addEventListener('click', () => {
  const season = programForm?.querySelector('input[name="season"]:checked');
  if (!season) {
    setProgramMessage('Choose Fall / Winter or Spring / Summer to continue.', 'error');
    return;
  }
  programForm.querySelector('[data-selected-season]').value = season.value;
  setProgramMessage('');
  showProgramStep('details');
  programForm.querySelector('[name="title"]')?.focus({ preventScroll: true });
});

document.querySelector('[data-back-program-step]')?.addEventListener('click', () => {
  setProgramMessage('');
  showProgramStep('season');
});

document.querySelector('[data-cancel-program]')?.addEventListener('click', () => {
  programForm?.reset();
  if (programWizard) programWizard.hidden = true;
  showProgramStep('season');
  setProgramMessage('');
});

const ageGroupDropdown = document.querySelector('[data-age-group-dropdown]');
const ageGroupSummary = document.querySelector('[data-age-group-summary]');
const ageGroupError = document.querySelector('[data-age-group-error]');
const updateAgeGroupSummary = () => {
  const selected = [...(ageGroupDropdown?.querySelectorAll('input[name="age_groups"]:checked') || [])].map(input => input.value);
  if (ageGroupSummary) ageGroupSummary.textContent = selected.length ? selected.join(', ') : 'Select age groups';
  if (selected.length && ageGroupError) ageGroupError.hidden = true;
};
ageGroupDropdown?.querySelectorAll('input[name="age_groups"]').forEach(input => input.addEventListener('change', updateAgeGroupSummary));
programForm?.addEventListener('reset', () => setTimeout(updateAgeGroupSummary));

const singleSessionToggle = programForm?.querySelector('[name="single_session_available"]');
const sessionCountInput = programForm?.querySelector('[name="session_count"]');
const programFeeInput = programForm?.querySelector('[name="fee"]');
const sessionCountHelp = programForm?.querySelector('[data-session-count-help]');
const sessionPricePreview = programForm?.querySelector('[data-session-price-preview]');
const updateSessionPricePreview = () => {
  const enabled = Boolean(singleSessionToggle?.checked);
  if (sessionCountInput) sessionCountInput.required = enabled;
  if (sessionCountHelp) sessionCountHelp.textContent = enabled ? 'Required when single-session registration is available.' : 'Optional.';
  const fee = Number(programFeeInput?.value);
  const count = Number(sessionCountInput?.value);
  if (!sessionPricePreview) return;
  if (!enabled) {
    sessionPricePreview.textContent = 'Minimum payment to reserve a spot is CAD $100.';
  } else if (Number.isFinite(fee) && fee >= 0 && Number.isInteger(count) && count > 0) {
    const price = Math.round((fee / count + Number.EPSILON) * 100) / 100;
    sessionPricePreview.textContent = `Single-session price and minimum payment: ${formatCAD(price)} (${formatCAD(fee)} ÷ ${count} sessions).`;
  } else {
    sessionPricePreview.textContent = 'Enter the session count and full program cost to calculate the single-session price.';
  }
};
[singleSessionToggle, sessionCountInput, programFeeInput].forEach(input => input?.addEventListener('input', updateSessionPricePreview));
singleSessionToggle?.addEventListener('change', updateSessionPricePreview);
programForm?.addEventListener('reset', () => setTimeout(updateSessionPricePreview));
updateSessionPricePreview();

programForm?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!client) return;
  const form = event.currentTarget;
  const values = Object.fromEntries(new FormData(form).entries());
  const ageGroups = [...form.querySelectorAll('input[name="age_groups"]:checked')].map(input => input.value);
  if (!ageGroups.length) {
    if (ageGroupError) ageGroupError.hidden = false;
    if (ageGroupDropdown) ageGroupDropdown.open = true;
    ageGroupDropdown?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (singleSessionToggle?.checked && (!sessionCountInput?.value || Number(sessionCountInput.value) < 1)) {
    sessionCountInput?.setCustomValidity('Enter the total number of sessions to calculate the single-session price.');
    sessionCountInput?.reportValidity();
    return;
  }
  sessionCountInput?.setCustomValidity('');
  const questions = values.questions.split('\n').map(question => question.trim()).filter(Boolean);
  if (questions.length > 12) {
    setProgramMessage('Add no more than 12 extra questions.', 'error');
    return;
  }
  try {
    const { error } = await client.from('programs').insert({
      title: values.title.trim(), season: values.season.trim() || null, description: values.description.trim() || null,
      dates: values.dates.trim() || null, location: values.location.trim() || null,
      age_groups: ageGroups.join(', '), program_start_date: values.program_start_date || null,
      registration_closes_on: values.registration_closes_on || null,
      session_schedule: values.session_schedule.trim() || null,
      session_count: values.session_count ? Number.parseInt(values.session_count, 10) : null,
      single_session_available: values.single_session_available === '1', fee: values.fee.trim() || null, questions,
      jersey_size_enabled: values.jersey_size_enabled === '1', jersey_number_enabled: values.jersey_number_enabled === '1', is_open: true
    });
    if (error) throw error;
  } catch (error) {
    setProgramMessage(error.message || 'The program could not be saved.', 'error');
    return;
  }
  form.reset();
  if (programWizard) programWizard.hidden = true;
  setProgramMessage('Registration form created and now open on the Camps & Programs page.');
  await loadPrograms();
});

login?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!client) {
    setMessage('Admin sign-in is not connected to Supabase yet.');
    return;
  }

  const { error } = await client.auth.signInWithPassword({
    email: login.elements.email.value,
    password: login.elements.password.value
  });
  if (error) {
    setMessage('The email or password did not match.');
    return;
  }

  window.location.assign('parent-account.html?view=dashboard');
});

document.querySelector('[data-admin-logout]')?.addEventListener('click', async () => {
  await client.auth.signOut();
  window.location.replace('parent-account.html');
});

document.querySelector('[data-admin-export]')?.addEventListener('click', async () => {
  const select = document.querySelector('[data-export-program]');
  const selected = select?.value || '';
  if (!selected) {
    setMessage('Select one program before downloading the CSV.');
    return;
  }

  let query = client.from('registrations').select('*').order('created_at', { ascending: false });
  if (selected.startsWith('program:')) {
    query = query.eq('program_id', selected.slice('program:'.length));
  } else if (selected.startsWith('legacy:')) {
    query = query.is('program_id', null).eq('program_type', selected.slice('legacy:'.length));
  } else {
    setMessage('Select one valid program before downloading the CSV.');
    return;
  }

  const { data, error } = await query;
  if (error) {
    setMessage('The selected program CSV could not be created.');
    return;
  }
  if (!data?.length) {
    setMessage('There are no submissions for the selected program.');
    return;
  }

  const columns = ['id','program_id','program_type','custom_answers','waiver_consents','player_first','player_last','date_of_birth','current_age_group','birth_year','jersey_number','player_address','player_postal_code','player_province','allergies','guardian_first','guardian_last','guardian_name','guardian_address','guardian_postal_code','guardian_province','email','phone','second_guardian_first','second_guardian_last','second_guardian_email','second_guardian_phone','second_guardian_address','second_guardian_postal_code','second_guardian_province','emergency_name','emergency_relationship','emergency_phone','payment_terms_accepted','town','experience','notes','created_at'];
  const csv = [columns, ...data.map(row => columns.map(key => key === 'current_age_group' ? (ageGroupForBirthDate(row.date_of_birth) || '') : row[key] ?? ''))].map(row => row.map(value => {
    const safe = String(value).replace(/^[=+\-@]/, "'$&").replaceAll('"','""');
    return `"${safe}"`;
  }).join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const selectedLabel = select.options[select.selectedIndex]?.textContent || 'selected-program';
  const slug = selectedLabel.replace(/\s*\(\d+ submissions?\)\s*$/i, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'selected-program';
  link.download = `kha-registration-${slug}-${new Date().toISOString().slice(0,10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
  setMessage(`Downloaded ${data.length} submission${data.length === 1 ? '' : 's'} for ${selectedLabel.replace(/\s*\(\d+ submissions?\)\s*$/i, '')}.`);
});

if (client) {
  client.auth.onAuthStateChange(event => {
    if (event === 'SIGNED_OUT' && isAuthenticatedAdminPage) window.location.replace('parent-account.html');
    if (event === 'SIGNED_IN' && isLoginPage) window.location.replace('parent-account.html?view=dashboard');
  });
}

initializePage();

