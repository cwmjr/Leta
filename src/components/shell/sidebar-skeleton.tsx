/** The navy menu's place while who's signed in, and so what they get, is worked out. */
export function SidebarSkeleton() {
  return (
    <>
      <div className="sticky top-0 z-30 h-14 bg-sidebar lg:hidden" />
      <div className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-6 bg-sidebar px-5 py-5 lg:flex" aria-hidden>
        <div className="h-7 w-28 rounded-md bg-sidebar-accent" />
        <div className="h-12 rounded-lg bg-sidebar-accent/60" />
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-9 rounded-lg bg-sidebar-accent/40" />
          ))}
        </div>
      </div>
    </>
  );
}
