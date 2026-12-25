import { useId, type ReactNode } from "react";

type FieldControlProps = {
  "aria-describedby": string | undefined;
  "aria-invalid": boolean;
  className: string;
  id: string;
};

/** 이름, 입력칸, 도움말, 오류를 한 묶음으로 둔다. 입력칸은 받은 속성을 그대로 펼쳐 쓴다. */
export function FormField({
  children,
  error,
  hint,
  isOptional = false,
  label,
}: {
  children: (control: FieldControlProps) => ReactNode;
  error?: string;
  hint?: string;
  isOptional?: boolean;
  label: string;
}) {
  const id = useId();
  const messageId = `${id}-message`;
  const message = error ?? hint;

  return (
    <div className="min-w-0">
      <label
        htmlFor={id}
        className="mb-1.5 block text-sm font-semibold text-[var(--altteul-text-strong)]"
      >
        {label}
        {isOptional ? (
          <span className="ml-1.5 font-normal text-[var(--altteul-text-secondary)]">
            안 적어도 됩니다
          </span>
        ) : null}
      </label>
      {children({
        "aria-describedby": message ? messageId : undefined,
        "aria-invalid": Boolean(error),
        className:
          "altteulmap-input block min-h-12 px-3.5 py-2.5 text-base disabled:cursor-not-allowed disabled:opacity-60",
        id,
      })}
      {message ? (
        <p
          id={messageId}
          role={error ? "alert" : undefined}
          className={`mt-1.5 text-sm leading-5 ${
            error
              ? "text-[var(--altteul-danger-text)]"
              : "text-[var(--altteul-text-secondary)]"
          }`}
        >
          {message}
        </p>
      ) : null}
    </div>
  );
}

/** 보내지 못했을 때 버튼 바로 위에 보여 주는 문구. */
export function FormError({
  children,
  testId,
}: {
  children: ReactNode;
  testId?: string;
}) {
  return (
    <p
      role="alert"
      data-testid={testId}
      className="border border-[var(--altteul-danger-border)] bg-[var(--altteul-danger-soft)] px-3.5 py-3 text-sm leading-6 text-[var(--altteul-danger-text)]"
    >
      {children}
    </p>
  );
}
