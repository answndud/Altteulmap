import { useCallback, useState } from "react";
import { useParams } from "react-router-dom";

import { ScreenBackLink } from "@/client/components/Screen";
import { fetchJson } from "@/client/routes/admin/api";
import { AdminFrame } from "@/client/routes/admin/AdminFrame";
import {
  ADMIN_PRIMARY_BUTTON_CLASS_NAME,
  AdminActionMessage,
  AdminQueue,
  EmptyPanel,
} from "@/client/routes/admin/AdminShared";
import { useAdminData } from "@/client/routes/admin/useAdminData";
import type {
  AdminActionResult,
  AdminPlacePriceDetail,
  AdminPriceItem,
} from "@/shared/admin-contracts";
import { FormField } from "@/components/form-feedback";

export function AdminPlacePricesRoute() {
  const { id } = useParams();
  const [version, setVersion] = useState(0);
  const [saved, setSaved] = useState<{ id: string; message: string } | null>(null);
  const loadPlacePriceDetail = useCallback(
    () => {
      void version;
      return fetchJson<AdminPlacePriceDetail>(
        `/api/admin/prices/places/${encodeURIComponent(id ?? "")}`,
      );
    },
    [id, version],
  );
  const state = useAdminData(loadPlacePriceDetail);
  const place = state.status === "ready" ? state.data.item : null;
  const priceItems = place?.priceItems ?? [];

  return (
    <AdminFrame
      state={state}
      title={place ? `${place.name} 가격표` : "가격표 고치기"}
      description={
        place
          ? `${place.district}. 대표 가격은 지도와 목록에 보이는 가격입니다.`
          : "가게의 가격을 고칩니다."
      }
    >
      {(data) => (
        <div>
          <ScreenBackLink to="/admin/prices" label="검토할 가격" />
          <AdminQueue>
            {priceItems.length > 0 ? (
              priceItems.map((item) => (
                <PriceItemEditor
                  key={item.id}
                  item={item}
                  hasOtherVerified={priceItems.some(
                    (other) =>
                      other.id !== item.id &&
                      other.isActive &&
                      other.verificationStatus === "verified",
                  )}
                  disabled={data.source !== "database"}
                  savedMessage={saved?.id === item.id ? saved.message : null}
                  onSaved={(message) => {
                    setSaved({ id: item.id, message });
                    setVersion((value) => value + 1);
                  }}
                />
              ))
            ) : (
              <EmptyPanel
                message={
                  data.item
                    ? "아직 적힌 가격이 없습니다."
                    : "가게를 찾지 못했습니다."
                }
              />
            )}
          </AdminQueue>
        </div>
      )}
    </AdminFrame>
  );
}

/** 입력 중인 값은 두고, 저장된 값이 바뀐 칸만 새 값으로 맞춘다. */
function useServerValue<T>(serverValue: T) {
  const [value, setValue] = useState(serverValue);
  const [seen, setSeen] = useState(serverValue);

  if (seen !== serverValue) {
    setSeen(serverValue);
    setValue(serverValue);
  }

  return [value, setValue] as const;
}

function PriceItemEditor({
  item,
  hasOtherVerified,
  disabled,
  onSaved,
  savedMessage,
}: {
  item: AdminPriceItem;
  hasOtherVerified: boolean;
  disabled: boolean;
  onSaved: (message: string) => void;
  savedMessage: string | null;
}) {
  const [label, setLabel] = useServerValue(item.label);
  const [amount, setAmount] = useServerValue(String(item.amount));
  const [unitLabel, setUnitLabel] = useServerValue(item.unitLabel ?? "");
  const [verificationStatus, setVerificationStatus] = useServerValue(
    item.verificationStatus,
  );
  const [isRepresentative, setIsRepresentative] = useServerValue(item.isRepresentative);
  const [isActive, setIsActive] = useServerValue(item.isActive);
  const [message, setMessage] = useState<string | null>(null);
  const representativeBlocked =
    hasOtherVerified && verificationStatus !== "verified";

  async function submit() {
    setMessage("저장하고 있습니다.");

    try {
      const result = await fetchJson<
        AdminActionResult<AdminPriceItem> & { placeId: string | null }
      >(`/api/admin/price-items/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          label,
          amount: Number(amount),
          unitLabel,
          verificationStatus,
          isRepresentative: isRepresentative && !representativeBlocked,
          isActive,
        }),
      });

      setMessage(null);
      onSaved(result.message);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "저장하지 못했습니다.");
    }
  }

  return (
    <article
      aria-label={item.label}
      className="grid gap-4 border-t border-[var(--altteul-surface-border-strong)] py-6"
    >
      <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <FormField label="품목">
          {(field) => (
            <input
              {...field}
              value={label}
              onChange={(event) => setLabel(event.target.value)}
            />
          )}
        </FormField>
        <FormField label="가격(원)">
          {(field) => (
            <input
              {...field}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              inputMode="numeric"
            />
          )}
        </FormField>
        <FormField label="단위">
          {(field) => (
            <input
              {...field}
              value={unitLabel}
              onChange={(event) => setUnitLabel(event.target.value)}
              placeholder="예: 1인분"
            />
          )}
        </FormField>
        <FormField label="확인 상태">
          {(field) => (
            <select
              {...field}
              value={verificationStatus}
              onChange={(event) =>
                setVerificationStatus(event.target.value as AdminPriceItem["verificationStatus"])
              }
            >
              <option value="verified">확인됨</option>
              <option value="unverified">확인 전</option>
            </select>
          )}
        </FormField>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Checkbox
          checked={isRepresentative && !representativeBlocked}
          disabled={representativeBlocked}
          label="대표 가격"
          onChange={setIsRepresentative}
        />
        <Checkbox
          checked={isActive}
          label="지도와 가격표에 보이기"
          onChange={setIsActive}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={() => void submit()}
          className={ADMIN_PRIMARY_BUTTON_CLASS_NAME}
        >
          저장
        </button>
        <AdminActionMessage>{message ?? savedMessage}</AdminActionMessage>
      </div>
      {representativeBlocked ? (
        <p className="text-sm leading-6 text-[var(--altteul-text-secondary)]">
          확인된 품목이 있어, 확인 전인 품목은 대표 가격으로 고를 수 없습니다.
        </p>
      ) : null}
    </article>
  );
}

function Checkbox({
  checked,
  disabled = false,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-[var(--altteul-text-strong)]">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-5 w-5 accent-[var(--altteul-primary)]"
      />
      {label}
    </label>
  );
}
