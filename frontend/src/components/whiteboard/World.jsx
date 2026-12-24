import React, { memo, useMemo } from 'react'
import Arrows from './Arrows'
import Shape from './Shape'
import TaskTile from './TaskTile'
import { layers, placeStyle } from './objects'

/**
 * Everything on the canvas, bottom first: boxes, arrows, notes and text,
 * tasks. None of its props change while the view is panned or zoomed, so
 * that only moves the transform around it.
 */
function World({ objects, arrows, arrowDraft, marquee, selection, selectedId, canEdit, editor, tiles }) {
  const { boxes, notes, tasks } = useMemo(() => layers(objects), [objects])
  const only = selection.size === 1

  const shape = object => (
    <Shape
      key={object.key}
      object={object}
      selected={selection.has(object.key)}
      selectedId={selectedId}
      resizable={canEdit && only && selection.has(object.key)}
      editor={editor?.key === object.key ? editor : null}
    />
  )

  return (
    <>
      {boxes.map(shape)}
      <Arrows arrows={arrows} selection={selection} canEdit={canEdit} draft={arrowDraft} />
      {notes.map(shape)}
      {tasks.map(object => (
        <TaskTile
          key={object.key}
          object={object}
          description={object.data.card ? tiles.descriptions.get(object.data.card.cardId) : object.data.description}
          canEdit={canEdit}
          selected={selection.has(object.key)}
          selectedId={selectedId}
          isPushing={tiles.pushing.has(object.id)}
          editBlockedId={tiles.editBlockedId}
          onPush={tiles.onPush}
          onEdit={tiles.onEdit}
          onDelete={tiles.onDelete}
          onOpen={tiles.onOpen}
        />
      ))}
      {marquee && <div className="wb-marquee" style={placeStyle(marquee)} aria-hidden="true" />}
    </>
  )
}

export default memo(World)
