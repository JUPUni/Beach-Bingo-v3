import { Component, type ReactNode } from 'react';
import { art } from '../assets/art.ts';
import { useGame } from '../state/store.ts';
import { GreenButton } from './kit.tsx';

/**
 * A screen that failed to load (offline, a release in between) or broke says so and offers a way
 * on, instead of leaving an empty page. Going anywhere else clears it (App keys it by the visit).
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error('screen failed', error);
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="stage stage--failed" style={{ backgroundImage: `url(${art.bgGame})` }}>
        <div className="panel stage__failed" role="alert">
          <h2>The tide washed this screen away</h2>
          <p>{navigator.onLine ? 'Your shells, coins and stars are safe. Load the game again to carry on.' : 'You are offline. Your shells, coins and stars are safe; try again once you are connected.'}</p>
          <GreenButton onClick={() => window.location.reload()}>Load again</GreenButton>
          <GreenButton tone="gold" onClick={() => useGame.getState().go({ name: 'home' })}>
            Home
          </GreenButton>
        </div>
      </div>
    );
  }
}
