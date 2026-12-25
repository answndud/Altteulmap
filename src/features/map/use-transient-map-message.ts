import { useEffect } from "react";

type UseTransientMapMessageOptions = {
  clearMessage: () => void;
  message: string | null;
};

export function useTransientMapMessage({
  clearMessage,
  message,
}: UseTransientMapMessageOptions) {
  useEffect(() => {
    if (!message) {
      return;
    }

    const timeoutId = window.setTimeout(() => {
      clearMessage();
    }, 2800);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [clearMessage, message]);
}
