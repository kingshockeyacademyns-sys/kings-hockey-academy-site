import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ageGroupForBirthDate } from './age-groups.js';

const client = window.KHA_SUPABASE_URL && window.KHA_SUPABASE_PUBLISHABLE_KEY
  ? createClient(window.KHA_SUPABASE_URL, window.KHA_SUPABASE_PUBLISHABLE_KEY)
  : null;

const root = document.querySelector('[data-tryout-form-root]');
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[char]));

const params = new URLSearchParams(location.search);
const id = params.get('id');
const team = params.get('team');

function show(text, type = 'error') {
  root.innerHTML = `<div class="alert ${type}" role="status">${esc(text)}</div>`;
}

async function init() {
  if (!client) {
    show('Registration is temporarily unavailable. Please contact kingshockeyacademyns@gmail.com.');
    return;
  }
  if (!id || !team) {
    show('This tryout registration link is incomplete. Please return to the team page.');
    return;
  }

  const { data: opportunity, error } = await client
    .from('tryout_opportunities')
    .select('*')
    .eq('id', id)
    .eq('team_slug', team)
    .eq('is_published', true)
    .eq('is_open', true)
    .maybeSingle();

  if (error || !opportunity) {
    show('This tryout registration is not currently available. Please contact the academy.');
    return;
  }

  let waivers = [];
  if ((opportunity.waiver_ids || []).length) {
    const { data, error: waiverError } = await client
      .from('waivers')
      .select('id,title,body')
      .in('id', opportunity.waiver_ids)
      .eq('is_active', true);

    if (waiverError) {
      show('The registration form is being updated. Please contact the academy.');
      return;
    }
    waivers = data || [];
  }

  const { data: { session } } = await client.auth.getSession();
  let savedChildren = [];
  let savedParent = null;
  if (session) {
    const [{ data: childRows }, { data: parentRow }] = await Promise.all([
      client
        .from('parent_children')
        .select('id,first_name,last_name,date_of_birth,street_number,postal_code,province,medical_information')
        .order('created_at', { ascending: true }),
      client
        .from('parent_profiles')
        .select('first_name,last_name,phone,street_number,postal_code,province,second_guardian_first,second_guardian_last,second_guardian_email,second_guardian_phone,second_guardian_street_number,second_guardian_postal_code,second_guardian_province,emergency_name,emergency_relationship,emergency_phone')
        .maybeSingle()
    ]);
    savedChildren = childRows || [];
    savedParent = parentRow
      ? { ...parentRow, email: session.user.email || '' }
      : { email: session.user.email || '' };
  }

  const { data: sessions, error: scheduleError } = await client.from('tryout_sessions')
    .select('session_number,session_title,session_date,start_time,end_time,location,notes')
    .eq('tryout_id', opportunity.id).eq('is_cancelled', false).order('session_number');
  if (scheduleError) {
    show('The tryout schedule could not be loaded. Please try again later.');
    return;
  }
  render(opportunity, waivers, savedChildren, savedParent, Boolean(session), sessions || []);
}

function render(opportunity, waivers, savedChildren = [], savedParent = null, signedIn = false, sessions = []) {
  const ageGroups = Array.isArray(opportunity.age_groups) ? opportunity.age_groups : [];
  const questions = Array.isArray(opportunity.questions) ? opportunity.questions : [];
  const fee = Number(opportunity.fee_cents || 0);
  const money = new Intl.NumberFormat('en-CA', { style: 'currency', currency: 'CAD' }).format(fee / 100);
  const schedule = sessions.length
    ? '<ol>' + sessions.map(s => '<li><strong>' + esc(s.session_title) + '</strong> · ' +
      esc(s.session_date) + ' · ' + esc(String(s.start_time).slice(0,5)) + '–' +
      esc(String(s.end_time).slice(0,5)) + ' · ' + esc(s.location) +
      (s.notes ? '<br>' + esc(s.notes) : '') + '</li>').join('') + '</ol>'
    : '<p>' + esc(opportunity.dates) + ' · ' + esc(opportunity.location) + '</p>';
  const requestId = crypto.randomUUID();

  root.innerHTML = `
    <div class="tryout-public-card">
      <p class="eyebrow dark">${esc(opportunity.team_name)} · ${esc(ageGroups.join(', '))}</p>
      <h2>${esc(opportunity.title)}</h2>
      <p>${esc(opportunity.description)}</p>
      <h3>Tryout schedule</h3>${schedule}
      <p><strong>Eligible age groups:</strong> ${esc(ageGroups.join(', '))}</p>
      <p><strong>Programme fee:</strong> ${fee ? esc(money) + ' CAD for the complete tryout' : 'Free'}</p>
      ${fee && opportunity.payment_due_at ? '<p><strong>Payment due:</strong> ' + esc(new Date(opportunity.payment_due_at).toLocaleString()) + '</p>' : ''}
      ${fee && opportunity.payment_terms ? '<p><strong>Payment instructions:</strong> ' + esc(opportunity.payment_terms) + '</p>' : ''}
      <p>Complete the form to register your player for consideration. Registration covers all sessions and does not guarantee team placement. Payment can be reported separately after signing in.</p>
      <div class="alert" data-message role="alert" hidden></div>

      <form data-form novalidate>
        <div class="trap" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>

        <div class="tryout-progress" aria-label="Registration progress">
          <div class="tryout-progress-top"><span data-step-label>STEP 1 OF 4 · PLAYER DETAILS</span><span data-step-percent>25%</span></div>
          <div class="tryout-progress-track"><span data-progress-fill></span></div>
          <div class="tryout-step-dots">
            <span class="is-current" data-dot="0">1 <b>Player</b></span>
            <span data-dot="1">2 <b>Parent</b></span>
            <span data-dot="2">3 <b>Waivers</b></span>
            <span data-dot="3">4 <b>Review</b></span>
          </div>
        </div>

        <section class="tryout-step is-active" data-step="0" aria-label="Player details">
          <h3>PLAYER DETAILS</h3>
          <div class="tryout-saved-child-picker" data-saved-child-picker></div>
          <div class="row">
            <label>Player first name *<input name="player_first" maxlength="80" required></label>
            <label>Player last name *<input name="player_last" maxlength="80" required></label>
          </div>
          <div class="row">
            <label>Date of birth *<input name="date_of_birth" type="date" required></label>
            <label>Age group (automatic)<input name="age_group" readonly aria-describedby="age-group-help"><small id="age-group-help">Enter the date of birth to calculate the age group.</small></label>
          </div>
          <div class="row">
            <label>Primary position<input name="position" maxlength="80" placeholder="Forward, Defence, Goalie"></label>
            <label>Current team / association<input name="current_team" maxlength="140"></label>
          </div>
          <label>Playing experience / hockey background<textarea name="experience" rows="3" maxlength="2500"></textarea></label>
          <label>Medical information / allergies<textarea name="medical_information" rows="2" maxlength="2000"></textarea></label>
          ${questions.length ? `<h3>ADDITIONAL QUESTIONS</h3>${questions.map((question, index) => `<label>${esc(question)}<textarea name="question_${index}" rows="2" maxlength="1500"></textarea></label>`).join('')}` : ''}
        </section>

        <section class="tryout-step" data-step="1" aria-label="Parent and emergency contacts" hidden>
          <h3>PARENT / GUARDIAN DETAILS</h3>
          <div class="row">
            <label>Parent / guardian first name *<input name="guardian_first" maxlength="60" required></label>
            <label>Last name *<input name="guardian_last" maxlength="60" required></label>
          </div>
          <div class="row">
            <label>Email address *<input name="email" type="email" maxlength="254" required></label>
            <label>Phone number *<input name="phone" type="tel" maxlength="40" required></label>
          </div>
          <label>Street address<input name="address" maxlength="300"></label>
          <div class="row">
            <label>Postal code<input name="postal_code" maxlength="16"></label>
            <label>Province<input name="province" maxlength="80"></label>
          </div>
          <h3>EMERGENCY CONTACT</h3>
          <div class="row">
            <label>Full name *<input name="emergency_name" maxlength="120" required></label>
            <label>Relationship *<input name="emergency_relationship" maxlength="80" required></label>
          </div>
          <label>Emergency phone *<input name="emergency_phone" type="tel" maxlength="40" required></label>
        </section>

        <section class="tryout-step" data-step="2" aria-label="Waivers and agreements" hidden>
          <h3>LIABILITY WAIVERS</h3>
          ${waivers.length ? waivers.map(waiver => `
            <div class="waiver">
              <strong>${esc(waiver.title)}</strong>
              <div class="waiver-body">${esc(waiver.body)}</div>
              <label class="consent"><input type="checkbox" name="waiver_${esc(waiver.id)}" value="1" required><span>I have read and agree to this waiver. *</span></label>
            </div>`).join('') : '<p class="tryout-no-waivers">There are no additional waivers assigned to this tryout.</p>'}
          <h3>REGISTRATION CONFIRMATION</h3>
          <p class="privacy-notice">Read our <a href="privacy.html" target="_blank" rel="noopener">privacy policy</a> before submitting.</p>
          <label class="consent"><input type="checkbox" name="consent" value="1" required><span>I confirm that I am the parent/guardian or adult participant, that the information provided is accurate, and that Kings Hockey Academy may use these details to manage this tryout registration and contact me about tryout arrangements. *</span></label>
          <small>Your information is sent securely to Kings Hockey Academy. ${fee ? 'Payment is handled separately.' : 'There is no fee for this tryout.'}</small>
        </section>

        <section class="tryout-step" data-step="3" aria-label="Final review" hidden>
          <h3>FINAL REVIEW</h3>
          <p class="tryout-review-intro">Please review the information below before submitting your tryout registration.</p>
          <div class="tryout-review-card"><div class="tryout-review-heading">TRYOUT DETAILS</div><dl data-review-opportunity></dl></div>
          <div class="tryout-review-card"><div class="tryout-review-heading">PLAYER DETAILS</div><dl data-review-player></dl><button type="button" class="tryout-edit" data-edit-step="0">EDIT PLAYER DETAILS</button></div>
          <div class="tryout-review-card"><div class="tryout-review-heading">PARENT & EMERGENCY CONTACTS</div><dl data-review-parent></dl><button type="button" class="tryout-edit" data-edit-step="1">EDIT CONTACT DETAILS</button></div>
          <div class="tryout-review-card"><div class="tryout-review-heading">WAIVER APPROVALS</div><div data-review-waivers></div><button type="button" class="tryout-edit" data-edit-step="2">EDIT WAIVERS</button></div>
          <p class="tryout-review-note">By submitting, you confirm that the details and approvals above are correct. This is a tryout registration request; it does not guarantee a team placement.</p>
        </section>

        <div class="tryout-step-actions">
          <button type="button" class="tryout-back" data-back hidden>BACK</button>
          <button type="button" class="button button-gold" data-next>CONTINUE TO PARENT DETAILS ↗</button>
          <button type="submit" class="button button-gold" data-submit hidden>SUBMIT TRYOUT REGISTRATION ↗</button>
        </div>
      </form>
    </div>`;

  const form = root.querySelector('[data-form]');

  // Match the saved-player selector used by the general registration form.
  const savedChildPicker = form.querySelector('[data-saved-child-picker]');
  if (signedIn && savedChildren.length) {
    savedChildPicker.innerHTML = `
      <label>Use an existing player from your family account (optional)
        <select data-saved-child-select>
          <option value="">Enter player details manually</option>
          ${savedChildren.map(child => `<option value="${esc(child.id)}">${esc(child.first_name)} ${esc(child.last_name)}</option>`).join('')}
        </select>
      </label>`;
    savedChildPicker.querySelector('[data-saved-child-select]').addEventListener('change', event => {
      const child = savedChildren.find(item => item.id === event.currentTarget.value);
      const fields = {
        player_first: child?.first_name,
        player_last: child?.last_name,
        date_of_birth: child?.date_of_birth,
        medical_information: child?.medical_information
      };
      Object.entries(fields).forEach(([name, value]) => {
        const input = form.elements[name];
        if (input) {
          input.value = value || '';
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    });
  } else if (signedIn) {
    savedChildPicker.innerHTML = '<p class="saved-child-notice">You are signed in, but there are no saved player profiles on this family account. <a href="parent-account.html">Add a player profile</a>.</p>';
  } else {
    savedChildPicker.innerHTML = '<p class="saved-child-notice"><a href="parent-account.html">Sign in to your family account</a> to use an existing player profile.</p>';
  }

  // Prefill parent and emergency contact fields from the signed-in family account.
  if (signedIn && savedParent) {
    const parentFields = {
      guardian_first: savedParent.first_name,
      guardian_last: savedParent.last_name,
      email: savedParent.email,
      phone: savedParent.phone,
      address: savedParent.street_number,
      postal_code: savedParent.postal_code,
      province: savedParent.province,
      emergency_name: savedParent.emergency_name,
      emergency_relationship: savedParent.emergency_relationship,
      emergency_phone: savedParent.emergency_phone
    };

    Object.entries(parentFields).forEach(([name, value]) => {
      const field = form.elements[name];
      if (field && value) field.value = value;
    });

    const parentSection = form.querySelector('[data-step="1"]');
    const parentHeading = parentSection?.querySelector('h3');
    if (parentHeading) {
      const notice = document.createElement('p');
      notice.className = 'tryout-parent-prefill-notice';
      notice.textContent = 'Your parent and emergency contact details have been filled from your family account. Please check that they are current.';
      parentHeading.after(notice);
    }
  }

  const steps = [...form.querySelectorAll('[data-step]')];
  const nextButton = form.querySelector('[data-next]');
  const backButton = form.querySelector('[data-back]');
  const submitButton = form.querySelector('[data-submit]');
  const message = form.querySelector('[data-message]');
  let currentStep = 0;
  function updateAgeGroup() {
    const group = ageGroupForBirthDate(form.elements.date_of_birth.value);
    form.elements.age_group.value = group;
    const help = form.querySelector('#age-group-help');
    help.textContent = group && !ageGroups.includes(group)
      ? 'This player is outside the age group for this tryout.'
      : group ? 'Calculated from date of birth.' : 'Enter the date of birth to calculate the age group.';
  }
  form.elements.date_of_birth.addEventListener('input', updateAgeGroup);
  form.elements.date_of_birth.addEventListener('change', updateAgeGroup);

  const stepNames = [
    'PLAYER DETAILS',
    'PARENT & EMERGENCY CONTACTS',
    'WAIVERS & AGREEMENTS',
    'FINAL REVIEW & SUBMISSION'
  ];
  const nextLabels = [
    'CONTINUE TO PARENT DETAILS ↗',
    'CONTINUE TO WAIVERS ↗',
    'REVIEW REGISTRATION ↗'
  ];

  function showMessage(text, type = 'error') {
    message.textContent = text;
    message.className = `alert ${type}`;
    message.hidden = false;
    message.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function clearMessage() {
    message.textContent = '';
    message.hidden = true;
    message.className = 'alert';
  }

  function renderReview() {
    const value = name => form.elements[name]?.value?.trim() || '—';
    const row = (label, val) => `<div class="tryout-review-row"><dt>${esc(label)}</dt><dd>${esc(val)}</dd></div>`;
    form.querySelector('[data-review-opportunity]').innerHTML =
      row('Team', opportunity.team_name) +
      row('Tryout', opportunity.title) +
      row('Schedule', sessions.length ? sessions.map(s => [s.session_title,s.session_date,s.start_time,s.end_time,s.location].join(' · ')).join('; ') : opportunity.dates + ' · ' + opportunity.location) +
      row('Programme fee', fee ? money : 'Free') +
      row('Age groups', ageGroups.join(', '));

    form.querySelector('[data-review-player]').innerHTML =
      row('Player', `${value('player_first')} ${value('player_last')}`) +
      row('Date of birth', value('date_of_birth')) +
      row('Age group', value('age_group')) +
      row('Position', value('position')) +
      row('Current team', value('current_team')) +
      row('Experience', value('experience')) +
      row('Medical information', value('medical_information')) +
      questions.map((question, index) => row(question, value(`question_${index}`))).join('');

    form.querySelector('[data-review-parent]').innerHTML =
      row('Parent / guardian', `${value('guardian_first')} ${value('guardian_last')}`) +
      row('Email', value('email')) +
      row('Phone', value('phone')) +
      row('Address', [value('address'), value('postal_code'), value('province')].filter(v => v !== '—').join(', ') || '—') +
      row('Emergency contact', `${value('emergency_name')} · ${value('emergency_relationship')}`) +
      row('Emergency phone', value('emergency_phone'));

    const waiverReview = form.querySelector('[data-review-waivers]');
    const acceptedWaivers = waivers.map(waiver => {
      const accepted = form.elements[`waiver_${waiver.id}`]?.checked;
      return `<p class="tryout-review-approval">${esc(waiver.title)} <strong>${accepted ? 'Accepted' : 'Not accepted'}</strong></p>`;
    }).join('');
    waiverReview.innerHTML = (acceptedWaivers || '<p>No additional waivers assigned.</p>') +
      `<p class="tryout-review-approval">Registration consent <strong>${form.elements.consent.checked ? 'Accepted' : 'Not accepted'}</strong></p>`;
  }

  function updateStep() {
    steps.forEach((step, index) => {
      const active = index === currentStep;
      step.hidden = !active;
      step.classList.toggle('is-active', active);
    });
    form.querySelector('[data-step-label]').textContent = `STEP ${currentStep + 1} OF 4 · ${stepNames[currentStep]}`;
    form.querySelector('[data-step-percent]').textContent = `${Math.round(((currentStep + 1) / 4) * 100)}%`;
    form.querySelector('[data-progress-fill]').style.width = `${((currentStep + 1) / 4) * 100}%`;
    form.querySelectorAll('[data-dot]').forEach((dot, index) => {
      dot.classList.toggle('is-current', index === currentStep);
      dot.classList.toggle('is-complete', index < currentStep);
    });
    backButton.hidden = currentStep === 0;
    nextButton.hidden = currentStep === 3;
    submitButton.hidden = currentStep !== 3;
    if (currentStep < 3) nextButton.textContent = nextLabels[currentStep];
    if (currentStep === 3) renderReview();
    clearMessage();
  }

  function validateStep() {
    const active = steps[currentStep];
    const controls = [...active.querySelectorAll('input, select, textarea')].filter(control =>
      control.type !== 'hidden' && control.name !== 'website'
    );
    for (const control of controls) {
      if (!control.checkValidity()) {
        control.reportValidity();
        return false;
      }
    }
    if (currentStep === 0) {
      updateAgeGroup();
      const dob = form.elements.date_of_birth.value;
      if (dob && new Date(`${dob}T00:00:00`) > new Date()) {
        form.elements.date_of_birth.setCustomValidity('Enter a valid date of birth.');
        form.elements.date_of_birth.reportValidity();
        form.elements.date_of_birth.setCustomValidity('');
        return false;
      }
      if (!form.elements.age_group.value || !ageGroups.includes(form.elements.age_group.value)) {
        showMessage('The date of birth must match the age group for this tryout.');
        return false;
      }
    }
    return true;
  }

  nextButton.addEventListener('click', () => {
    if (!validateStep()) return;
    currentStep = Math.min(currentStep + 1, 3);
    updateStep();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  backButton.addEventListener('click', () => {
    currentStep = Math.max(currentStep - 1, 0);
    updateStep();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  form.querySelectorAll('[data-edit-step]').forEach(button => {
    button.addEventListener('click', () => {
      currentStep = Number(button.dataset.editStep);
      updateStep();
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.elements.website.value) {
      showMessage('Thank you.', 'success');
      return;
    }
    if (currentStep !== 3 || !validateStep()) return;

    const formData = new FormData(form);
    const dob = formData.get('date_of_birth');
    const custom = {};
    const waiverAcceptances = [];

    questions.forEach((question, index) => {
      custom[question] = formData.get(`question_${index}`) || '';
    });

    waivers.forEach(waiver => {
      waiverAcceptances.push({
        id: waiver.id,
        title: waiver.title,
        accepted: formData.get(`waiver_${waiver.id}`) === '1',
        accepted_at: new Date().toISOString()
      });
    });

    const row = {
      submission_request_id: requestId,
      tryout_id: opportunity.id,
      team_slug: opportunity.team_slug,
      player_first: formData.get('player_first').trim(),
      player_last: formData.get('player_last').trim(),
      date_of_birth: dob,
      age_group: formData.get('age_group'),
      guardian_name: `${formData.get('guardian_first').trim()} ${formData.get('guardian_last').trim()}`.trim(),
      email: formData.get('email').trim(),
      phone: formData.get('phone').trim(),
      emergency_contact: {
        name: formData.get('emergency_name'),
        relationship: formData.get('emergency_relationship'),
        phone: formData.get('emergency_phone')
      },
      player_details: {
        position: formData.get('position'),
        current_team: formData.get('current_team'),
        experience: formData.get('experience'),
        medical_information: formData.get('medical_information'),
        address: formData.get('address'),
        postal_code: formData.get('postal_code'),
        province: formData.get('province')
      },
      custom_answers: custom,
      waiver_acceptances: waiverAcceptances,
      consent: formData.get('consent') === '1'
    };

    submitButton.disabled = true;
    submitButton.textContent = 'SENDING…';

    const { error } = await client.from('tryout_submissions').insert(row);
    if (error && !(error.code === '23505' && String(error.message).includes('tryout_submissions_submission_request_id_key'))) {
      submitButton.disabled = false;
      submitButton.textContent = 'SUBMIT TRYOUT REGISTRATION ↗';
      showMessage('We could not submit your registration. Please check your details and try again.');
      return;
    }

    show('Thank you. Your tryout registration has been received. Kings Hockey Academy will contact you with further information.', 'success');
  });

  updateStep();
}

init();
