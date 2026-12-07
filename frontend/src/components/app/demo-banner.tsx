import { FlaskConical } from "lucide-react";

/** Hinweis auf der Demo-Instanz. Wird über NEXT_PUBLIC_DEMO_MODE beim Build eingeschaltet. */
export function DemoBanner() {
  if (process.env.NEXT_PUBLIC_DEMO_MODE !== "true") return null;
  return (
    <div role="note" data-demo-banner className="no-print sticky top-0 z-40 flex h-7 items-center justify-center gap-2 bg-[#14201e] overflow-hidden px-4 text-center text-xs font-medium text-white">
      <FlaskConical className="size-3.5 shrink-0 text-[#f6c177]" aria-hidden />
      <span>Demo-Umgebung, keine echten Daten</span>
      <span className="hidden text-white/60 sm:inline">· Demo-Konten sind schreibgeschützt · nächtlicher Reset um 3:00 Uhr</span>
    </div>
  );
}
