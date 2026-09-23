'use client';

import { useState } from 'react';
import { X, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { trackAdClick } from '@/lib/ad-tracker';
import AdRequestForm from './ad-request-form';

export interface Ad {
  id: string;
  companyName: string;
  logoUrl?: string | null;
  bannerUrl?: string | null;
  adTitle: string;
  adDescription: string;
  ctaText?: string | null;
  destinationUrl: string;
  placement?: string | null;
  slot?: 'TOP_SLOT_1' | 'TOP_SLOT_2' | 'BOTTOM_SLOT_1' | 'BOTTOM_SLOT_2' | 'BOTTOM_SLOT_3' | string | null;
  industry?: string | null;
  location?: string | null;
}

interface RotatingAdCardProps {
  ads: Ad[];
  placement?: 'jobs' | 'startup-radar';
  rotationInterval?: number;
  fadeDuration?: number;
  className?: string;
  onClose?: () => void;
}

function getMonogram(name: string) {
  if (!name) return 'AD';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export default function RotatingAdCard({
  ads = [],
  placement = 'startup-radar',
  className,
  onClose,
}: RotatingAdCardProps) {
  const [formOpen, setFormOpen] = useState(false);

  // Explicit Slot Mapping
  const slot1Ad = ads.find((a) => a.slot === 'TOP_SLOT_1') || null;
  const slot2Ad = ads.find((a) => a.slot === 'TOP_SLOT_2') || null;
  const slot3Ad = ads.find((a) => a.slot === 'BOTTOM_SLOT_1') || null;
  const slot4Ad = ads.find((a) => a.slot === 'BOTTOM_SLOT_2') || null;
  const slot5Ad = ads.find((a) => a.slot === 'BOTTOM_SLOT_3') || null;

  return (
    <>
      <div
        className={cn(
          'relative w-full max-w-[460px] rounded-2xl border border-border/80 dark:border-white/10',
          'bg-card/95 dark:bg-[#0c0f18]/95 backdrop-blur-md shadow-2xl p-2 sm:p-2.5',
          'transition-all duration-200 select-none',
          className
        )}
        role="region"
        aria-label="Sponsored advertisements"
      >
        {onClose && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onClose();
            }}
            className="absolute -top-2 -right-2 p-1 rounded-full bg-background/90 dark:bg-[#0c0f18] border border-border/70 dark:border-white/15 text-muted-foreground hover:text-foreground dark:text-[#F5F7FA] shadow-md z-20 cursor-pointer transition-colors"
            title="Dismiss sponsored card"
            aria-label="Dismiss sponsored card"
          >
            <X className="w-3 h-3" />
          </button>
        )}

        {/* TOP ROW: [ Slot 1 — Top Left ] [ Slot 2 — Top Right ] */}
        <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
          {/* SLOT 1 (TOP LEFT): Lenklyst + Logo + Ad badge */}
          {slot1Ad ? (
            <a
              href={slot1Ad.destinationUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackAdClick({ adId: slot1Ad.id, placement: 'MAP_RADAR', slot: 'MAP_RADAR_1' })}
              className={cn(
                'flex items-center gap-2 p-1.5 sm:p-2 rounded-xl min-h-[44px]',
                'bg-muted/40 dark:bg-[#181c2b] border border-border/60 dark:border-white/[0.08]',
                'hover:border-primary/40 dark:hover:border-white/20 hover:bg-muted/60 dark:hover:bg-[#1f2436]',
                'transition-all duration-150 cursor-pointer min-w-0 flex-1 group/slot1'
              )}
            >
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-muted/60 dark:bg-white/5 border border-border/40 dark:border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                {slot1Ad.logoUrl ? (
                  <img
                    src={slot1Ad.logoUrl}
                    alt={slot1Ad.companyName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-rose-500/80 to-pink-600/80 text-white font-bold text-[11px] sm:text-xs flex items-center justify-center">
                    {getMonogram(slot1Ad.companyName)}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className="text-[12px] sm:text-[13px] font-bold text-foreground dark:text-[#F5F7FA] truncate tracking-tight group-hover/slot1:text-primary dark:group-hover/slot1:text-[#38bdf8] transition-colors">
                  {slot1Ad.companyName}
                </span>
                <span className="text-[8px] sm:text-[8.5px] font-semibold uppercase px-1 py-0.2 rounded bg-primary/15 dark:bg-white/10 text-primary dark:text-[#38bdf8] border border-primary/25 dark:border-white/10 shrink-0 leading-normal">
                  Ad
                </span>
              </div>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className={cn(
                'flex items-center gap-2 p-1.5 sm:p-2 rounded-xl text-left min-h-[44px]',
                'bg-muted/20 dark:bg-[#151926] border border-dashed border-border/60 dark:border-white/10',
                'hover:border-primary/40 dark:hover:border-white/20 hover:bg-muted/40 dark:hover:bg-[#1a1f30]',
                'transition-all duration-150 cursor-pointer min-w-0 flex-1 group/slot1'
              )}
            >
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-muted/40 dark:bg-white/[0.04] border border-dashed border-border/80 dark:border-white/20 flex items-center justify-center shrink-0 text-muted-foreground dark:text-[#D7DCE5]/70 group-hover/slot1:text-primary dark:group-hover/slot1:text-[#38bdf8] transition-colors">
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10.5px] sm:text-[11.5px] font-bold text-foreground dark:text-[#F5F7FA] leading-tight">
                  Free slot for promotion
                </p>
                <p className="text-[9px] sm:text-[9.5px] text-muted-foreground dark:text-[#D7DCE5]/70 leading-tight mt-0.5 group-hover/slot1:text-primary/90 dark:group-hover/slot1:text-[#38bdf8]/90 transition-colors">
                  Get your brand here
                </p>
              </div>
            </button>
          )}

          {/* SLOT 2 (TOP RIGHT): Rich Promotional Placeholder ([+] Free slot for promotion / Get your brand here) */}
          {slot2Ad ? (
            <a
              href={slot2Ad.destinationUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackAdClick({ adId: slot2Ad.id, placement: 'MAP_RADAR', slot: 'MAP_RADAR_2' })}
              className={cn(
                'flex items-center gap-2 p-1.5 sm:p-2 rounded-xl min-h-[44px]',
                'bg-muted/40 dark:bg-[#181c2b] border border-border/60 dark:border-white/[0.08]',
                'hover:border-primary/40 dark:hover:border-white/20 hover:bg-muted/60 dark:hover:bg-[#1f2436]',
                'transition-all duration-150 cursor-pointer min-w-0 group/slot2'
              )}
            >
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-muted/60 dark:bg-white/5 border border-border/40 dark:border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                {slot2Ad.logoUrl ? (
                  <img
                    src={slot2Ad.logoUrl}
                    alt={slot2Ad.companyName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-amber-500/80 to-orange-600/80 text-white font-bold text-[11px] sm:text-xs flex items-center justify-center">
                    {getMonogram(slot2Ad.companyName)}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className="text-[12px] sm:text-[13px] font-bold text-foreground dark:text-[#F5F7FA] truncate tracking-tight group-hover/slot2:text-primary dark:group-hover/slot2:text-[#38bdf8] transition-colors">
                  {slot2Ad.companyName}
                </span>
                <span className="text-[8px] sm:text-[8.5px] font-semibold uppercase px-1 py-0.2 rounded bg-primary/15 dark:bg-white/10 text-primary dark:text-[#38bdf8] border border-primary/25 dark:border-white/10 shrink-0 leading-normal">
                  Ad
                </span>
              </div>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className={cn(
                'flex items-center gap-2 p-1.5 sm:p-2 rounded-xl text-left min-h-[44px]',
                'bg-muted/20 dark:bg-[#151926] border border-dashed border-border/60 dark:border-white/10',
                'hover:border-primary/40 dark:hover:border-white/20 hover:bg-muted/40 dark:hover:bg-[#1a1f30]',
                'transition-all duration-150 cursor-pointer min-w-0 flex-1 group/slot2'
              )}
            >
              <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-muted/40 dark:bg-white/[0.04] border border-dashed border-border/80 dark:border-white/20 flex items-center justify-center shrink-0 text-muted-foreground dark:text-[#D7DCE5]/70 group-hover/slot2:text-primary dark:group-hover/slot2:text-[#38bdf8] transition-colors">
                <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[10.5px] sm:text-[11.5px] font-bold text-foreground dark:text-[#F5F7FA] leading-tight">
                  Free slot for promotion
                </p>
                <p className="text-[9px] sm:text-[9.5px] text-muted-foreground dark:text-[#D7DCE5]/70 leading-tight mt-0.5 group-hover/slot2:text-primary/90 dark:group-hover/slot2:text-[#38bdf8]/90 transition-colors">
                  Get your brand here
                </p>
              </div>
            </button>
          )}
        </div>

        {/* BOTTOM ROW: [ Slot 3 — Bottom Left ] [ Slot 4 — Bottom Center ] [ Slot 5 — Bottom Right ] */}
        <div className="grid grid-cols-3 gap-1 sm:gap-1.5 mt-1.5 sm:mt-2">
          {/* SLOT 3 (BOTTOM LEFT): The Elites (Name + Ad badge, NO logo) */}
          {slot3Ad ? (
            <a
              href={slot3Ad.destinationUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackAdClick({ adId: slot3Ad.id, placement: 'MAP_RADAR', slot: 'MAP_RADAR_3' })}
              className={cn(
                'rounded-lg bg-muted/40 dark:bg-[#181c2b] hover:bg-muted/60 dark:hover:bg-[#1f2436]',
                'border border-border/60 dark:border-white/[0.08] hover:border-primary/40 dark:hover:border-white/20',
                'text-[10px] sm:text-[11px] font-bold text-foreground dark:text-[#F5F7FA]',
                'py-1.5 px-1 sm:px-1.5 flex items-center justify-center gap-1 transition-colors min-h-[30px] group/slot3 text-center'
              )}
            >
              <span className="truncate group-hover/slot3:text-primary dark:group-hover/slot3:text-[#38bdf8]">
                {slot3Ad.companyName}
              </span>
              <span className="text-[7px] sm:text-[7.5px] font-semibold uppercase px-0.8 py-0.2 rounded bg-primary/15 dark:bg-white/10 text-primary dark:text-[#38bdf8] border border-primary/25 dark:border-white/10 shrink-0 leading-none">
                Ad
              </span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className={cn(
                'rounded-lg bg-muted/20 dark:bg-[#121522] hover:bg-muted/40 dark:hover:bg-[#1a1e2e]',
                'border border-dashed border-border/40 dark:border-white/[0.06] hover:border-primary/40',
                'text-[9px] sm:text-[10px] font-medium text-muted-foreground dark:text-[#D7DCE5]/70 hover:text-foreground dark:hover:text-[#F5F7FA]',
                'py-1.5 px-1 text-center transition-colors min-h-[30px] flex items-center justify-center leading-tight cursor-pointer'
              )}
            >
              Free slot for promotion
            </button>
          )}

          {/* SLOT 4 (BOTTOM CENTER): Dynamic slot4Ad or Free slot */}
          {slot4Ad ? (
            <a
              href={slot4Ad.destinationUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackAdClick({ adId: slot4Ad.id, placement: 'MAP_RADAR', slot: 'MAP_RADAR_4' })}
              className={cn(
                'rounded-lg bg-muted/40 dark:bg-[#181c2b] hover:bg-muted/60 dark:hover:bg-[#1f2436]',
                'border border-border/60 dark:border-white/[0.08] hover:border-primary/40 dark:hover:border-white/20',
                'text-[10px] sm:text-[11px] font-bold text-foreground dark:text-[#F5F7FA]',
                'py-1.5 px-1 sm:px-1.5 flex items-center justify-center gap-1 transition-colors min-h-[30px] group/slot4 text-center'
              )}
            >
              <span className="truncate group-hover/slot4:text-primary dark:group-hover/slot4:text-[#38bdf8]">
                {slot4Ad.companyName}
              </span>
              <span className="text-[7px] sm:text-[7.5px] font-semibold uppercase px-0.8 py-0.2 rounded bg-primary/15 dark:bg-white/10 text-primary dark:text-[#38bdf8] border border-primary/25 dark:border-white/10 shrink-0 leading-none">
                Ad
              </span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className={cn(
                'rounded-lg bg-muted/20 dark:bg-[#121522] hover:bg-muted/40 dark:hover:bg-[#1a1e2e]',
                'border border-dashed border-border/40 dark:border-white/[0.06] hover:border-primary/40',
                'text-[9px] sm:text-[10px] font-medium text-muted-foreground dark:text-[#D7DCE5]/70 hover:text-foreground dark:hover:text-[#F5F7FA]',
                'py-1.5 px-1 text-center transition-colors min-h-[30px] flex items-center justify-center leading-tight cursor-pointer'
              )}
            >
              Free slot for promotion
            </button>
          )}

          {/* SLOT 5 (BOTTOM RIGHT): Dynamic slot5Ad or Free slot */}
          {slot5Ad ? (
            <a
              href={slot5Ad.destinationUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackAdClick({ adId: slot5Ad.id, placement: 'MAP_RADAR', slot: 'MAP_RADAR_5' })}
              className={cn(
                'rounded-lg bg-muted/40 dark:bg-[#181c2b] hover:bg-muted/60 dark:hover:bg-[#1f2436]',
                'border border-border/60 dark:border-white/[0.08] hover:border-primary/40 dark:hover:border-white/20',
                'text-[10px] sm:text-[11px] font-bold text-foreground dark:text-[#F5F7FA]',
                'py-1.5 px-1 sm:px-1.5 flex items-center justify-center gap-1 transition-colors min-h-[30px] group/slot5 text-center'
              )}
            >
              <span className="truncate group-hover/slot5:text-primary dark:group-hover/slot5:text-[#38bdf8]">
                {slot5Ad.companyName}
              </span>
              <span className="text-[7px] sm:text-[7.5px] font-semibold uppercase px-0.8 py-0.2 rounded bg-primary/15 dark:bg-white/10 text-primary dark:text-[#38bdf8] border border-primary/25 dark:border-white/10 shrink-0 leading-none">
                Ad
              </span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className={cn(
                'rounded-lg bg-muted/20 dark:bg-[#121522] hover:bg-muted/40 dark:hover:bg-[#1a1e2e]',
                'border border-dashed border-border/40 dark:border-white/[0.06] hover:border-primary/40',
                'text-[9px] sm:text-[10px] font-medium text-muted-foreground dark:text-[#D7DCE5]/70 hover:text-foreground dark:hover:text-[#F5F7FA]',
                'py-1.5 px-1 text-center transition-colors min-h-[30px] flex items-center justify-center leading-tight cursor-pointer'
              )}
            >
              Free slot for promotion
            </button>
          )}
        </div>
      </div>

      <AdRequestForm open={formOpen} onClose={() => setFormOpen(false)} />
    </>
  );
}
