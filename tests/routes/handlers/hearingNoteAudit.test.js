/* global describe, beforeEach, it, expect, jest */

const mockLogAuditEvent = jest.fn()

jest.mock('@ministryofjustice/hmpps-audit-client', () => ({
  AuditServiceFactory: {
    configureFromEnv: () => ({ logAuditEvent: mockLogAuditEvent })
  }
}))
jest.mock('../../../server/utils/analytics', () => jest.fn())
jest.mock('../../../server/log', () => ({ error: jest.fn(), warn: jest.fn() }))

const { auditOperation } = require('../../../server/services/audit-service')
const createAdd = require('../../../server/routes/handlers/getAddHearingNoteRequestHandler')
const createEdit = require('../../../server/routes/handlers/getAutoSaveHearingNoteEditsHandler')
const createDelete = require('../../../server/routes/handlers/getDeleteHearingNoteHandler')
const createSaveDraft = require('../../../server/routes/handlers/getAutoSaveHearingNoteHandler')
const createCancelDraft = require('../../../server/routes/handlers/getCancelHearingNoteDraftHandler')

describe('hearing note auditing', () => {
  const options = { logOnError: true, throwOnError: false }
  const redirect = '/B007/hearing/current-hearing/defendant/defendant-1/summary'
  let req
  let res
  let services

  const expectEvents = (action, outcome, withNoteId, failureReason) => {
    const event = {
      who: 'test-user',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-1',
      details: {
        hearingId: 'current-hearing',
        defendantId: 'defendant-1',
        targetHearingId: 'target-hearing',
        ...(withNoteId ? { noteId: 'note-1' } : {})
      }
    }
    expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, { ...event, what: `${action}_ATTEMPT` }, options)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
      ...event,
      what: `${action}_${outcome}`,
      details: failureReason ? { ...event.details, failureReason } : event.details
    }, options)
  }

  beforeEach(() => {
    mockLogAuditEvent.mockReset().mockResolvedValue()
    req = {
      id: 'request-1',
      params: { courtCode: 'B007', hearingId: 'current-hearing', defendantId: 'defendant-1', targetHearingId: 'target-hearing' },
      body: { hearingId: 'target-hearing', targetHearingId: 'target-hearing', noteId: 'note-1', note: 'private note' },
      session: {}
    }
    res = { locals: { user: { username: 'test-user', name: 'Test User' } }, redirect: jest.fn(), send: jest.fn() }
    services = {
      auditOperation,
      addHearingNote: jest.fn().mockResolvedValue(),
      updateHearingNote: jest.fn().mockResolvedValue({ status: 200, data: 'saved' }),
      deleteHearingNote: jest.fn().mockResolvedValue(),
      saveDraftHearingNote: jest.fn().mockResolvedValue({ status: 200, data: 'saved' }),
      deleteHearingNoteDraft: jest.fn().mockResolvedValue()
    }
  })

  const actions = [
    { create: createAdd, service: 'addHearingNote', action: 'CREATE_HEARING_NOTE', args: ['target-hearing', 'private note', 'Test User', 'defendant-1'] },
    { create: createEdit, service: 'updateHearingNote', action: 'EDIT_HEARING_NOTE', args: ['target-hearing', 'private note', 'note-1', 'Test User', 'defendant-1'], withNoteId: true },
    { create: createDelete, service: 'deleteHearingNote', action: 'DELETE_HEARING_NOTE', args: ['target-hearing', 'note-1', 'defendant-1'], withNoteId: true },
    { create: createSaveDraft, service: 'saveDraftHearingNote', action: 'EDIT_HEARING_NOTE_DRAFT', args: ['target-hearing', 'private note', 'Test User', 'defendant-1'], draft: true },
    { create: createCancelDraft, service: 'deleteHearingNoteDraft', action: 'DELETE_HEARING_NOTE_DRAFT', args: ['target-hearing', 'defendant-1'] }
  ]

  it.each(actions)('audits $action success and preserves its response', async ({ create, service, action, args, withNoteId, draft }) => {
    await create(services)(req, res)

    expect(services[service]).toHaveBeenCalledWith(...args)
    expectEvents(action, 'SUCCESS', withNoteId)
    if (draft) {
      expect(res.send).toHaveBeenCalledWith('saved', 200)
    } else if (action === 'DELETE_HEARING_NOTE') {
      expect(req.session.deleteHearingNoteSuccess).toBe('target-hearing')
      expect(res.redirect).toHaveBeenCalledWith(302, redirect)
    } else {
      expect(res.redirect).toHaveBeenCalledWith(`${redirect}#case-progress-hearing-target-hearing`)
    }
    if (action === 'CREATE_HEARING_NOTE') {
      expect(services.deleteHearingNoteDraft).toHaveBeenCalledWith('target-hearing', 'defendant-1')
    }
  })

  it.each(actions)('audits and propagates $action errors', async ({ create, service, action, withNoteId }) => {
    const error = new Error('Service failed')
    services[service].mockRejectedValue(error)

    await expect(create(services)(req, res)).rejects.toBe(error)
    expectEvents(action, 'FAILURE', withNoteId, 'Unable to complete operation')
    expect(res.redirect).not.toHaveBeenCalled()
    expect(res.send).not.toHaveBeenCalled()
  })

  it('audits an empty create as failure and preserves the redirect', async () => {
    req.body.note = ''
    await createAdd(services)(req, res)
    expectEvents('CREATE_HEARING_NOTE', 'FAILURE', false, 'Note was empty')
    expect(services.addHearingNote).not.toHaveBeenCalled()
    expect(services.deleteHearingNoteDraft).not.toHaveBeenCalled()
    expect(res.redirect).toHaveBeenCalledWith(`${redirect}#case-progress-hearing-target-hearing`)
  })

  it('keeps creation successful when subsequent draft cleanup fails', async () => {
    const error = new Error('Cleanup failed')
    services.deleteHearingNoteDraft.mockRejectedValue(error)
    await expect(createAdd(services)(req, res)).rejects.toBe(error)
    expectEvents('CREATE_HEARING_NOTE', 'SUCCESS')
  })

  it.each([
    { create: createEdit, service: 'updateHearingNote', action: 'EDIT_HEARING_NOTE', reason: 'An error occurred when attempting to edit hearing note', withNoteId: true },
    { create: createSaveDraft, service: 'saveDraftHearingNote', action: 'EDIT_HEARING_NOTE_DRAFT', reason: 'An error occurred when attempting to save hearing note draft', draft: true }
  ])('audits $action error responses without changing the response', async ({ create, service, action, reason, withNoteId, draft }) => {
    services[service].mockResolvedValue({ status: 400, data: 'error' })
    await create(services)(req, res)
    expectEvents(action, 'FAILURE', withNoteId, reason)
    if (draft) expect(res.send).toHaveBeenCalledWith('error', 400)
    else expect(res.redirect).toHaveBeenCalledWith(`${redirect}#case-progress-hearing-target-hearing`)
  })

  it('continues saving and auditing an empty draft note', async () => {
    req.body.note = ''
    await createSaveDraft(services)(req, res)
    expect(services.saveDraftHearingNote).toHaveBeenCalledWith('target-hearing', '', 'Test User', 'defendant-1')
    expectEvents('EDIT_HEARING_NOTE_DRAFT', 'SUCCESS')
  })
})
