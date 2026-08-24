'use client';

import Link from 'next/link';
import { Building2, MapPin, Zap, Globe, X, Check } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { Startup } from './startup-card';

function formatFundingStage(stage: string): string {
  return stage.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

interface StartupPopupProps {
  startup: Startup;
  onClose: () => void;
}

export default function StartupPopup({ startup, onClose }: StartupPopupProps) {
  return (
    <div className="absolute bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:bottom-4 sm:w-96 z-30">
      <div className="card-premium p-4 animate-slide-up shadow-xl">
        {/* Header */}
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0 overflow-hidden">
              {startup.logoUrl ? (
                <img src={startup.logoUrl} alt={startup.name} className="w-full h-full object-cover" />
              ) : (
                <Building2 className="w-5 h-5 text-primary" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="text-sm font-bold text-foreground truncate">{startup.name}</h3>
                {startup.verified && <Check className="w-3.5 h-3.5 text-primary flex-shrink-0" />}
              </div>
              <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                <MapPin className="w-3 h-3" />
                {startup.area || startup.location || startup.city || 'Delhi NCR'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded-lg hover:bg-muted/50 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Description */}
        {startup.description && (
          <p className="text-xs text-muted-foreground mb-3 line-clamp-2">{startup.description}</p>
        )}

        {/* Badges */}
        <div className="flex flex-wrap gap-1.5 mb-3">
          {startup.sector && <Badge variant="secondary" className="text-[9px] rounded-full">{startup.sector}</Badge>}
          {startup.fundingStage && startup.fundingStage !== 'unknown' && (
            <Badge variant="secondary" className="text-[9px] rounded-full">{formatFundingStage(startup.fundingStage)}</Badge>
          )}
          {startup.employeeCountRange && <Badge variant="secondary" className="text-[9px] rounded-full">{startup.employeeCountRange}</Badge>}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-border/40">
          <div className="flex items-center gap-2">
            {startup.hiring ? (
              <>
                <Badge className="text-[10px] rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20 gap-1">
                  <Zap className="w-3 h-3" />
                  {startup.activeJobCount} Open Jobs
                </Badge>
                <Link href={`/startup-radar/${startup.slug}`}>
                  <Button size="sm" className="h-7 px-3 text-[11px] rounded-full gradient-brand text-white border-0 gap-1">
                    View Startup
                  </Button>
                </Link>
              </>
            ) : (                <Link href={`/startup-radar/${startup.slug}`}>
                  <Button variant="outline" size="sm" className="h-7 px-3 text-[11px] rounded-full gap-1">
                    View Startup
                  </Button>
                </Link>
            )}
          </div>

          {startup.website && (
            <a href={startup.website} target="_blank" rel="noopener noreferrer">
              <Button variant="outline" size="sm" className="h-7 px-3 text-[11px] rounded-full gap-1">
                <Globe className="w-3 h-3" />
                Website
              </Button>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
