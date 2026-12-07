/* global describe, beforeEach, it, expect, jest */

const express = require('express')
const request = require('supertest')
const { PassThrough, Readable } = require('stream')

jest.mock('../../server/services/community-service', () => ({
  getAttachment: jest.fn()
}))

const { getAttachment } = require('../../server/services/community-service')
const createAttachmentsRouter = require('../../server/routes/attachments')

describe('attachments route auditing', () => {
  const auditEvents = []
  const action = 'DOWNLOAD_BREACH_ATTACHMENT'
  const url = '/attachments/D985513/documents/document-1/report.pdf'

  const auditOperation = async (auditAction, event, operation, getFailureReason = () => undefined) => {
    auditEvents.push({ ...event, what: `${auditAction}_ATTEMPT` })

    try {
      const result = await operation()
      const failureReason = getFailureReason(result)

      auditEvents.push({
        ...event,
        what: `${auditAction}_${failureReason ? 'FAILURE' : 'SUCCESS'}`,
        details: failureReason
          ? { ...event.details, failureReason }
          : event.details
      })

      return result
    } catch (error) {
      auditEvents.push({
        ...event,
        what: `${auditAction}_FAILURE`,
        details: {
          ...event.details,
          failureReason: error.auditFailureReason || 'Unable to complete operation'
        }
      })

      throw error
    }
  }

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

  beforeEach(() => {
    auditEvents.length = 0
    getAttachment.mockReset()
  })

  it('audits success after the attachment is sent', async () => {
    const content = Buffer.from('attachment contents')
    getAttachment.mockResolvedValue({ data: Readable.from([content]) })

    const response = await request(createApp()).get(url)

    expect(response.status).toBe(200)
    expect(response.headers['content-disposition']).toContain('report.pdf')
    expect(response.body).toEqual(content)
    expect(auditEvents).toEqual([
      expectedAttempt,
      { ...expectedAttempt, what: `${action}_SUCCESS` }
    ])
  })

  it('audits failure when no attachment is returned and preserves the 404 response', async () => {
    getAttachment.mockResolvedValue(undefined)

    const response = await request(createApp()).get(url)

    expect(response.status).toBe(404)
    expect(auditEvents).toEqual([
      expectedAttempt,
      {
        ...expectedAttempt,
        what: `${action}_FAILURE`,
        details: {
          documentId: 'document-1',
          failureReason: 'An error occurred when attempting to load attachment'
        }
      }
    ])
  })

  it('audits failure when the source stream closes before ending', async () => {
    const stream = new PassThrough()

    getAttachment.mockImplementation(async () => {
      setImmediate(() => stream.destroy())
      return { data: stream }
    })

    const response = await request(createApp()).get(url)

    expect(response.status).toBe(500)
    expect(auditEvents).toEqual([
      expectedAttempt,
      {
        ...expectedAttempt,
        what: `${action}_FAILURE`,
        details: {
          documentId: 'document-1',
          failureReason: 'Unable to complete operation'
        }
      }
    ])
  })
})
