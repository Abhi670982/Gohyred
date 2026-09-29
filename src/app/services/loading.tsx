export default function Loading() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="w-full max-w-5xl px-4 py-16 space-y-8">
        {/* Hero skeleton */}
        <div className="space-y-4">
          <div className="h-6 w-48 rounded-full bg-muted skeleton-shimmer" />
          <div className="h-12 w-3/4 rounded-lg bg-muted skeleton-shimmer" />
          <div className="h-12 w-1/2 rounded-lg bg-muted skeleton-shimmer" />
          <div className="h-4 w-2/3 rounded bg-muted skeleton-shimmer" />
          <div className="flex gap-3 pt-2">
            <div className="h-11 w-36 rounded-xl bg-muted skeleton-shimmer" />
            <div className="h-11 w-32 rounded-xl bg-muted skeleton-shimmer" />
          </div>
        </div>
        {/* Stats skeleton */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="space-y-2 text-center">
              <div className="h-9 w-24 mx-auto rounded bg-muted skeleton-shimmer" />
              <div className="h-3 w-20 mx-auto rounded bg-muted skeleton-shimmer" />
            </div>
          ))}
        </div>
        {/* Cards skeleton */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-2xl border border-border p-6 space-y-3">
              <div className="h-11 w-11 rounded-xl bg-muted skeleton-shimmer" />
              <div className="h-4 w-2/3 rounded bg-muted skeleton-shimmer" />
              <div className="h-3 w-full rounded bg-muted skeleton-shimmer" />
              <div className="h-3 w-5/6 rounded bg-muted skeleton-shimmer" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
