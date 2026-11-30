/* global describe, it, expect, jest, beforeEach */

const mockLogAuditEvent = jest.fn()

jest.mock('@ministryofjustice/hmpps-audit-client', () => ({
  AuditServiceFactory: {
    configureFromEnv: () => ({ logAuditEvent: mockLogAuditEvent })
  }
}))

jest.mock('../../server/log', () => ({ error: jest.fn() }))

const logger = require('../../server/log')
const { auditOperation } = require('../../server/services/audit-service')

describe('auditOperation', () => {
  const options = { logOnError: true, throwOnError: false }

  const createEvent = () => ({
    who: 'test-user',
    subjectType: 'NOT_APPLICABLE',
    correlationId: 'request-123',
    details: {
      courtCode: 'ABC',
      hearingId: 'hearing-1',
      defendantId: 'defendant-1'
    }
  })

  beforeEach(() => {
    mockLogAuditEvent.mockReset().mockResolvedValue()
    logger.error.mockClear()
  })

  it('records an attempt and success, adding the CRN when available', async () => {
    const event = createEvent()

    const result = await auditOperation('VIEW_CASE_SUMMARY', event, async () => {
      event.subjectType = 'CRN'
      event.subjectId = 'X123456'
      return 'rendered page'
    })

    expect(result).toBe('rendered page')
    expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, {
      who: 'test-user',
      what: 'VIEW_CASE_SUMMARY_ATTEMPT',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-123',
      details: event.details
    }, options)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
      who: 'test-user',
      what: 'VIEW_CASE_SUMMARY_SUCCESS',
      subjectType: 'CRN',
      subjectId: 'X123456',
      correlationId: 'request-123',
      details: event.details
    }, options)
  })

  it('records a failure reason when the case lookup fails', async () => {
    const event = createEvent()
    const error = new Error('Lookup failed')
    error.auditFailureReason = 'Case lookup failed'

    await expect(auditOperation('VIEW_CASE_SUMMARY', event, async () => {
      throw error
    })).rejects.toBe(error)

    expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, {
      ...event,
      what: 'VIEW_CASE_SUMMARY_ATTEMPT'
    }, options)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
      ...event,
      what: 'VIEW_CASE_SUMMARY_FAILURE',
      details: {
        ...event.details,
        failureReason: 'Case lookup failed'
      }
    }, options)
  })

  it('includes the CRN if failure occurs after it was loaded', async () => {
    const event = createEvent()

    await expect(auditOperation('VIEW_CASE_SUMMARY', event, async () => {
      event.subjectType = 'CRN'
      event.subjectId = 'X123456'
      throw new Error('Render failed')
    })).rejects.toThrow('Render failed')

    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
      ...event,
      what: 'VIEW_CASE_SUMMARY_FAILURE',
      details: {
        ...event.details,
        failureReason: 'Unable to complete operation'
      }
    }, options)
  })

  it('logs an unexpected audit error and continues the operation', async () => {
    const error = new Error('Audit error')
    mockLogAuditEvent.mockRejectedValue(error)

    await expect(auditOperation('VIEW_CASE_SUMMARY', createEvent(), async () => 'page'))
      .resolves.toBe('page')

    expect(logger.error).toHaveBeenCalledWith(error, 'Unexpected error sending audit event')
  })
})
