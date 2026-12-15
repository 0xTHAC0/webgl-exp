import { GESTURE_ACTIONS } from '../meadow/settings.js'

// What the camera sees, beside the meadow rather than buried in a panel. Somebody waving at their screen should
// be able to tell at a glance whether the meadow is watching, what it thinks their hand is doing, and what each
// gesture would change. It also carries the reassurance that the picture is not going anywhere.

const NOTE = {
  denied: 'Camera blocked. Allow it in the address bar to use gestures.',
  unavailable: 'No camera here. Gestures need localhost or https.',
  starting: 'Asking for the camera…',
  loading: 'Fetching the hand reader, about 10 MB, once.',
}

export function CameraHud({ camera }) {
  const live = camera.state === 'on'
  const note = camera.notice === 'gestures-unavailable'
    ? 'The hand reader could not be loaded, so the camera is raising wind from movement instead.'
    : NOTE[camera.state]

  if (!live && !note) return null

  return (
    <aside className="camera-hud" aria-label="Camera">
      {live && <div ref={camera.previewRef} className="camera-hud-preview" />}

      {live && camera.mode === 'gestures' && (
        <p className="camera-hud-read">
          {camera.read?.extended?.length
            ? `${camera.read.fingers} up · ${camera.read.extended.join(', ')}`
            : camera.read?.raw === 'fist'
              ? 'fist'
              : 'no hand'}
        </p>
      )}

      {live && camera.mode === 'gestures' && (
        <ul className="camera-hud-gestures">
          {Object.entries(GESTURE_ACTIONS).map(([name, action]) => (
            <li key={name} className={camera.gesture === name ? 'on' : undefined}>{action.label}</li>
          ))}
        </ul>
      )}

      {note && <p className="camera-hud-note">{note}</p>}

      {live && <p className="camera-hud-note quiet">Read on this device. Nothing is recorded or sent anywhere.</p>}
    </aside>
  )
}
