import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '../shell/icons'
import './guide.css'

const RING_GAP = 6      // between the target and the ring around it
const ARROW_ROOM = 54   // between the ring and the card, where the arrow bounces
const ARROW_SIZE = 30
const EDGE = 12         // the card never gets closer to the window's edge

const FOCUSABLE = 'button:not([disabled])'

const clamp = (value, min, max) => Math.max(min, Math.min(value, max))

/**
 * Scrolls only the page's own scroller. scrollIntoView would also scroll
 * the shell around it and shunt the page off-screen.
 */
function bringIntoView(target) {
  const scroller = target.closest('.app-scroll')
  if (!scroller) return
  const t = target.getBoundingClientRect()
  const s = scroller.getBoundingClientRect()
  scroller.scrollTop += t.top + t.height / 2 - (s.top + s.height / 2)
}

/** Where the ring, arrow and card go; null when there is nothing to point at. */
function layout(target, card) {
  const t = target?.getBoundingClientRect()
  if (!t || !card) return null
  const height = card.offsetHeight
  const width = card.offsetWidth
  const centre = t.left + t.width / 2
  const isBelow = t.bottom + ARROW_ROOM + height + EDGE <= window.innerHeight
    || t.top < window.innerHeight - t.bottom
  const top = isBelow ? t.bottom + ARROW_ROOM : t.top - ARROW_ROOM - height
  return {
    ring: { left: t.left - RING_GAP, top: t.top - RING_GAP, width: t.width + 2 * RING_GAP, height: t.height + 2 * RING_GAP },
    arrow: { left: centre, top: isBelow ? t.bottom + RING_GAP + 4 : t.top - RING_GAP - 4 - ARROW_SIZE },
    card: {
      left: clamp(centre - width / 2, EDGE, Math.max(EDGE, window.innerWidth - width - EDGE)),
      top: clamp(top, EDGE, Math.max(EDGE, window.innerHeight - height - EDGE)),
    },
    isBelow,
  }
}

/** A copy of the card, carried by a hand to the column beside it, on a loop. */
function DragDemo({ target, ring }) {
  const column = target.closest('.brd-col')
  const isToTheRight = column?.nextElementSibling?.matches('.brd-col') ?? true
  const step = (column?.offsetWidth ?? ring.width) + 12
  return (
    <div
      className="gd-drag"
      data-testid="guide-drag"
      aria-hidden="true"
      style={{ ...ring, '--dx': `${isToTheRight ? step : -step}px` }}
    >
      <span className="gd-drag-title">{target.querySelector('.brd-card-title')?.textContent}</span>
      <Icon
        size={26}
        stroke={1.5}
        className="gd-hand"
        paths={['M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V12m0-1a1.5 1.5 0 0 1 3 0v1.5m0-.5a1.5 1.5 0 0 1 3 0V16a6 6 0 0 1-6 6h-1.6a6 6 0 0 1-4.7-2.3L4.4 15.5a1.5 1.5 0 0 1 2.3-1.9L8 15']}
      />
    </div>
  )
}

/**
 * The first-time guide: dims the page and walks through the real controls
 * one at a time, with a ring round each, an arrow, and a card beside it.
 *
 * It follows its target every frame, since the page behind can still be
 * animating or loading. The page cannot be clicked while it is open; Skip,
 * Escape and the last button close it.
 *
 * @param {Array<{target: string, title: string, body: string, note?: string, demo?: 'drag'}>} steps
 *   `target` is a selector. When nothing matches, the card is centred.
 * @param {string} [doneLabel] the last step's button
 * @param {Function} onClose   called on skip and on finish
 * @param {Function} [onDone]  called after onClose, only when finished
 */
export default function GuideTour({ steps, doneLabel = 'Got it', onClose, onDone }) {
  const [index, setIndex] = useState(0)
  const [place, setPlace] = useState(null)
  const cardRef = useRef(null)
  const nextRef = useRef(null)
  const step = steps[index]
  const isLast = index === steps.length - 1
  const target = document.querySelector(step.target)

  const measure = useCallback(() => {
    const next = layout(document.querySelector(step.target), cardRef.current)
    setPlace(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
  }, [step.target])

  useLayoutEffect(() => {
    const el = document.querySelector(step.target)
    if (el) bringIntoView(el)
    measure()
    nextRef.current?.focus({ preventScroll: true })
    let frame = requestAnimationFrame(function follow() {
      measure()
      frame = requestAnimationFrame(follow)
    })
    return () => cancelAnimationFrame(frame)
  }, [step.target, measure])

  // Focus goes back where it was, for keyboard users.
  useEffect(() => {
    const opener = document.activeElement
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }) }
  }, [])

  const back = () => setIndex(i => Math.max(0, i - 1))
  const next = () => {
    if (!isLast) return setIndex(index + 1)
    onClose()
    onDone?.()
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowRight' && !isLast) next()
    else if (e.key === 'ArrowLeft') back()
    else if (e.key === 'Tab') {
      const items = [...cardRef.current.querySelectorAll(FOCUSABLE)]
      const edge = e.shiftKey ? items[0] : items.at(-1)
      if (document.activeElement !== edge) return
      e.preventDefault()
      ;(e.shiftKey ? items.at(-1) : items[0]).focus()
    }
  }

  // On the window, so Escape works even if focus has left the card.
  useEffect(() => {
    const onEscape = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [onClose])

  return createPortal(
    <div className="gd" onMouseDown={e => { if (!cardRef.current?.contains(e.target)) e.preventDefault() }}>
      {place ? (
        <>
          <div className="gd-ring" style={place.ring} aria-hidden="true" />
          {step.demo === 'drag' && target && <DragDemo target={target} ring={place.ring} />}
          <svg
            key={index}
            className={`gd-arrow${place.isBelow ? '' : ' is-down'}`}
            style={place.arrow}
            width="24" height={ARROW_SIZE} viewBox="0 0 24 30" aria-hidden="true"
          >
            <path d="M12 28V4M4 12l8-9 8 9" />
          </svg>
        </>
      ) : <div className="gd-scrim" aria-hidden="true" />}

      <div
        ref={cardRef}
        className={`gd-card${place ? '' : ' is-centred'}`}
        style={place?.card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="guide-title"
        aria-describedby="guide-body"
        onKeyDown={onKeyDown}
      >
        <div aria-live="polite">
          <h2 className="gd-title" id="guide-title">{step.title}</h2>
          <div className="gd-body" id="guide-body">
            <p>{step.body}</p>
            {step.note && <p className="gd-note">{step.note}</p>}
          </div>
        </div>
        <div className="gd-foot">
          {steps.length > 1 && (
            <span className="gd-dots" role="img" aria-label={`Step ${index + 1} of ${steps.length}`}>
              {steps.map((s, i) => <i key={s.target} className={i === index ? 'is-on' : ''} />)}
            </span>
          )}
          <span className="gd-actions">
            {!isLast && <button type="button" className="ui-btn is-ghost" onClick={onClose}>Skip</button>}
            {index > 0 && <button type="button" className="ui-btn" onClick={back}>Back</button>}
            <button type="button" className="ui-btn is-primary" ref={nextRef} onClick={next}>
              {isLast ? doneLabel : 'Next'}
            </button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
