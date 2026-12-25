import { useCallback, useState } from "react";

import { PriceLeaderRow } from "@/client/features/map/PriceLeaderRow";
import { fetchJson } from "@/client/routes/admin/api";
import { AdminFrame } from "@/client/routes/admin/AdminFrame";
import {
  ADMIN_PRIMARY_BUTTON_CLASS_NAME,
  ADMIN_SECONDARY_BUTTON_CLASS_NAME,
  AdminActionMessage,
  AdminAiReviewPanel,
  AdminQueue,
  AdminQueueItem,
  EmptyPanel,
} from "@/client/routes/admin/AdminShared";
import { formatKrw } from "@/client/routes/admin/labels";
import { useAdminData } from "@/client/routes/admin/useAdminData";
import type { AdminActionResult, AdminListResponse, PendingPlace } from "@/client/routes/admin/types";
import { FormField } from "@/components/form-feedback";

export function AdminPlacesRoute() {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<string | null>(null);
  const loadPlaces = useCallback(
    () => {
      void version;
      return fetchJson<AdminListResponse<PendingPlace>>("/api/admin/places");
    },
    [version],
  );
  const state = useAdminData(loadPlaces);
  const count = state.status === "ready" ? state.data.count : 0;

  return (
    <AdminFrame
      state={state}
      title={count > 0 ? `승인할 장소 ${count}곳` : "승인할 장소"}
      description="위치를 적고 승인하면 지도에 올라갑니다."
    >
      {(data) => (
        <div className="grid gap-5">
          <AdminActionMessage>{result}</AdminActionMessage>
          <AdminQueue testId="admin-pending-place-list">
            {data.items.length > 0 ? (
              data.items.map((place) => (
                <PendingPlaceItem
                  key={place.id}
                  place={place}
                  disabled={data.mock}
                  onDone={(message) => {
                    setResult(`${place.name}: ${message}`);
                    setVersion((value) => value + 1);
                  }}
                />
              ))
            ) : (
              <EmptyPanel message="승인을 기다리는 장소가 없습니다." />
            )}
          </AdminQueue>
        </div>
      )}
    </AdminFrame>
  );
}

function PendingPlaceItem({
  disabled,
  onDone,
  place,
}: {
  disabled: boolean;
  onDone: (message: string) => void;
  place: PendingPlace;
}) {
  const [latitude, setLatitude] = useState(
    typeof place.latitude === "number" ? String(place.latitude) : "",
  );
  const [longitude, setLongitude] = useState(
    typeof place.longitude === "number" ? String(place.longitude) : "",
  );
  const [status, setStatus] = useState<string | null>(null);

  async function submit(decision: "approve" | "reject") {
    // 빈 칸은 숫자 0이 되어 엉뚱한 위치로 승인될 수 있다.
    if (decision === "approve" && (!latitude.trim() || !longitude.trim())) {
      setStatus("위도와 경도를 적어야 승인할 수 있습니다.");
      return;
    }

    setStatus("처리하고 있습니다.");

    try {
      const body =
        decision === "approve"
          ? { decision, latitude: Number(latitude), longitude: Number(longitude) }
          : { decision };
      const result = await fetchJson<AdminActionResult<PendingPlace>>(
        `/api/admin/places/${place.id}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        },
      );

      setStatus(null);
      onDone(result.message);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "처리하지 못했습니다.");
    }
  }

  return (
    <AdminQueueItem
      testId="admin-place-card"
      title={place.name}
      meta={`${place.address}, ${place.createdAt} 접수`}
      actions={
        <>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="위도">
              {(field) => (
                <input
                  {...field}
                  value={latitude}
                  onChange={(event) => setLatitude(event.target.value)}
                  data-testid="admin-latitude"
                  inputMode="decimal"
                  placeholder="37.5665"
                />
              )}
            </FormField>
            <FormField label="경도">
              {(field) => (
                <input
                  {...field}
                  value={longitude}
                  onChange={(event) => setLongitude(event.target.value)}
                  data-testid="admin-longitude"
                  inputMode="decimal"
                  placeholder="126.9780"
                />
              )}
            </FormField>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={disabled}
              onClick={() => void submit("approve")}
              data-testid="admin-approve-button"
              className={ADMIN_PRIMARY_BUTTON_CLASS_NAME}
            >
              승인
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => void submit("reject")}
              className={ADMIN_SECONDARY_BUTTON_CLASS_NAME}
            >
              반려
            </button>
          </div>
          <AdminActionMessage>{status}</AdminActionMessage>
        </>
      }
    >
      <ul className="grid gap-2">
        {place.priceItems.map((item) => (
          <li key={item.id}>
            <PriceLeaderRow
              name={
                <span className="min-w-0 break-words text-base">
                  {item.label}
                  {item.unitLabel ? ` (${item.unitLabel})` : ""}
                </span>
              }
              price={
                <span className="altteulmap-price-number shrink-0 text-base">
                  {formatKrw(item.amount)}
                </span>
              }
            />
          </li>
        ))}
      </ul>
      {place.note ? (
        <p className="whitespace-pre-line text-base leading-7">{place.note}</p>
      ) : null}
      <AdminAiReviewPanel fallback="주소, 업종, 가격을 직접 확인한 뒤 승인해 주세요." />
    </AdminQueueItem>
  );
}
