import { Skeleton } from '@/components/ui/Skeleton';

/** What goes under the header while the numbers load: six tiles, a wide chart and two small ones. */
export function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-hidden="true">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
          <Skeleton key={i} className="h-[104px]" />
        ))}
      </div>
      <Skeleton className="h-64" />
      <div className="grid gap-3 lg:grid-cols-2">
        <Skeleton className="h-52" />
        <Skeleton className="h-52" />
      </div>
    </div>
  );
}

/** The shape of the whole page — header, filter row, then the dashboard — for the route's loading state and while the account is being checked. */
export function AdminSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex h-[42px] min-w-0 items-center gap-3">
          <Skeleton className="size-9 shrink-0 rounded-lg" />
          <div className="space-y-1.5">
            <Skeleton className="h-[18px] w-32" />
            <Skeleton className="h-3 w-64 max-w-[60vw]" />
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Skeleton className="h-7 w-44" />
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-24" />
      </div>
      <DashboardSkeleton />
    </div>
  );
}
