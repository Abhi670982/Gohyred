'use client';

/**
 * turnstile-challenge.tsx
 *
 * Renders the Cloudflare Turnstile widget for a given action and hands the
 * resulting token to the caller. The token is only *presented* here — every
 * decision about whether it is acceptable is made server-side by
 * `verifyCaptchaToken()` (success + action + hostname + single-use). The browser
 * is never treated as authoritative, which is why this component is only a
 * transport for the token.
 *
 * The challenge is rendered only when the server says it is configured; when it
 * is not configured the whole widget stays hidden so the UI never implies a
 * verification that did not happen.
 */

import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';

declare global {
  interface Window {
    turnstile?: {
      render: (
        el: HTMLElement,
        options: {
          sitekey: string;
          action: string;
          theme?: 'light' | 'dark' | 'auto';
          callback: (token: string) => void;
          'expired-callback': () => void;
          'error-callback': () => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

const SCRIPT_ID = 'cf-turnstile-script';
const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

function loadTurnstileScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.turnstile) return Promise.resolve(true);

  return new Promise((resolve) => {
    const existing = document.getElementById(SCRIPT_ID) as HTMLScriptElement | null;
    const onLoad = () => resolve(!!window.turnstile);

    if (existing) {
      existing.addEventListener('load', onLoad);
      existing.addEventListener('error', () => resolve(false));
      return;
    }

    const script = document.createElement('script');
    script.id = SCRIPT_ID;
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.addEventListener('load', onLoad);
    script.addEventListener('error', () => resolve(false));
    document.head.appendChild(script);
  });
}

type Props = {
  siteKey: string | null | undefined;
  action: string;
  onToken: (token: string) => void;
  onError?: (message: string) => void;
};

export default function TurnstileChallenge({ siteKey, action, onToken, onError }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!siteKey) return;
    let disposed = false;

    void loadTurnstileScript().then((ok) => {
      if (disposed) return;
      if (!ok || !window.turnstile || !containerRef.current) {
        setFailed(true);
        onError?.('The security challenge could not be loaded. Please refresh and try again.');
        return;
      }
      try {
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          action,
          theme: 'auto',
          callback: (token: string) => {
            setFailed(false);
            onToken(token);
          },
          'expired-callback': () => onToken(''),
          'error-callback': () => {
            setFailed(true);
            onError?.('The security challenge could not be completed. Please try again.');
          },
        });
      } catch {
        setFailed(true);
        onError?.('The security challenge could not be completed. Please try again.');
      }
    });

    return () => {
      disposed = true;
      const widgetId = widgetIdRef.current;
      if (widgetId && window.turnstile) {
        try {
          window.turnstile.remove(widgetId);
        } catch {
          /* widget already gone */
        }
      }
      widgetIdRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteKey, action]);

  if (!siteKey) return null;

  return (
    <div className="space-y-2">
      <div ref={containerRef} className="min-h-[65px]" />
      {failed && (
        <p className="flex items-center gap-1.5 text-xs text-red-600">
          <AlertCircle className="h-3.5 w-3.5" />
          Security verification failed to load. Please refresh the page.
        </p>
      )}
      {!failed && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          Complete the verification to continue.
        </p>
      )}
    </div>
  );
}
