import type { User } from 'firebase/auth';
import { STORAGE_KEYS } from '../config';
import {
  buildCalendarFile,
  downloadBlob,
  escapeHtml,
  firstName,
  formatDateRange,
  formatRegisteredOn,
  formatTime,
  formatTimeRange,
  formatTimestamp,
  slugify,
} from '../lib/format';
import { brandMark, icon } from '../lib/icons';
import { isQrColor, passPayload, QR_COLOR_OPTIONS, qrDataUrl } from '../lib/qr';
import { copyToClipboard, showToast } from '../lib/ui';
import type { EventConfig, Registration } from '../types';
import {
  attachStudentHeader,
  studentHeaderHTML,
  updateStudentHeaderEvent,
} from './chrome';
import type { ViewInstance } from './types';

export interface PassOptions {
  user: User;
  event: EventConfig;
  registration: Registration;
  onSignOut: () => void;
}

export interface PassInstance extends ViewInstance {
  updateRegistration: (registration: Registration) => void;
}

export function renderPass(root: HTMLElement, opts: PassOptions): PassInstance {
  const { user } = opts;
  let event = opts.event;
  let registration = opts.registration;
  let qrExpanded = false;
  let qrColor = readSavedQrColor();

  document.body.dataset.view = 'pass';
  document.body.classList.remove('theme-dark');

  const checkedInitially = registration.status === 'checkedIn';

  root.innerHTML = `
    <div class="app-shell pass-shell">
      ${studentHeaderHTML(user, event)}
      <main class="pass-main">
        <header class="pass-heading">
          <p class="kicker"><span>Your digital pass</span> <span class="live-inline"><span class="pulse-dot"></span> Live</span></p>
          <h1>You're in, <em>${escapeHtml(firstName(registration.name))}.</em></h1>
          <p class="pass-lede">Keep this page open and show the QR at the organizer desk. Your entry status updates here in real time.</p>
        </header>

        <div class="pass-layout">
          <section class="pass-stage" aria-label="Digital event pass">
            <article class="pass-card ${checkedInitially ? 'is-checked-in' : ''}" data-pass-card>
              <div class="pass-top">
                <div class="pass-brand">${brandMark(20, 2.7)}<span data-pass-event-name>${escapeHtml(event.name)}</span></div>
                <span class="pass-type">Student pass</span>
              </div>

              <div class="pass-hero">
                <div class="pass-identity-clip">
                  <div class="pass-identity" id="pass-identity">
                    <span class="pass-label">Name</span>
                    <h2 class="pass-name" data-pass-name>${escapeHtml(registration.name)}</h2>
                    <div class="pass-fields">
                      <div>
                        <span class="pass-label">Roll number</span>
                        <strong class="mono" data-pass-roll>${escapeHtml(registration.rollNumber)}</strong>
                      </div>
                      <div>
                        <span class="pass-label">Branch</span>
                        <strong data-pass-branch>${escapeHtml(registration.branch)}</strong>
                      </div>
                    </div>
                  </div>
                </div>
                <div class="pass-qr-zone">
                  <button
                    type="button"
                    class="pass-qr-wrap"
                    data-action="toggle-qr"
                    aria-expanded="false"
                    aria-controls="pass-identity"
                    aria-label="Enlarge QR code"
                  >
                    <span class="qr-plate" data-qr-plate>
                      <img data-pass-qr alt="QR code for ${escapeHtml(registration.name)}'s event pass" />
                    </span>
                    <span class="pass-label qr-caption">
                      <span class="qr-caption-live" data-qr-caption>Tap to enlarge</span>
                      <span class="qr-caption-icon" data-qr-caption-icon aria-hidden="true">${icon('expand', 13)}</span>
                      <span class="qr-caption-print" aria-hidden="true">Scan at the desk</span>
                    </span>
                  </button>
                  <div class="qr-palette" data-qr-palette role="group" aria-label="QR code colour">
                    <span class="qr-palette-label">QR colour</span>
                    <div class="qr-swatches">${qrSwatchesHTML(qrColor)}</div>
                  </div>
                </div>
              </div>

              <div class="pass-perf" aria-hidden="true"></div>

              <div class="pass-meta">
                <div class="pass-meta-col">
                  <span class="pass-label">Email</span>
                  <strong class="pass-email">${escapeHtml(registration.email)}</strong>
                </div>
                <div class="pass-meta-col">
                  <span class="pass-label">Pass ID</span>
                  <strong class="pass-id">
                    <span class="mono">${escapeHtml(registration.passId)}</span>
                    <button type="button" class="mini-copy" data-action="copy-id" aria-label="Copy pass ID" title="Copy pass ID">${icon('copy', 14)}</button>
                  </strong>
                </div>
                <div class="pass-meta-col">
                  <span class="pass-label">Event</span>
                  <strong data-pass-date>${escapeHtml(formatDateRange(event.start, event.end, event.timezone))}</strong>
                  <span class="pass-venue" data-pass-venue>${escapeHtml(event.venue)}</span>
                </div>
              </div>

              <div class="pass-barcode" aria-hidden="true"></div>

              <div class="pass-statusbar">
                <div class="pass-status-copy">
                  <span class="status-dot" aria-hidden="true"></span>
                  <div>
                    <strong data-pass-status>${checkedInitially ? 'Checked in' : 'Registered'}</strong>
                    <span data-pass-status-sub>${escapeHtml(statusSubline(registration, event))}</span>
                  </div>
                </div>
                <span class="pass-serial mono">${escapeHtml(registration.passId)}</span>
              </div>

              <div class="pass-stamp" aria-hidden="true">
                <span>Checked in</span>
                <em data-stamp-time>${escapeHtml(stampTime(registration, event))}</em>
              </div>
            </article>

            <p class="pass-caption">${icon('refresh', 14)} This pass is live — the moment the desk checks you in, it changes here.</p>
          </section>

          <aside class="pass-side">
            <section class="status-card ${checkedInitially ? 'is-checked' : ''}" data-status-card>
              <div class="status-top">
                <span class="live-label"><span class="pulse-dot"></span> Live entry status</span>
                <span class="status-pill" data-status-pill>${checkedInitially ? 'Checked in' : 'Registered'}</span>
              </div>
              <h2 data-status-heading>${checkedInitially ? "You're inside." : "You're on the list."}</h2>
              <p data-status-copy>${escapeHtml(statusCopy(registration, event))}</p>
              <ol class="status-timeline">
                <li class="is-done">
                  <span class="tl-dot">${icon('check', 12, 2.6)}</span>
                  <div>
                    <strong>Registered</strong>
                    <span>${escapeHtml(formatRegisteredOn(registration.createdAt, event.timezone))}</span>
                  </div>
                </li>
                <li class="${checkedInitially ? 'is-done' : ''}" data-timeline-checked>
                  <span class="tl-dot" data-timeline-dot>${checkedInitially ? icon('check', 12, 2.6) : ''}</span>
                  <div>
                    <strong>Checked in</strong>
                    <span data-timeline-text>${escapeHtml(checkedInitially ? checkedLine(registration, event) : 'Waiting at the venue')}</span>
                  </div>
                </li>
              </ol>
              <div class="status-progress" aria-hidden="true"><span data-status-progress style="width:${checkedInitially ? '100%' : '50%'}"></span></div>
            </section>

            <section class="side-card actions-card">
              <h3>Before you head over</h3>
              <div class="pass-actions">
                <button type="button" class="btn btn-ink btn-block" data-action="calendar">
                  ${icon('calendar', 17)} Add to calendar
                </button>
                <div class="pass-actions-row">
                  <button type="button" class="btn btn-outline btn-sm" data-action="print">
                    ${icon('printer', 16)} Print / PDF
                  </button>
                  <button type="button" class="btn btn-outline btn-sm" data-action="copy-link">
                    ${icon('copy', 16)} Invite a friend
                  </button>
                </div>
              </div>
            </section>

            <section class="side-card tips-card">
              <h3>At the door</h3>
              <ul class="tips-list">
                <li><span>${icon('qr', 17)}</span><p>Turn your screen brightness up and have the QR ready before you reach the desk.</p></li>
                <li><span>${icon('user', 17)}</span><p>Carry your student ID — the pass matches your roll number, not just your face.</p></li>
                <li><span>${icon('clock', 17)}</span><p>${escapeHtml(formatTimeRange(event))}. Gates open 30 minutes before the first session.</p></li>
              </ul>
            </section>
          </aside>
        </div>
      </main>
      <footer class="app-footer">
        <span>${icon('shield', 15)} ${escapeHtml(event.name)} · ${escapeHtml(event.venue)}</span>
        <span class="app-footer-meta">Pass ${escapeHtml(registration.passId)} · Updates live</span>
      </footer>
    </div>
  `;

  const header = attachStudentHeader(root, opts.onSignOut);

  /* QR code */
  let qrRequest = 0;
  const loadQr = () => {
    const request = ++qrRequest;
    void qrDataUrl(passPayload(registration), 480, qrColor)
      .then((url) => {
        if (request !== qrRequest) return;
        const img = root.querySelector<HTMLImageElement>('[data-pass-qr]');
        if (img) img.src = url;
      })
      .catch(() => {
        const plate = root.querySelector<HTMLElement>('[data-qr-plate]');
        if (plate) plate.classList.add('qr-failed');
      });
  };
  loadQr();

  /* QR focus mode: tap the QR to enlarge it inline, tap again or press Esc to shrink. */
  const setQrExpanded = (next: boolean) => {
    if (qrExpanded === next) return;
    qrExpanded = next;
    const card = root.querySelector<HTMLElement>('[data-pass-card]');
    const toggle = root.querySelector<HTMLButtonElement>('[data-action="toggle-qr"]');
    const caption = root.querySelector<HTMLElement>('[data-qr-caption]');
    const captionIcon = root.querySelector<HTMLElement>('[data-qr-caption-icon]');
    card?.classList.toggle('is-qr-expanded', qrExpanded);
    if (toggle) {
      toggle.setAttribute('aria-expanded', String(qrExpanded));
      toggle.setAttribute('aria-label', qrExpanded ? 'Shrink QR code' : 'Enlarge QR code');
    }
    if (caption) caption.textContent = qrExpanded ? 'Tap to shrink' : 'Tap to enlarge';
    if (captionIcon) captionIcon.innerHTML = icon(qrExpanded ? 'shrink' : 'expand', 13);
  };

  const setQrColor = (next: string) => {
    if (!isQrColor(next) || next === qrColor) return;
    qrColor = next;
    saveQrColor(qrColor);
    root.querySelectorAll<HTMLButtonElement>('[data-action="qr-color"]').forEach((swatch) => {
      const active = swatch.dataset.qrColor === qrColor;
      swatch.classList.toggle('is-active', active);
      swatch.setAttribute('aria-pressed', String(active));
    });
    loadQr();
  };

  const onKeyDown = (keyEvent: KeyboardEvent) => {
    if (keyEvent.key !== 'Escape' || !qrExpanded) return;
    setQrExpanded(false);
    root.querySelector<HTMLButtonElement>('[data-action="toggle-qr"]')?.focus({ preventScroll: true });
  };

  /* Actions */
  const onRootClick = (clickEvent: MouseEvent) => {
    const target = (clickEvent.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    if (action === 'toggle-qr') {
      setQrExpanded(!qrExpanded);
    } else if (action === 'qr-color') {
      setQrColor(target.dataset.qrColor ?? '');
    } else if (action === 'copy-id') {
      void copyToClipboard(registration.passId).then((ok) => {
        showToast(ok ? 'Pass ID copied.' : 'Could not copy the pass ID.', {
          tone: ok ? 'success' : 'error',
        });
      });
    } else if (action === 'calendar') {
      const file = buildCalendarFile(event, registration.passId);
      downloadBlob(
        `${slugify(event.name) || 'event'}-${registration.passId}.ics`,
        file,
        'text/calendar;charset=utf-8',
      );
      showToast('Calendar invite downloaded.', { tone: 'success' });
    } else if (action === 'print') {
      window.print();
    } else if (action === 'copy-link') {
      void copyToClipboard(window.location.origin).then((ok) => {
        showToast(
          ok ? 'Invite link copied. Send it to your friends.' : 'Could not copy the link.',
          { tone: ok ? 'success' : 'error' },
        );
      });
    }
  };
  root.addEventListener('click', onRootClick);
  document.addEventListener('keydown', onKeyDown);

  let stampTimer = 0;

  const updateRegistration = (next: Registration) => {
    const wasCheckedIn = registration.status === 'checkedIn';
    registration = next;
    const checked = registration.status === 'checkedIn';

    const card = root.querySelector<HTMLElement>('[data-pass-card]');
    const statusCard = root.querySelector<HTMLElement>('[data-status-card]');
    if (!card || !statusCard) return;

    card.classList.toggle('is-checked-in', checked);
    statusCard.classList.toggle('is-checked', checked);

    const setText = (selector: string, value: string) => {
      const el = root.querySelector<HTMLElement>(selector);
      if (el) el.textContent = value;
    };

    setText('[data-pass-status]', checked ? 'Checked in' : 'Registered');
    setText('[data-pass-status-sub]', statusSubline(registration, event));
    setText('[data-stamp-time]', stampTime(registration, event));
    setText('[data-status-pill]', checked ? 'Checked in' : 'Registered');
    setText('[data-status-heading]', checked ? "You're inside." : "You're on the list.");
    setText('[data-status-copy]', statusCopy(registration, event));
    setText('[data-timeline-text]', checked ? checkedLine(registration, event) : 'Waiting at the venue');

    const timelineItem = root.querySelector<HTMLElement>('[data-timeline-checked]');
    const timelineDot = root.querySelector<HTMLElement>('[data-timeline-dot]');
    timelineItem?.classList.toggle('is-done', checked);
    if (timelineDot) timelineDot.innerHTML = checked ? icon('check', 12, 2.6) : '';
    const progress = root.querySelector<HTMLElement>('[data-status-progress]');
    if (progress) progress.style.width = checked ? '100%' : '50%';

    if (checked && !wasCheckedIn) {
      card.classList.remove('just-checked');
      // Restart the stamp animation.
      void card.offsetWidth;
      card.classList.add('just-checked');
      window.clearTimeout(stampTimer);
      stampTimer = window.setTimeout(() => card.classList.remove('just-checked'), 1400);
      showToast(`You're checked in. Enjoy ${event.name}!`, { tone: 'success' });
    }
  };

  const updateEvent = (nextEvent: EventConfig) => {
    event = nextEvent;
    updateStudentHeaderEvent(root, event);
    const setText = (selector: string, value: string) => {
      const el = root.querySelector<HTMLElement>(selector);
      if (el) el.textContent = value;
    };
    setText('[data-pass-event-name]', event.name);
    setText('[data-pass-date]', formatDateRange(event.start, event.end, event.timezone));
    setText('[data-pass-venue]', event.venue);
    const footerMeta = root.querySelector<HTMLElement>('.app-footer span:first-child');
    if (footerMeta) footerMeta.innerHTML = `${icon('shield', 15)} ${escapeHtml(event.name)} · ${escapeHtml(event.venue)}`;
    setText('[data-pass-status-sub]', statusSubline(registration, event));
    setText('[data-status-copy]', statusCopy(registration, event));
  };

  return {
    updateRegistration,
    updateEvent,
    destroy: () => {
      window.clearTimeout(stampTimer);
      root.removeEventListener('click', onRootClick);
      document.removeEventListener('keydown', onKeyDown);
      header.destroy();
    },
  };
}

function readSavedQrColor(): string {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.qrColor);
    if (isQrColor(saved)) return saved;
  } catch {
    /* storage can be unavailable in private contexts */
  }
  return QR_COLOR_OPTIONS[0].value;
}

function saveQrColor(value: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEYS.qrColor, value);
  } catch {
    /* ignore storage failures */
  }
}

function qrSwatchesHTML(selected: string): string {
  return QR_COLOR_OPTIONS.map((option) => {
    const active = option.value === selected;
    return `<button
      type="button"
      class="qr-swatch${active ? ' is-active' : ''}"
      data-action="qr-color"
      data-qr-color="${option.value}"
      style="--swatch:${option.value}"
      aria-label="${escapeHtml(option.name)} QR colour"
      aria-pressed="${active}"
      title="${escapeHtml(option.name)}"
    >${icon('check', 12, 2.8)}</button>`;
  }).join('');
}

function statusSubline(registration: Registration, event: EventConfig): string {
  if (registration.status !== 'checkedIn') return 'Awaiting check-in at the venue';
  const time = formatTimestamp(registration.checkedInAt, event.timezone, 'just now');
  return `Checked in at ${time} · You're good to go`;
}

function stampTime(registration: Registration, event: EventConfig): string {
  if (registration.status !== 'checkedIn' || !registration.checkedInAt) return '';
  return formatTime(registration.checkedInAt, event.timezone);
}

function checkedLine(registration: Registration, event: EventConfig): string {
  const time = formatTimestamp(registration.checkedInAt, event.timezone, 'just now');
  return `at ${time}`;
}

function statusCopy(registration: Registration, event: EventConfig): string {
  if (registration.status !== 'checkedIn') {
    return `Show your QR at the organizer desk. This card flips the second they scan you in for ${event.name}.`;
  }
  const time = formatTimestamp(registration.checkedInAt, event.timezone, 'just now');
  return `You were checked in at ${time}. Head in, find a seat, and enjoy ${event.name}.`;
}
