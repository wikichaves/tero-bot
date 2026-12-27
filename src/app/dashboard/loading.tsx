import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { PAGE_SIZE } from "./agenda";

function Summary() {
  return (
    <Card>
      <CardHeader><Skeleton className="h-6 w-32" /></CardHeader>
      <CardContent className="space-y-3">
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </CardContent>
    </Card>
  );
}

export default function DashboardLoading() {
  return (
    <div aria-hidden className="flex flex-col gap-6">
      <div className="space-y-2">
        <Skeleton className="h-9 w-48" />
        <Skeleton className="h-4 w-40" />
      </div>
      <Card>
        <CardHeader>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
            <Skeleton className="col-span-2 h-10 rounded-xl lg:col-span-1" />
            <Skeleton className="h-12 rounded-xl sm:h-10 lg:w-80" />
            <Skeleton className="h-10 w-24 rounded-xl" />
          </div>
        </CardHeader>
        <CardContent>
          <ul className="divide-y">
            {Array.from({ length: PAGE_SIZE }, (_, i) => (
              <li key={i} className="grid grid-cols-[1fr_auto] items-center gap-3 py-4 first:pt-0 last:pb-0 lg:grid-cols-[6.5rem_6.5rem_minmax(0,1fr)_minmax(0,1.3fr)_minmax(0,1.25fr)_auto]">
                <div className="flex gap-2 lg:flex-col">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-10" />
                </div>
                <Skeleton className="h-6 w-20 rounded-full" />
                <Skeleton className="col-span-2 h-5 w-4/5 max-w-32 lg:col-span-1" />
                <div className="flex min-w-0 items-center gap-3">
                  <Skeleton className="size-10 shrink-0 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-5/6" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                </div>
                <div className="w-9 lg:order-last"><Skeleton className="h-2 w-5" /></div>
                <Skeleton className="col-span-full h-4 w-3/4 lg:col-span-1" />
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <div className="grid gap-6 md:grid-cols-2"><Summary /><Summary /></div>
      <Summary />
    </div>
  );
}
