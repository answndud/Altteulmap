import { Link } from "react-router-dom";

import { ScreenHeading } from "@/client/components/Screen";

export function NotFoundRoute() {
  return (
    <main
      className="mx-auto w-full max-w-[42.5rem] px-5 pb-20 pt-6 md:pt-10"
      data-testid="not-found"
    >
      <ScreenHeading title="페이지를 찾을 수 없습니다">
        주소가 바뀌었거나 지워진 페이지입니다. 위에서 품목이나 가게 이름으로 찾아
        보세요.
      </ScreenHeading>
      <Link
        to="/"
        className="altteulmap-button altteulmap-accent-solid mt-5 inline-flex min-h-12 items-center px-5 text-sm font-semibold"
      >
        지도로 돌아가기
      </Link>
    </main>
  );
}
