import React from 'react'

/** The two lines of one arrow: a wide unseen one to hit, and the drawn one. */
export default function ArrowLines({ ends, marker }) {
  return (
    <>
      <line className="wb-arrow-hit" {...ends} />
      <line className="wb-arrow-line" {...ends} markerEnd={`url(#${marker})`} />
    </>
  )
}
