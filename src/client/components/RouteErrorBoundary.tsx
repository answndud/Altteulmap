import { Component, type ReactNode } from "react";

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
      <main className="px-4 py-10">
        <div role="alert" className="altteulmap-panel mx-auto max-w-md p-6 text-center">
          <p className="text-base font-semibold text-[var(--altteul-text-strong)]">
            화면을 불러오지 못했습니다
          </p>
          <p className="mt-2 text-sm text-[var(--altteul-text-secondary)]">
            네트워크 상태를 확인한 뒤 새로고침해주세요.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="altteulmap-button altteulmap-accent-solid mt-4 px-5 py-3 text-sm"
          >
            새로고침
          </button>
        </div>
      </main>
    );
  }
}
