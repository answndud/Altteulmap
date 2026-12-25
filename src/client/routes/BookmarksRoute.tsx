import { Link } from "react-router-dom";

import { Screen, ScreenHeading } from "@/client/components/Screen";
import { ViteBookmarkToggleButton } from "@/client/components/ViteBookmarkToggleButton";
import { PlacePriceRow } from "@/client/features/map/PlacePriceRow";
import { FormError } from "@/components/form-feedback";
import { useBookmarkedPlaces } from "@/client/routes/bookmarks/useBookmarkedPlaces";

const PRIMARY_LINK_CLASS_NAME =
  "altteulmap-button altteulmap-accent-solid mt-5 inline-flex min-h-12 items-center px-5 text-sm font-semibold";

function getDescription(
  status: ReturnType<typeof useBookmarkedPlaces>["state"]["status"],
  isEmpty: boolean,
) {
  if (status === "loading") {
    return "저장한 가게를 불러오고 있습니다.";
  }

  if (status === "unauthorized") {
    return "로그인하면 저장한 가게와 지금 가격을 볼 수 있습니다.";
  }

  return isEmpty
    ? "아직 없습니다. 지도에서 가게를 열고 저장을 누르면 여기에 모입니다."
    : null;
}

export function BookmarksRoute() {
  const { loadMore, more, removePlace, retry, state } = useBookmarkedPlaces();
  const items = state.data?.items ?? [];
  const hasMore = Boolean(state.data?.nextCursor);
  const isEmpty = state.status === "success" && items.length === 0 && !hasMore;

  return (
    <Screen width="reading">
      <ScreenHeading
        title={
          items.length > 0 && !hasMore
            ? `저장한 가게 ${items.length}곳`
            : "저장한 가게"
        }
      >
        {getDescription(state.status, isEmpty)}
      </ScreenHeading>

      {state.status === "unauthorized" ? (
        <Link
          to="/login?callbackUrl=%2Fbookmarks"
          className={PRIMARY_LINK_CLASS_NAME}
        >
          로그인
        </Link>
      ) : null}
      {isEmpty ? (
        <Link to="/" className={PRIMARY_LINK_CLASS_NAME}>
          지도에서 찾기
        </Link>
      ) : null}
      {state.status === "error" ? (
        <div role="alert" className="mt-1.5 text-sm leading-6">
          <p>{state.error}</p>
          <button
            type="button"
            onClick={retry}
            className="altteulmap-button mt-3 min-h-11 px-4 font-semibold"
          >
            다시 시도
          </button>
        </div>
      ) : null}

      {items.length > 0 ? (
        <ul
          data-testid="bookmark-list"
          className="mt-5 border-b border-[var(--altteul-surface-border)]"
        >
          {items.map(({ place }) => (
            <li
              key={place.id}
              data-testid={`bookmark-item-${place.id}`}
              className="flex items-center gap-4 border-t border-[var(--altteul-surface-border)]"
            >
              <Link
                to={`/place/${encodeURIComponent(place.id)}`}
                className="block min-w-0 flex-1 py-3.5 hover:bg-[var(--altteul-bg-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--altteul-primary)]"
              >
                <PlacePriceRow place={place} />
              </Link>
              <ViteBookmarkToggleButton
                placeId={place.id}
                bookmarked
                onUpdate={() => removePlace(place.id)}
              />
            </li>
          ))}
        </ul>
      ) : null}

      {hasMore ? (
        <div className="mt-5 grid justify-items-start gap-3">
          {more.error ? <FormError>{more.error}</FormError> : null}
          <button
            type="button"
            data-testid="bookmark-load-more"
            onClick={loadMore}
            disabled={more.loading}
            className="altteulmap-button min-h-11 px-4 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60"
          >
            {more.loading ? "불러오는 중" : more.error ? "다시 시도" : "더 보기"}
          </button>
        </div>
      ) : null}
    </Screen>
  );
}
