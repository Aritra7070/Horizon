import type { ToastOptions } from '../types';
import { escapeHtml } from './format';
import { icon } from './icons';

export function spinner(size = 16): string {
  return `<svg class="spinner" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity=".25" stroke-width="2.6"/><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg>`;
}

export function setButtonBusy(
  button: HTMLButtonElement,
  busy: boolean,
  busyLabel?: string,
): void {
  if (busy) {
    if (button.dataset.originalHtml === undefined) {
      button.dataset.originalHtml = button.innerHTML;
    }
    const label = busyLabel || button.dataset.busyLabel || 'Working…';
    button.innerHTML = `${spinner(16)}<span>${escapeHtml(label)}</span>`;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
  } else {
    if (button.dataset.originalHtml !== undefined) {
      button.innerHTML = button.dataset.originalHtml;
      delete button.dataset.originalHtml;
    }
    button.disabled = false;
    button.removeAttribute('aria-busy');
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Toasts                                                              */
/* ------------------------------------------------------------------ */

let toastRoot: HTMLElement | null = null;

function ensureToastRoot(): HTMLElement {
  if (!toastRoot) {
    toastRoot = document.createElement('div');
    toastRoot.id = 'toast-root';
    toastRoot.className = 'toast-root';
    toastRoot.setAttribute('aria-live', 'polite');
    toastRoot.setAttribute('aria-atomic', 'false');
    document.body.append(toastRoot);
  }
  return toastRoot;
}

export function showToast(message: string, options: ToastOptions = {}): () => void {
  const root = ensureToastRoot();
  const tone = options.tone ?? 'default';
  const toast = document.createElement('div');
  toast.className = `toast toast-${tone}`;
  toast.setAttribute('role', tone === 'error' ? 'alert' : 'status');

  const iconName = tone === 'success' ? 'check-circle' : tone === 'error' ? 'alert' : 'info';
  const iconWrap = document.createElement('span');
  iconWrap.className = 'toast-icon';
  iconWrap.innerHTML = icon(iconName, 18);

  const text = document.createElement('span');
  text.className = 'toast-text';
  text.textContent = message;

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'toast-close';
  closeBtn.setAttribute('aria-label', 'Dismiss notification');
  closeBtn.innerHTML = icon('x', 15);

  toast.append(iconWrap, text);

  let timer = 0;
  const dismiss = () => {
    window.clearTimeout(timer);
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 220);
  };

  if (options.actionLabel && options.onAction) {
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'toast-action';
    action.textContent = options.actionLabel;
    action.addEventListener('click', () => {
      options.onAction?.();
      dismiss();
    });
    toast.append(action);
  }

  closeBtn.addEventListener('click', dismiss);
  toast.append(closeBtn);
  root.append(toast);

  // Keep the stack short.
  while (root.children.length > 3) {
    root.firstElementChild?.remove();
  }

  const duration = options.duration ?? (tone === 'error' ? 6500 : 4500);
  timer = window.setTimeout(dismiss, duration);

  toast.addEventListener('mouseenter', () => window.clearTimeout(timer));
  toast.addEventListener('mouseleave', () => {
    timer = window.setTimeout(dismiss, 1800);
  });

  return dismiss;
}

/* ------------------------------------------------------------------ */
/* Modals                                                              */
/* ------------------------------------------------------------------ */

export interface ModalOptions {
  titleId: string;
  body: string;
  className?: string;
  onMount?: (modal: HTMLElement, close: () => void) => void | (() => void);
  onClose?: () => void;
}

export interface ModalHandle {
  el: HTMLElement;
  close: () => void;
}

let openModalCount = 0;
const activeModalClosers = new Set<() => void>();

export function closeAllModals(): void {
  for (const close of Array.from(activeModalClosers)) {
    close();
  }
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function openModal(options: ModalOptions): ModalHandle {
  const previouslyFocused = document.activeElement as HTMLElement | null;
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const modal = document.createElement('div');
  modal.className = `modal ${options.className ?? ''}`.trim();
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', options.titleId);
  modal.tabIndex = -1;
  modal.innerHTML = options.body;
  backdrop.append(modal);
  document.body.append(backdrop);
  document.body.classList.add('modal-open');
  openModalCount += 1;

  let cleanup: void | (() => void) = undefined;
  let closed = false;

  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusables = Array.from(modal.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );
    if (focusables.length === 0) {
      event.preventDefault();
      modal.focus();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === modal)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    activeModalClosers.delete(close);
    document.removeEventListener('keydown', onKeydown, true);
    backdrop.classList.add('is-closing');
    if (typeof cleanup === 'function') cleanup();
    options.onClose?.();
    openModalCount = Math.max(0, openModalCount - 1);
    if (openModalCount === 0) document.body.classList.remove('modal-open');
    window.setTimeout(() => backdrop.remove(), 150);
    if (previouslyFocused && document.contains(previouslyFocused)) {
      previouslyFocused.focus({ preventScroll: true });
    }
  };

  backdrop.addEventListener('mousedown', (event) => {
    if (event.target === backdrop) close();
  });
  modal.addEventListener('click', (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[data-modal-close]')) close();
  });
  document.addEventListener('keydown', onKeydown, true);
  activeModalClosers.add(close);

  requestAnimationFrame(() => {
    backdrop.classList.add('is-open');
    const autoFocus = modal.querySelector<HTMLElement>('[data-autofocus]');
    if (autoFocus) {
      autoFocus.focus({ preventScroll: true });
    } else {
      const first = modal.querySelector<HTMLElement>(FOCUSABLE);
      (first ?? modal).focus({ preventScroll: true });
    }
  });

  const result = options.onMount?.(modal, close);
  cleanup = result;

  return { el: modal, close };
}

export function modalHeader(title: string, subtitle?: string, titleId = 'modal-title'): string {
  return `
    <header class="modal-head">
      <div>
        <h2 id="${titleId}">${escapeHtml(title)}</h2>
        ${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}
      </div>
      <button type="button" class="icon-btn modal-x" data-modal-close aria-label="Close dialog" data-autofocus>
        ${icon('x', 20)}
      </button>
    </header>
  `;
}

export function fieldError(id: string, message: string): string {
  return `<p class="field-error" id="${id}" role="alert">${escapeHtml(message)}</p>`;
}

export function clearFieldErrors(form: HTMLElement): void {
  form.querySelectorAll('.field-error').forEach((el) => el.remove());
  form.querySelectorAll('[aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
