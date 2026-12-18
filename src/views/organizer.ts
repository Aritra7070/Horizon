import type { User } from 'firebase/auth';
import {
  downloadBlob,
  escapeHtml,
  firstName,
  formatDateRange,
  formatNumber,
  formatTimestamp,
  greeting,
  isToday,
} from '../lib/format';
import { icon } from '../lib/icons';
import { copyToClipboard, showToast, spinner } from '../lib/ui';
import { fetchOrganizerEmails } from '../services/events';
import {
  buildAttendeeCsv,
  csvFilename,
  setAttendance,
  subscribeAllRegistrations,
} from '../services/registrations';
import type { DeskFilter, DeskSort, EventConfig, Registration } from '../types';
import { avatarHTML, brandHTML } from './chrome';
import { openOrganizerScanner } from './organizer-scanner';
import { openOrganizerSettings } from './organizer-settings';
import type { ViewInstance } from './types';

export interface OrganizerOptions {
  user: User;
  event: EventConfig;
  organizerEmails: string[];
  onSignOut: () => void;
  onAccessLost: (message: string) => void;
  onEventChange: (event: EventConfig) => void;
  onOrganizersChange: (emails: string[]) => void;
}

export function renderOrganizer(root: HTMLElement, opts: OrganizerOptions): ViewInstance {
  const { user } = opts;
  let event = opts.event;
  let organizerEmails = opts.organizerEmails;
  const currentEmail = user.email?.toLowerCase() ?? '';
  const displayName = user.displayName || 'Organizer';

  document.body.dataset.view = 'organizer';
  document.body.classList.add('theme-dark');

  const state: {
    regs: Registration[];
    loaded: boolean;
    error: string | null;
    query: string;
    filter: DeskFilter;
    sort: DeskSort;
  } = {
    regs: [],
    loaded: false,
    error: null,
    query: '',
    filter: 'all',
    sort: 'newest',
  };

  const busyUids = new Set<string>();

  root.innerHTML = `
    <div class="desk" data-desk>
      <header class="desk-header">
        <div class="desk-header-inner">
          ${brandHTML(true, 'cream')}
          <span class="desk-tag">${icon('shield', 14)} Organizer desk</span>
          <div class="desk-header-right">
            <span class="live-pill" data-live-pill><span class="live-dot"></span><span data-live-text>Live</span></span>
            <button type="button" class="desk-btn desk-btn-lime" data-action="scan">
              ${icon('scan', 17)} <span>Scan pass</span>
            </button>
            <button type="button" class="desk-btn" data-action="export">
              ${icon('download', 17)} <span>Export CSV</span>
            </button>
            <button type="button" class="icon-btn desk-icon-btn" data-action="settings" aria-label="Desk settings" title="Desk settings">
              ${icon('settings', 18)}
            </button>
            <div class="desk-user">
              ${avatarHTML(displayName, user.photoURL, 'sm')}
              <span class="desk-user-email" title="${escapeHtml(user.email ?? '')}">${escapeHtml(user.email ?? '')}</span>
              <button type="button" class="icon-btn desk-icon-btn" data-action="sign-out" aria-label="Sign out" title="Sign out">
                ${icon('logout', 18)}
              </button>
            </div>
          </div>
        </div>
      </header>

      <main class="desk-main">
        <section class="desk-hero">
          <div class="desk-hero-copy">
            <p class="kicker kicker-light"><span>Check-in desk</span> <span data-desk-event-name>${escapeHtml(event.name)}</span></p>
            <h1>Good ${greeting(event.timezone)}, <em>${escapeHtml(firstName(displayName))}.</em></h1>
            <p class="desk-hero-sub">
              <span>${icon('calendar', 15)} <span data-desk-event-date>${escapeHtml(
                formatDateRange(event.start, event.end, event.timezone),
              )}</span></span>
              <span>${icon('pin', 15)} <span data-desk-event-venue>${escapeHtml(event.venue)}</span></span>
            </p>
          </div>
          <div class="desk-hero-actions">
            <button type="button" class="btn btn-lime" data-action="scan">${icon('scan', 18)} Scan a pass</button>
            <button type="button" class="btn btn-ghost-light" data-action="export">${icon('download', 17)} Export CSV</button>
            <button type="button" class="btn btn-ghost-light" data-action="copy-link">${icon('copy', 17)} Copy invite link</button>
          </div>
        </section>

        <section class="stats-grid" id="desk-stats" aria-label="Live attendance summary"></section>

        <div class="desk-grid">
          <section class="desk-panel desk-list-panel" aria-labelledby="guestlist-title">
            <div class="panel-head">
              <div>
                <p class="kicker kicker-light kicker-tight"><span>Guest list</span></p>
                <h2 id="guestlist-title">Who's coming</h2>
              </div>
              <span class="panel-count" data-result-count role="status" aria-live="polite"></span>
            </div>

            <div class="toolbar">
              <div class="search-box">
                ${icon('search', 18)}
                <input
                  type="search"
                  id="desk-search"
                  data-search
                  placeholder="Search name, roll number, email…"
                  autocomplete="off"
                  aria-label="Search attendees"
                />
                <kbd class="search-kbd" aria-hidden="true">/</kbd>
                <button type="button" class="search-clear" data-search-clear aria-label="Clear search" hidden>${icon('x', 15)}</button>
              </div>

              <div class="filter-tabs" role="group" aria-label="Filter attendees">
                <button type="button" class="filter-tab is-active" data-filter="all" aria-pressed="true">All <span data-filter-count="all">0</span></button>
                <button type="button" class="filter-tab" data-filter="registered" aria-pressed="false">Pending <span data-filter-count="registered">0</span></button>
                <button type="button" class="filter-tab" data-filter="checkedIn" aria-pressed="false">Checked in <span data-filter-count="checkedIn">0</span></button>
              </div>

              <label class="sort-box">
                <span class="sr-only">Sort attendees</span>
                <select data-sort aria-label="Sort attendees">
                  <option value="newest">Newest first</option>
                  <option value="recentCheckIn">Recent check-in</option>
                  <option value="name">Name A–Z</option>
                </select>
                ${icon('chevron-down', 14)}
              </label>
            </div>

            <div class="desk-results" data-desk-results></div>
          </section>

          <aside class="desk-side">
            <section class="desk-panel" id="desk-activity" aria-labelledby="activity-title"></section>
            <section class="desk-panel" id="desk-branches" aria-labelledby="branches-title"></section>
            <section class="desk-tip">
              <span class="desk-tip-icon" aria-hidden="true">${icon('spark', 20)}</span>
              <p>Everything here is live. A student can register on their phone and show up in this list before they reach the door.</p>
            </section>
          </aside>
        </div>
      </main>

      <footer class="desk-footer">
        <span data-desk-footer-event>${escapeHtml(event.name)} · Organizer desk</span>
        <span>Free Spark plan · Real-time Firestore · No billing account</span>
      </footer>
    </div>
  `;

  const statsEl = root.querySelector<HTMLElement>('#desk-stats')!;
  const resultsEl = root.querySelector<HTMLElement>('[data-desk-results]')!;
  const activityEl = root.querySelector<HTMLElement>('#desk-activity')!;
  const branchesEl = root.querySelector<HTMLElement>('#desk-branches')!;
  const searchInput = root.querySelector<HTMLInputElement>('[data-search]')!;
  const searchClear = root.querySelector<HTMLButtonElement>('[data-search-clear]')!;
  const resultCount = root.querySelector<HTMLElement>('[data-result-count]')!;
  const filterTabs = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-filter]'));
  const sortSelect = root.querySelector<HTMLSelectElement>('[data-sort]')!;
  const livePill = root.querySelector<HTMLElement>('[data-live-pill]')!;
  const liveText = root.querySelector<HTMLElement>('[data-live-text]')!;

  /* ---------------------------------------------------------------- */
  /* Formatting helpers                                                */
  /* ---------------------------------------------------------------- */

  const pillHTML = (reg: Registration) => {
    const checked = reg.status === 'checkedIn';
    return `<span class="pill ${checked ? 'pill-checked' : 'pill-pending'}"><span class="pill-dot" aria-hidden="true"></span>${checked ? 'Checked in' : 'Pending'}</span>`;
  };

  const actionButtonHTML = (reg: Registration) => {
    if (busyUids.has(reg.uid)) {
      return `<button type="button" class="check-btn is-busy" disabled>${spinner(14)}<span>Working…</span></button>`;
    }
    if (reg.status === 'checkedIn') {
      return `<button type="button" class="undo-btn" data-undo="${escapeHtml(reg.uid)}" aria-label="Undo check-in for ${escapeHtml(reg.name)}">${icon('undo', 15)} Undo</button>`;
    }
    return `<button type="button" class="check-btn" data-checkin="${escapeHtml(reg.uid)}">${icon('check', 16)} Mark checked in</button>`;
  };

  const personHTML = (reg: Registration) => `
    <div class="person">
      ${avatarHTML(reg.name, reg.photoURL, 'md')}
      <div class="person-copy">
        <strong>${escapeHtml(reg.name)}</strong>
        <span>${escapeHtml(reg.email)}</span>
      </div>
    </div>
  `;

  const timeFor = (reg: Registration) =>
    reg.status === 'checkedIn'
      ? formatTimestamp(reg.checkedInAt, event.timezone, 'just now')
      : formatTimestamp(reg.createdAt, event.timezone, '—');

  /* ---------------------------------------------------------------- */
  /* Stats                                                             */
  /* ---------------------------------------------------------------- */

  const skeletonStats = () => `
    ${[1, 2, 3, 4]
      .map(
        () => `
      <article class="stat-card stat-skeleton" aria-hidden="true">
        <span class="sk sk-label"></span>
        <span class="sk sk-value"></span>
        <span class="sk sk-sub"></span>
      </article>`,
      )
      .join('')}
  `;

  const animateNumber = (el: HTMLElement, target: number) => {
    const from = Number(el.dataset.value ?? '0');
    el.dataset.value = String(target);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || from === target) {
      el.textContent = formatNumber(target);
      return;
    }
    const started = performance.now();
    const duration = 520;
    const step = (now: number) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = formatNumber(Math.round(from + (target - from) * eased));
      if (t < 1) window.requestAnimationFrame(step);
    };
    window.requestAnimationFrame(step);
  };

  const renderStats = () => {
    if (!state.loaded && !state.error) {
      statsEl.innerHTML = skeletonStats();
      return;
    }
    const total = state.regs.length;
    const checked = state.regs.filter((reg) => reg.status === 'checkedIn').length;
    const pending = total - checked;
    const rate = total === 0 ? 0 : Math.round((checked / total) * 100);
    const today = state.regs.filter((reg) => isToday(reg.createdAt, event.timezone)).length;

    statsEl.innerHTML = `
      <article class="stat-card stat-primary">
        <div class="stat-top">
          <span class="stat-label">Registered</span>
          <span class="stat-icon">${icon('users', 19)}</span>
        </div>
        <div class="stat-value" data-stat="total" data-value="0">0</div>
        <div class="stat-foot">
          <span class="stat-trend">+${today} today</span>
          <span class="stat-sub">total passes issued</span>
        </div>
      </article>
      <article class="stat-card">
        <div class="stat-top">
          <span class="stat-label">Checked in</span>
          <span class="stat-icon stat-icon-lime">${icon('check-circle', 19)}</span>
        </div>
        <div class="stat-value" data-stat="checked" data-value="0">0</div>
        <div class="stat-foot">
          <span class="stat-sub">inside the venue right now</span>
        </div>
      </article>
      <article class="stat-card">
        <div class="stat-top">
          <span class="stat-label">Pending</span>
          <span class="stat-icon stat-icon-coral">${icon('clock', 19)}</span>
        </div>
        <div class="stat-value" data-stat="pending" data-value="0">0</div>
        <div class="stat-foot">
          <span class="stat-sub">registered, still to arrive</span>
        </div>
      </article>
      <article class="stat-card stat-rate">
        <div class="rate-ring" style="--rate:${Math.round(rate * 3.6)}deg" role="img" aria-label="${rate}% check-in rate">
          <div class="rate-center"><strong>${rate}%</strong><span>turnout</span></div>
        </div>
        <div class="rate-copy">
          <span class="stat-label">Check-in rate</span>
          <span class="stat-sub">${checked} of ${total} passes scanned</span>
        </div>
      </article>
    `;

    statsEl.querySelectorAll<HTMLElement>('[data-stat]').forEach((el) => {
      const key = el.dataset.stat;
      const value = key === 'total' ? total : key === 'checked' ? checked : pending;
      animateNumber(el, value);
    });
  };

  /* ---------------------------------------------------------------- */
  /* Filtering                                                         */
  /* ---------------------------------------------------------------- */

  const getFiltered = (): Registration[] => {
    const q = state.query.trim().toLowerCase();
    let list = state.regs.slice();
    if (q) {
      list = list.filter((reg) =>
        [reg.name, reg.rollNumber, reg.email, reg.branch, reg.passId].some((value) =>
          value.toLowerCase().includes(q),
        ),
      );
    }
    if (state.filter !== 'all') {
      list = list.filter((reg) => reg.status === state.filter);
    }
    if (state.sort === 'newest') {
      list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
    } else if (state.sort === 'recentCheckIn') {
      list.sort((a, b) => {
        const at = a.checkedInAt?.toMillis() ?? 0;
        const bt = b.checkedInAt?.toMillis() ?? 0;
        if (at !== bt) return bt - at;
        return (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0);
      });
    } else {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  };

  const updateFilterCounts = () => {
    const total = state.regs.length;
    const checked = state.regs.filter((reg) => reg.status === 'checkedIn').length;
    const map: Record<string, number> = { all: total, registered: total - checked, checkedIn: checked };
    Object.entries(map).forEach(([key, value]) => {
      const el = root.querySelector<HTMLElement>(`[data-filter-count="${key}"]`);
      if (el) el.textContent = String(value);
    });
  };

  /* ---------------------------------------------------------------- */
  /* Table + cards                                                     */
  /* ---------------------------------------------------------------- */

  const skeletonRows = () => `
    <div class="skeleton-rows" aria-hidden="true">
      ${[1, 2, 3, 4, 5]
        .map(
          () => `
        <div class="skeleton-row">
          <span class="sk sk-avatar"></span>
          <div class="skeleton-copy">
            <span class="sk sk-line sk-line-lg"></span>
            <span class="sk sk-line sk-line-sm"></span>
          </div>
          <span class="sk sk-pill"></span>
          <span class="sk sk-btn"></span>
        </div>`,
        )
        .join('')}
    </div>
  `;

  const emptyStateHTML = (kind: 'empty' | 'no-match') => {
    if (kind === 'empty') {
      return `
        <div class="desk-empty">
          <span class="desk-empty-icon">${icon('ticket', 28)}</span>
          <h3>The guest list is empty.</h3>
          <p>Share the invite link. New registrations appear here the second they submit.</p>
          <button type="button" class="btn btn-lime" data-action="copy-link">${icon('copy', 16)} Copy invite link</button>
        </div>
      `;
    }
    return `
      <div class="desk-empty">
        <span class="desk-empty-icon">${icon('search', 28)}</span>
        <h3>No attendees match that search.</h3>
        <p>Try a different name, roll number or branch — or reset the filters.</p>
        <button type="button" class="btn btn-outline-cream" data-action="clear-filters">Clear search &amp; filters</button>
      </div>
    `;
  };

  const renderTable = () => {
    updateFilterCounts();
    searchClear.hidden = state.query.length === 0;

    if (!state.loaded && !state.error) {
      resultCount.textContent = 'Loading…';
      resultsEl.innerHTML = skeletonRows();
      return;
    }
    if (state.error) {
      resultCount.textContent = '';
      resultsEl.innerHTML = `
        <div class="desk-empty desk-empty-error">
          <span class="desk-empty-icon">${icon('alert', 28)}</span>
          <h3>Couldn't load the guest list.</h3>
          <p>${escapeHtml(state.error)}</p>
          <button type="button" class="btn btn-outline-cream" data-action="retry">${icon('refresh', 16)} Try again</button>
        </div>
      `;
      return;
    }

    const filtered = getFiltered();
    const total = state.regs.length;
    resultCount.textContent =
      filtered.length === total
        ? `${total} ${total === 1 ? 'attendee' : 'attendees'}`
        : `${filtered.length} of ${total}`;

    if (total === 0) {
      resultsEl.innerHTML = emptyStateHTML('empty');
      return;
    }
    if (filtered.length === 0) {
      resultsEl.innerHTML = emptyStateHTML('no-match');
      return;
    }

    const rows = filtered
      .map((reg) => {
        const checked = reg.status === 'checkedIn';
        return `
          <tr class="attendee-row ${checked ? 'is-checked' : ''}">
            <td data-label="Attendee">${personHTML(reg)}</td>
            <td data-label="Roll no."><span class="mono roll-chip">${escapeHtml(reg.rollNumber)}</span></td>
            <td data-label="Branch"><span class="branch-cell" title="${escapeHtml(reg.branch)}">${escapeHtml(reg.branch)}</span></td>
            <td data-label="Status">${pillHTML(reg)}</td>
            <td data-label="Time">
              <span class="time-cell">
                <strong>${escapeHtml(timeFor(reg))}</strong>
                <span>${checked ? 'Checked in' : 'Registered'}</span>
              </span>
            </td>
            <td class="row-action">${actionButtonHTML(reg)}</td>
          </tr>
        `;
      })
      .join('');

    const cards = filtered
      .map((reg) => {
        const checked = reg.status === 'checkedIn';
        return `
          <article class="attendee-card ${checked ? 'is-checked' : ''}">
            <div class="attendee-card-head">
              ${personHTML(reg)}
              ${pillHTML(reg)}
            </div>
            <dl class="attendee-card-meta">
              <div><dt>Roll no.</dt><dd class="mono">${escapeHtml(reg.rollNumber)}</dd></div>
              <div><dt>Branch</dt><dd>${escapeHtml(reg.branch)}</dd></div>
              <div><dt>${checked ? 'Checked in' : 'Registered'}</dt><dd>${escapeHtml(timeFor(reg))}</dd></div>
            </dl>
            <div class="attendee-card-foot">${actionButtonHTML(reg)}</div>
          </article>
        `;
      })
      .join('');

    resultsEl.innerHTML = `
      <div class="table-wrap">
        <table class="desk-table">
          <caption class="sr-only">Registered attendees and their entry status</caption>
          <thead>
            <tr>
              <th scope="col">Attendee</th>
              <th scope="col">Roll no.</th>
              <th scope="col">Branch</th>
              <th scope="col">Status</th>
              <th scope="col">Time</th>
              <th scope="col"><span class="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="desk-cards">${cards}</div>
    `;
  };

  /* ---------------------------------------------------------------- */
  /* Side panels                                                       */
  /* ---------------------------------------------------------------- */

  const renderActivity = () => {
    const arrivals = state.regs
      .filter((reg) => reg.status === 'checkedIn')
      .sort((a, b) => (b.checkedInAt?.toMillis() ?? 0) - (a.checkedInAt?.toMillis() ?? 0))
      .slice(0, 6);

    let body = '';
    if (!state.loaded) {
      body = `
        <div class="side-skeleton" aria-hidden="true">
          ${[1, 2, 3].map(() => `<div class="side-skeleton-row"><span class="sk sk-avatar sk-avatar-sm"></span><span class="sk sk-line"></span></div>`).join('')}
        </div>`;
    } else if (arrivals.length === 0) {
      body = `
        <div class="side-empty">
          <span class="side-empty-icon">${icon('clock', 24)}</span>
          <p>No arrivals yet. The first scan will show up right here.</p>
        </div>`;
    } else {
      body = `
        <ol class="activity-list">
          ${arrivals
            .map(
              (reg) => `
            <li class="activity-item">
              ${avatarHTML(reg.name, reg.photoURL, 'sm')}
              <div class="activity-copy">
                <strong>${escapeHtml(reg.name)}</strong>
                <span class="mono">${escapeHtml(reg.rollNumber)}</span>
              </div>
              <time>${escapeHtml(formatTimestamp(reg.checkedInAt, event.timezone, 'just now'))}</time>
            </li>`,
            )
            .join('')}
        </ol>`;
    }

    activityEl.innerHTML = `
      <div class="panel-head panel-head-sm">
        <div>
          <p class="kicker kicker-light kicker-tight"><span>Live feed</span></p>
          <h2 id="activity-title">Recent arrivals</h2>
        </div>
        <span class="live-dot" aria-hidden="true"></span>
      </div>
      ${body}
    `;
  };

  const renderBranches = () => {
    const total = state.regs.length;
    const counts = new Map<string, number>();
    state.regs.forEach((reg) => counts.set(reg.branch, (counts.get(reg.branch) ?? 0) + 1));
    const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const max = sorted[0]?.[1] ?? 0;

    let body = '';
    if (!state.loaded) {
      body = `
        <div class="side-skeleton" aria-hidden="true">
          ${[1, 2, 3].map(() => `<div class="branch-skeleton"><span class="sk sk-line"></span><span class="sk sk-bar"></span></div>`).join('')}
        </div>`;
    } else if (sorted.length === 0) {
      body = `
        <div class="side-empty">
          <span class="side-empty-icon">${icon('users', 24)}</span>
          <p>The branch mix appears as students register.</p>
        </div>`;
    } else {
      body = `
        <div class="branch-list">
          ${sorted
            .map(([branch, count]) => {
              const pct = total === 0 ? 0 : Math.round((count / total) * 100);
              const width = max === 0 ? 0 : Math.round((count / max) * 100);
              return `
                <div class="branch-row">
                  <div class="branch-head">
                    <span title="${escapeHtml(branch)}">${escapeHtml(branch)}</span>
                    <strong>${count} <em>${pct}%</em></strong>
                  </div>
                  <div class="branch-bar"><span style="width:${width}%"></span></div>
                </div>`;
            })
            .join('')}
        </div>`;
    }

    branchesEl.innerHTML = `
      <div class="panel-head panel-head-sm">
        <div>
          <p class="kicker kicker-light kicker-tight"><span>Mix</span></p>
          <h2 id="branches-title">By branch</h2>
        </div>
      </div>
      ${body}
    `;
  };

  const renderAll = () => {
    renderStats();
    renderTable();
    renderActivity();
    renderBranches();
  };

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  const checkIn = async (uid: string) => {
    const reg = state.regs.find((item) => item.uid === uid);
    if (!reg || busyUids.has(uid)) return;
    busyUids.add(uid);
    renderTable();
    try {
      await setAttendance(uid, true, currentEmail);
      showToast(`${reg.name} checked in.`, {
        tone: 'success',
        actionLabel: 'Undo',
        onAction: () => {
          void undoCheckIn(uid);
        },
      });
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not mark this student as checked in.', {
        tone: 'error',
      });
    } finally {
      busyUids.delete(uid);
      renderTable();
    }
  };

  const undoCheckIn = async (uid: string) => {
    const reg = state.regs.find((item) => item.uid === uid);
    if (!reg || busyUids.has(uid)) return;
    busyUids.add(uid);
    renderTable();
    try {
      await setAttendance(uid, false, currentEmail);
      showToast(`Check-in undone for ${reg.name}.`, { tone: 'default' });
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not undo this check-in.', {
        tone: 'error',
      });
    } finally {
      busyUids.delete(uid);
      renderTable();
    }
  };

  const exportCsv = () => {
    if (!state.loaded) return;
    if (state.regs.length === 0) {
      showToast('There are no attendees to export yet.');
      return;
    }
    downloadBlob(csvFilename(event), buildAttendeeCsv(state.regs, event), 'text/csv;charset=utf-8');
    showToast(`Exported ${state.regs.length} attendees to CSV.`, { tone: 'success' });
  };

  const copyInvite = () => {
    void copyToClipboard(window.location.origin).then((ok) => {
      showToast(ok ? 'Invite link copied. Share it with students.' : 'Could not copy the invite link.', {
        tone: ok ? 'success' : 'error',
      });
    });
  };

  const openScanner = () => {
    openOrganizerScanner({
      getRegistrations: () => state.regs,
      organizerEmail: currentEmail,
      timezone: event.timezone,
    });
  };

  const applyEventToShell = () => {
    const setAll = (selector: string, value: string) => {
      root.querySelectorAll<HTMLElement>(selector).forEach((el) => {
        el.textContent = value;
      });
    };
    setAll('[data-desk-event-name]', event.name);
    setAll('[data-desk-event-date]', formatDateRange(event.start, event.end, event.timezone));
    setAll('[data-desk-event-venue]', event.venue);
    const footer = root.querySelector<HTMLElement>('[data-desk-footer-event]');
    if (footer) footer.textContent = `${event.name} · Organizer desk`;
  };

  const openSettings = async () => {
    let emails = organizerEmails;
    try {
      const fresh = await fetchOrganizerEmails();
      if (fresh) {
        emails = fresh;
        organizerEmails = fresh;
        opts.onOrganizersChange(fresh);
      }
    } catch {
      // Fall back to the cached list; saving will surface any rule failure.
    }
    openOrganizerSettings({
      event,
      organizerEmails: emails,
      currentEmail,
      onEventSaved: (next) => {
        event = next;
        applyEventToShell();
        renderAll();
        opts.onEventChange(next);
      },
      onOrganizersSaved: (next) => {
        organizerEmails = next;
        opts.onOrganizersChange(next);
      },
      onSelfRemoved: () => {
        opts.onAccessLost('You removed your own organizer access.');
      },
    });
  };

  const clearFilters = () => {
    state.query = '';
    state.filter = 'all';
    searchInput.value = '';
    filterTabs.forEach((tab) => {
      const active = tab.dataset.filter === 'all';
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-pressed', String(active));
    });
    renderTable();
    searchInput.focus();
  };

  /* ---------------------------------------------------------------- */
  /* Events                                                            */
  /* ---------------------------------------------------------------- */

  const onRootClick = (clickEvent: MouseEvent) => {
    const actionEl = (clickEvent.target as HTMLElement | null)?.closest<HTMLElement>('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    if (action === 'scan') openScanner();
    else if (action === 'export') exportCsv();
    else if (action === 'settings') void openSettings();
    else if (action === 'sign-out') opts.onSignOut();
    else if (action === 'copy-link') copyInvite();
    else if (action === 'retry') window.location.reload();
    else if (action === 'clear-filters') clearFilters();
  };
  root.addEventListener('click', onRootClick);

  const onResultsClick = (clickEvent: MouseEvent) => {
    const target = (clickEvent.target as HTMLElement | null)?.closest<HTMLElement>('[data-checkin],[data-undo]');
    if (!target) return;
    const uid = target.dataset.checkin ?? target.dataset.undo;
    if (!uid) return;
    if (target.dataset.checkin) void checkIn(uid);
    else void undoCheckIn(uid);
  };
  resultsEl.addEventListener('click', onResultsClick);

  const onSearch = () => {
    state.query = searchInput.value;
    renderTable();
  };
  searchInput.addEventListener('input', onSearch);

  const onClearSearch = () => {
    searchInput.value = '';
    state.query = '';
    renderTable();
    searchInput.focus();
  };
  searchClear.addEventListener('click', onClearSearch);

  const onFilterClick = (clickEvent: MouseEvent) => {
    const tab = (clickEvent.target as HTMLElement | null)?.closest<HTMLButtonElement>('[data-filter]');
    if (!tab) return;
    const next = (tab.dataset.filter ?? 'all') as DeskFilter;
    state.filter = next;
    filterTabs.forEach((item) => {
      const active = item.dataset.filter === next;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-pressed', String(active));
    });
    renderTable();
  };
  filterTabs.forEach((tab) => tab.addEventListener('click', onFilterClick));

  const onSortChange = () => {
    state.sort = sortSelect.value as DeskSort;
    renderTable();
  };
  sortSelect.addEventListener('change', onSortChange);

  const onKeydown = (keyEvent: KeyboardEvent) => {
    const target = keyEvent.target as HTMLElement | null;
    const typing =
      !!target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);
    if (keyEvent.key === '/' && !typing) {
      keyEvent.preventDefault();
      searchInput.focus();
      searchInput.select();
    } else if (keyEvent.key === 'Escape' && document.activeElement === searchInput && state.query) {
      searchInput.value = '';
      state.query = '';
      renderTable();
    }
  };
  document.addEventListener('keydown', onKeydown);

  const updateConnectivity = () => {
    const online = navigator.onLine;
    livePill.classList.toggle('is-offline', !online);
    liveText.textContent = online ? 'Live' : 'Offline';
  };
  updateConnectivity();
  window.addEventListener('online', updateConnectivity);
  window.addEventListener('offline', updateConnectivity);

  /* ---------------------------------------------------------------- */
  /* Live data                                                         */
  /* ---------------------------------------------------------------- */

  renderAll();

  const unsubscribe = subscribeAllRegistrations(
    (registrations) => {
      state.regs = registrations;
      state.loaded = true;
      state.error = null;
      renderAll();
    },
    (error) => {
      const code = (error as { code?: string }).code;
      if (code === 'permission-denied') {
        opts.onAccessLost('Your organizer access was removed.');
        return;
      }
      state.loaded = true;
      state.error = 'Check your connection and try again.';
      renderAll();
    },
  );

  return {
    updateEvent: (nextEvent: EventConfig) => {
      event = nextEvent;
      applyEventToShell();
      renderAll();
    },
    destroy: () => {
      unsubscribe();
      root.removeEventListener('click', onRootClick);
      resultsEl.removeEventListener('click', onResultsClick);
      searchInput.removeEventListener('input', onSearch);
      searchClear.removeEventListener('click', onClearSearch);
      filterTabs.forEach((tab) => tab.removeEventListener('click', onFilterClick));
      sortSelect.removeEventListener('change', onSortChange);
      document.removeEventListener('keydown', onKeydown);
      window.removeEventListener('online', updateConnectivity);
      window.removeEventListener('offline', updateConnectivity);
      document.body.classList.remove('theme-dark');
    },
  };
}
