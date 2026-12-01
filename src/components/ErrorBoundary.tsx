import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let readable = error.message || '예기치 않은 오류가 발생했습니다.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string; operationType?: string; path?: string };
      if (parsed && parsed.error) {
        readable = `${parsed.error}${parsed.path ? ` (${parsed.operationType} · ${parsed.path})` : ''}`;
      }
    } catch {
      // 일반 오류 메시지 유지
    }
    return { hasError: true, message: readable };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('PACE LAB ErrorBoundary caught:', error, errorInfo);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090A0C] text-[#F4F6F8] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#111317] border border-[#242830] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h2 className="font-display text-2xl font-bold tracking-tight">문제가 발생했습니다</h2>
            </div>
            <p className="text-sm text-[#A1A8B3] leading-relaxed break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#B8FF2C] text-[#090A0C] text-sm font-semibold hover:bg-[#c8ff57] transition-colors min-h-[44px]"
            >
              <RotateCcw className="w-4 h-4" />
              <span>PACE LAB으로 돌아가기</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
