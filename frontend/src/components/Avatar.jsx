import React, { useState } from 'react'
import { colorFor, initials } from './shell/palette'

/**
 * A person as their picture, or as a coloured disc with their initials.
 *
 * The colour comes from the name, so the same person is the same colour
 * on every card, list and menu. `src` is an absolute picture URL; if it
 * fails to load the initials show instead. Styled by `.ui-avatar`.
 */
export default function Avatar({ name, src = null, size = 20, decorative = false }) {
  // Which `src` failed; cleared during render as soon as `src` changes.
  const [load, setLoad] = useState({ src, failed: false })
  if (load.src !== src) setLoad({ src, failed: false })
  if (!name) return null
  const showImage = Boolean(src) && !(load.src === src && load.failed)

  return (
    <span
      className="ui-avatar"
      style={{ '--c': colorFor(name), '--size': `${size}px` }}
      title={decorative ? undefined : name}
      aria-label={decorative ? undefined : name}
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : 'img'}
    >
      {showImage
        ? <img key={src} src={src} alt="" onError={() => setLoad({ src, failed: true })} />
        : initials(name)}
    </span>
  )
}
