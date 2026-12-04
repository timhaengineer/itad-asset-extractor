export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-6 py-12">
      <h1 className="text-2xl font-semibold">IT Asset Extractor</h1>
      <p className="mt-2 text-foreground/70">
        Upload a spreadsheet of IT assets (.xlsx or .csv) to pull out each asset&apos;s details.
      </p>
    </main>
  );
}
