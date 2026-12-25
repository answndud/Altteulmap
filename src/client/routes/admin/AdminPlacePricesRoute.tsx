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
import type { AdminActionResult, AdminPlacePriceDetail, AdminPriceItem } from "@/client/routes/admin/types";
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
            {data.item && data.item.priceItems.length > 0 ? (
              data.item.priceItems.map((item) => (
                <PriceItemEditor
                  // 다른 품목을 대표로 바꾸면 이 품목의 값도 바뀌므로, 저장된 값이 달라지면 칸을 다시 채운다.
                  key={JSON.stringify(item)}
                  item={item}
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

function PriceItemEditor({
  item,
  disabled,
  onSaved,
  savedMessage,
}: {
  item: AdminPriceItem;
  disabled: boolean;
  onSaved: (message: string) => void;
  savedMessage: string | null;
}) {
  const [label, setLabel] = useState(item.label);
  const [amount, setAmount] = useState(String(item.amount));
  const [unitLabel, setUnitLabel] = useState(item.unitLabel ?? "");
  const [verificationStatus, setVerificationStatus] = useState(
    item.verificationStatus,
  );
  const [isRepresentative, setIsRepresentative] = useState(item.isRepresentative);
  const [isActive, setIsActive] = useState(item.isActive);
  const [message, setMessage] = useState<string | null>(null);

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
          isRepresentative,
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
          checked={isRepresentative}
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
    </article>
  );
}

function Checkbox({
  checked,
  label,
  onChange,
}: {
  checked: boolean;
  label: string;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-[var(--altteul-text-strong)]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="h-5 w-5 accent-[var(--altteul-primary)]"
      />
      {label}
    </label>
  );
}
