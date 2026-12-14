import { Skeleton } from '@/components/ui/skeleton';

export default function Loading() {
  return <div aria-hidden="true" className="space-y-6 p-4 motion-reduce:[&_*]:animate-none">
    <Skeleton className="h-9 w-56" />
    <Skeleton className="h-52 w-full" />
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {[1, 2, 3].map(i => <div key={i} className="space-y-3 rounded-xl border p-4">
        <Skeleton className="aspect-video w-full" />
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-4 w-3/4" />
      </div>)}
    </div>
  </div>;
}
