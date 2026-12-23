import { Component, type ReactNode } from "react";

interface GuardProps {
  children: ReactNode;
  /** Qué mostrar si algo de adentro falla. Recibe cómo intentarlo de nuevo. */
  fallback: (again: () => void) => ReactNode;
}

/** Un error al dibujar no se lleva todo lo demás: sin esto, la pantalla queda en blanco. */
export class Guard extends Component<GuardProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    const { children, fallback } = this.props;
    return this.state.failed ? fallback(() => this.setState({ failed: false })) : children;
  }
}
