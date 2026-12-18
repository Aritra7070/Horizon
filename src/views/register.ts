import type { User } from 'firebase/auth';
import { BRANCHES } from '../config';
import {
  escapeHtml,
  formatDateRange,
  formatTimeRange,
  isValidRoll,
  normalizeRoll,
} from '../lib/format';
import { googleIcon, icon } from '../lib/icons';
import { clearFieldErrors, fieldError, setButtonBusy } from '../lib/ui';
import { RegistrationError, registerStudent } from '../services/registrations';
import type { EventConfig } from '../types';
import {
  attachStudentHeader,
  studentHeaderHTML,
  updateStudentHeaderEvent,
} from './chrome';
import type { ViewInstance } from './types';

export interface RegisterOptions {
  user: User;
  event: EventConfig;
  onSignOut: () => void;
  onRegistered: () => void;
}

export function renderRegister(root: HTMLElement, opts: RegisterOptions): ViewInstance {
  const { user } = opts;
  let event = opts.event;
  let registrationOpen = event.registrationOpen;
  let header: { destroy: () => void } | null = null;
  let submitted = false;

  document.body.dataset.view = 'register';
  document.body.classList.remove('theme-dark');

  const displayName = user.displayName || '';
  const email = user.email || '';

  const shell = (main: string) => `
    <div class="app-shell">
      ${studentHeaderHTML(user, event)}
      ${main}
      <footer class="app-footer">
        <span>${icon('shield', 15)} Your details are stored in Firebase and visible to event organizers.</span>
      </footer>
    </div>
  `;

  const renderClosed = () => {
    root.innerHTML = shell(`
      <main class="closed-main">
        <div class="closed-card">
          <span class="closed-icon">${icon('ticket', 34)}</span>
          <p class="kicker"><span>Registration</span></p>
          <h1>Registration is <em>closed.</em></h1>
          <p class="closed-lede">
            New passes are paused for <strong data-reg-event-name>${escapeHtml(event.name)}</strong>.
            If you already registered, sign in with the same Google account to open your pass — or talk to the organizer desk.
          </p>
          <div class="closed-event">
            <span>${icon('calendar', 16)} <span data-reg-event-date>${escapeHtml(formatDateRange(event.start, event.end, event.timezone))}</span></span>
            <span>${icon('pin', 16)} <span data-reg-event-venue>${escapeHtml(event.venue)}</span></span>
          </div>
          <div class="closed-actions">
            <button type="button" class="btn btn-ink" data-action="sign-out">${icon('logout', 17)} Sign out &amp; try another account</button>
          </div>
        </div>
      </main>
    `);
    attach();
  };

  const renderForm = () => {
    root.innerHTML = shell(`
      <main class="register-main">
        <section class="register-intro">
          <p class="kicker"><span>Pass setup</span></p>
          <h1>You're almost<br /><em>on the list.</em></h1>
          <p class="register-lede">
            Fill this in once and your digital pass is ready. Next time you sign in, this form is gone —
            you'll land straight on your live pass.
          </p>

          <div class="signed-in-card">
            <div class="signed-in-head">
              <span class="signed-in-icon">${googleIcon(18)}</span>
              <div>
                <span>Signed in with Google</span>
                <strong>${escapeHtml(email)}</strong>
              </div>
              <span class="verified-pill">${icon('check', 13)} Verified</span>
            </div>
            <div class="signed-in-event">
              <div>
                <span class="mini-label">Event</span>
                <strong data-reg-event-name>${escapeHtml(event.name)}</strong>
              </div>
              <div>
                <span class="mini-label">When</span>
                <strong data-reg-event-date>${escapeHtml(formatDateRange(event.start, event.end, event.timezone))}</strong>
                <span class="mini-soft">${escapeHtml(formatTimeRange(event))}</span>
              </div>
              <div>
                <span class="mini-label">Where</span>
                <strong data-reg-event-venue>${escapeHtml(event.venue)}</strong>
              </div>
            </div>
          </div>

          <ul class="register-rules">
            <li><span>01</span><p><strong>One form, ever.</strong> Your pass is tied to this Google account.</p></li>
            <li><span>02</span><p><strong>One roll number, one pass.</strong> Duplicate roll numbers are blocked automatically.</p></li>
            <li><span>03</span><p><strong>No edits after submission.</strong> Double-check spelling before you submit.</p></li>
          </ul>
        </section>

        <section class="form-card">
          <div class="form-head">
            <div>
              <p class="kicker kicker-tight"><span>One-time form</span></p>
              <h2>Create your pass</h2>
              <p>All four fields, one submit. Your email comes from Google.</p>
            </div>
            <span class="form-head-icon" aria-hidden="true">${icon('ticket', 28)}</span>
          </div>

          <form id="register-form" novalidate autocomplete="on">
            <div class="field">
              <label for="reg-name">Full name</label>
              <input
                id="reg-name"
                name="name"
                type="text"
                autocomplete="name"
                maxlength="80"
                value="${escapeHtml(displayName)}"
                placeholder="As on your student ID"
                required
              />
              <p class="field-hint">Prefilled from Google. Edit it if your ID uses a different spelling.</p>
            </div>

            <div class="field-row">
              <div class="field">
                <label for="reg-roll">Roll number</label>
                <input
                  id="reg-roll"
                  name="roll"
                  type="text"
                  autocomplete="off"
                  autocapitalize="characters"
                  spellcheck="false"
                  maxlength="20"
                  placeholder="e.g. 22CS1042"
                  required
                />
                <p class="field-hint">3–20 letters, numbers, hyphens or underscores.</p>
              </div>
              <div class="field">
                <label for="reg-branch">Branch / department</label>
                <select id="reg-branch" name="branch" required>
                  <option value="" selected disabled>Select your branch</option>
                  ${BRANCHES.map(
                    (branch) => `<option value="${escapeHtml(branch)}">${escapeHtml(branch)}</option>`,
                  ).join('')}
                </select>
                <input
                  id="reg-branch-other"
                  class="field-other"
                  type="text"
                  maxlength="60"
                  placeholder="Type your branch"
                  aria-label="Your branch"
                  hidden
                />
                <p class="field-hint">Pick “Other” to type a branch not listed.</p>
              </div>
            </div>

            <div class="field">
              <label for="reg-email">Email address</label>
              <div class="input-badge-wrap">
                <input id="reg-email" type="email" value="${escapeHtml(email)}" readonly tabindex="-1" />
                <span class="input-badge">${icon('lock', 13)} Google account</span>
              </div>
              <p class="field-hint">Locked to the Google account you signed in with.</p>
            </div>

            <div class="form-notice" data-form-notice hidden></div>

            <button type="submit" class="btn btn-orange btn-lg btn-block" data-busy-label="Creating your pass…">
              <span>Create my pass</span>${icon('arrow-right', 19)}
            </button>
            <p class="form-fineprint">
              ${icon('shield', 14)} Submitted once and stored in Firebase. Organizers can see your name,
              roll number, branch and email to run check-in.
            </p>
          </form>
        </section>
      </main>
    `);
    attach();
    bindForm();
  };

  const attach = () => {
    header?.destroy();
    header = attachStudentHeader(root, opts.onSignOut);
    root.querySelectorAll<HTMLElement>('[data-action="sign-out"]').forEach((button) => {
      if (button.closest('[data-user-dropdown]')) return;
      button.addEventListener('click', () => {
        opts.onSignOut();
      });
    });
  };

  const bindForm = () => {
    const form = root.querySelector<HTMLFormElement>('#register-form');
    if (!form) return;
    const nameInput = form.querySelector<HTMLInputElement>('#reg-name')!;
    const rollInput = form.querySelector<HTMLInputElement>('#reg-roll')!;
    const branchSelect = form.querySelector<HTMLSelectElement>('#reg-branch')!;
    const branchOther = form.querySelector<HTMLInputElement>('#reg-branch-other')!;
    const submitBtn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const notice = form.querySelector<HTMLElement>('[data-form-notice]')!;

    const showNotice = (message: string) => {
      notice.hidden = false;
      notice.textContent = message;
    };
    const hideNotice = () => {
      notice.hidden = true;
      notice.textContent = '';
    };

    if (!registrationOpen) {
      showNotice('Registration is currently closed. You can still sign in later if the organizer reopens it.');
      submitBtn.disabled = true;
    }

    const clearInputError = (input: HTMLInputElement | HTMLSelectElement) => {
      input.removeAttribute('aria-invalid');
      const field = input.closest('.field');
      field?.querySelectorAll('.field-error').forEach((el) => el.remove());
      hideNotice();
    };

    const markError = (input: HTMLInputElement | HTMLSelectElement, message: string) => {
      input.setAttribute('aria-invalid', 'true');
      const field = input.closest('.field');
      if (!field) return;
      field.querySelectorAll('.field-error').forEach((el) => el.remove());
      field.insertAdjacentHTML('beforeend', fieldError(`err-${input.id}`, message));
      input.setAttribute('aria-describedby', `err-${input.id}`);
    };

    nameInput.addEventListener('input', () => clearInputError(nameInput));
    rollInput.addEventListener('input', () => {
      clearInputError(rollInput);
      const start = rollInput.selectionStart;
      rollInput.value = normalizeRoll(rollInput.value);
      if (start !== null) {
        const pos = Math.min(start, rollInput.value.length);
        rollInput.setSelectionRange(pos, pos);
      }
    });
    branchSelect.addEventListener('change', () => {
      clearInputError(branchSelect);
      const isOther = branchSelect.value === 'Other';
      branchOther.hidden = !isOther;
      if (isOther) branchOther.focus();
      else branchOther.value = '';
    });
    branchOther.addEventListener('input', () => {
      clearInputError(branchOther);
    });

    form.addEventListener('submit', async (submitEvent) => {
      submitEvent.preventDefault();
      if (submitted) return;
      clearFieldErrors(form);
      hideNotice();

      const name = nameInput.value.trim().replace(/\s+/g, ' ');
      const roll = normalizeRoll(rollInput.value);
      rollInput.value = roll;
      let branch = branchSelect.value;
      let firstInvalid: HTMLElement | null = null;

      if (name.length < 2) {
        markError(nameInput, 'Enter your full name (at least 2 characters).');
        firstInvalid ??= nameInput;
      }
      if (!isValidRoll(roll)) {
        markError(rollInput, 'Enter a valid roll number — 3 to 20 letters, numbers, hyphens or underscores.');
        firstInvalid ??= rollInput;
      }
      if (!branch) {
        markError(branchSelect, 'Select your branch.');
        firstInvalid ??= branchSelect;
      } else if (branch === 'Other') {
        const custom = branchOther.value.trim();
        if (custom.length < 2) {
          markError(branchOther, 'Type your branch name (at least 2 characters).');
          firstInvalid ??= branchOther;
        } else {
          branch = custom;
        }
      }
      if (firstInvalid) {
        firstInvalid.focus();
        return;
      }
      if (!registrationOpen) {
        showNotice('Registration is currently closed.');
        return;
      }

      setButtonBusy(submitBtn, true, 'Creating your pass…');
      try {
        await registerStudent(user, { name, rollNumber: roll, branch });
        submitted = true;
        setButtonBusy(submitBtn, false);
        submitBtn.disabled = true;
        submitBtn.classList.add('is-done');
        submitBtn.innerHTML = `${icon('check', 18)}<span>Pass created — opening…</span>`;
        opts.onRegistered();
      } catch (error) {
        setButtonBusy(submitBtn, false);
        if (error instanceof RegistrationError) {
          if (error.code === 'roll-taken') {
            markError(rollInput, error.message);
            rollInput.focus();
          } else if (error.code === 'already') {
            opts.onRegistered();
          } else {
            showNotice(error.message);
          }
        } else {
          showNotice('Something went wrong while creating your pass. Try again.');
        }
      }
    });
  };

  if (registrationOpen) renderForm();
  else renderClosed();

  return {
    updateEvent: (nextEvent: EventConfig) => {
      event = nextEvent;
      const wasOpen = registrationOpen;
      registrationOpen = nextEvent.registrationOpen;
      updateStudentHeaderEvent(root, event);
      if (registrationOpen !== wasOpen && !submitted) {
        if (registrationOpen) renderForm();
        else renderClosed();
        return;
      }
      root.querySelectorAll<HTMLElement>('[data-reg-event-name]').forEach((el) => {
        el.textContent = event.name;
      });
      root.querySelectorAll<HTMLElement>('[data-reg-event-date]').forEach((el) => {
        el.textContent = formatDateRange(event.start, event.end, event.timezone);
      });
      root.querySelectorAll<HTMLElement>('[data-reg-event-venue]').forEach((el) => {
        el.textContent = event.venue;
      });
      if (!registrationOpen) {
        const notice = root.querySelector<HTMLElement>('[data-form-notice]');
        const submit = root.querySelector<HTMLButtonElement>('#register-form button[type="submit"]');
        if (notice) {
          notice.hidden = false;
          notice.textContent = 'Registration just closed. Hold tight or ask at the organizer desk.';
        }
        if (submit) submit.disabled = true;
      }
    },
    destroy: () => {
      header?.destroy();
    },
  };
}
