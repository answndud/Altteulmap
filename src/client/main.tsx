import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import "@/client/styles.css";

import { App } from "@/client/App";

// 한글 글꼴 선언이 커서 첫 화면을 막지 않도록 따로 불러온다. 도착 전에는 시스템 글꼴로 보인다.
void import("@/client/fonts").catch((error: unknown) => {
  console.debug("Web font is unavailable. Using the system font.", error);
});

const root = document.getElementById("root");

if (!root) {
  throw new Error("Root element #root was not found.");
}

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
