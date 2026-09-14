import Link from 'next/link';
import { Compass, ArrowLeft, Search, Map } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function NotFound() {
  return (
    <div className="min-h-[75vh] flex items-center justify-center px-4 py-12">
      <div className="card-premium max-w-lg w-full p-8 sm:p-10 text-center space-y-6 shadow-xl border-border/70">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary shadow-xs">
          <Compass className="w-8 h-8 opacity-90" />
        </div>

        <div className="space-y-2">
          <span className="text-xs font-bold uppercase tracking-widest text-primary">404 Error</span>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Page Not Found
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-md mx-auto">
            The page you are looking for doesn&apos;t exist, was moved, or is temporarily unavailable.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Link href="/jobs" className="w-full sm:w-auto">
            <Button className="w-full sm:w-auto rounded-xl gradient-brand text-white border-0 font-medium shadow-sm hover:opacity-95 transition-opacity">
              <Search className="w-4 h-4 mr-2" />
              Explore Jobs
            </Button>
          </Link>
          <Link href="/startup-radar" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full sm:w-auto rounded-xl border-border/80 hover:bg-muted/50 font-medium">
              <Map className="w-4 h-4 mr-2 text-primary" />
              Startup Radar
            </Button>
          </Link>
          <Link href="/" className="w-full sm:w-auto">
            <Button variant="ghost" className="w-full sm:w-auto rounded-xl text-muted-foreground hover:text-foreground font-medium">
              <ArrowLeft className="w-4 h-4 mr-1.5" />
              Home
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

