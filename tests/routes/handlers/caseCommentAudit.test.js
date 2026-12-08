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
const createAdd = require('../../../server/routes/handlers/getAddCommentRequestHandler')
const createEdit = require('../../../server/routes/handlers/getUpdateCommentRequestHandler')
const createDelete = require('../../../server/routes/handlers/getDeleteCaseCommentHandler')
const createSaveDraft = require('../../../server/routes/handlers/getAutoSaveCaseCommentHandler')
const createCancelDraft = require('../../../server/routes/handlers/getCancelCaseCommentDraftHandler')
const logger = require('../../../server/log')

describe('case comment auditing', () => {
  const options = { logOnError: true, throwOnError: false }
  const redirect = '/B007/hearing/hearing-1/defendant/defendant-1/summary#caseComments'
  let req
  let res
  let services

  const expectEvents = (action, outcome, extraDetails = {}, failureReason) => {
    const event = {
      who: 'test-user',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-1',
      details: {
        hearingId: 'hearing-1',
        defendantId: 'defendant-1',
        caseId: 'case-1',
        ...extraDetails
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
      params: { courtCode: 'B007', hearingId: 'hearing-1', defendantId: 'defendant-1', caseId: 'case-1', commentId: 'comment-1' },
      body: { caseId: 'case-1', commentId: 'comment-1', comment: 'private comment' },
      session: {}
    }
    res = {
      locals: { user: { username: 'test-user', name: 'Test User' } },
      redirect: jest.fn(),
      send: jest.fn(),
      sendStatus: jest.fn()
    }
    services = {
      auditOperation,
      addCaseComment: jest.fn().mockResolvedValue(),
      updateCaseComment: jest.fn().mockResolvedValue(),
      deleteCaseComment: jest.fn().mockResolvedValue(),
      saveDraftCaseComment: jest.fn().mockResolvedValue({ status: 200, data: 'saved' }),
      deleteCaseCommentDraft: jest.fn().mockResolvedValue()
    }
  })

  const actions = [
    { create: createAdd, service: 'addCaseComment', action: 'CREATE_CASE_COMMENT', args: ['case-1', 'defendant-1', 'private comment', 'Test User'] },
    { create: createEdit, service: 'updateCaseComment', action: 'EDIT_CASE_COMMENT', args: ['case-1', 'defendant-1', 'comment-1', 'private comment', 'Test User'], details: { commentId: 'comment-1' } },
    { create: createDelete, service: 'deleteCaseComment', action: 'DELETE_CASE_COMMENT', args: ['case-1', 'defendant-1', 'comment-1'], details: { commentId: 'comment-1' } },
    { create: createSaveDraft, service: 'saveDraftCaseComment', action: 'EDIT_CASE_COMMENT_DRAFT', args: ['case-1', 'defendant-1', 'private comment', 'Test User'], draft: true },
    { create: createCancelDraft, service: 'deleteCaseCommentDraft', action: 'DELETE_CASE_COMMENT_DRAFT', args: ['case-1', 'defendant-1'] }
  ]

  it.each(actions)('audits $action success and preserves the response', async ({ create, service, action, args, details, draft }) => {
    await create(services)(req, res)

    expect(services[service]).toHaveBeenCalledWith(...args)
    expectEvents(action, 'SUCCESS', details)
    if (draft) {
      expect(res.send).toHaveBeenCalledWith('saved', 200)
    } else if (action === 'DELETE_CASE_COMMENT') {
      expect(req.session.deleteCommentSuccess).toBe('case-1')
      expect(res.redirect).toHaveBeenCalledWith(302, redirect)
    } else {
      expect(res.redirect).toHaveBeenCalledWith(redirect)
    }
    if (action === 'CREATE_CASE_COMMENT') {
      expect(services.deleteCaseCommentDraft).toHaveBeenCalledWith('case-1', 'defendant-1')
    }
  })

  it.each(actions)('audits and propagates $action service errors', async ({ create, service, action, details }) => {
    const error = new Error('Service failed')
    services[service].mockRejectedValue(error)

    await expect(create(services)(req, res)).rejects.toBe(error)
    expectEvents(action, 'FAILURE', details, 'Unable to complete operation')
    expect(res.redirect).not.toHaveBeenCalled()
    expect(res.send).not.toHaveBeenCalled()
  })

  it('audits an empty create as failure and preserves the blank error', async () => {
    req.body.comment = ''

    await createAdd(services)(req, res)

    expectEvents('CREATE_CASE_COMMENT', 'FAILURE', {}, 'Comment was empty')
    expect(services.addCaseComment).not.toHaveBeenCalled()
    expect(services.deleteCaseCommentDraft).not.toHaveBeenCalled()
    expect(req.session.caseCommentBlankError).toBe(true)
    expect(res.redirect).toHaveBeenCalledWith(redirect)
  })

  it('keeps creation successful in the audit when draft cleanup fails', async () => {
    const error = new Error('Cleanup failed')
    services.deleteCaseCommentDraft.mockRejectedValue(error)

    await expect(createAdd(services)(req, res)).rejects.toBe(error)
    expectEvents('CREATE_CASE_COMMENT', 'SUCCESS')
    expect(res.redirect).not.toHaveBeenCalled()
  })

  it.each([199, 400])('audits draft save status %i as failure and preserves the response', async status => {
    services.saveDraftCaseComment.mockResolvedValue({ status, data: 'error' })

    await createSaveDraft(services)(req, res)

    expectEvents('EDIT_CASE_COMMENT_DRAFT', 'FAILURE', {}, 'An error occurred when attempting to save comment draft')
    expect(logger.warn).toHaveBeenCalledWith('Error while saving comment draft', { status, response: 'error', caseId: 'case-1' })
    expect(res.send).toHaveBeenCalledWith('error', status)
  })

  it.each([200, 399])('audits draft save status %i as success', async status => {
    services.saveDraftCaseComment.mockResolvedValue({ status, data: 'saved' })

    await createSaveDraft(services)(req, res)

    expectEvents('EDIT_CASE_COMMENT_DRAFT', 'SUCCESS')
    expect(res.send).toHaveBeenCalledWith('saved', status)
  })

  it('does not audit an empty draft auto-save', async () => {
    req.body.comment = ''

    await createSaveDraft(services)(req, res)

    expect(mockLogAuditEvent).not.toHaveBeenCalled()
    expect(services.saveDraftCaseComment).not.toHaveBeenCalled()
    expect(res.sendStatus).toHaveBeenCalledWith(200)
  })
})
