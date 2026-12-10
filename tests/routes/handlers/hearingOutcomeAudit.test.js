/* global describe, beforeEach, afterEach, it, expect, jest */

const mockLogAuditEvent = jest.fn()

jest.mock('@ministryofjustice/hmpps-audit-client', () => ({
  AuditServiceFactory: {
    configureFromEnv: () => ({ logAuditEvent: mockLogAuditEvent })
  }
}))
jest.mock('../../../server/utils/analytics', () => jest.fn())

const moxios = require('moxios')
const { instance: axios } = require('../../../server/routes/middleware/authorisationMiddleware')
const { apis } = require('../../../server/config')
const { auditOperation } = require('../../../server/services/audit-service')
const { addHearingOutcome } = require('../../../server/services/case-service')
const createAdd = require('../../../server/routes/handlers/getAddHearingOutcomeHandler')
const createEdit = require('../../../server/routes/handlers/getEditHearingOutcomeHandler')

describe('hearing outcome auditing', () => {
  const outcomeUrl = `${apis.courtCaseService.url}/courts/B007/hearing/target-hearing/defendant/target-defendant/outcome`
  const flagUrl = `${apis.courtCaseService.url}/hearing/target-hearing/defendant/target-defendant`
  const options = { logOnError: true, throwOnError: false }
  const redirect = '/B007/hearing/current-hearing/defendant/current-defendant/summary'
  const actions = [
    { create: createAdd, action: 'CREATE_HEARING_OUTCOME', successFlag: 'addHearingOutcomeSuccess' },
    { create: createEdit, action: 'EDIT_HEARING_OUTCOME', successFlag: 'editHearingOutcomeSuccess' }
  ]
  let req
  let res

  const expectEvents = (action, outcome) => {
    const event = {
      who: 'test-user',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-1',
      details: {
        hearingId: 'current-hearing',
        defendantId: 'current-defendant',
        targetHearingId: 'target-hearing',
        targetDefendantId: 'target-defendant',
        hearingOutcomeType: 'REPORT_REQUESTED'
      }
    }
    expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, { ...event, what: `${action}_ATTEMPT` }, options)
    expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
      ...event,
      what: `${action}_${outcome}`,
      details: outcome === 'FAILURE'
        ? { ...event.details, failureReason: 'Unable to complete operation' }
        : event.details
    }, options)
  }

  beforeEach(() => {
    mockLogAuditEvent.mockReset().mockResolvedValue()
    moxios.install(axios)
    req = {
      id: 'request-1',
      params: { courtCode: 'B007', hearingId: 'current-hearing', defendantId: 'current-defendant' },
      body: { targetHearingId: 'target-hearing', targetDefendantId: 'target-defendant', hearingOutcomeType: 'REPORT_REQUESTED' },
      session: {}
    }
    res = { locals: { user: { username: 'test-user', uuid: 'user-1' } }, redirect: jest.fn() }
  })

  afterEach(() => {
    moxios.uninstall(axios)
    jest.useRealTimers()
    jest.restoreAllMocks()
  })

  it.each(actions)('audits $action success and preserves the response', async ({ create, action, successFlag }) => {
    moxios.stubRequest(outcomeUrl, { status: 200 })
    moxios.stubRequest(flagUrl, { status: 200 })

    await create({ addHearingOutcome, auditOperation })(req, res)

    expectEvents(action, 'SUCCESS')
    expect(moxios.requests.count()).toBe(2)
    expect(req.session[successFlag]).toBe(true)
    expect(res.redirect).toHaveBeenCalledWith(redirect)
  })

  it.each(actions)('audits $action failure when the save fails', async ({ create, action, successFlag }) => {
    moxios.stubRequest(outcomeUrl, { status: 500 })

    await expect(create({ addHearingOutcome, auditOperation })(req, res)).rejects.toThrow()

    expectEvents(action, 'FAILURE')
    expect(moxios.requests.count()).toBe(1)
    expect(req.session[successFlag]).toBeUndefined()
    expect(res.redirect).not.toHaveBeenCalled()
  })

  it.each(actions)('keeps $action successful in the audit if the flag update fails', async ({ create, action, successFlag }) => {
    jest.useFakeTimers()
    jest.spyOn(console, 'log').mockImplementation(() => {})
    moxios.stubRequest(outcomeUrl, { status: 200 })
    moxios.stubRequest(flagUrl, { status: 500 })

    const result = create({ addHearingOutcome, auditOperation })(req, res).then(() => null, error => error)
    await jest.runAllTimersAsync()
    const error = await result

    expect(error).toBeInstanceOf(Error)
    expectEvents(action, 'SUCCESS')
    expect(moxios.requests.count()).toBe(7)
    expect(req.session[successFlag]).toBeUndefined()
    expect(res.redirect).not.toHaveBeenCalled()
  })
})
