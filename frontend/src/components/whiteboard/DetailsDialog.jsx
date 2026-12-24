import React from 'react'
import Modal from '../ui/Modal'

const KINDS = { TASK: 'Task', NOTE: 'Note', TEXT: 'Text', BOX: 'Box' }

/** A task, note or box read in full. Nothing can be changed here. */
export default function DetailsDialog({ object, onClose }) {
  const isTask = object.kind === 'TASK'
  const text = isTask ? object.data.description : object.data.text
  return (
    <Modal
      title={`${KINDS[object.kind]} details`}
      onClose={onClose}
      footer={<button type="button" className="ui-btn" onClick={onClose}>Close details</button>}
    >
      {isTask && <p className="wb-details-name">{object.data.name}</p>}
      <p className="wb-details-text">{text || (isTask ? 'No description.' : 'Nothing written.')}</p>
    </Modal>
  )
}
