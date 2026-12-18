import { MAX_ORGANIZERS } from '../config';
import {
  escapeHtml,
  fromLocalInput,
  isValidEmail,
  normalizeEmail,
  toLocalInput,
} from '../lib/format';
import { icon } from '../lib/icons';
import { modalHeader, openModal, setButtonBusy } from '../lib/ui';
import {
  saveEventConfig,
  saveOrganizerEmails,
  validateEventConfig,
  validateOrganizerList,
} from '../services/events';
import type { EventConfig } from '../types';

export interface OrganizerSettingsOptions {
  event: EventConfig;
  organizerEmails: string[];
  currentEmail: string;
  onEventSaved: (event: EventConfig) => void;
  onOrganizersSaved: (emails: string[]) => void;
  onSelfRemoved: () => void;
}

type StatusTone = 'success' | 'error' | 'info';

function setStatus(el: HTMLElement | null, message: string, tone: StatusTone): void {
  if (!el) return;
  el.hidden = !message;
  el.textContent = message;
  el.dataset.tone = tone;
}

export function openOrganizerSettings(opts: OrganizerSettingsOptions): void {
  let event = opts.event;
  let emails = Array.from(new Set(opts.organizerEmails.map((email) => normalizeEmail(email))));
  const currentEmail = normalizeEmail(opts.currentEmail);

  const body = `
    ${modalHeader('Desk settings', 'Changes go live for every student and organizer instantly.', 'settings-title')}
    <div class="settings-tabs" role="tablist" aria-label="Settings sections">
      <button type="button" class="settings-tab is-active" role="tab" id="tab-event" aria-selected="true" aria-controls="pane-event" data-settings-tab="event">
        Event details
      </button>
      <button type="button" class="settings-tab" role="tab" id="tab-team" aria-selected="false" aria-controls="pane-team" data-settings-tab="team">
        Organizers <span class="tab-count" data-team-count>${emails.length}</span>
      </button>
    </div>

    <div class="settings-pane" id="pane-event" role="tabpanel" aria-labelledby="tab-event" data-settings-pane="event">
      <form id="event-form" class="settings-form" novalidate>
        <div class="field">
          <label for="set-name">Event name</label>
          <input id="set-name" name="name" type="text" maxlength="60" value="${escapeHtml(event.name)}" required />
        </div>
        <div class="field">
          <label for="set-tagline">Tagline</label>
          <input id="set-tagline" name="tagline" type="text" maxlength="140" value="${escapeHtml(event.tagline)}" required />
        </div>
        <div class="field">
          <label for="set-venue">Venue</label>
          <input id="set-venue" name="venue" type="text" maxlength="100" value="${escapeHtml(event.venue)}" required />
        </div>
        <div class="field-row">
          <div class="field">
            <label for="set-start">Starts</label>
            <input id="set-start" name="start" type="datetime-local" value="${escapeHtml(
              toLocalInput(event.start, event.timezone),
            )}" required />
          </div>
          <div class="field">
            <label for="set-end">Ends</label>
            <input id="set-end" name="end" type="datetime-local" value="${escapeHtml(
              toLocalInput(event.end, event.timezone),
            )}" required />
          </div>
        </div>
        <p class="settings-hint">${icon('clock', 14)} Times are in ${escapeHtml(event.timezoneLabel)} (${escapeHtml(
          event.timezone,
        )}, UTC${escapeHtml(event.utcOffset)}).</p>

        <label class="switch-row" for="set-open">
          <span>
            <strong>Registration open</strong>
            <span>When off, new students see a closed notice and can't create a pass.</span>
          </span>
          <span class="switch">
            <input id="set-open" name="registrationOpen" type="checkbox" ${event.registrationOpen ? 'checked' : ''} />
            <span class="switch-track"><span class="switch-thumb"></span></span>
          </span>
        </label>

        <div class="form-status" data-event-status hidden></div>
        <div class="modal-actions">
          <button type="button" class="btn btn-ghost-dark" data-modal-close>Close</button>
          <button type="submit" class="btn btn-lime" data-busy-label="Saving…">
            ${icon('check', 16)} Save event details
          </button>
        </div>
      </form>
    </div>

    <div class="settings-pane" id="pane-team" role="tabpanel" aria-labelledby="tab-team" data-settings-pane="team" hidden>
      <div class="team-intro">
        <p>Only these Google accounts can open the check-in desk. Add up to ${MAX_ORGANIZERS} organizers — changes apply the next time they sign in or refresh.</p>
      </div>
      <ul class="team-list" data-team-list></ul>
      <form id="team-add-form" class="team-add-form" novalidate>
        <label for="team-add-input">Add an organizer</label>
        <div class="team-add-row">
          <input id="team-add-input" type="email" placeholder="name@campus.edu" autocomplete="off" spellcheck="false" />
          <button type="submit" class="btn btn-outline-cream">${icon('plus', 16)} Add</button>
        </div>
      </form>
      <p class="team-self-warning" data-self-warning hidden>${icon('alert', 15)} You removed your own account. Saving now will close the desk for you.</p>
      <div class="form-status" data-team-status hidden></div>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost-dark" data-modal-close>Close</button>
        <button type="button" class="btn btn-lime" id="team-save-btn" data-busy-label="Saving…">
          ${icon('check', 16)} Save organizers
        </button>
      </div>
    </div>
  `;

  openModal({
    titleId: 'settings-title',
    body,
    className: 'modal-settings',
    onMount: (modal, close) => {
      const tabs = Array.from(modal.querySelectorAll<HTMLButtonElement>('[data-settings-tab]'));
      const panes = Array.from(modal.querySelectorAll<HTMLElement>('[data-settings-pane]'));
      const eventForm = modal.querySelector<HTMLFormElement>('#event-form')!;
      const eventStatus = modal.querySelector<HTMLElement>('[data-event-status]');
      const teamList = modal.querySelector<HTMLElement>('[data-team-list]')!;
      const teamCount = modal.querySelector<HTMLElement>('[data-team-count]');
      const teamAddForm = modal.querySelector<HTMLFormElement>('#team-add-form')!;
      const teamAddInput = modal.querySelector<HTMLInputElement>('#team-add-input')!;
      const teamStatus = modal.querySelector<HTMLElement>('[data-team-status]');
      const selfWarning = modal.querySelector<HTMLElement>('[data-self-warning]');
      const teamSaveBtn = modal.querySelector<HTMLButtonElement>('#team-save-btn')!;

      /* Tabs */
      const selectTab = (name: string) => {
        tabs.forEach((tab) => {
          const active = tab.dataset.settingsTab === name;
          tab.classList.toggle('is-active', active);
          tab.setAttribute('aria-selected', String(active));
          tab.tabIndex = active ? 0 : -1;
        });
        panes.forEach((pane) => {
          pane.hidden = pane.dataset.settingsPane !== name;
        });
      };
      tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => selectTab(tab.dataset.settingsTab ?? 'event'));
        tab.addEventListener('keydown', (keyEvent) => {
          if (keyEvent.key !== 'ArrowRight' && keyEvent.key !== 'ArrowLeft') return;
          keyEvent.preventDefault();
          const next = tabs[(index + (keyEvent.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
          next.focus();
          selectTab(next.dataset.settingsTab ?? 'event');
        });
      });

      /* Event form */
      eventForm.addEventListener('submit', async (submitEvent) => {
        submitEvent.preventDefault();
        setStatus(eventStatus, '', 'info');
        const formData = new FormData(eventForm);
        const next: EventConfig = {
          ...event,
          name: String(formData.get('name') ?? '').trim(),
          tagline: String(formData.get('tagline') ?? '').trim(),
          venue: String(formData.get('venue') ?? '').trim(),
          start: fromLocalInput(String(formData.get('start') ?? ''), event.utcOffset),
          end: fromLocalInput(String(formData.get('end') ?? ''), event.utcOffset),
          registrationOpen: eventForm.querySelector<HTMLInputElement>('#set-open')?.checked ?? true,
        };
        const problem = validateEventConfig(next);
        if (problem) {
          setStatus(eventStatus, problem, 'error');
          return;
        }
        const submitBtn = eventForm.querySelector<HTMLButtonElement>('button[type="submit"]')!;
        setButtonBusy(submitBtn, true, 'Saving…');
        try {
          await saveEventConfig(next);
          event = next;
          opts.onEventSaved(next);
          setStatus(eventStatus, 'Saved. Every student and organizer sees this live.', 'success');
          setButtonBusy(submitBtn, false);
        } catch (error) {
          setButtonBusy(submitBtn, false);
          setStatus(
            eventStatus,
            error instanceof Error && error.message ? error.message : 'Could not save event details. Try again.',
            'error',
          );
        }
      });

      /* Team list */
      const renderTeam = () => {
        teamList.innerHTML = emails
          .map(
            (email) => `
              <li class="team-row ${email === currentEmail ? 'is-self' : ''}">
                <span class="team-avatar" aria-hidden="true">${escapeHtml(email.slice(0, 1).toUpperCase())}</span>
                <span class="team-email">
                  <strong>${escapeHtml(email)}</strong>
                  ${email === currentEmail ? '<span class="you-badge">you</span>' : ''}
                </span>
                <button
                  type="button"
                  class="icon-btn team-remove"
                  data-remove-email="${escapeHtml(email)}"
                  aria-label="Remove ${escapeHtml(email)}"
                  title="Remove organizer"
                  ${emails.length <= 1 ? 'disabled' : ''}
                >
                  ${icon('trash', 16)}
                </button>
              </li>
            `,
          )
          .join('');
        if (teamCount) teamCount.textContent = String(emails.length);
        const selfRemoved = !emails.includes(currentEmail);
        if (selfWarning) selfWarning.hidden = !selfRemoved;
        teamAddInput.disabled = emails.length >= MAX_ORGANIZERS;
      };

      teamList.addEventListener('click', (clickEvent) => {
        const button = (clickEvent.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-remove-email]');
        if (!button) return;
        const email = button.dataset.removeEmail;
        if (!email || emails.length <= 1) return;
        emails = emails.filter((item) => item !== email);
        setStatus(teamStatus, 'Removed. Save changes to apply.', 'info');
        renderTeam();
      });

      teamAddForm.addEventListener('submit', (submitEvent) => {
        submitEvent.preventDefault();
        const value = normalizeEmail(teamAddInput.value);
        if (!value) return;
        if (!isValidEmail(value)) {
          setStatus(teamStatus, 'Enter a valid email address, like name@campus.edu.', 'error');
          teamAddInput.focus();
          return;
        }
        if (emails.includes(value)) {
          setStatus(teamStatus, 'That email is already an organizer.', 'error');
          teamAddInput.select();
          return;
        }
        if (emails.length >= MAX_ORGANIZERS) {
          setStatus(teamStatus, `You can add up to ${MAX_ORGANIZERS} organizers.`, 'error');
          return;
        }
        emails = [...emails, value];
        teamAddInput.value = '';
        setStatus(teamStatus, 'Added. Save organizers to apply the change.', 'info');
        renderTeam();
        teamAddInput.focus();
      });

      teamSaveBtn.addEventListener('click', async () => {
        const problem = validateOrganizerList(emails);
        if (problem) {
          setStatus(teamStatus, problem, 'error');
          return;
        }
        const selfRemoved = !emails.includes(currentEmail);
        setButtonBusy(teamSaveBtn, true, 'Saving…');
        try {
          await saveOrganizerEmails(emails);
          opts.onOrganizersSaved(emails);
          if (selfRemoved) {
            close();
            opts.onSelfRemoved();
            return;
          }
          setStatus(teamStatus, 'Organizer list saved.', 'success');
          setButtonBusy(teamSaveBtn, false);
        } catch (error) {
          setButtonBusy(teamSaveBtn, false);
          setStatus(
            teamStatus,
            error instanceof Error && error.message ? error.message : 'Could not save organizers. Try again.',
            'error',
          );
        }
      });

      renderTeam();
    },
  });
}
