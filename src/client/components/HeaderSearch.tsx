import type { FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { createMapHref } from "@/client/features/map/map-query";

/** 어느 화면에서든 가게를 찾는 머리글 검색. 결과는 지도에서 전체 지역 기준으로 보여 준다. */
export function HeaderSearch() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextQuery = new FormData(event.currentTarget).get("q");

    navigate(
      createMapHref({ query: typeof nextQuery === "string" ? nextQuery : "" }),
    );
  }

  return (
    <form
      key={query}
      role="search"
      onSubmit={search}
      data-testid="place-search-form"
      className="order-last flex w-full items-center bg-[var(--altteul-bg-subtle)] focus-within:ring-2 focus-within:ring-[var(--altteul-primary)] md:order-none md:w-[32rem] md:flex-initial"
    >
      <button
        type="submit"
        aria-label="검색"
        data-testid="place-search-submit"
        className="flex h-11 w-11 shrink-0 items-center justify-center text-[var(--altteul-text-secondary)] hover:text-[var(--altteul-primary)]"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 18 18"
          className="h-[18px] w-[18px]"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <circle cx="8" cy="8" r="5.5" />
          <path d="M12.2 12.2 16.5 16.5" />
        </svg>
      </button>
      <input
        type="search"
        name="q"
        aria-label="품목이나 가게 이름 검색"
        defaultValue={query}
        placeholder="품목이나 가게 이름"
        maxLength={120}
        data-testid="place-search-input"
        className="h-11 min-w-0 flex-1 bg-transparent pr-3 text-base text-[var(--altteul-text-strong)] outline-none placeholder:text-[var(--altteul-text-tertiary)]"
      />
    </form>
  );
}
