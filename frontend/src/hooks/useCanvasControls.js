import { SHAPES } from '../components/whiteboard/objects'
import { useCanvasGestures } from './useCanvasGestures'
import { useCanvasKeys } from './useCanvasKeys'

const ARROWS = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }

const keyAt = target => (target.hasAttribute?.('data-key') ? target.getAttribute('data-key') : null)

/** Connects the keyboard and the pointer to the canvas model. */
export function useCanvasControls({ rootRef, stageRef, model, canEdit }) {
  const {
    objects, selection, setSelection, selected, tool, pickTool, arrowFrom, setArrowFrom,
    editor, shapeEditor, viewport, nudger, several, setSeveral,
  } = model

  /** What a key acts on: the selection, or else the focused object. */
  const targets = target => {
    const key = target.closest?.('[data-key]')?.getAttribute('data-key')
    return key && !selection.has(key) ? [key] : selected
  }

  const escape = () => {
    if (gestures.cancel()) return true
    if (tool !== 'select' || arrowFrom) pickTool('select')
    else if (shapeEditor.draft) shapeEditor.commit()
    else if (editor.draft) editor.close()
    else if (several) setSeveral(false)
    else if (selection.size > 0) setSelection(new Set())
    else model.requestClose()
    return true
  }

  const arrow = e => {
    // Nothing moves under a hand that is already moving something.
    if (gestures.isActive()) return true
    const [x, y] = ARROWS[e.key.toLowerCase()]
    const step = e.shiftKey ? 10 : 1
    const moving = canEdit ? targets(e.target).map(k => objects.get(k)).filter(Boolean) : []
    if (moving.length === 0) {
      // On a button, the arrows are not for the canvas.
      if (e.target !== stageRef.current) return false
      viewport.panBy(-x * step * 20, -y * step * 20)
    } else if (!e.altKey) nudger.nudge(moving, x * step, y * step, false)
    else if (moving.length === 1 && moving[0].type === 'shape') nudger.nudge(moving, x * step, y * step, true)
    // Used even when nothing resizes: the browser takes Alt + Left as Back.
    return true
  }

  const enter = target => {
    const key = keyAt(target)
    const onSurface = target === stageRef.current || objects.get(key)?.kind === 'BOX'
    if (canEdit && SHAPES[tool] && onSurface) {
      model.place(null)
      return true
    }
    if (!key) return false
    if (tool === 'arrow' && canEdit && objects.has(key)) {
      if (arrowFrom && arrowFrom !== key) model.connect(arrowFrom, key)
      else setArrowFrom(key)
      return true
    }
    return model.activate(key)
  }

  const space = target => {
    const key = keyAt(target)
    if (!key) return false
    const next = new Set(selection)
    if (!next.delete(key)) next.add(key)
    setSelection(next)
    return true
  }

  const isBlocked = model.card !== null || model.isPicking || model.details !== null
  const spaceRef = useCanvasKeys(rootRef, stageRef, isBlocked, {
    escape,
    arrow,
    enter,
    space,
    undo: () => { if (canEdit) model.undo(); return canEdit },
    redo: () => { if (canEdit) model.redo(); return canEdit },
    selectAll: () => {
      if (canEdit) setSelection(new Set([...objects.keys(), ...model.arrowKeys]))
      return canEdit
    },
    remove: target => {
      const keys = targets(target)
      if (!canEdit || keys.length === 0) return false
      model.remove(keys)
      return true
    },
  })

  const gestures = useCanvasGestures({
    viewport, objects, canEdit, selection, setSelection, spaceRef, tool, arrowFrom, setArrowFrom,
    setPreview: model.setPreview,
    setArrowTo: model.setArrowTo,
    setMarquee: model.setMarquee,
    onMove: model.actions.move,
    onPlace: model.place,
    onConnect: model.connect,
    onActivate: model.activate,
    several,
  })

  return {
    ...gestures.handlers,
    onPointerDown: e => {
      nudger.flush()
      gestures.handlers.onPointerDown(e)
    },
  }
}
