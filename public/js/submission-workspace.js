import { createRegistrationReplacement } from './registration-replacement.js?v=1';
let statusFilter = 'all';
let searchTerm = '';

export function renderSubmissionWorkspace({ data, sessionDetails, client, setMessage, reload, ageGroupForBirthDate, esc }) {
  const root = document.querySelector('[data-registration-groups]');
  if (!root) return;
  const search = document.querySelector('[data-submission-search]');
  const tabs = [...document.querySelectorAll('[data-submission-status]')];
  const playerName = row => [row.player_first, row.player_last].filter(Boolean).join(' ') || 'Player';
  const guardianName = row => [row.guardian_first, row.guardian_last].filter(Boolean).join(' ') || row.guardian_name || '—';
  const title = row => row.programs?.title || row.program_type || 'Other submissions';
  const initials = name => name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0] || '').join('').toLocaleUpperCase();
  const received = value => {
    const date = new Date(value);
    return value && !Number.isNaN(date.getTime()) ? date.toLocaleString() : '—';
  };
  const count = document.querySelector('[data-registration-count]');
  if (count) count.textContent = `${data.length} submission${data.length === 1 ? '' : 's'} received`;
  const status = row => row.cancellation ? 'cancelled' : row.admin_approved ? 'approved' : 'pending';
  const counts = { all: data.length, pending: data.filter(row => status(row) === 'pending').length,
    approved: data.filter(row => status(row) === 'approved').length, cancelled: data.filter(row => status(row) === 'cancelled').length };
  tabs.forEach(tab => {
    const badge = tab.querySelector('span');
    if (badge) badge.textContent = counts[tab.dataset.submissionStatus];
  });

  function draw(reset = false) {
    const openPrograms = new Set([...root.querySelectorAll('[data-submission-program][open]')].map(el => el.dataset.submissionProgram));
    const openRows = new Set([...root.querySelectorAll('[data-submission-row][open]')].map(el => el.dataset.submissionRow));
    const query = searchTerm.toLowerCase();
    const filtered = data.filter(row => (statusFilter === 'all' || statusFilter === status(row)) &&
      (!query || [playerName(row), guardianName(row), row.email, title(row)].join(' ').toLowerCase().includes(query)));
    tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab.dataset.submissionStatus === statusFilter)));
    const groups = new Map();
    filtered.forEach(row => {
      const seasonText = `${row.programs?.season || ''} ${row.program_type || ''}`.toLowerCase();
      const season = /fall|winter/.test(seasonText) ? 'Fall / Winter' : /spring|summer/.test(seasonText) ? 'Spring / Summer' : 'Other submissions';
      const key = row.program_id || `legacy:${row.program_type || 'other'}`;
      if (!groups.has(key)) groups.set(key, { key, title: title(row), season, rows: [] });
      groups.get(key).rows.push(row);
    });
    const rowHtml = row => {
      const age = row.date_of_birth ? ageGroupForBirthDate(row.date_of_birth) : row.birth_year ? 'Full DOB needed' : '—';
      const selected = Array.isArray(row.selected_session_ids) ? row.selected_session_ids : null;
      const sessions = selected?.map(id => sessionDetails.get(id)).filter(Boolean);
      const sessionText = selected
        ? (sessions.length ? sessions.map(s => [s.session_date, s.start_time?.slice(0, 5), s.location].filter(Boolean).join(' · ')).join('; ') : `Individual sessions (${selected.length})`)
        : 'Full program';
      const name = playerName(row);
      return `<details class="submission-person" data-submission-row="${esc(row.id)}" ${!reset && openRows.has(String(row.id)) ? 'open' : ''}>
        <summary><span class="submission-avatar" aria-hidden="true">${esc(initials(name))}</span><span class="submission-person-name"><strong>${esc(name)}</strong><small>${esc(age || '—')} · ${esc(guardianName(row))}</small></span>
          <span class="submission-status ${status(row)}">${status(row)[0].toUpperCase() + status(row).slice(1)}</span><i class="family-payment-chevron" aria-hidden="true"></i></summary>
        <div class="submission-person-detail">
          <dl><div><dt>Received</dt><dd>${esc(received(row.created_at))}</dd></div><div><dt>Date of birth</dt><dd>${esc(row.date_of_birth || row.birth_year || '—')}</dd></div>
          <div><dt>Age group</dt><dd>${esc(age || '—')} · July 31 cutoff</dd></div><div><dt>Parent / guardian</dt><dd>${esc(guardianName(row))}</dd></div>
          <div><dt>Contact email</dt><dd>${row.email ? `<a href="mailto:${esc(row.email)}">${esc(row.email)}</a>` : '—'}</dd></div><div><dt>Sessions</dt><dd>${esc(sessionText)}</dd></div></dl>
          ${row.cancellation ? '<p>Cancelled ' + esc(received(row.cancellation.cancelled_at)) + ' · ' + esc(row.cancellation.reason) + '</p>' : ''}
          <div class="submission-person-actions">${row.cancellation
            ? (row.cancellation.replacement_id ? '<span>Replacement created</span>' : '<button type="button" data-replacement="' + esc(row.id) + '">Create replacement registration</button>')
            : '<button type="button" data-registration-approval="' + esc(row.id) + '" data-next-approved="' + (row.admin_approved ? 'false' : 'true') + '">' + (row.admin_approved ? 'Remove approval' : 'Approve for My Programs') + '</button>' +
              '<button type="button" class="submission-delete" data-delete="' + esc(row.id) + '">Delete</button>'}</div>
        </div></details>`;
    };
    root.innerHTML = [...groups.values()].sort((a,b) => a.season.localeCompare(b.season) || a.title.localeCompare(b.title)).map(group =>
      `<details class="submission-program-group" data-submission-program="${esc(group.key)}" ${(groups.size === 1 || statusFilter !== 'all' || query || (!reset && openPrograms.has(String(group.key)))) ? 'open' : ''}>
        <summary><span><small>${esc(group.season)}</small><strong>${esc(group.title)}</strong></span><span class="submission-group-count">${group.rows.length} submission${group.rows.length === 1 ? '' : 's'}</span><i class="family-payment-chevron" aria-hidden="true"></i></summary>
        <div class="submission-program-people">${group.rows.map(rowHtml).join('')}</div></details>`
    ).join('') || '<p class="submission-empty">No submissions match this view.</p>';
    root.querySelectorAll('[data-registration-approval]').forEach(button => button.onclick = async () => {
      const approved = button.dataset.nextApproved === 'true';
      button.disabled = true;
      const { data: updated, error } = await client.from('registrations').update({ admin_approved: approved })
        .eq('id', button.dataset.registrationApproval).select('id').maybeSingle();
      if (error || !updated) { setMessage('The registration approval could not be changed. Please try again.'); button.disabled = false; return; }
      await reload();
      setMessage(approved ? 'Registration approved for My Programs.' : 'Registration approval removed.');
    });
    root.querySelectorAll('[data-delete]').forEach(button => button.onclick = async () => {
      if (!confirm('Delete this registration inquiry? This cannot be undone.')) return;
      button.disabled = true;
      const { error } = await client.from('registrations').delete().eq('id', button.dataset.delete);
      if (error) { setMessage('This inquiry could not be deleted.'); button.disabled = false; return; }
      await reload();
      setMessage('Registration inquiry deleted.');
    });
    root.querySelectorAll('[data-replacement]').forEach(button => button.onclick = async () => {
      button.disabled = true;
      try {
        if (await createRegistrationReplacement(client, 'program', button.dataset.replacement)) {
          await reload();
          setMessage('Replacement created. The original remains cancelled.');
        }
      } catch (error) { setMessage(error.message || 'The replacement could not be created.'); }
      finally { button.disabled = false; }
    });
  }
  if (search) {
    search.value = searchTerm;
    search.oninput = () => { searchTerm = search.value; draw(true); };
  }
  tabs.forEach(tab => tab.onclick = () => { statusFilter = tab.dataset.submissionStatus; draw(true); });
  draw();
}
