import { Component, type ReactNode } from "react";

import { Screen, ScreenHeading } from "@/client/components/Screen";

type Props = { children: ReactNode; resetKey: string };

/** 화면 하나가 실패해도(지도 chunk 로드 실패 등) 헤더는 남기고 새로고침을 안내한다. */
export class RouteErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidUpdate(previous: Props) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  override render() {
    if (!this.state.failed) {
      return this.props.children;
    }

    return (
      <Screen width="reading">
        <div role="alert">
          <ScreenHeading title="화면을 불러오지 못했습니다">
            네트워크 상태를 확인한 뒤 새로고침해주세요.
          </ScreenHeading>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="altteulmap-button altteulmap-accent-solid mt-5 min-h-12 px-5 text-sm font-semibold"
          >
            새로고침
          </button>
        </div>
      </Screen>
    );
  }
}
