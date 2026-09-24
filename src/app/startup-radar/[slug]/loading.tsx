import { ArrowLeft, Briefcase, Building2, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function StartupDetailLoading() {
  return (
    <main className="min-h-screen bg-background">
      {/* Back Nav */}
      <div className="border-b border-border/60 bg-card/40 backdrop-blur-md sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-2.5">
          <Button
            variant="ghost"
            size="sm"
            disabled
            className="h-7 px-2 rounded-lg text-xs gap-1.5 text-muted-foreground -ml-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Startup Radar
          </Button>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-5 space-y-5">
        {/* ─── Profile Header Skeleton ─────────────────────────────────── */}
        <div className="card-premium p-5 sm:p-6 animate-pulse">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-5">
            <div className="flex flex-col sm:flex-row items-start gap-4 min-w-0 flex-1">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-muted/60 flex-shrink-0" />
              <div className="flex-1 min-w-0 space-y-2.5 pt-1">
                <div className="h-6 w-48 bg-muted rounded-lg" />
                <div className="flex gap-2">
                  <div className="h-5 w-24 bg-muted/50 rounded-md" />
                  <div className="h-5 w-20 bg-muted/50 rounded-md" />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-8 w-20 bg-muted/50 rounded-xl" />
              <div className="h-8 w-24 bg-muted/50 rounded-xl" />
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-border/40 space-y-2">
            <div className="h-4 w-full max-w-lg bg-muted/40 rounded" />
            <div className="h-4 w-3/4 bg-muted/40 rounded" />
          </div>
        </div>

        {/* ─── Highlights Grid Skeleton ────────────────────────────────── */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="card-premium p-3.5 animate-pulse space-y-2">
              <div className="h-3 w-14 bg-muted/40 rounded" />
              <div className="h-4 w-20 bg-muted/60 rounded" />
            </div>
          ))}
        </div>

        {/* ─── Open Positions Section Skeleton ─────────────────────────── */}
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-primary" />
            <div className="h-5 w-32 bg-muted rounded-md" />
          </div>

          <div className="space-y-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="card-premium p-4 animate-pulse space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 flex-1">
                    <div className="w-10 h-10 rounded-xl bg-muted/60 flex-shrink-0" />
                    <div className="space-y-1.5 flex-1">
                      <div className="h-4 w-44 bg-muted rounded" />
                      <div className="h-3 w-28 bg-muted/40 rounded" />
                    </div>
                  </div>
                  <div className="h-7 w-20 bg-muted/50 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
