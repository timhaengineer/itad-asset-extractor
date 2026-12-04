import { AssetExtractor } from "@/components/AssetExtractor";

export default function Home() {
  // Wide, so a table with many columns has room; each screen sets its own narrower width where it needs one.
  return (
    <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 sm:px-6">
      <AssetExtractor />
    </main>
  );
}
