import { useMemo, useRef, useState } from 'react'
import { findCard } from '../components/whiteboard/cards'
import { buildArrows, buildObjects, inDrawOrder } from '../components/whiteboard/objects'
import { useCanvasActions } from './useCanvasActions'
import { useCanvasMessage } from './useCanvasMessage'
import { useNudge } from './useNudge'
import { useRefocus } from './useRefocus'
import { useShapeEditor } from './useShapeEditor'
import { useTaskEditor } from './useTaskEditor'
import { useViewport } from './useViewport'

/**
 * Everything the open canvas knows: what is on it, what is selected, the
 * tool in hand, the open editors and card, and the things a person can do.
 */
export function useCanvasModel({
  rootRef, stageRef, whiteboard, board, canEdit, onPushed, onReloadBoard, onClose,
}) {
  const [preview, setPreview] = useState(() => new Map())
  const [selection, setSelection] = useState(() => new Set())
  const [tool, setTool] = useState('select')
  const [arrowFrom, setArrowFrom] = useState(null)
  const [arrowTo, setArrowTo] = useState(null)
  const [marquee, setMarquee] = useState(null)
  const [card, setCard] = useState(null)
  const [isPicking, setPicking] = useState(false)
  const [several, setSeveral] = useState(false)
  const [details, setDetails] = useState(null)
  const closing = useRef(false)
  const message = useCanvasMessage(whiteboard.items)
  const { refocus, elementOf } = useRefocus(rootRef)

  const editor = useTaskEditor(
    whiteboard.items,
    (base, changes) => actions.editTask(base, changes),
    id => refocus([`[data-edit="${id}"]`, '.wb-stage'], rootRef.current?.querySelector('.wb-form')),
  )
  const shapeEditor = useShapeEditor(
    whiteboard.shapes,
    (base, changes) => actions.editShape(base, changes),
    key => refocus([`[data-key="${key}"]`, '.wb-stage'], elementOf(key)),
  )

  const { items, shapes } = whiteboard
  const taskHeld = editor.held
  const shapeHeld = shapeEditor.held
  const objects = useMemo(
    () => buildObjects({ items, shapes }, preview, [taskHeld, shapeHeld]),
    // What is held only changes with the draft it came from, not every render.
    [items, shapes, preview, editor.draft?.base, shapeEditor.draft?.base], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const arrows = useMemo(() => buildArrows(whiteboard.arrows, objects), [whiteboard.arrows, objects])
  const arrowKeys = useMemo(() => new Set(arrows.map(a => a.key)), [arrows])
  const selected = [...selection].filter(key => objects.has(key) || arrowKeys.has(key))

  const viewport = useViewport(rootRef, stageRef, inDrawOrder(objects))
  const actions = useCanvasActions({
    whiteboard, message, objects, centre: viewport.centre, onPushed,
    onReplayed: keys => setSelection(new Set(keys)),
  })
  const nudger = useNudge(setPreview, actions.move)

  // Through a ref, so the history sees the board as it is after a save.
  const latestActions = useRef(actions)
  latestActions.current = actions
  /** What is still being saved is on screen before history is touched. */
  const replay = async (side) => {
    if (nudger.isPending() || latestActions.current.isWriting()) {
      await nudger.flush()
      await latestActions.current.written()
      await new Promise(resolve => setTimeout(resolve))
    }
    await latestActions.current[side]()
  }

  const pickTool = next => {
    setTool(next)
    setArrowFrom(null)
    if (next !== 'select') setSeveral(false)
  }

  const toggleSeveral = () => {
    if (!several) pickTool('select')
    setSeveral(!several)
  }

  /** Places what the tool in hand makes, at `point` or at a free spot. */
  const place = async (point) => {
    const chosen = tool
    pickTool('select')
    const shape = await actions.createShape(chosen, point)
    if (!shape) return
    setSelection(new Set([`shape:${shape.id}`]))
    // Typing starts at once, unless the person has moved on to typing elsewhere.
    if (chosen !== 'box' && !document.activeElement?.matches('input, textarea')) openShape(shape)
  }

  const openShape = shape => {
    viewport.readAt(shape)
    shapeEditor.open(shape)
  }

  const connect = (from, to) => {
    pickTool('select')
    actions.connect(from, to)
  }

  const openCard = async (key) => {
    const { cardId } = objects.get(key).data.card
    const found = findCard(board, cardId) ?? findCard(await onReloadBoard?.(), cardId)
    if (found) setCard(found)
    else message.fail(null, 'Could not open that card. It may have been deleted.')
  }

  /** Double tap or Enter: type in a shape, open a card, edit a task; to read, for a viewer. */
  const activate = (key) => {
    const object = objects.get(key)
    if (!object) return false
    if (object.data.card) openCard(key)
    else if (!canEdit) setDetails(key)
    else if (object.type === 'shape') openShape(object.data)
    else if (!editor.isDirty) editor.open(object.data)
    return true
  }

  /** Closes the canvas, unless that would lose something typed. */
  const requestClose = async () => {
    if (closing.current) return
    closing.current = true
    try {
      if (editor.draft) {
        if (editor.draft.saving) {
          if (!await editor.submit()) return
        } else if (editor.isDirty && !window.confirm('Discard your changes to this task?')) return
      }
      if (shapeEditor.draft) {
        if (shapeEditor.isGone) {
          if (shapeEditor.isDirty && !window.confirm('Discard what you typed?')) return
        } else if (!await shapeEditor.submit()) return
      }
      onClose()
    } finally {
      closing.current = false
    }
  }

  /** Deletes, then puts focus on the next task, or the add box. */
  const remove = async (keys) => {
    nudger.flush()
    // What is about to go takes its open editor with it.
    if (keys.includes(editor.key)) editor.close()
    if (keys.includes(shapeEditor.key)) shapeEditor.close()
    const tasks = inDrawOrder(objects).filter(o => o.kind === 'TASK').map(o => o.key)
    const at = tasks.indexOf(keys[0])
    const neighbour = [...tasks.slice(at + 1), ...tasks.slice(0, Math.max(at, 0)).reverse()]
      .find(key => !keys.includes(key))
    const from = elementOf(keys[0])
    if (!await actions.remove(keys)) return
    setSelection(new Set())
    refocus([...(neighbour ? [`[data-key="${neighbour}"]`] : []), '.wb-add-input', '.wb-stage'], from)
  }

  const push = async (item) => {
    const from = elementOf(`item:${item.id}`)
    if (await actions.push(item)) refocus([`[data-key="item:${item.id}"]`], from)
  }

  const clearFinished = async (e) => {
    const button = e.currentTarget
    if (await actions.clearFinished()) refocus(['.wb-add-input', '.wb-stage'], button)
  }

  return {
    objects, arrows, arrowKeys, selected, selection, setSelection, setPreview,
    tool, pickTool, arrowFrom, setArrowFrom, arrowTo, setArrowTo, marquee, setMarquee,
    card, setCard, isPicking, setPicking, details, setDetails, several, setSeveral, toggleSeveral, requestClose,
    message, editor, shapeEditor, viewport, actions, nudger,
    undo: () => replay('undo'),
    redo: () => replay('redo'),
    canUndo: actions.canUndo || nudger.isPending(),
    canRedo: actions.canRedo,
    place, connect, openCard, activate, remove, push, clearFinished,
  }
}
