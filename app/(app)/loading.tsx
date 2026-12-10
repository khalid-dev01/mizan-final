export default function AppLoading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading your workspace">
      <span className="sr-only">Loading your workspace</span>
      <div className="space-y-2">
        <div className="skeleton h-3 w-24" />
        <div className="skeleton h-8 w-56" />
        <div className="skeleton h-3 w-40" />
      </div>
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 xl:grid-cols-12">
        <div className="skeleton rounded-3xl xl:col-span-7 h-56" />
        <div className="grid gap-3.5 xl:col-span-5">
          <div className="skeleton rounded-3xl h-[104px]" />
          <div className="skeleton rounded-3xl h-[104px]" />
        </div>
        <div className="skeleton rounded-3xl xl:col-span-5 h-44" />
        <div className="skeleton rounded-3xl xl:col-span-4 h-44" />
        <div className="skeleton rounded-3xl xl:col-span-3 h-44" />
      </div>
    </div>
  );
}
