import type { User } from 'firebase/auth';
import { escapeHtml, firstName, formatDateRange, initials } from '../lib/format';
import { brandMark, icon } from '../lib/icons';
import type { EventConfig } from '../types';

export function brandHTML(interactive = true, tone: 'ink' | 'cream' = 'ink'): string {
  const mark = brandMark(20, 2.5);
  const className = `brand brand-${tone}`;
  const inner = `<span class="brand-badge">${mark}</span><span class="brand-word">HORIZON<em>'26</em></span>`;
  if (!interactive) return `<span class="${className}">${inner}</span>`;
  return `<a class="${className}" href="./" aria-label="HORIZON '26 home">${inner}</a>`;
}

export function avatarHTML(
  name: string,
  photoURL: string | null | undefined,
  size: 'sm' | 'md' | 'lg' = 'md',
): string {
  const safeName = escapeHtml(name || 'Attendee');
  if (photoURL) {
    return `<span class="avatar avatar-${size}"><img src="${escapeHtml(photoURL)}" alt="" loading="lazy" referrerpolicy="no-referrer" /></span>`;
  }
  return `<span class="avatar avatar-${size} avatar-fallback" aria-hidden="true">${escapeHtml(
    initials(name || 'Attendee'),
  )}</span>`;
}

export function studentHeaderHTML(user: User, event: EventConfig): string {
  const displayName = user.displayName || user.email?.split('@')[0] || 'Student';
  return `
    <header class="app-header" data-student-header>
      <div class="app-header-inner">
        ${brandHTML(true)}
        <div class="app-header-meta" aria-hidden="true">
          <span class="header-tag">${icon('calendar', 15)} <span data-header-date>${escapeHtml(
            formatDateRange(event.start, event.end, event.timezone),
          )}</span></span>
          <span class="header-tag header-tag-venue">${icon('pin', 15)} <span data-header-venue>${escapeHtml(
            event.venue,
          )}</span></span>
        </div>
        <div class="user-menu">
          <button type="button" class="user-trigger" data-action="toggle-menu" aria-haspopup="true" aria-expanded="false">
            ${avatarHTML(displayName, user.photoURL, 'sm')}
            <span class="user-trigger-name">${escapeHtml(firstName(displayName))}</span>
            ${icon('chevron-down', 15)}
          </button>
          <div class="user-dropdown" data-user-dropdown hidden>
            <div class="user-dropdown-head">
              ${avatarHTML(displayName, user.photoURL, 'md')}
              <div>
                <strong>${escapeHtml(displayName)}</strong>
                <span>${escapeHtml(user.email ?? '')}</span>
              </div>
            </div>
            <button type="button" class="dropdown-item" data-action="sign-out">
              ${icon('logout', 16)} Sign out
            </button>
          </div>
        </div>
      </div>
    </header>
  `;
}

export function updateStudentHeaderEvent(root: HTMLElement, event: EventConfig): void {
  const date = root.querySelector<HTMLElement>('[data-header-date]');
  const venue = root.querySelector<HTMLElement>('[data-header-venue]');
  if (date) date.textContent = formatDateRange(event.start, event.end, event.timezone);
  if (venue) venue.textContent = event.venue;
}

export function attachStudentHeader(
  root: HTMLElement,
  onSignOut: () => void,
): { destroy: () => void } {
  const trigger = root.querySelector<HTMLButtonElement>('[data-action="toggle-menu"]');
  const dropdown = root.querySelector<HTMLElement>('[data-user-dropdown]');
  const signOutBtn = root.querySelector<HTMLButtonElement>('[data-action="sign-out"]');

  const closeMenu = () => {
    if (!dropdown || !trigger) return;
    dropdown.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
  };

  const onDocClick = (event: MouseEvent) => {
    if (!dropdown || dropdown.hidden) return;
    const target = event.target as Node;
    if (!dropdown.contains(target) && !trigger?.contains(target)) closeMenu();
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') closeMenu();
  };

  const onTrigger = (event: MouseEvent) => {
    event.stopPropagation();
    if (!dropdown || !trigger) return;
    const willOpen = dropdown.hidden;
    dropdown.hidden = !willOpen;
    trigger.setAttribute('aria-expanded', String(willOpen));
  };

  trigger?.addEventListener('click', onTrigger);
  signOutBtn?.addEventListener('click', () => {
    closeMenu();
    onSignOut();
  });
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKey);

  return {
    destroy: () => {
      trigger?.removeEventListener('click', onTrigger);
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKey);
    },
  };
}

export function siteFooterHTML(event: EventConfig): string {
  return `
    <footer class="site-footer">
      <div class="footer-top">
        ${brandHTML(false)}
        <p class="footer-note">${escapeHtml(event.tagline)}</p>
        <div class="footer-links">
          <a href="#how">How it works</a>
          <a href="#event">The event</a>
          <a href="#venue">Venue</a>
          <a href="#faq">FAQ</a>
        </div>
      </div>
      <div class="footer-bottom">
        <span>© ${new Date().getFullYear()} ${escapeHtml(event.name)} · Student Council</span>
        <span class="footer-organizers">Organizers: sign in with your designated Google account to open the check-in desk.</span>
        <span class="footer-built">Runs on Firebase · No billing required</span>
      </div>
    </footer>
  `;
}
