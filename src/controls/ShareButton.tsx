import { useEffect, useRef, useState } from 'react';

/** How long "Link copied" shows before the button goes back to "Copy link". */
const CONFIRM_MS = 2000;

/** Phones and tablets: a touch screen that offers the system share sheet. */
const canShareSheet = () =>
  typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;

/**
 * Copies text with the Clipboard API, falling back to the older copy command
 * for browsers (or embedded views) that block the API.
 */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const box = document.createElement('textarea');
    box.value = text;
    box.setAttribute('readonly', '');
    box.style.position = 'fixed';
    box.style.opacity = '0';
    document.body.appendChild(box);
    box.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      box.remove();
    }
  }
}

/**
 * Shares the current view's URL (the hash holds the season, poll, range, and
 * highlights). Opens the share sheet on phones and copies to the clipboard
 * elsewhere, confirming with "Link copied".
 */
export function ShareButton() {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const sheet = canShareSheet();

  const share = async () => {
    const url = window.location.href;
    if (sheet) {
      try {
        await navigator.share({ title: document.title, url });
      } catch {
        // Closing the share sheet rejects too; nothing to report.
      }
      return;
    }
    setStatus((await copyText(url)) ? 'copied' : 'failed');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setStatus('idle'), CONFIRM_MS);
  };

  const label = status === 'copied' ? 'Link copied' : status === 'failed' ? "Couldn't copy" : sheet ? 'Share' : 'Copy link';
  return (
    <>
      <button type="button" className={`share-button${status === 'copied' ? ' done' : ''}`} onClick={share}>
        {label}
      </button>
      <span className="sr-only" role="status">
        {status === 'copied' ? 'Link copied to the clipboard' : status === 'failed' ? "Couldn't copy the link" : ''}
      </span>
    </>
  );
}
