import React, { useState } from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const updateName = vi.fn()
const uploadAvatar = vi.fn()
const removeAvatar = vi.fn()
const prepareAvatar = vi.fn()
vi.mock('../../../api/profileApi', async (importOriginal) => ({
  ...(await importOriginal()),
  updateName: (...a) => updateName(...a),
  uploadAvatar: (...a) => uploadAvatar(...a),
  removeAvatar: (...a) => removeAvatar(...a),
}))
vi.mock('../../../api/avatarImage', () => ({ prepareAvatar: (...a) => prepareAvatar(...a) }))

import EditProfileModal from '../EditProfileModal'
import { ProfileContext } from '../../../context/profileContext'
import { withProfile } from '../../../api/profileApi'

const DATA = 'data:image/jpeg;base64,AA=='
const BLOB = new Blob(['j'])
const profile = (name, avatarPath = null) => ({ userId: 3, name, email: 'ann@x.io', avatarPath })
const onClose = vi.fn()

function Harness({ initial }) {
  const [user, setUser] = useState(initial)
  const apply = p => setUser(u => withProfile(u, p))
  const value = { user, startProfileSave: () => ({ canSend: () => true, apply }) }
  return (
    <ProfileContext.Provider value={value}>
      <EditProfileModal onClose={onClose} />
    </ProfileContext.Provider>
  )
}

const open = (extra = {}) =>
  render(<Harness initial={{ userId: 3, name: 'Ann', email: 'ann@x.io', avatarUrl: null, ...extra }} />)
const nameField = () => screen.getByLabelText('Name')
const save = () => userEvent.click(screen.getByRole('button', { name: 'Save' }))
const pick = () => userEvent.upload(screen.getByLabelText('Picture file'), new File(['x'], 'a.png', { type: 'image/png' }))
const rename = async (text) => {
  await userEvent.clear(nameField())
  if (text) await userEvent.type(nameField(), text)
}
const preview = () => document.querySelector('.profile-preview img')

beforeEach(() => {
  vi.clearAllMocks()
  prepareAvatar.mockResolvedValue({ dataUrl: DATA, blob: BLOB })
  updateName.mockImplementation(async name => profile(name))
  uploadAvatar.mockResolvedValue(profile('Ann', '/avatars/new'))
  removeAvatar.mockResolvedValue(profile('Ann'))
})

describe('EditProfileModal', () => {
  test('shows the email read-only', () => {
    open()
    expect(screen.getByLabelText('Email')).toHaveValue('ann@x.io')
    expect(screen.getByLabelText('Email')).toHaveAttribute('readonly')
    expect(screen.getByText(/You sign in with this email/)).toBeInTheDocument()
  })

  test('previews a chosen picture and sends nothing until Save', async () => {
    open()
    await pick()
    expect(preview()).toHaveAttribute('src', DATA)
    expect(uploadAvatar).not.toHaveBeenCalled()
    await save()
    expect(uploadAvatar).toHaveBeenCalledWith(BLOB)
    expect(updateName).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  test('saves only a changed name, trimmed', async () => {
    open()
    await rename('  Annie  ')
    await save()
    expect(updateName).toHaveBeenCalledWith('Annie')
    expect(uploadAvatar).not.toHaveBeenCalled()
    expect(removeAvatar).not.toHaveBeenCalled()
  })

  test('saves nothing when nothing changed', async () => {
    open()
    await save()
    expect(updateName).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  test.each([
    ['   ', 'Enter a name.'],
    ['a'.repeat(51), 'Use 50 characters or fewer.'],
  ])('refuses the name %j', async (text, message) => {
    open()
    await rename(text)
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent(message)
    expect(updateName).not.toHaveBeenCalled()
  })

  test('counts code points, so 50 emoji are allowed', async () => {
    open()
    await rename('😀'.repeat(50))
    await save()
    expect(updateName).toHaveBeenCalled()
  })

  test('removes the picture on Save only', async () => {
    open({ avatarUrl: 'http://x/me' })
    await userEvent.click(screen.getByRole('button', { name: 'Remove picture' }))
    expect(preview()).toBeNull()
    expect(removeAvatar).not.toHaveBeenCalled()
    await save()
    expect(removeAvatar).toHaveBeenCalled()
  })

  test('keeps a saved name when the picture fails, and retries only the picture', async () => {
    uploadAvatar.mockRejectedValueOnce(new Error('Too many uploads. Try again later.'))
    open()
    await rename('Annie')
    await pick()
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('Picture not saved: Too many uploads. Try again later.')
    expect(onClose).not.toHaveBeenCalled()
    await save()
    expect(updateName).toHaveBeenCalledTimes(1)
    expect(uploadAvatar).toHaveBeenCalledTimes(2)
    expect(onClose).toHaveBeenCalled()
  })

  test('keeps a saved picture when the name fails, and retries only the name', async () => {
    updateName.mockRejectedValueOnce(new Error('That name has characters that are not allowed.'))
    open()
    await rename('Annie')
    await pick()
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('Name not saved: That name has characters')
    expect(preview().getAttribute('src')).toMatch(/\/avatars\/new$/)
    await save()
    expect(uploadAvatar).toHaveBeenCalledTimes(1)
    expect(updateName).toHaveBeenCalledTimes(2)
    expect(onClose).toHaveBeenCalled()
  })

  test('shows why a file could not be used', async () => {
    prepareAvatar.mockRejectedValue(new Error('Choose a JPEG or PNG file.'))
    open()
    await pick()
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a JPEG or PNG file.')
    expect(preview()).toBeNull()
  })

  // jsdom keeps focus on a disabled control; a browser drops it to <body>.
  const dropFocus = () => {
    screen.getByRole('dialog').focus()
    screen.getByRole('dialog').blur()
    expect(document.body).toHaveFocus()
  }
  const uploadButton = () => screen.getByRole('button', { name: 'Upload picture' })

  test('moves focus to Upload picture after Remove picture', async () => {
    open({ avatarUrl: 'http://x/me' })
    await userEvent.click(screen.getByRole('button', { name: 'Remove picture' }))
    expect(uploadButton()).toHaveFocus()
  })

  test('returns focus to Upload picture after a refused file', async () => {
    let refuse
    prepareAvatar.mockReturnValue(new Promise((_, reject) => { refuse = reject }))
    open()
    await pick()
    dropFocus()
    await act(async () => refuse(new Error('No good.')))
    expect(uploadButton()).toHaveFocus()
  })

  test.each([
    ['the Save button', () => save(), () => screen.getByRole('button', { name: 'Save' })],
    ['the name field', () => userEvent.type(nameField(), '{Enter}'), () => nameField()],
  ])('returns focus to %s after a failed save', async (_, submit, control) => {
    let fail
    updateName.mockReturnValue(new Promise((__, reject) => { fail = reject }))
    open()
    await rename('Annie')
    await submit()
    dropFocus()
    await act(async () => fail(new Error('Nope.')))
    expect(control()).toHaveFocus()
  })
})
