import { Link } from "react-router-dom";

import { Screen, ScreenHeading } from "@/client/components/Screen";
import { ViteBookmarkToggleButton } from "@/client/components/ViteBookmarkToggleButton";
import { PlacePriceRow } from "@/client/features/map/PlacePriceRow";
import { useBookmarkedPlaces } from "@/client/routes/bookmarks/useBookmarkedPlaces";

const PRIMARY_LINK_CLASS_NAME =
  "altteulmap-button altteulmap-accent-solid mt-5 inline-flex min-h-12 items-center px-5 text-sm font-semibold";

function getDescription(
  status: ReturnType<typeof useBookmarkedPlaces>["state"]["status"],
  itemCount: number,
) {
  if (status === "loading") {
    return "저장한 가게를 불러오고 있습니다.";
  }

  if (status === "unauthorized") {
    return "로그인하면 저장한 가게와 지금 가격을 볼 수 있습니다.";
  }

  return status === "success" && itemCount === 0
    ? "아직 없습니다. 지도에서 가게를 열고 저장을 누르면 여기에 모입니다."
    : null;
}

export function BookmarksRoute() {
  const { setState, state } = useBookmarkedPlaces();
  const items = state.data?.items ?? [];

  function removePlace(placeId: string) {
    setState((current) =>
      current.status === "success"
        ? {
            ...current,
            data: {
              ...current.data,
              items: current.data.items.filter(
                (item) => item.place.id !== placeId,
              ),
            },
          }
        : current,
    );
  }

  return (
    <Screen width="reading">
      <ScreenHeading
        title={
          items.length > 0 ? `저장한 가게 ${items.length}곳` : "저장한 가게"
        }
      >
        {getDescription(state.status, items.length)}
      </ScreenHeading>

      {state.status === "unauthorized" ? (
        <Link
          to="/login?callbackUrl=%2Fbookmarks"
          className={PRIMARY_LINK_CLASS_NAME}
        >
          로그인
        </Link>
      ) : null}
      {state.status === "success" && items.length === 0 ? (
        <Link to="/" className={PRIMARY_LINK_CLASS_NAME}>
          지도에서 찾기
        </Link>
      ) : null}
      {state.status === "error" ? (
        <div role="alert" className="mt-1.5 text-sm leading-6">
          <p>{state.error}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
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
                initialBookmarked
                onUpdate={(nextBookmarked) => {
                  if (!nextBookmarked) {
                    removePlace(place.id);
                  }
                }}
              />
            </li>
          ))}
        </ul>
      ) : null}
    </Screen>
  );
}
