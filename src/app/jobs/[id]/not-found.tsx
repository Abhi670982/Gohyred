import Link from 'next/link';
import { Briefcase, ArrowLeft, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function JobNotFound() {
  return (
    <div className="flex-1 flex items-center justify-center min-h-[60vh] p-4 sm:p-6 lg:p-8">
      <div className="card-premium max-w-lg w-full p-8 sm:p-10 text-center space-y-6">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
          <Briefcase className="w-8 h-8 opacity-80" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Job Not Found
          </h1>
          <p className="text-sm text-muted-foreground leading-relaxed max-w-md mx-auto">
            The job listing you are looking for does not exist, has expired, or may have been removed.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Link href="/jobs" className="w-full sm:w-auto">
            <Button className="w-full sm:w-auto rounded-xl gradient-brand text-white border-0 font-medium shadow-sm hover:opacity-95 transition-opacity">
              <Search className="w-4 h-4 mr-2" />
              Browse All Jobs
            </Button>
          </Link>
          <Link href="/" className="w-full sm:w-auto">
            <Button variant="outline" className="w-full sm:w-auto rounded-xl border-border/80 hover:bg-muted/50 font-medium">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Return Home
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
