import { Skeleton } from "../../../../components/ui/skeleton";

export default function MarketingLoading() {
  return (
    <section
      aria-busy="true"
      className="mx-auto flex min-h-dvh w-full max-w-7xl flex-col gap-8 px-4 py-16 sm:px-6 lg:px-8"
    >
      <Skeleton lines={2} className="max-w-2xl" />
      <Skeleton lines={4} className="max-w-4xl" />
    </section>
  );
}
