import { Component } from 'react'

export class CanvasErrorBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (this.state.failed) {
      return (
        <div style={{
          position: 'absolute', inset: 0,
          background: '#1d3a16',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: 'rgba(255,255,255,0.4)',
          fontSize: 13,
          fontFamily: 'system-ui, sans-serif',
        }}>
          WebGL unavailable
        </div>
      )
    }
    return this.props.children
  }
}
