import { Hero } from "@/components/features/Hero";
import { SearchPanel } from "@/components/features/SearchPanel";

export function SearchPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <Hero />

      {/* `Hero`'s CTAs land here — anchors for "Search Trains" and "View Routes". */}
      <div id="search" className="mt-10">
        <SearchPanel />
      </div>
    </div>
  );
}
