import {
  countdownLabel,
  escapeHtml,
  formatDateLong,
  formatDateRange,
  formatTimeRange,
  formatDayStamp,
} from '../lib/format';
import { brandMark, googleIcon, icon } from '../lib/icons';
import { qrDataUrl } from '../lib/qr';
import { setButtonBusy } from '../lib/ui';
import type { EventConfig } from '../types';
import { brandHTML, siteFooterHTML } from './chrome';
import type { ViewInstance } from './types';

export interface LandingOptions {
  event: EventConfig;
  onSignIn: () => Promise<'signed-in' | 'redirected' | 'cancelled'>;
}

export function renderLanding(root: HTMLElement, opts: LandingOptions): ViewInstance {
  const { event } = opts;
  document.body.dataset.view = 'landing';
  document.body.classList.remove('theme-dark');

  const dateRange = formatDateRange(event.start, event.end, event.timezone);
  const dateLong = formatDateLong(event.start, event.timezone);
  const timeRange = formatTimeRange(event);
  const dayStamp = formatDayStamp(event.start, event.timezone);

  root.innerHTML = `
    <div class="site-shell">
      <header class="site-nav" data-nav>
        ${brandHTML(true)}
        <nav class="site-nav-links" aria-label="Primary">
          <a href="#how">How it works</a>
          <a href="#event">The event</a>
          <a href="#venue">Venue</a>
          <a href="#faq">FAQ</a>
        </nav>
        <div class="site-nav-actions">
          <button type="button" class="nav-text-btn" data-action="signin">Organizer sign-in</button>
          <button type="button" class="btn btn-ink btn-sm" data-action="signin">
            <span>Get your pass</span>${icon('arrow-up-right', 16)}
          </button>
        </div>
      </header>

      <main>
        <section class="hero" aria-labelledby="hero-title">
          <div class="hero-copy">
            <p class="eyebrow hero-eyebrow">
              <span class="eyebrow-dot" aria-hidden="true"></span>
              ${escapeHtml(dateRange.toUpperCase())} <span class="eyebrow-sep">/</span> ${escapeHtml(event.venue.toUpperCase())}
            </p>
            <h1 class="hero-title" id="hero-title">
              <span class="hero-line">Make your</span>
              <span class="hero-line hero-line-em"><em>entrance.</em><span class="hero-star" aria-hidden="true">${brandMark(46, 2.2)}</span></span>
            </h1>
            <p class="hero-lede">
              One Google sign-in. One digital pass. Walk past the clipboard queue and straight into
              <strong>${escapeHtml(event.name)}</strong>.
            </p>
            <div class="hero-cta-row">
              <button type="button" class="btn btn-ink btn-lg btn-google" data-action="signin" data-busy-label="Opening Google…">
                ${googleIcon(20)}<span>Get your pass with Google</span>${icon('arrow-right', 18)}
              </button>
              <a class="text-link" href="#how">How it works ${icon('arrow-down', 15)}</a>
            </div>
            <div class="hero-countdown">
              <span class="countdown-dot" aria-hidden="true"></span>
              <span data-countdown-label>Doors open in</span>
              <strong data-countdown>${escapeHtml(countdownLabel(event.start))}</strong>
            </div>
            <dl class="hero-facts">
              <div>
                <dt>When</dt>
                <dd>${escapeHtml(dateRange)}</dd>
              </div>
              <div>
                <dt>Time</dt>
                <dd>${escapeHtml(timeRange)}</dd>
              </div>
              <div>
                <dt>Entry</dt>
                <dd>Free · All branches</dd>
              </div>
            </dl>
          </div>

          <div class="hero-art" aria-hidden="true">
            <div class="art-grid"></div>
            <div class="ticket-back ticket-coral">
              <div class="tb-top"><span>HORIZON '26</span><span>DAY PASS</span></div>
              <div class="tb-mid">ALL<br />ACCESS</div>
              <div class="tb-bottom"><span>20—21.12</span><span>${brandMark(18, 2.6)}</span></div>
            </div>
            <div class="ticket-back ticket-lime">
              <div class="tb-top"><span>STUDENT</span><span>NO. 0421</span></div>
              <div class="tb-mid">SEE<br />YOU<br />THERE</div>
              <div class="tb-bottom"><span>MAIN CAMPUS</span><span>${brandMark(18, 2.6)}</span></div>
            </div>
            <div class="ticket-hero">
              <div class="th-top">
                <div class="th-brand">${brandMark(18, 2.6)}<span>HORIZON '26</span></div>
                <span class="th-type">STUDENT PASS</span>
              </div>
              <div class="th-word">ADMIT<br /><em>one.</em></div>
              <div class="th-fields">
                <div><span>NAME</span><strong>YOUR NAME</strong></div>
                <div><span>ROLL NO.</span><strong>XX-0000</strong></div>
                <div><span>BRANCH</span><strong>YOUR BRANCH</strong></div>
              </div>
              <div class="th-bottom">
                <div class="th-when">
                  <strong>${escapeHtml(dayStamp)}</strong>
                  <span>${escapeHtml(dateLong)}<br />${escapeHtml(event.venue)}</span>
                </div>
                <div class="th-qr" data-hero-qr><span>QR</span></div>
              </div>
              <div class="th-serial">PASS NO. HZ26-•••-•••</div>
            </div>
            <div class="orbit-badge">
              <svg viewBox="0 0 120 120" class="orbit-svg">
                <defs>
                  <path id="orbit-circle" d="M60,60 m-43,0 a43,43 0 1,1 86,0 a43,43 0 1,1 -86,0" />
                </defs>
                <text><textPath href="#orbit-circle" startOffset="0">SCAN · ENTER · REPEAT · SCAN · ENTER · REPEAT ·</textPath></text>
              </svg>
              <span class="orbit-center">${brandMark(24, 2.4)}</span>
            </div>
            <span class="scribble">see you inside</span>
          </div>
        </section>

        <div class="marquee" aria-hidden="true">
          <div class="marquee-track">
            ${marqueeGroup(event.name)}
            ${marqueeGroup(event.name)}
          </div>
        </div>

        <section class="section how" id="how">
          <div class="section-head">
            <p class="kicker"><span>01</span> How it works</p>
            <h2>Three steps.<br /><em>No clipboard.</em></h2>
            <p class="section-lede">Your Google account is the ticket. Register once and the pass stays on this page — with live entry status from the desk.</p>
          </div>
          <div class="steps">
            <article class="step reveal">
              <div class="step-top">
                <span class="step-no">01</span>
                <span class="step-icon">${googleIcon(22)}</span>
              </div>
              <h3>Sign in with Google</h3>
              <p>Students and organizers use the same door. The app checks your account and opens the right side: your pass, or the check-in desk.</p>
              <span class="step-tag">Takes 5 seconds</span>
            </article>
            <article class="step reveal" style="--delay: 80ms">
              <div class="step-top">
                <span class="step-no">02</span>
                <span class="step-icon">${icon('ticket', 22)}</span>
              </div>
              <h3>Fill your details once</h3>
              <p>Name, roll number and branch. One submission per Google account, and every roll number is locked to a single pass.</p>
              <span class="step-tag">One-time form</span>
            </article>
            <article class="step reveal" style="--delay: 160ms">
              <div class="step-top">
                <span class="step-no">03</span>
                <span class="step-icon">${icon('scan', 22)}</span>
              </div>
              <h3>Show your pass. Walk in.</h3>
              <p>Your pass carries a unique QR. The organizer scans it at the desk and your status flips from Registered to Checked In instantly.</p>
              <span class="step-tag">Live status</span>
            </article>
          </div>
        </section>

        <section class="section event-section" id="event">
          <div class="event-copy">
            <p class="kicker"><span>02</span> The event</p>
            <h2 class="display-xl">Two days.<br />One campus.<br /><em>Zero excuses.</em></h2>
            <p class="section-lede">
              ${escapeHtml(event.name)} takes over North Campus for ${escapeHtml(dateRange.toLowerCase())}. Expect
              conversations that run late, stages that run loud, and a pass that gets you through every door.
            </p>
            <div class="event-facts">
              <div class="fact">
                <span class="fact-label">Dates</span>
                <strong>${escapeHtml(dateRange)}</strong>
              </div>
              <div class="fact">
                <span class="fact-label">Hours</span>
                <strong>${escapeHtml(timeRange)}</strong>
              </div>
              <div class="fact">
                <span class="fact-label">Entry</span>
                <strong>Free with a student pass</strong>
              </div>
            </div>
          </div>
          <div class="lineup" aria-label="What's on">
            <article class="lineup-card reveal">
              <span class="lineup-no">01</span>
              <h3>Talks &amp; panels</h3>
              <p>Founders, researchers and alumni on the main stage — with room for the awkward questions.</p>
              <span class="lineup-meta">Main Auditorium · 10:00 AM</span>
            </article>
            <article class="lineup-card lineup-card-lime reveal" style="--delay: 80ms">
              <span class="lineup-no">02</span>
              <h3>Music &amp; movement</h3>
              <p>Bands, DJs and dance crews take over the open-air stage as the sun drops behind the library.</p>
              <span class="lineup-meta">Open-Air Stage · 5:00 PM</span>
            </article>
            <article class="lineup-card lineup-card-coral reveal" style="--delay: 160ms">
              <span class="lineup-no">03</span>
              <h3>Food &amp; markets</h3>
              <p>Student-run stalls, late-night coffee and a market of things you didn't know you needed.</p>
              <span class="lineup-meta">North Lawn · All day</span>
            </article>
          </div>
        </section>

        <section class="section venue-section" id="venue">
          <div class="venue-map" aria-hidden="true">
            <div class="map-grid"></div>
            <span class="map-road map-road-a"></span>
            <span class="map-road map-road-b"></span>
            <span class="map-road map-road-c"></span>
            <span class="map-label map-label-a">NORTH LAWN</span>
            <span class="map-label map-label-b">LIBRARY</span>
            <span class="map-label map-label-c">MAIN GATE</span>
            <div class="map-pin">
              <span class="map-pin-icon">${icon('pin', 22, 2)}</span>
              <span class="map-pin-text">${escapeHtml(event.name)}</span>
            </div>
            <span class="map-compass">N</span>
          </div>
          <div class="venue-copy">
            <p class="kicker"><span>03</span> Venue</p>
            <h2 class="display-lg">Find the door.<br /><em>Skip the line.</em></h2>
            <p class="section-lede">
              The check-in desk sits right inside the main gate at <strong>${escapeHtml(event.venue)}</strong>.
              Have your QR open before you reach the desk and you won't break stride.
            </p>
            <ul class="venue-notes">
              <li>${icon('clock', 18)}<span>Gates open 30 minutes before the first session.</span></li>
              <li>${icon('ticket', 18)}<span>Carry your student ID. Your pass matches your roll number.</span></li>
              <li>${icon('camera', 18)}<span>No printer? A phone screen is perfect. The QR is built for scanners.</span></li>
            </ul>
            <a class="btn btn-outline" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
              `${event.venue} ${event.name}`,
            )}" target="_blank" rel="noopener noreferrer">
              Open in Google Maps ${icon('arrow-up-right', 16)}
            </a>
          </div>
        </section>

        <section class="section faq-section" id="faq">
          <div class="faq-head">
            <p class="kicker"><span>04</span> Questions</p>
            <h2 class="display-lg">Good to <em>know.</em></h2>
          </div>
          <div class="faq-list">
            <details class="faq-item">
              <summary><span>Do I need to register again if I already filled the form?</span><span class="faq-plus">${icon('plus', 18)}</span></summary>
              <p>No. Your Google account is your identity. Once you have registered, every sign-in brings you straight back to your digital pass — you can't accidentally register twice.</p>
            </details>
            <details class="faq-item">
              <summary><span>Can I register twice, or for a friend?</span><span class="faq-plus">${icon('plus', 18)}</span></summary>
              <p>One pass per Google account, and each roll number can only be registered once. Your pass is tied to both your account and your roll number, so it stays yours.</p>
            </details>
            <details class="faq-item">
              <summary><span>I'm an organizer. Where is my dashboard?</span><span class="faq-plus">${icon('plus', 18)}</span></summary>
              <p>Sign in with a Google account that has been added as an organizer. The same page switches to the live check-in desk automatically: attendance counts, search, scanning and CSV export.</p>
            </details>
            <details class="faq-item">
              <summary><span>What happens when I arrive at the venue?</span><span class="faq-plus">${icon('plus', 18)}</span></summary>
              <p>Open this page and show your QR pass. An organizer scans it (or finds you by roll number) and marks you checked in. Your pass updates live, so you can see the moment it happens.</p>
            </details>
            <details class="faq-item">
              <summary><span>Is this free to run?</span><span class="faq-plus">${icon('plus', 18)}</span></summary>
              <p>Yes. The app is built entirely on Firebase's free Spark plan — Google sign-in, Firestore and Hosting — with no billing account attached.</p>
            </details>
          </div>
        </section>

        <section class="final-cta">
          <div class="final-grid" aria-hidden="true"></div>
          <div class="final-inner">
            <p class="kicker kicker-light"><span>05</span> ${event.registrationOpen ? 'Registration open' : 'Registration closed'}</p>
            <h2>${event.registrationOpen ? "Don't queue.<br /><em>Just arrive.</em>" : 'Passes are<br /><em>paused for now.</em>'}</h2>
            <p class="final-lede">${
              event.registrationOpen
                ? 'Grab your digital pass now. Organizers can sign in here too — the desk finds you.'
                : 'New registrations are closed. Already registered? Sign in to open your live pass — organizers can sign in here too.'
            }</p>
            <button type="button" class="btn btn-lime btn-lg btn-google" data-action="signin" data-busy-label="Opening Google…">
              ${googleIcon(20)}<span>${event.registrationOpen ? 'Get your pass with Google' : 'Sign in to your pass'}</span>${icon('arrow-right', 18)}
            </button>
            <span class="final-note">${icon('shield', 15)} Only your name, roll number, branch and Google email are stored.</span>
          </div>
          <div class="final-badge" aria-hidden="true">${brandMark(120, 1.2)}</div>
        </section>
      </main>

      ${siteFooterHTML(event)}
    </div>
  `;

  const dateLongNode = root.querySelector('.th-when span');
  if (dateLongNode) dateLongNode.innerHTML = `${escapeHtml(dateLong)}<br />${escapeHtml(event.venue)}`;

  /* -------------------------------------------------------------- */
  /* Sign-in                                                         */
  /* -------------------------------------------------------------- */

  let signingIn = false;

  const handleSignIn = async (button: HTMLButtonElement | null) => {
    if (signingIn) return;
    signingIn = true;
    if (button) setButtonBusy(button, true, button.dataset.busyLabel || 'Opening Google…');
    try {
      await opts.onSignIn();
    } finally {
      signingIn = false;
      if (button && document.contains(button)) setButtonBusy(button, false);
    }
  };

  const onRootClick = (clickEvent: MouseEvent) => {
    const target = (clickEvent.target as HTMLElement | null)?.closest<HTMLElement>('[data-action="signin"]');
    if (!target) return;
    void handleSignIn(target as HTMLButtonElement);
  };
  root.addEventListener('click', onRootClick);

  /* -------------------------------------------------------------- */
  /* Countdown                                                       */
  /* -------------------------------------------------------------- */

  const countdownNode = root.querySelector<HTMLElement>('[data-countdown]');
  const countdownLabelNode = root.querySelector<HTMLElement>('[data-countdown-label]');
  const endTime = new Date(event.end).getTime();

  const tickCountdown = () => {
    if (!countdownNode) return;
    if (Date.now() > endTime) {
      if (countdownLabelNode) countdownLabelNode.textContent = '';
      countdownNode.textContent = "That's a wrap — see you next year.";
      return;
    }
    countdownNode.textContent = countdownLabel(event.start);
  };
  tickCountdown();
  const countdownTimer = window.setInterval(tickCountdown, 1000);

  /* -------------------------------------------------------------- */
  /* Hero QR                                                         */
  /* -------------------------------------------------------------- */

  let disposed = false;
  void qrDataUrl(window.location.origin, 240)
    .then((url) => {
      if (disposed) return;
      const holder = root.querySelector<HTMLElement>('[data-hero-qr]');
      if (!holder) return;
      holder.innerHTML = `<img src="${url}" alt="" />`;
    })
    .catch(() => {
      // The decorative placeholder stays if QR generation fails.
    });

  /* -------------------------------------------------------------- */
  /* Reveal on scroll                                                */
  /* -------------------------------------------------------------- */

  const revealItems = Array.from(root.querySelectorAll<HTMLElement>('.reveal'));
  let observer: IntersectionObserver | null = null;
  if ('IntersectionObserver' in window && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer?.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.14, rootMargin: '0px 0px -40px 0px' },
    );
    revealItems.forEach((item) => observer?.observe(item));
  } else {
    revealItems.forEach((item) => item.classList.add('is-visible'));
  }

  /* -------------------------------------------------------------- */
  /* Sticky nav shadow                                               */
  /* -------------------------------------------------------------- */

  const nav = root.querySelector<HTMLElement>('[data-nav]');
  const onScroll = () => {
    nav?.classList.toggle('is-scrolled', window.scrollY > 24);
  };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  return {
    destroy: () => {
      disposed = true;
      window.clearInterval(countdownTimer);
      window.removeEventListener('scroll', onScroll);
      root.removeEventListener('click', onRootClick);
      observer?.disconnect();
    },
  };
}

function marqueeGroup(eventName: string): string {
  const items = [
    'ONE PASS',
    'ZERO QUEUES',
    'LIVE CHECK-IN',
    'NO PAPER',
    'ALL BRANCHES',
    eventName.toUpperCase(),
  ];
  return `<div class="marquee-group">${items
    .map((item) => `<span>${escapeHtml(item)}</span><i aria-hidden="true">${brandMark(18, 2.6)}</i>`)
    .join('')}</div>`;
}
