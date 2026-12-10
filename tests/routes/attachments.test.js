/* global describe, beforeEach, it, expect, jest */

const express = require('express')
const request = require('supertest')
const { PassThrough, Readable } = require('stream')

const mockLogAuditEvent = jest.fn()

jest.mock('@ministryofjustice/hmpps-audit-client', () => ({
  AuditServiceFactory: {
    configureFromEnv: () => ({ logAuditEvent: mockLogAuditEvent })
  }
}))

jest.mock('../../server/services/community-service', () => ({
  getAttachment: jest.fn()
}))

const { getAttachment } = require('../../server/services/community-service')
const { auditOperation } = require('../../server/services/audit-service')
const createAttachmentsRouter = require('../../server/routes/attachments')

describe('attachments route auditing', () => {
  const action = 'DOWNLOAD_BREACH_ATTACHMENT'
  const url = '/attachments/D985513/documents/document-1/report.pdf'
  const options = { logOnError: true, throwOnError: false }

  const createApp = () => {
    const app = express()

    app.use((req, res, next) => {
      req.id = 'request-123'
      res.locals.user = { username: 'test-user' }
      next()
    })

    app.use('/attachments', createAttachmentsRouter({
      authenticationMiddleware: () => (req, res, next) => next(),
      auditOperation
    }))

    app.use((error, req, res, next) => {
      if (res.headersSent) return next(error)
      res.status(error.status || 500).send('error')
    })

    app.use((req, res) => res.sendStatus(404))

    return app
  }

  const expectedAttempt = {
    who: 'test-user',
    what: `${action}_ATTEMPT`,
    subjectType: 'CRN',
    subjectId: 'D985513',
    correlationId: 'request-123',
    details: { documentId: 'document-1' }
  }

  let auditOutcome

  beforeEach(() => {
    getAttachment.mockReset()
    mockLogAuditEvent.mockReset()

    auditOutcome = new Promise(resolve => {
      mockLogAuditEvent.mockImplementation(async event => {
        if (event.what === `${action}_SUCCESS` || event.what === `${action}_FAILURE`) {
          resolve()
        }
      })
    })
  })

  it('audits success after the attachment is sent', async () => {
    const content = Buffer.from('attachment contents')
    getAttachment.mockResolvedValue({ data: Readable.from([content]) })

    const response = await request(createApp()).get(url)
    await auditOutcome

    expect(response.status).toBe(200)
    expect(response.headers['content-disposition']).toContain('report.pdf')
    expect(response.body).toEqual(content)
    expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, expectedAttempt, options)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
      ...expectedAttempt,
      what: `${action}_SUCCESS`
    }, options)
  })

  it('audits failure when no attachment is returned and preserves the 404 response', async () => {
    getAttachment.mockResolvedValue(undefined)

    const response = await request(createApp()).get(url)
    await auditOutcome

    expect(response.status).toBe(404)
    expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, expectedAttempt, options)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
      ...expectedAttempt,
      what: `${action}_FAILURE`,
      details: {
        documentId: 'document-1',
        failureReason: 'An error occurred when attempting to load attachment'
      }
    }, options)
  })

  it('audits failure when the source stream closes before ending', async () => {
    const stream = new PassThrough()

    getAttachment.mockImplementation(async () => {
      setImmediate(() => stream.destroy())
      return { data: stream }
    })

    const response = await request(createApp()).get(url)
    await auditOutcome

    expect(response.status).toBe(500)
    expect(response.headers['content-disposition']).toBeUndefined()
    expect(response.headers['content-type']).not.toContain('application/pdf')
    expect(response.text).toBe('error')
    expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, expectedAttempt, options)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
      ...expectedAttempt,
      what: `${action}_FAILURE`,
      details: {
        documentId: 'document-1',
        failureReason: 'Unable to complete operation'
      }
    }, options)
  })
})
