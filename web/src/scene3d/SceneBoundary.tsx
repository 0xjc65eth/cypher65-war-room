// Barreira de erro da vista 3D (sem three: fica no chunk principal). Falha ao
// baixar o chunk ou ao criar o contexto WebGL vira volta ao 2D com nota.
import { Component, type ReactNode } from 'react';

interface Props {
  onFail: (reason: string) => void;
  children: ReactNode;
}

export class SceneBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    this.props.onFail(error instanceof Error ? error.message : String(error));
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
