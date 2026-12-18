import type { Registration } from '../types';
import {
  escapeHtml,
  firstName,
  formatTimestamp,
  initials,
  normalizeRoll,
} from '../lib/format';
import { icon } from '../lib/icons';
import { parsePassPayload } from '../lib/qr';
import { modalHeader, openModal, setButtonBusy, showToast } from '../lib/ui';
import { findAttendeeForPass, setAttendance } from '../services/registrations';
import { avatarHTML } from './chrome';

type JsQrFn = (data: Uint8ClampedArray, width: number, height: number, options?: { inversionAttempts?: string }) => { data: string } | null;

export interface ScannerOptions {
  getRegistrations: () => Registration[];
  organizerEmail: string;
  timezone: string;
}

export function openOrganizerScanner(opts: ScannerOptions): void {
  const body = `
    ${modalHeader('Scan a pass', 'Point the camera at the student QR — or look someone up manually below.', 'scanner-title')}
    <div class="scanner-body">
      <div class="scanner-stage" data-scan-stage>
        <video data-scan-video playsinline muted autoplay></video>
        <div class="scanner-frame" aria-hidden="true">
          <span class="corner corner-tl"></span><span class="corner corner-tr"></span>
          <span class="corner corner-bl"></span><span class="corner corner-br"></span>
          <i class="scan-line"></i>
        </div>
        <div class="scanner-placeholder" data-scan-placeholder>
          <span class="scanner-placeholder-icon">${icon('camera', 30)}</span>
          <span data-scan-placeholder-text>Starting camera…</span>
        </div>
      </div>

      <div class="scanner-bar">
        <p class="scanner-status" data-scan-status aria-live="polite">Starting camera…</p>
      </div>

      <form class="manual-form" data-manual-form novalidate>
        <label for="manual-code">Or enter a roll number / pass ID</label>
        <div class="manual-row">
          <input
            id="manual-code"
            data-manual-input
            type="text"
            placeholder="e.g. 22CS1042 or HZ26-ABC-123"
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
          />
          <button type="submit" class="btn btn-outline-cream">${icon('search', 16)} Find</button>
        </div>
      </form>

      <div class="scan-result" data-scan-result hidden></div>
    </div>
  `;

  openModal({
    titleId: 'scanner-title',
    body,
    className: 'modal-scanner',
    onMount: (modal, close) => {
      const video = modal.querySelector<HTMLVideoElement>('[data-scan-video]')!;
      const stage = modal.querySelector<HTMLElement>('[data-scan-stage]')!;
      const placeholderText = modal.querySelector<HTMLElement>('[data-scan-placeholder-text]')!;
      const statusEl = modal.querySelector<HTMLElement>('[data-scan-status]')!;
      const manualForm = modal.querySelector<HTMLFormElement>('[data-manual-form]')!;
      const manualInput = modal.querySelector<HTMLInputElement>('[data-manual-input]')!;
      const resultEl = modal.querySelector<HTMLElement>('[data-scan-result]')!;

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });

      let stopped = false;
      let stream: MediaStream | null = null;
      let rafId = 0;
      let lastScan = 0;
      let pausedUntil = 0;
      let resultShown = false;
      let pending: Registration | null = null;
      let jsQr: JsQrFn | null = null;
      let closeTimer = 0;
      let pauseResetTimer = 0;
      let cameraRequest = 0;

      const setStatus = (message: string, tone: 'info' | 'success' | 'error' = 'info') => {
        statusEl.textContent = message;
        statusEl.dataset.tone = tone;
      };

      const setPlaceholder = (message: string) => {
        placeholderText.textContent = message;
      };

      void import('jsqr')
        .then((module) => {
          jsQr = (module.default ?? module) as unknown as JsQrFn;
        })
        .catch(() => {
          jsQr = null;
        });

      const stopCamera = () => {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        if (stream) {
          stream.getTracks().forEach((track) => track.stop());
          stream = null;
        }
        video.pause();
        video.srcObject = null;
        stage.classList.remove('is-live');
      };

      const scanFrame = (timestamp: number) => {
        if (stopped || resultShown) return;
        rafId = window.requestAnimationFrame(scanFrame);
        if (timestamp - lastScan < 140) return;
        lastScan = timestamp;
        if (!jsQr || !context || video.readyState < 2 || !video.videoWidth) return;
        if (Date.now() < pausedUntil) return;

        const width = video.videoWidth;
        const height = video.videoHeight;
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
        }
        context.drawImage(video, 0, 0, width, height);
        let imageData: ImageData;
        try {
          imageData = context.getImageData(0, 0, width, height);
        } catch {
          return;
        }
        const found = jsQr(imageData.data, width, height, { inversionAttempts: 'attemptBoth' });
        if (found?.data) {
          handleDetection(found.data);
        }
      };

      const handleDetection = (raw: string) => {
        if (resultShown || stopped || Date.now() < pausedUntil) return;
        const parsed = parsePassPayload(raw);
        const registration = findAttendeeForPass(opts.getRegistrations(), parsed);
        if (registration) {
          showFound(registration);
        } else {
          pausedUntil = Date.now() + 1800;
          setStatus("That code doesn't match any registered pass. Keep scanning or search manually.", 'error');
          window.clearTimeout(pauseResetTimer);
          pauseResetTimer = window.setTimeout(() => {
            if (!stopped && !resultShown) setStatus('Point the QR inside the frame.', 'info');
          }, 1900);
        }
      };

      const startCamera = async () => {
        const request = ++cameraRequest;
        stopCamera();
        if (stopped || resultShown) return;
        stage.classList.remove('is-dim');

        if (!navigator.mediaDevices?.getUserMedia) {
          setPlaceholder('Camera not supported');
          setStatus('Camera scanning is not available in this browser. Use manual lookup below.', 'info');
          return;
        }

        setPlaceholder('Starting camera…');
        setStatus('Requesting camera permission…', 'info');

        try {
          const media = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
          if (stopped || resultShown || request !== cameraRequest) {
            media.getTracks().forEach((track) => track.stop());
            return;
          }
          stream = media;
          video.srcObject = media;
          await video.play();
          if (stopped || resultShown || request !== cameraRequest) {
            stopCamera();
            return;
          }
          stage.classList.add('is-live');
          setStatus('Point the QR inside the frame.', 'info');
          lastScan = 0;
          rafId = window.requestAnimationFrame(scanFrame);
        } catch (error) {
          const name = (error as { name?: string })?.name ?? '';
          stage.classList.remove('is-live');
          if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
            setPlaceholder('Camera blocked');
            setStatus('Camera access was blocked. Allow it in your browser, or use manual lookup.', 'error');
          } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
            setPlaceholder('No camera found');
            setStatus('No camera was found on this device. Use manual lookup below.', 'info');
          } else if (name === 'NotReadableError' || name === 'TrackStartError') {
            setPlaceholder('Camera is busy');
            setStatus('The camera is busy in another app. Close it and try again, or use manual lookup.', 'error');
          } else {
            setPlaceholder('Camera unavailable');
            setStatus('Camera unavailable right now. Use manual lookup below.', 'info');
          }
        }
      };

      const showFound = (registration: Registration) => {
        pending = registration;
        resultShown = true;
        stopCamera();
        stage.classList.add('is-dim');
        resultEl.hidden = false;
        setStatus(
          registration.status === 'checkedIn'
            ? 'This student is already checked in.'
            : 'Pass recognised. Confirm below to check in.',
          registration.status === 'checkedIn' ? 'info' : 'success',
        );

        if (registration.status === 'checkedIn') {
          const at = formatTimestamp(registration.checkedInAt, opts.timezone, 'just now');
          resultEl.innerHTML = `
            <div class="scan-pass is-already">
              <div class="scan-pass-head">
                ${avatarHTML(registration.name, registration.photoURL, 'lg')}
                <div class="scan-pass-copy">
                  <span class="scan-kicker">Pass ${escapeHtml(registration.passId)}</span>
                  <h3>${escapeHtml(registration.name)}</h3>
                  <p><span class="mono">${escapeHtml(registration.rollNumber)}</span> · ${escapeHtml(registration.branch)}</p>
                </div>
                <span class="pill pill-checked">${icon('check', 13, 2.4)} Checked in</span>
              </div>
              <div class="scan-pass-note">${icon('info', 16)} Already checked in at ${escapeHtml(at)}. Nothing else to do — let them through.</div>
              <div class="scan-pass-actions">
                <button type="button" class="btn btn-outline-cream" data-result-action="next">${icon('refresh', 16)} Scan next pass</button>
              </div>
            </div>
          `;
          return;
        }

        resultEl.innerHTML = `
          <div class="scan-pass is-ready">
            <div class="scan-pass-head">
              ${avatarHTML(registration.name, registration.photoURL, 'lg')}
              <div class="scan-pass-copy">
                <span class="scan-kicker">Pass ${escapeHtml(registration.passId)}</span>
                <h3>${escapeHtml(registration.name)}</h3>
                <p><span class="mono">${escapeHtml(registration.rollNumber)}</span> · ${escapeHtml(registration.branch)}</p>
              </div>
              <span class="pill pill-pending">Registered</span>
            </div>
            <div class="scan-pass-note">${icon('ticket', 16)} Pass is valid. Mark ${escapeHtml(firstName(registration.name))} as checked in?</div>
            <div class="scan-pass-actions">
              <button type="button" class="btn btn-lime btn-lg" data-result-action="checkin">
                ${icon('check', 18)} Check in ${escapeHtml(firstName(registration.name))}
              </button>
              <button type="button" class="btn btn-ghost-dark" data-result-action="next">Not now</button>
            </div>
          </div>
        `;
        resultEl.querySelector<HTMLButtonElement>('[data-result-action="checkin"]')?.focus();
      };

      const resetScanner = () => {
        window.clearTimeout(closeTimer);
        pending = null;
        resultShown = false;
        resultEl.hidden = true;
        resultEl.innerHTML = '';
        stage.classList.remove('is-dim');
        setStatus('Point the QR inside the frame.', 'info');
        manualInput.value = '';
        void startCamera();
      };

      const checkInPending = async (button: HTMLButtonElement) => {
        if (!pending) return;
        const registration = pending;
        setButtonBusy(button, true, 'Checking in…');
        try {
          await setAttendance(registration.uid, true, opts.organizerEmail);
          resultEl.innerHTML = `
            <div class="scan-pass is-success">
              <span class="scan-success-icon">${icon('check', 30, 2.6)}</span>
              <div class="scan-pass-copy">
                <span class="scan-kicker">Checked in</span>
                <h3>${escapeHtml(registration.name)}</h3>
                <p><span class="mono">${escapeHtml(registration.rollNumber)}</span> · ${escapeHtml(registration.branch)}</p>
              </div>
              <div class="scan-pass-actions">
                <button type="button" class="btn btn-outline-cream" data-result-action="next">${icon('scan', 16)} Scan next pass</button>
              </div>
            </div>
          `;
          setStatus(`${registration.name} is checked in. Welcome in!`, 'success');
          showToast(`${registration.name} checked in.`, { tone: 'success' });
          closeTimer = window.setTimeout(() => {
            if (!stopped) close();
          }, 1800);
        } catch (error) {
          setButtonBusy(button, false);
          const message = error instanceof Error ? error.message : 'Could not check in this student.';
          setStatus(message, 'error');
          showToast(message, { tone: 'error' });
        }
      };

      resultEl.addEventListener('click', (clickEvent) => {
        const button = (clickEvent.target as HTMLElement | null)?.closest<HTMLButtonElement>(
          '[data-result-action]',
        );
        if (!button) return;
        const action = button.dataset.resultAction;
        if (action === 'checkin') void checkInPending(button);
        else if (action === 'next') resetScanner();
      });

      manualForm.addEventListener('submit', (submitEvent) => {
        submitEvent.preventDefault();
        const raw = manualInput.value.trim();
        if (!raw) {
          setStatus('Type a roll number or pass ID first.', 'error');
          manualInput.focus();
          return;
        }
        const parsed = parsePassPayload(raw);
        const registration = findAttendeeForPass(opts.getRegistrations(), parsed);
        if (registration) {
          manualInput.value = '';
          showFound(registration);
        } else {
          setStatus(
            `No attendee matches “${raw}”. Check the spelling and try again.`,
            'error',
          );
          manualInput.select();
        }
      });

      manualInput.addEventListener('input', () => {
        const pos = manualInput.selectionStart;
        manualInput.value = normalizeRoll(manualInput.value);
        if (pos !== null) {
          const nextPos = Math.min(pos, manualInput.value.length);
          manualInput.setSelectionRange(nextPos, nextPos);
        }
      });

      void startCamera();

      return () => {
        stopped = true;
        cameraRequest += 1;
        window.clearTimeout(closeTimer);
        window.clearTimeout(pauseResetTimer);
        stopCamera();
      };
    },
  });
}
