// components/page-hero.tsx
import Image from "next/image";

export function PageHero({
  title,
  subtitle,
  backgroundImage,
}: {
  title: string;
  subtitle?: string;
  backgroundImage?: string;
}) {
  return (
    <section className="relative flex min-h-[140px] items-center justify-center overflow-hidden md:min-h-[220px] print:min-h-0 print:block">
      {backgroundImage ? (
        <>
          <Image
            src={backgroundImage}
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-cover print:hidden"
          />
          <div className="absolute inset-0 bg-black/50 print:hidden" />
        </>
      ) : (
        <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-slate-800 to-blue-900 print:hidden" />
      )}

      <div className="relative z-10 mx-auto max-w-5xl px-4 md:px-6 py-8 md:py-12 text-center text-white print:py-4 print:text-black">
        <h1 className="text-2xl font-extrabold md:text-5xl print:text-3xl">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-4 text-base text-white/85 md:text-lg print:text-black">{subtitle}</p>
        )}
      </div>
    </section>
  );
}
