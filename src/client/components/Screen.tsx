import type { ReactNode } from "react";
import { Link } from "react-router-dom";

const WIDTH_CLASS_NAMES = {
  form: "max-w-[22.5rem]",
  reading: "max-w-[42.5rem]",
  wide: "max-w-[70rem]",
};

/** 지도 밖의 화면. 상자로 감싸지 않고 폭만 정한다. */
export function Screen({
  children,
  width,
}: {
  children: ReactNode;
  width: keyof typeof WIDTH_CLASS_NAMES;
}) {
  return (
    <main
      className={`mx-auto w-full px-5 pb-20 pt-6 md:pt-10 ${WIDTH_CLASS_NAMES[width]}`}
    >
      {children}
    </main>
  );
}

export function ScreenHeading({
  children,
  title,
}: {
  children?: ReactNode;
  title: string;
}) {
  return (
    <div>
      <h1 className="break-keep text-2xl font-bold leading-8 text-[var(--altteul-text-strong)]">
        {title}
      </h1>
      {children ? (
        <p className="mt-1.5 break-keep text-sm leading-6 text-[var(--altteul-text-secondary)]">
          {children}
        </p>
      ) : null}
    </div>
  );
}

export function ScreenBackLink({ label, to }: { label: string; to: string }) {
  return (
    <Link
      to={to}
      className="-mt-3 mb-3 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-[var(--altteul-primary-text)] hover:underline"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="h-4 w-4 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="M10 3 5 8l5 5" />
      </svg>
      {label}
    </Link>
  );
}
