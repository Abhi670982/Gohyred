'use client';

/**
 * EmailCompanyButton
 *
 * The Gmail action on a job card. Rendered ONLY when the listing payload says
 * `hasOutreachEmail` is true — a flag computed server-side, so a non-startup can
 * never show this icon and no client-side provider or eligibility logic exists.
 *
 * The address is fetched lazily on first click from /api/outreach/contact and
 * cached in a ref for the life of the component, so:
 *   - the listing page makes ZERO extra requests while scrolling,
 *   - a crawler scraping /api/jobs harvests no addresses,
 *   - the per-IP budget is spent only by people actually clicking.
 *
 * Clicking opens Gmail compose. The address is also copied to the clipboard so
 * the action still works if the user prefers another mail client.
 */

import { useCallback, useRef, useState } from 'react';
import { Mail, Check, Loader2, MailX } from 'lucide-react';
import { cn } from '@/lib/utils';

interface EmailCompanyButtonProps {
  company: string;
  jobTitle?: string;
  /** Server-computed availability. When false, render nothing. */
  hasOutreachEmail?: boolean;
  className?: string;
}

interface ContactPayload {
  email: string;
  contactName: string | null;
  contactTitle: string | null;
  mailtoHref: string;
}

function buildGmailUrl(to: string, subject: string, body: string): string {
  const params = new URLSearchParams({ view: 'cm', fs: '1', to, su: subject, body });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export default function EmailCompanyButton({
  company,
  jobTitle,
  hasOutreachEmail,
  className,
}: EmailCompanyButtonProps) {
  const [state, setState] = useState<'idle' | 'loading' | 'done' | 'unavailable'>('idle');
  const contactRef = useRef<ContactPayload | null>(null);

  const resolveContact = useCallback(async (): Promise<ContactPayload | null> => {
    if (contactRef.current) return contactRef.current;
    try {
      const res = await fetch(`/api/outreach/contact?company=${encodeURIComponent(company)}`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const json = (await res.json()) as { success?: boolean; data?: ContactPayload | null };
      if (!json.success || !json.data?.email) return null;
      contactRef.current = json.data;
      return json.data;
    } catch {
      return null;
    }
  }, [company]);

  const handleClick = useCallback(
    async (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (state === 'loading') return;

      setState('loading');
      const contact = await resolveContact();

      if (!contact) {
        // The flag said yes but the server disagrees (stale icon, suppressed
        // address, cooldown). Show it plainly rather than opening a blank draft.
        setState('unavailable');
        setTimeout(() => setState('idle'), 2500);
        return;
      }

      const subject = `Application: ${jobTitle || 'Role'} at ${company}`;
      const body = [
        'Hi,',
        '',
        `I am interested in the ${jobTitle || 'role'} at ${company}.`,
        '',
        `Job link: ${typeof window !== 'undefined' ? window.location.href : ''}`,
        '',
        'My resume is attached.',
        '',
        'Best regards,',
      ].join('\n');

      try {
        await navigator.clipboard?.writeText(contact.email);
      } catch {
        /* clipboard blocked — the Gmail window still carries the address */
      }

      window.open(buildGmailUrl(contact.email, subject, body), '_blank', 'noopener,noreferrer');
      setState('done');
      setTimeout(() => setState('idle'), 2500);
    },
    [company, jobTitle, resolveContact, state],
  );

  // No icon at all unless the server said an eligible address exists.
  if (!hasOutreachEmail) return null;

  const label =
    state === 'loading'
      ? 'Resolving company contact'
      : state === 'unavailable'
        ? 'No contact available right now'
        : `Email ${company} via Gmail`;

  return (
    <button
      onClick={handleClick}
      aria-label={label}
      title={label}
      className={cn(
        'rounded-xl p-2 transition-all duration-200 flex-shrink-0 z-10 touch-auto',
        'text-muted-foreground hover:text-primary hover:bg-primary/8',
        state === 'loading' && 'opacity-60 cursor-wait',
        state === 'unavailable' && 'text-muted-foreground/50',
        className,
      )}
    >
      {state === 'loading' ? (
        <Loader2 className="w-4 h-4 animate-spin" />
      ) : state === 'done' ? (
        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
      ) : state === 'unavailable' ? (
        <MailX className="w-4 h-4" />
      ) : (
        <Mail className="w-4 h-4" />
      )}
    </button>
  );
}
