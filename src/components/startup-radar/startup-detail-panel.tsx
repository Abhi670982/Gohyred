'use client';

import Link from 'next/link';
import { X, MapPin, Zap, Check, ArrowUpRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import type { Startup } from './startup-card';
import StartupLogo from './startup-logo';
import EmailCompanyButton from '@/components/job-card-actions/EmailCompanyButton';
import { cn } from '@/lib/utils';

interface DetailPanelProps {
  startup: Startup;
  onClose: () => void;
  hasBottomNav?: boolean;
}

export default function StartupDetailPanel({ startup, onClose, hasBottomNav = false }: DetailPanelProps) {
  return (
    <>
      {/* Invisible backdrop to dismiss panel when clicking map */}
      <div className="fixed inset-0 z-[7490] pointer-events-auto" onClick={onClose} />

      {/* Compact Floating Map Card */}
      <div
        className={cn(
          "fixed left-1/2 -translate-x-1/2 sm:bottom-8 z-[7500] w-[min(340px,calc(100vw-2rem))] flex flex-col bg-background/95 dark:bg-[#0B0F17]/95 backdrop-blur-md rounded-2xl border border-border/60 dark:border-white/10 shadow-[0_8px_40px_rgba(0,0,0,0.25)] animate-in fade-in zoom-in-95 slide-in-from-bottom-4 duration-200 overflow-hidden pointer-events-auto",
          hasBottomNav ? "bottom-[72px]" : "bottom-6"
        )}
      >
        <div className="p-4">
          <div className="flex items-start justify-between gap-3">
            <StartupLogo
              logoUrl={startup.logoUrl}
              domain={startup.domain}
              website={startup.website}
              name={startup.name}
              size="md"
            />
            <button
              onClick={onClose}
              className="p-1.5 -mr-2 -mt-2 rounded-full hover:bg-muted/50 dark:hover:bg-white/10 text-muted-foreground dark:text-[#F5F7FA] transition-colors flex-shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          
          <div className="mt-3">
            <div className="flex items-center gap-1.5">
              <h2 className="text-sm font-bold text-foreground dark:text-[#F5F7FA] truncate">{startup.name}</h2>
              {startup.verified && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
            </div>
            <p className="text-[11px] text-muted-foreground dark:text-[#D7DCE5] flex items-center gap-1 mt-1">
              <MapPin className="w-3 h-3 text-primary" />
              {startup.area || startup.location || startup.city || 'Delhi NCR'}
            </p>
          </div>

          {/* Hiring Roles Preview */}
          {((startup.currentlyHiring || startup.hiring) && startup.hiringRoles && startup.hiringRoles.length > 0) && (
            <div className="mt-3 pt-2.5 border-t border-border/40 dark:border-white/10">
              <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1.5 flex items-center gap-1">
                <Zap className="w-3 h-3 fill-current" />
                Delhi NCR Hiring Roles ({startup.hiringRoleCount ?? startup.activeJobCount})
              </p>
              <div className="space-y-1">
                {startup.hiringRoles.slice(0, 2).map((role) => (
                  <div key={role.id} className="text-[11px] font-medium text-foreground dark:text-[#F5F7FA] truncate bg-muted/40 dark:bg-white/5 px-2 py-1 rounded-md">
                    {role.title} <span className="text-muted-foreground text-[10px]">· {role.location}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between mt-4">
            {(startup.currentlyHiring || startup.hiring) ? (
              <Badge className="text-[10px] rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 gap-1 font-semibold">
                <Zap className="w-2.5 h-2.5 fill-current" />
                Currently Hiring ({startup.hiringRoleCount ?? startup.activeJobCount})
              </Badge>
            ) : (
              <Badge variant="secondary" className="text-[10px] rounded-full text-muted-foreground">
                Not hiring
              </Badge>
            )}

            {startup.hasOutreachEmail && (
              <div className="mr-2">
                <EmailCompanyButton
                  company={startup.name}
                  jobTitle="Application"
                  hasOutreachEmail
                  className="p-2 h-7 w-7"
                />
              </div>
            )}
            <Link href={`/startup-radar/${startup.slug}`}>
              <Button size="sm" className="h-7 px-3 text-[11px] rounded-full gap-1.5 gradient-brand text-white border-0 shadow-sm">
                View Profile
                <ArrowUpRight className="w-3 h-3" />
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </>
  );
}
