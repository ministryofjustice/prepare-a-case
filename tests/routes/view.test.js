/* global describe, beforeEach, afterEach, it, expect, jest, beforeAll, afterAll */
const request = require('supertest')
const mockDate = require('mockdate')
const caseService = require('../../server/services/case-service')
const communityService = require('../../server/services/community-service')
const helpers = require('../../server/routes/helpers')
const appSetup = require('../testUtils/appSetup')
const { authenticationMiddleware } = require('../testUtils/mockAuthentication')
const getOutcomeTypesListFilters = require('../../server/utils/getOutcomeTypesListFilters')
const userPreferenceService = require('../../server/services/user-preference-service')
const express = require('express')

const mockLogAuditEvent = jest.fn()

jest.mock('@ministryofjustice/hmpps-audit-client', () => ({
  AuditServiceFactory: {
    configureFromEnv: () => ({ logAuditEvent: mockLogAuditEvent })
  }
}))

const { auditOperation } = require('../../server/services/audit-service')

let roles
// This needs mocking early, before 'requiring' jwt-decode
jest.doMock('jwt-decode', () => jest.fn(() => ({ authorities: roles })))

const createRouter = require('../../server/routes/index')

const defaults = require('../../server/routes/middleware/defaults')
const healthcheck = require('../../server/routes/middleware/healthcheck')
const features = require('../../server/utils/features')

const auditedViewRoute = createRouter({
  authenticationMiddleware,
  auditOperation
})
const viewRoute = createRouter({
  authenticationMiddleware,
  auditOperation: (_action, _event, operation) => operation()
})

jest.mock('../../server/routes/middleware/healthcheck')
jest.mock('../../server/routes/helpers')
jest.mock('../../server/services/case-service')
jest.mock('../../server/services/community-service')
jest.mock('../../server/services/user-preference-service', () => ({
  getFilters: jest.fn().mockResolvedValue({}),
  setFilters: jest.fn()
}))

let app
let caseResponse = {}
let communityResponse = {}
let defaultFilters = []
let defaultSort = []

jest.mock('../../server/utils/getOutcomeTypesListFilters', () => {
  return jest.fn(() => ({
    id: 'outcomeType',
    label: 'Outcome type',
    items: [
      { label: 'Probation sentence', value: 'PROBATION_SENTENCE' },
      { label: 'Non-probation sentence', value: 'NON_PROBATION_SENTENCE' },
      { label: 'Report requested', value: 'REPORT_REQUESTED' }]
  }))
})

describe('Routes', () => {
  jest
    .spyOn(healthcheck, 'health')
    .mockImplementation(function (req, res, next) {
      return next()
    })

  jest
    .spyOn(defaults, 'defaults')
    .mockImplementation(function (req, res, next) {
      req.params.courtCode = 'B14LO'
      req.params.courtName = "Sheffield Magistrates' Court"
      req.params.courtRooms = 10
      return next()
    })

  jest.spyOn(caseService, 'getCaseList').mockImplementation(function () {
    return {
      cases: []
    }
  })

  jest.spyOn(caseService, 'getPagedCaseList').mockImplementation(function () {
    return {
      totalElements: 1,
      cases: []
    }
  })

  jest.spyOn(caseService, 'getOutcomesList').mockImplementation(function () {
    return {
      cases: [],
      filters: []
    }
  })

  jest.spyOn(caseService, 'getCase').mockImplementation(function () {
    return caseResponse
  })

  jest
    .spyOn(communityService, 'getProbationRecord')
    .mockImplementation(function () {
      return communityResponse
    })

  jest.spyOn(communityService, 'getConviction').mockImplementation(function () {
    return communityResponse
  })

  jest.spyOn(communityService, 'getDetails').mockImplementation(function () {
    return communityResponse
  })

  jest
    .spyOn(communityService, 'getProbationStatusDetails')
    .mockImplementation(function () {
      return communityResponse
    })

  jest
    .spyOn(communityService, 'getSentenceDetails')
    .mockImplementation(function () {
      return {
        attendances: []
      }
    })

  jest
    .spyOn(communityService, 'getBreachDetails')
    .mockImplementation(function () {
      return {
        conviction: {}
      }
    })

  jest
    .spyOn(communityService, 'getRiskDetails')
    .mockImplementation(function () {
      return {
        registrations: {}
      }
    })

  jest.spyOn(caseService, 'updateOffender').mockImplementation(function () {
    return {
      status: 200,
      data: {
        probationStatus: 'Current'
      }
    }
  })
  jest.spyOn(caseService, 'deleteOffender').mockImplementation(function () {
    return {
      status: 200
    }
  })

  jest.spyOn(helpers, 'getOrderTitle').mockImplementation(() => {
    return 'title'
  })

  jest.spyOn(helpers, 'prepareCourtRoomFilters').mockImplementation(() => {
    return []
  })

  jest.spyOn(helpers, 'getMatchedUrl').mockImplementation((matchType, matchDate, hearingId, defendantId, courtCode) => {
    return matchType === 'bulk'
      ? `${courtCode}/match/bulk/${matchDate}`
      : `${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary`
  })

  const createAuditTestApp = (render, session = {}) => {
    const testApp = express()

    testApp.use(express.urlencoded({ extended: false }))

    testApp.use((req, res, next) => {
      req.id = 'request-123'
      req.session = session
      req.flash = jest.fn()
      res.locals.user = { username: 'test-user' }
      if (render) res.render = render
      next()
    })

    testApp.use(auditedViewRoute)
    testApp.use((error, req, res, next) => {
      if (res.headersSent) return next(error)
      res.status(error.status || 500).send('error')
    })

    return testApp
  }

  let enabledHearingOutcomes

  beforeAll(async () => {
    enabledHearingOutcomes = features.hearingOutcomes.isEnabled
    features.hearingOutcomes.isEnabled = () => true
    caseService.getOutcomeTypes.mockReturnValue({
      types: [
        { label: 'Probation sentence', value: 'PROBATION_SENTENCE' },
        { label: 'Non-probation sentence', value: 'NON_PROBATION_SENTENCE' },
        { label: 'Report requested', value: 'REPORT_REQUESTED' },
        { label: 'Adjourned', value: 'ADJOURNED' },
        { label: 'Committed to Crown', value: 'COMMITTED_TO_CROWN' },
        { label: 'Crown plus PSR', value: 'CROWN_PLUS_PSR' },
        { label: 'No outcome', value: 'NO_OUTCOME' },
        { label: 'Other', value: 'OTHER' }
      ]
    })
  })

  afterAll(() => {
    enabledHearingOutcomes = features.hearingOutcomes.isEnabled = enabledHearingOutcomes
    jest.clearAllMocks()
  })

  beforeEach(async () => {
    userPreferenceService.getFilters.mockResolvedValue({})
    userPreferenceService.setFilters.mockResolvedValue()
    app = appSetup(viewRoute)
    defaultFilters = [await getOutcomeTypesListFilters()]
    defaultSort = [{ id: 'hearingDate', value: 'ASC' }]
  })

  afterEach(() => {
    jest.clearAllMocks()
    caseResponse = {}
  })

  it('default route should return status 302 as it should redirect to case list', () => {
    return request(app)
      .get('/')
      .then(response => {
        expect(response.statusCode).toEqual(302)
      })
  })

  it('should route to the cookie preference', () => {
    return request(app)
      .post('/cookie-preference/?page=1')
      .then(response => {
        expect(response.statusCode).toEqual(301)
      })
  })

  it('should remove trailing slash from route (and preserve any querystring) in order to permit the use of relative links', () => {
    return request(app)
      .get('/B14LO/cases/2020-11-12/?page=1')
      .then(response => {
        expect(response.statusCode).toEqual(301)
        expect(response.headers.location).toBe('/B14LO/cases/2020-11-12?page=1')
      })
  })

  it("case list route should display Monday's case list when viewing the empty case list on Sunday", async () => {
    mockDate.set('2020-11-15')
    const response = await request(app).get('/B14LO/cases')

    expect(caseService.getPagedCaseList).toHaveBeenCalledWith(
      'B14LO',
      '2020-11-16',
      {},
      undefined,
      undefined,
      20,
      true
    )

    mockDate.reset()
    return response
  })

  // WARN: this test is incomplete!
  it("empty case list route should show case list for today's date", async () => {
    mockDate.set('2020-11-12')
    const response = await request(app).get('/B14LO/cases')

    expect(caseService.getPagedCaseList).toHaveBeenCalledWith(
      'B14LO',
      '2020-11-12',
      {},
      undefined,
      undefined,
      20,
      true
    )

    mockDate.reset()
    return response
  })

  it('case list route should call the case service to fetch case list data', async () => {
    const response = await request(app).get('/B14LO/cases/2020-01-01')

    expect(caseService.getPagedCaseList).toHaveBeenCalledWith(
      'B14LO',
      '2020-01-01',
      {},
      false,
      undefined,
      20,
      true
    )

    return response
  })

  it('case list route should call the case service to fetch recently added case list data', async () => {
    const response = await request(app).get('/B14LO/cases/2020-01-01/added')

    expect(caseService.getPagedCaseList).toHaveBeenCalledWith(
      'B14LO',
      '2020-01-01',
      {},
      'added',
      undefined,
      20,
      true
    )

    return response
  })

  it('case list route should call the case service to fetch recently removed case list data', async () => {
    const response = await request(app).get('/B14LO/cases/2020-01-01/removed')

    expect(caseService.getPagedCaseList).toHaveBeenCalledWith(
      'B14LO',
      '2020-01-01',
      {},
      'removed',
      undefined,
      20,
      true
    )

    return response
  })

  it('case list route should redirect when filtering case list', async () => {
    return request(app)
      .post('/B14LO/cases/2020-01-01', {})
      .then(response => {
        expect(response.statusCode).toEqual(302)
      })
  })

  it('case summary details route should call the case service to fetch case data', async () => {
    const response = await request(app).get(
      '/B14LO/hearing/0fb0f325-ef18-4c0f-9e87-a6e916d9d1ec/defendant/8597a10b-d330-43e5-80c3-27ce3b46979f/summary'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      '0fb0f325-ef18-4c0f-9e87-a6e916d9d1ec',
      '8597a10b-d330-43e5-80c3-27ce3b46979f'
    )
    return response
  })

  it('case summary details route should redirect when viewing all previous orders', () => {
    return request(app)
      .post(
        '/B14LO/hearing/0fb0f325-ef18-4c0f-9e87-a6e916d9d1ec/defendant/8597a10b-d330-43e5-80c3-27ce3b46979f/record',
        {}
      )
      .then(response => {
        expect(response.statusCode).toEqual(302)
      })
  })

  it('case summary probation record route should call the case service to fetch case data', async () => {
    caseResponse = {
      probationStatus: 'Current',
      crn: 'D985513',
      multiAgencyPublicProtectionArrangementsOffence: true,
      seriousFurtherOffence: true
    }
    const response = await request(app).get(
      '/B14LO/hearing/0fb0f325-ef18-4c0f-9e87-a6e916d9d1ec/defendant/8597a10b-d330-43e5-80c3-27ce3b46979f/record'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      '0fb0f325-ef18-4c0f-9e87-a6e916d9d1ec',
      '8597a10b-d330-43e5-80c3-27ce3b46979f'
    )
    expect(communityService.getProbationRecord).toHaveBeenCalledWith(
      'D985513',
      true
    )
    expect(response.text).toContain('POSSIBLE MAPPA')
    expect(response.text).toContain('POSSIBLE SFO')
    return response
  })

  it('case summary get conviction route should call the case service to fetch data for a single conviction', async () => {
    caseResponse = {
      probationStatus: 'Current',
      crn: 'D985513'
    }
    const response = await request(app).get(
      '/B14LO/hearing/0fb0f325-ef18-4c0f-9e87-a6e916d9d1ec/defendant/8597a10b-d330-43e5-80c3-27ce3b46979f/record/1403337513'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      '0fb0f325-ef18-4c0f-9e87-a6e916d9d1ec',
      '8597a10b-d330-43e5-80c3-27ce3b46979f'
    )
    expect(communityService.getConviction).toHaveBeenCalledWith(
      'D985513',
      '1403337513'
    )
    return response
  })

  it('case summary attendance route should call the case service to fetch attendance data', async () => {
    caseResponse = {
      probationStatus: 'Current',
      crn: 'D985513'
    }
    communityResponse = {
      convictionId: 1403337513,
      active: true,
      sentence: {
        sentenceId: '12345678'
      }
    }
    const response = await request(app).get(
      '/B14LO/hearing/5d0d02d4-3e2b-4008-be56-4ab486bf7f50/defendant/cf6ce65e-48f9-4b62-9d39-67fbfe68e9fc/record/1403337513'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      '5d0d02d4-3e2b-4008-be56-4ab486bf7f50',
      'cf6ce65e-48f9-4b62-9d39-67fbfe68e9fc'
    )
    expect(communityService.getSentenceDetails).toHaveBeenCalledWith(
      'D985513',
      '1403337513'
    )
    return response
  })

  it('case summary attendance route should NOT call the case service to fetch attendance data if the order is inactive', async () => {
    caseResponse = {
      probationStatus: 'Current',
      crn: 'D985513'
    }
    communityResponse = {
      convictions: [
        {
          convictionId: 1403337513,
          active: false
        }
      ]
    }
    const response = await request(app).get(
      '/B14LO/hearing/5d0d02d4-3e2b-4008-be56-4ab486bf7f50/defendant/cf6ce65e-48f9-4b62-9d39-67fbfe68e9fc/record/1403337513'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      '5d0d02d4-3e2b-4008-be56-4ab486bf7f50',
      'cf6ce65e-48f9-4b62-9d39-67fbfe68e9fc'
    )
    expect(communityService.getSentenceDetails).not.toHaveBeenCalled()
    return response
  })

  it('case summary breach details route should call the case service to fetch breach data', async () => {
    caseResponse = {
      probationStatus: 'Current',
      crn: 'D985513'
    }
    communityResponse = {
      convictions: [
        {
          convictionId: 1403337513,
          breaches: [
            {
              breachId: 12345,
              description: 'Community Order/SSO Breach',
              started: '2014-12-30',
              status: 'In progress'
            },
            {
              breachId: 54321,
              description: 'Community Order/SSO Breach',
              started: '2014-12-26',
              status: 'Breach Summons Issued'
            }
          ]
        }
      ]
    }

    const response = await request(app).get(
      '/B14LO/hearing/5d0d02d4-3e2b-4008-be56-4ab486bf7f50/defendant/cf6ce65e-48f9-4b62-9d39-67fbfe68e9fc/record/1403337513/breach/12345'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      '5d0d02d4-3e2b-4008-be56-4ab486bf7f50',
      'cf6ce65e-48f9-4b62-9d39-67fbfe68e9fc'
    )
    expect(communityService.getProbationRecord).toHaveBeenCalledWith('D985513')
    expect(communityService.getBreachDetails).toHaveBeenCalledWith(
      'D985513',
      '1403337513',
      '12345'
    )
    return response
  })

  it('case summary risk registers route should call the case service to fetch risk data', async () => {
    caseResponse = {
      crn: 'D985513',
      multiAgencyPublicProtectionArrangementsOffence: true,
      seriousFurtherOffence: true
    }

    const response = await request(app).get(
      '/B14LO/hearing/f76f1dfe-c41e-4242-b5fa-865d7dd2ce57/defendant/062c670d-fdf6-441f-99e1-d2ce0c3a3846/risk'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      'f76f1dfe-c41e-4242-b5fa-865d7dd2ce57',
      '062c670d-fdf6-441f-99e1-d2ce0c3a3846'
    )
    expect(communityService.getRiskDetails).toHaveBeenCalledWith(
      'D985513',
      expect.any(Function)
    )
    expect(response.text).toContain('POSSIBLE MAPPA')
    expect(response.text).toContain('POSSIBLE SFO')
    return response
  })

  it('bulk matching route should call the case service to fetch case data', async () => {
    const response = await request(app).get('/B14LO/match/bulk/2020-01-01')
    expect(caseService.getCaseList).toHaveBeenCalledWith('B14LO', '2020-01-01')
    return response
  })

  it('defendant match selection screen should call the case service to fetch case data and match details data', async () => {
    const response = await request(app).get(
      '/B14LO/case/d9628cdd-c3a1-4113-80ba-ef3f8d18df9d/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/match/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730'
    )

    expect(caseService.getCase).toHaveBeenCalledWith(
      'fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e',
      '2e0afeb7-95d2-42f4-80e6-ccf96b282730'
    )
    expect(caseService.getMatchDetails).toHaveBeenCalledWith(
      '2e0afeb7-95d2-42f4-80e6-ccf96b282730'
    )
    return response
  })

  it('defendant match selection route should redirect when form error', () => {
    return request(app)
      .post(
        '/B14LO/case/d9628cdd-c3a1-4113-80ba-ef3f8d18df9d/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/match/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730',
        {}
      )
      .then(response => {
        expect(response.statusCode).toEqual(302)
      })
  })

  it('defendant match selection route should redirect when submitting confirmation', () => {
    return request(app)
      .post(
        '/B14LO/case/d9628cdd-c3a1-4113-80ba-ef3f8d18df9d/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/match/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730',
        { crn: 'V178657' }
      )
      .then(response => {
        expect(response.statusCode).toEqual(302)
      })
  })

  it('defendant confirm no match route should update the case data and redirect', async () => {
    const requestUrl =
      '/B14LO/case/d9628cdd-c3a1-4113-80ba-ef3f8d18df9d/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/match/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730/nomatch'
    const response = await request(app).get(requestUrl)
    expect(caseService.deleteOffender).toHaveBeenCalledWith(
      '2e0afeb7-95d2-42f4-80e6-ccf96b282730'
    )
    expect(response.header.location).toEqual(
      '/B14LO/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730/summary'
    )
    expect(response.statusCode).toEqual(302)
    return response
  })

  it('defendant manual match route should call the case service for case data', async () => {
    const response = await request(app).get(
      '/B14LO/case/d9628cdd-c3a1-4113-80ba-ef3f8d18df9d/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/match/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730/manual'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      'fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e',
      '2e0afeb7-95d2-42f4-80e6-ccf96b282730'
    )
    return response
  })

  it('defendant manual match route should redirect when submitting a valid CRN', () => {
    return request(app)
      .post(
        '/B14LO/case/d9628cdd-c3a1-4113-80ba-ef3f8d18df9d/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/match/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730/manual',
        { crn: 'V178657' }
      )
      .then(response => {
        expect(response.statusCode).toEqual(302)
      })
  })

  it('defendant manual match confirmation route should call the case service for case data', async () => {
    const response = await request(app).get(
      '/B14LO/case/d9628cdd-c3a1-4113-80ba-ef3f8d18df9d/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/match/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730/confirm/C178657'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      'fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e',
      '2e0afeb7-95d2-42f4-80e6-ccf96b282730'
    )
    expect(communityService.getDetails).toHaveBeenCalledWith('C178657')
    return response
  })

  it('defendant manual match confirm submission route should call case-service methods and redirect', () => {
    return request(app)
      .post(
        '/B14LO/case/d9628cdd-c3a1-4113-80ba-ef3f8d18df9d/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/match/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730/confirm',
        { crn: 'V178657' }
      )
      .then(response => {
        expect(caseService.updateOffender).toHaveBeenCalledWith(
          '2e0afeb7-95d2-42f4-80e6-ccf96b282730',
          expect.any(Object)
        )
        expect(response.header.location).toEqual(
          '/B14LO/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/defendant/2e0afeb7-95d2-42f4-80e6-ccf96b282730/summary'
        )
        expect(response.statusCode).toEqual(302)
      })
  })

  it('audits a successful NDelius record link', async () => {
    const url = '/B14LO/case/case-1/hearing/hearing-1/match/defendant/defendant-1/confirm'

    const response = await request(createAuditTestApp())
      .post(url)
      .type('form')
      .send({ crn: 'D541487' })

    expect(response.statusCode).toBe(302)
    expect(response.headers.location).toBe('/B14LO/hearing/hearing-1/defendant/defendant-1/summary')
    expect(caseService.updateOffender).toHaveBeenCalledWith('defendant-1', expect.any(Object))
    expect(mockLogAuditEvent.mock.calls.map(([event]) => event.what)).toEqual([
      'EDIT_NDELIUS_RECORD_LINK_ATTEMPT', 'EDIT_NDELIUS_RECORD_LINK_SUCCESS'
    ])
    expect(mockLogAuditEvent.mock.calls[0][0]).toMatchObject({
      who: 'test-user',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-123',
      details: {
        hearingId: 'hearing-1',
        defendantId: 'defendant-1',
        oldValue: undefined,
        newValue: 'D541487',
        linkAction: 'LINK'
      }
    })
  })

  it('audits a non-200 NDelius record link response as failure', async () => {
    const url = '/B14LO/case/case-1/hearing/hearing-1/match/defendant/defendant-1/confirm'
    caseService.updateOffender.mockResolvedValueOnce({ status: 204 })

    const response = await request(createAuditTestApp())
      .post(url)
      .type('form')
      .send({ crn: 'D541487' })

    expect(response.statusCode).toBe(302)
    expect(response.headers.location).toBe(url)
    expect(mockLogAuditEvent.mock.calls.map(([event]) => event.what)).toEqual([
      'EDIT_NDELIUS_RECORD_LINK_ATTEMPT', 'EDIT_NDELIUS_RECORD_LINK_FAILURE'
    ])
    expect(mockLogAuditEvent.mock.calls[1][0].details).toEqual({
      hearingId: 'hearing-1',
      defendantId: 'defendant-1',
      oldValue: undefined,
      newValue: 'D541487',
      linkAction: 'LINK',
      failureReason: 'An error occurred when attempting to link NDelius record'
    })
  })

  it('audits a thrown NDelius record link error as failure', async () => {
    const url = '/B14LO/case/case-1/hearing/hearing-1/match/defendant/defendant-1/confirm'
    caseService.updateOffender.mockRejectedValueOnce(new Error('Link failed'))

    const response = await request(createAuditTestApp())
      .post(url)
      .type('form')
      .send({ crn: 'D541487' })

    expect(response.statusCode).toBe(500)
    expect(mockLogAuditEvent.mock.calls.map(([event]) => event.what)).toEqual([
      'EDIT_NDELIUS_RECORD_LINK_ATTEMPT', 'EDIT_NDELIUS_RECORD_LINK_FAILURE'
    ])
  })

  it('defendant unlink route should call case-service and community-service methods', async () => {
    const response = await request(app).get(
      '/B14LO/case/f76f1dfe-c41e-4242-b5fa-865d7dd2ce57/hearing/fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e/match/defendant/062c670d-fdf6-441f-99e1-d2ce0c3a3846/unlink/D541487'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      'fdcfd5fa-95f4-45eb-a6d4-aa2fa2e4676e',
      '062c670d-fdf6-441f-99e1-d2ce0c3a3846'
    )
    expect(communityService.getDetails).toHaveBeenCalledWith('D541487')
    return response
  })

  it('licence details route should call the case service to fetch licence details data', async () => {
    caseResponse = {
      probationStatus: 'Current',
      crn: 'D985513'
    }
    communityResponse = {
      convictions: [
        {
          convictionId: 1403337513
        }
      ]
    }
    const response = await request(app).get(
      '/B14LO/hearing/5d0d02d4-3e2b-4008-be56-4ab486bf7f50/defendant/cf6ce65e-48f9-4b62-9d39-67fbfe68e9fc/record/1403337513/licence-details'
    )
    expect(caseService.getCase).toHaveBeenCalledWith(
      '5d0d02d4-3e2b-4008-be56-4ab486bf7f50',
      'cf6ce65e-48f9-4b62-9d39-67fbfe68e9fc'
    )
    expect(communityService.getProbationRecord).toHaveBeenCalledWith('D985513')
    return response
  })

  describe('Hearing outcomes', () => {
    let temp

    beforeAll(() => {
      temp = features.hearingOutcomes.isEnabled
      features.hearingOutcomes.isEnabled = () => true
    })

    afterAll(() => {
      temp = features.hearingOutcomes.isEnabled = temp
    })

    it('outcomes list route should call the case service to fetch outcome list data', async () => {
      return request(app)
        .get('/B14LO/outcomes')
        .then(response => {
          expect(response.statusCode).toEqual(200)
          expect(caseService.getOutcomesList).toHaveBeenCalledWith(
            'B14LO',
            expect.anything(),
            defaultSort,
            'NEW'
          )
        })
    })

    it('outcomes table should show MAPPA badge without SFO badge', async () => {
      caseService.getOutcomesList.mockResolvedValueOnce({
        cases: [{
          defendantName: 'Jane Doe',
          name: { forename1: 'Jane', surname: 'Doe' },
          crn: 'D123456',
          hearingId: 'hearing-1',
          defendantId: 'defendant-1',
          hearingOutcomeDescription: 'Adjourned',
          probationStatus: 'Current',
          offences: ['Offence A'],
          hearingDate: '2024-12-10',
          multiAgencyPublicProtectionArrangementsOffence: true
        }],
        filters: [],
        totalElements: 1,
        countsByState: { inProgressCount: 0, resultedCount: 0, casesToResultCount: 1 }
      })

      const response = await request(app).get('/B14LO/outcomes')

      expect(response.statusCode).toEqual(200)
      expect(response.text).toContain('Possible MAPPA')
      expect(response.text).not.toContain('Possible SFO')
    })

    it('outcomes list route should call the case service to filter outcome list data', async () => {
      return request(app)
        .get('/B14LO/outcomes?outcomeType=ADJOURNED')
        .then(response => {
          expect(response.statusCode).toEqual(200)
          defaultFilters.map(filter => {
            filter.items.map(item => {
              item.checked = item.value === 'ADJOURNED'
              return item
            })
            return filter
          })
          expect(caseService.getOutcomesList).toHaveBeenCalledWith(
            'B14LO',
            { outcomeType: ['ADJOURNED'] },
            defaultSort,
            'NEW'
          )
        })
    })

    it('outcomes list route should call the case service to sort outcome list data', async () => {
      return request(app)
        .get('/B14LO/outcomes?hearingDate=ASC')
        .then(response => {
          expect(response.statusCode).toEqual(200)
          expect(caseService.getOutcomesList).toHaveBeenCalledWith(
            'B14LO',
            { hearingDate: ['ASC'] },
            [{ id: 'hearingDate', value: 'ASC' }],
            'NEW'
          )
        })
    })

    it('outcomes list route should call the case service to filter & sort outcome list data', async () => {
      return request(app)
        .get('/B14LO/outcomes?hearingDate=ASC&outcomeType=ADJOURNED')
        .then(response => {
          expect(response.statusCode).toEqual(200)
          defaultFilters.map(filter => {
            filter.items.map(item => {
              item.checked = item.value === 'ADJOURNED'
              return item
            })
            return filter
          })
          expect(caseService.getOutcomesList).toHaveBeenCalledWith(
            'B14LO',
            { hearingDate: ['ASC'], outcomeType: ['ADJOURNED'] },
            [{ id: 'hearingDate', value: 'ASC' }],
            'NEW'
          )
        })
    })

    it('outcomes list route should call the case service to sort by defendant', async () => {
      return request(app)
        .get('/B14LO/outcomes?defendantName=ASC')
        .then(response => {
          expect(response.statusCode).toEqual(200)
          expect(caseService.getOutcomesList).toHaveBeenCalledWith(
            'B14LO',
            { defendantName: ['ASC'] },
            [{ id: 'defendantName', value: 'ASC' }],
            'NEW'
          )
        })
    })

    it('outcomes list route should call the case service to sort by probation status', async () => {
      return request(app)
        .get('/B14LO/outcomes?probationStatus=ASC')
        .then(response => {
          expect(response.statusCode).toEqual(200)
          expect(caseService.getOutcomesList).toHaveBeenCalledWith(
            'B14LO',
            { probationStatus: ['ASC'] },
            [{ id: 'probationStatus', value: 'ASC' }],
            'NEW'
          )
        })
    })

    it('outcomes list route should call the case service to filter outcome list data with multiple filters', async () => {
      return request(app)
        .get(
          '/B14LO/outcomes?outcomeType=REPORT_REQUESTED&outcomeType=ADJOURNED'
        )
        .then(response => {
          expect(response.statusCode).toEqual(200)
          defaultFilters.map(filter => {
            filter.items.map(item => {
              item.checked =
                item.value === 'ADJOURNED' || item.value === 'REPORT_REQUESTED'
              return item
            })
            return filter
          })
          expect(caseService.getOutcomesList).toHaveBeenCalledWith(
            'B14LO',
            { outcomeType: ['REPORT_REQUESTED', 'ADJOURNED'] },
            defaultSort,
            'NEW'
          )
        })
    })
  })

  describe('View record auditing', () => {
    const recordUrl = '/B14LO/hearing/hearing-1/defendant/defendant-1/record/conviction-1'
    const options = { logOnError: true, throwOnError: false }

    const createRecordTestApp = renderError =>
      createAuditTestApp((view, values, callback) => {
        callback(renderError, 'rendered record')
      })

    beforeEach(() => {
      mockLogAuditEvent.mockResolvedValue()
      caseResponse = {
        crn: 'D985513',
        defendantName: 'Joe Bloggs'
      }
      communityResponse = {
        active: false,
        sentence: { description: 'Community order' }
      }
    })

    it('records an attempt and success when the record renders', async () => {
      const response = await request(createRecordTestApp()).get(recordUrl)

      expect(response.statusCode).toBe(200)
      expect(response.text).toBe('rendered record')
      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, {
        who: 'test-user',
        what: 'VIEW_RECORD_ATTEMPT',
        subjectType: 'NOT_APPLICABLE',
        correlationId: 'request-123',
        details: {
          hearingId: 'hearing-1',
          defendantId: 'defendant-1',
          convictionId: 'conviction-1'
        }
      }, options)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        who: 'test-user',
        what: 'VIEW_RECORD_SUCCESS',
        subjectType: 'CRN',
        subjectId: 'D985513',
        correlationId: 'request-123',
        details: {
          hearingId: 'hearing-1',
          defendantId: 'defendant-1',
          convictionId: 'conviction-1'
        }
      }, options)
    })

    it('records a failure without a CRN when the case lookup fails', async () => {
      caseService.getCase.mockRejectedValueOnce(new Error('Case lookup failed'))

      const response = await request(createRecordTestApp()).get(recordUrl)

      expect(response.statusCode).toBe(500)
      expect(communityService.getConviction).not.toHaveBeenCalled()
      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        who: 'test-user',
        what: 'VIEW_RECORD_FAILURE',
        subjectType: 'NOT_APPLICABLE',
        correlationId: 'request-123',
        details: {
          hearingId: 'hearing-1',
          defendantId: 'defendant-1',
          convictionId: 'conviction-1',
          failureReason: 'Unable to complete operation'
        }
      }, options)
    })

    it('records a failure with the CRN when rendering fails', async () => {
      const response = await request(
        createRecordTestApp(new Error('Render failed'))
      ).get(recordUrl)

      expect(response.statusCode).toBe(500)
      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        who: 'test-user',
        what: 'VIEW_RECORD_FAILURE',
        subjectType: 'CRN',
        subjectId: 'D985513',
        correlationId: 'request-123',
        details: {
          hearingId: 'hearing-1',
          defendantId: 'defendant-1',
          convictionId: 'conviction-1',
          failureReason: 'Unable to complete operation'
        }
      }, options)
    })
  })

  describe('Licence details auditing', () => {
    const url = '/B14LO/hearing/hearing-1/defendant/defendant-1/record/conviction-1/licence-details'
    const options = { logOnError: true, throwOnError: false }
    const details = {
      hearingId: 'hearing-1',
      defendantId: 'defendant-1',
      convictionId: 'conviction-1'
    }
    const attempt = {
      who: 'test-user',
      what: 'VIEW_LICENCE_CONDITION_DETAILS_ATTEMPT',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-123',
      details
    }
    const errorMessage = 'An error occurred when attempting to load Licence conditions details'

    const expectAudit = (outcome, subject, failureReason) => {
      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, attempt, options)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        who: 'test-user',
        what: `VIEW_LICENCE_CONDITION_DETAILS_${outcome}`,
        ...subject,
        correlationId: 'request-123',
        details: failureReason ? { ...details, failureReason } : details
      }, options)
    }

    const crnSubject = { subjectType: 'CRN', subjectId: 'D985513' }
    const noSubject = { subjectType: 'NOT_APPLICABLE' }

    let render

    beforeEach(() => {
      mockLogAuditEvent.mockResolvedValue()
      caseResponse = { crn: 'D985513', defendantName: 'Joe Bloggs' }
      communityResponse = { convictions: [{ convictionId: 'conviction-1' }] }
      render = jest.fn((view, values, callback) => callback(null, 'rendered licence details'))
    })

    it('records an attempt before lookup and success after rendering', async () => {
      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(200)
      expect(response.text).toBe('rendered licence details')
      expect(caseService.getCase).toHaveBeenCalledWith('hearing-1', 'defendant-1')
      expect(communityService.getProbationRecord).toHaveBeenCalledWith('D985513')
      expect(render).toHaveBeenCalledWith(
        'case-summary/case-summary-record-order-licence',
        expect.objectContaining({
          heading: 'Licence conditions details',
          title: 'Joe Bloggs - Licence conditions details',
          data: expect.objectContaining({ communityData: communityResponse })
        }),
        expect.any(Function)
      )
      expectAudit('SUCCESS', crnSubject)
      expect(mockLogAuditEvent.mock.invocationCallOrder[0])
        .toBeLessThan(caseService.getCase.mock.invocationCallOrder[0])
      expect(render.mock.invocationCallOrder[0])
        .toBeLessThan(mockLogAuditEvent.mock.invocationCallOrder[1])
    })

    it('records failure without a CRN when the case lookup returns an error', async () => {
      caseResponse = { isError: true, status: 500 }

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expect(communityService.getProbationRecord).not.toHaveBeenCalled()
      expect(render).not.toHaveBeenCalled()
      expectAudit('FAILURE', noSubject, errorMessage)
    })

    it.each([403, 500])(
      'records failure for a probation response with status %i but still renders the page',
      async status => {
        communityResponse = { status }

        const response = await request(createAuditTestApp(render)).get(url)

        expect(response.statusCode).toBe(200)
        expect(response.text).toBe('rendered licence details')
        expect(render).toHaveBeenCalledWith(
          'case-summary/case-summary-record-order-licence',
          expect.objectContaining({
            data: expect.objectContaining({ communityData: communityResponse })
          }),
          expect.any(Function)
        )
        expectAudit('FAILURE', crnSubject, errorMessage)
      }
    )

    it('records failure with the CRN when the probation lookup throws', async () => {
      communityService.getProbationRecord.mockRejectedValueOnce(new Error('Lookup failed'))

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expect(render).not.toHaveBeenCalled()
      expectAudit('FAILURE', crnSubject, 'Unable to complete operation')
    })

    it('records failure with the CRN when rendering fails', async () => {
      render.mockImplementation((view, values, callback) => callback(new Error('Render failed')))

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expectAudit('FAILURE', crnSubject, 'Unable to complete operation')
    })
  })

  describe('Breach details auditing', () => {
    const url = '/B14LO/hearing/hearing-1/defendant/defendant-1/record/conviction-1/breach/breach-1'
    const options = { logOnError: true, throwOnError: false }
    const details = {
      hearingId: 'hearing-1',
      defendantId: 'defendant-1',
      convictionId: 'conviction-1',
      breachId: 'breach-1'
    }
    const crnSubject = { subjectType: 'CRN', subjectId: 'D985513' }
    const noSubject = { subjectType: 'NOT_APPLICABLE' }

    const expectAudit = (outcome, subject, failureReason) => {
      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, {
        who: 'test-user',
        what: 'VIEW_BREACH_DETAILS_ATTEMPT',
        subjectType: 'NOT_APPLICABLE',
        correlationId: 'request-123',
        details
      }, options)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        who: 'test-user',
        what: `VIEW_BREACH_DETAILS_${outcome}`,
        ...subject,
        correlationId: 'request-123',
        details: failureReason ? { ...details, failureReason } : details
      }, options)
    }

    let render

    beforeEach(() => {
      mockLogAuditEvent.mockResolvedValue()
      caseResponse = {
        crn: 'D985513',
        defendantName: 'Joe Bloggs'
      }
      communityResponse = {
        convictions: [{
          convictionId: 'conviction-1',
          breaches: [{
            breachId: 'breach-1',
            description: 'Community Order/SSO Breach',
            status: 'In progress'
          }]
        }]
      }
      communityService.getBreachDetails.mockResolvedValue({
        status: 'Breach Summons Issued',
        notes: 'Breach notes'
      })
      render = jest.fn((view, values, callback) => {
        callback(null, 'rendered breach details')
      })
    })

    it('records an attempt before lookup and success after rendering', async () => {
      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(200)
      expect(response.text).toBe('rendered breach details')
      expect(caseService.getCase).toHaveBeenCalledWith('hearing-1', 'defendant-1')
      expect(communityService.getProbationRecord).toHaveBeenCalledWith('D985513')
      expect(communityService.getBreachDetails).toHaveBeenCalledWith(
        'D985513',
        'conviction-1',
        'breach-1'
      )
      expect(render).toHaveBeenCalledWith(
        'case-summary/case-summary-record-order-breach',
        expect.objectContaining({
          heading: 'Breach details',
          title: 'Joe Bloggs - Breach details',
          data: expect.objectContaining({
            communityData: {
              breachId: 'breach-1',
              description: 'Community Order/SSO Breach',
              status: 'Breach Summons Issued',
              notes: 'Breach notes'
            }
          })
        }),
        expect.any(Function)
      )
      expectAudit('SUCCESS', crnSubject)
      expect(mockLogAuditEvent.mock.invocationCallOrder[0])
        .toBeLessThan(caseService.getCase.mock.invocationCallOrder[0])
      expect(render.mock.invocationCallOrder[0])
        .toBeLessThan(mockLogAuditEvent.mock.invocationCallOrder[1])
    })

    it('records failure without a CRN when the case lookup returns an error', async () => {
      caseResponse = { isError: true, status: 500 }

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expect(communityService.getProbationRecord).not.toHaveBeenCalled()
      expect(communityService.getBreachDetails).not.toHaveBeenCalled()
      expect(render).not.toHaveBeenCalled()
      expectAudit(
        'FAILURE',
        noSubject,
        'An error occurred when attempting to load Breach details'
      )
    })

    it('records failure without a CRN when the case lookup throws', async () => {
      caseService.getCase.mockRejectedValueOnce(new Error('Case lookup failed'))

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expect(communityService.getProbationRecord).not.toHaveBeenCalled()
      expect(communityService.getBreachDetails).not.toHaveBeenCalled()
      expect(render).not.toHaveBeenCalled()
      expectAudit('FAILURE', noSubject, 'Unable to complete operation')
    })

    it.each([403, 500])(
      'records failure with the CRN when the probation response has status %i',
      async status => {
        communityResponse = { status }

        const response = await request(createAuditTestApp(render)).get(url)

        expect(response.statusCode).toBe(500)
        expect(communityService.getBreachDetails).not.toHaveBeenCalled()
        expect(render).not.toHaveBeenCalled()
        expectAudit('FAILURE', crnSubject, 'Unable to complete operation')
      }
    )

    it('records failure with the CRN when the probation lookup throws', async () => {
      communityService.getProbationRecord.mockRejectedValueOnce(
        new Error('Probation lookup failed')
      )

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expect(communityService.getBreachDetails).not.toHaveBeenCalled()
      expect(render).not.toHaveBeenCalled()
      expectAudit('FAILURE', crnSubject, 'Unable to complete operation')
    })

    it('records failure with the CRN when the breach details lookup throws', async () => {
      communityService.getBreachDetails.mockRejectedValueOnce(
        new Error('Breach lookup failed')
      )

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expect(render).not.toHaveBeenCalled()
      expectAudit('FAILURE', crnSubject, 'Unable to complete operation')
    })

    it('records failure with the CRN when rendering fails', async () => {
      render.mockImplementation((view, values, callback) => {
        callback(new Error('Render failed'))
      })

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expectAudit('FAILURE', crnSubject, 'Unable to complete operation')
    })
  })

  describe('Risk register auditing', () => {
    const url = '/B14LO/hearing/hearing-1/defendant/defendant-1/risk'
    const options = { logOnError: true, throwOnError: false }
    const details = { hearingId: 'hearing-1', defendantId: 'defendant-1' }

    const expectAudit = (outcome, subject, failureReason) => {
      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, {
        who: 'test-user',
        what: 'VIEW_RISK_REGISTER_ATTEMPT',
        subjectType: 'NOT_APPLICABLE',
        correlationId: 'request-123',
        details
      }, options)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        who: 'test-user',
        what: `VIEW_RISK_REGISTER_${outcome}`,
        ...subject,
        correlationId: 'request-123',
        details: failureReason ? { ...details, failureReason } : details
      }, options)
    }

    const crnSubject = { subjectType: 'CRN', subjectId: 'D985513' }
    const noSubject = { subjectType: 'NOT_APPLICABLE' }
    let render

    beforeEach(() => {
      mockLogAuditEvent.mockResolvedValue()
      caseResponse = { crn: 'D985513', defendantName: 'Joe Bloggs' }
      render = jest.fn((view, values, callback) => callback(null, 'rendered risk register'))
    })

    it('records success after rendering the risk register', async () => {
      const riskData = [{ active: true }]
      communityService.getRiskDetails.mockResolvedValueOnce(riskData)

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(200)
      expect(response.text).toBe('rendered risk register')
      expect(communityService.getRiskDetails).toHaveBeenCalledWith(
        'D985513',
        expect.any(Function)
      )
      expect(render).toHaveBeenCalledWith(
        'case-summary/case-summary-risk',
        expect.objectContaining({
          title: 'Joe Bloggs - Risk register',
          data: expect.objectContaining({ riskData })
        }),
        expect.any(Function)
      )
      expectAudit('SUCCESS', crnSubject)
    })

    it.each([
      [403, { status: 403, userMessage: 'Restricted' }, 'Access to risk register restricted'],
      [500, {}, 'Unable to load risk register']
    ])('records failure for HTTP %i while preserving the rendered response', async (status, riskData, reason) => {
      communityService.getRiskDetails.mockImplementationOnce(async (crn, onHttpError) => {
        onHttpError(status)
        return riskData
      })

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(200)
      expect(response.text).toBe('rendered risk register')
      expect(render).toHaveBeenCalledWith(
        'case-summary/case-summary-risk',
        expect.objectContaining({
          data: expect.objectContaining({ riskData })
        }),
        expect.any(Function)
      )
      expectAudit('FAILURE', crnSubject, reason)
    })

    it('records failure without a CRN when the case lookup fails', async () => {
      caseResponse = { isError: true, status: 500 }

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expect(communityService.getRiskDetails).not.toHaveBeenCalled()
      expectAudit('FAILURE', noSubject, 'Unable to complete operation')
    })

    it('records failure with the CRN when the risk lookup throws', async () => {
      communityService.getRiskDetails.mockRejectedValueOnce(new Error('Lookup failed'))

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expect(render).not.toHaveBeenCalled()
      expectAudit('FAILURE', crnSubject, 'Unable to complete operation')
    })

    it('records failure with the CRN when rendering fails', async () => {
      communityService.getRiskDetails.mockResolvedValueOnce([])
      render.mockImplementation((view, values, callback) => callback(new Error('Render failed')))

      const response = await request(createAuditTestApp(render)).get(url)

      expect(response.statusCode).toBe(500)
      expectAudit('FAILURE', crnSubject, 'Unable to complete operation')
    })
  })

  describe('Case document download auditing', () => {
    const url = '/B14LO/hearing/hearing-1/defendant/defendant-1/summary/files/file-1/raw'
    const options = { logOnError: true, throwOnError: false }
    const details = {
      hearingId: 'hearing-1',
      defendantId: 'defendant-1',
      fileId: 'file-1'
    }
    const attempt = {
      who: 'test-user',
      what: 'DOWNLOAD_CASE_DOCUMENT_ATTEMPT',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-123',
      details
    }

    let auditDone
    let resolveAudit

    const expectAudit = (outcome, failureReason) => {
      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, attempt, options)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        ...attempt,
        what: `DOWNLOAD_CASE_DOCUMENT_${outcome}`,
        details: failureReason ? { ...details, failureReason } : details
      }, options)
    }

    beforeEach(() => {
      auditDone = new Promise(resolve => {
        resolveAudit = resolve
      })

      mockLogAuditEvent.mockImplementation(async event => {
        if (event.what !== 'DOWNLOAD_CASE_DOCUMENT_ATTEMPT') resolveAudit()
      })
    })

    it('records success after sending the document', async () => {
      caseService.files.getRaw.mockImplementationOnce((req, res, next, filter) => {
        filter({ statusCode: 200 })
        res.set('Content-Disposition', 'attachment; filename="report.txt"')
        res.type('text/plain').send('document contents')
      })

      const response = await request(createAuditTestApp()).get(url)
      await auditDone

      expect(response.statusCode).toBe(200)
      expect(response.text).toBe('document contents')
      expect(response.headers['content-disposition']).toBe('attachment; filename="report.txt"')
      expect(caseService.files.getRaw).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(Object),
        expect.any(Function),
        expect.any(Function),
        'hearing-1',
        'defendant-1',
        'file-1'
      )
      expectAudit('SUCCESS')
      expect(mockLogAuditEvent.mock.invocationCallOrder[0])
        .toBeLessThan(caseService.files.getRaw.mock.invocationCallOrder[0])
    })

    it('records failure when the proxy returns an HTTP error', async () => {
      caseService.files.getRaw.mockImplementationOnce((req, res, next, filter) => {
        try {
          filter({ statusCode: 403 })
        } catch (error) {
          next(error)
        }
      })

      const response = await request(createAuditTestApp()).get(url)
      await auditDone

      expect(response.statusCode).toBe(500)
      expectAudit('FAILURE', 'An error occurred when attempting to download case document')
    })

    it('records failure when the proxy passes an error to the next handler', async () => {
      caseService.files.getRaw.mockImplementationOnce((req, res, next) => {
        next(new Error('Proxy failed'))
      })

      const response = await request(createAuditTestApp()).get(url)
      await auditDone

      expect(response.statusCode).toBe(500)
      expectAudit('FAILURE', 'An error occurred when attempting to download case document')
    })

    it('records failure when the proxy sends a timeout response', async () => {
      caseService.files.getRaw.mockImplementationOnce((req, res) => {
        res.status(504).send('timeout')
      })

      const response = await request(createAuditTestApp()).get(url)
      await auditDone

      expect(response.statusCode).toBe(504)
      expect(response.text).toBe('timeout')
      expectAudit('FAILURE', 'An error occurred when attempting to download case document')
    })
  })

  describe('Case document upload auditing', () => {
    const url = '/B14LO/hearing/hearing-1/defendant/defendant-1/summary/files'
    const options = { logOnError: true, throwOnError: false }
    const details = { hearingId: 'hearing-1', defendantId: 'defendant-1' }

    let auditOutcome

    const expectAudit = outcome => {
      const subject = {
        who: 'test-user',
        subjectType: 'NOT_APPLICABLE',
        correlationId: 'request-123'
      }

      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, {
        ...subject,
        what: 'CREATE_CASE_DOCUMENT_ATTEMPT',
        details
      }, options)

      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        ...subject,
        what: `CREATE_CASE_DOCUMENT_${outcome}`,
        details: outcome === 'FAILURE'
          ? {
              ...details,
              failureReason: 'An error occurred when attempting to upload case document'
            }
          : details
      }, options)
    }

    beforeEach(() => {
      mockLogAuditEvent.mockResolvedValue()
      auditOutcome = new Promise(resolve => {
        mockLogAuditEvent.mockImplementation(async event => {
          if (event.what === 'CREATE_CASE_DOCUMENT_SUCCESS' ||
            event.what === 'CREATE_CASE_DOCUMENT_FAILURE') {
            resolve()
          }
        })
      })
    })

    it('records success when the upload returns a 2xx response', async () => {
      caseService.files.post.mockImplementationOnce((req, res) => {
        res.status(201).json({ uploaded: true })
      })

      const response = await request(createAuditTestApp()).post(url)
      await auditOutcome

      expect(response.statusCode).toBe(201)
      expect(response.body).toEqual({ uploaded: true })
      expect(caseService.files.post).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(Object),
        expect.any(Function),
        expect.any(Function),
        'hearing-1',
        'defendant-1'
      )
      expectAudit('SUCCESS')
    })

    it('records failure when the upload returns a non-2xx response', async () => {
      caseService.files.post.mockImplementationOnce((req, res) => {
        res.status(500).send('upload failed')
      })

      const response = await request(createAuditTestApp()).post(url)
      await auditOutcome

      expect(response.statusCode).toBe(500)
      expect(response.text).toBe('upload failed')
      expectAudit('FAILURE')
    })

    it('records failure when the upload proxy forwards an error', async () => {
      caseService.files.post.mockImplementationOnce((req, res, next) => {
        next(new Error('Proxy failed'))
      })

      const response = await request(createAuditTestApp()).post(url)
      await auditOutcome

      expect(response.statusCode).toBe(500)
      expectAudit('FAILURE')
    })
  })

  describe('Case document delete auditing', () => {
    const url = '/B14LO/hearing/hearing-1/defendant/defendant-1/summary/files/file-1/delete'
    const options = { logOnError: true, throwOnError: false }
    const details = {
      hearingId: 'hearing-1',
      defendantId: 'defendant-1',
      fileId: 'file-1'
    }
    const subject = {
      who: 'test-user',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-123'
    }

    beforeEach(() => {
      mockLogAuditEvent.mockResolvedValue()
    })

    it('records success when the document is deleted', async () => {
      const responseData = { deleted: true }
      caseService.files.delete.mockResolvedValueOnce({ data: responseData })

      const response = await request(createAuditTestApp()).get(url)

      expect(response.statusCode).toBe(200)
      expect(response.body).toEqual(responseData)
      expect(caseService.files.delete).toHaveBeenCalledWith(
        'hearing-1',
        'defendant-1',
        'file-1'
      )
      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, {
        ...subject,
        what: 'DELETE_CASE_DOCUMENT_ATTEMPT',
        details
      }, options)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        ...subject,
        what: 'DELETE_CASE_DOCUMENT_SUCCESS',
        details
      }, options)
    })

    it('records failure when the delete request fails', async () => {
      caseService.files.delete.mockRejectedValueOnce(new Error('Delete failed'))

      const response = await request(createAuditTestApp()).get(url)

      expect(response.statusCode).toBe(500)
      expect(mockLogAuditEvent).toHaveBeenCalledTimes(2)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(1, {
        ...subject,
        what: 'DELETE_CASE_DOCUMENT_ATTEMPT',
        details
      }, options)
      expect(mockLogAuditEvent).toHaveBeenNthCalledWith(2, {
        ...subject,
        what: 'DELETE_CASE_DOCUMENT_FAILURE',
        details: {
          ...details,
          failureReason: 'Unable to complete operation'
        }
      }, options)
    })
  })

  it('audits a successful unlink and preserves the redirect', async () => {
    const url = '/B14LO/case/case-1/hearing/hearing-1/match/defendant/defendant-1/nomatch/unlink'
    caseService.deleteOffender.mockResolvedValueOnce({ status: 200 })

    const response = await request(createAuditTestApp()).get(url)

    expect(response.statusCode).toBe(302)
    expect(caseService.deleteOffender).toHaveBeenCalledWith('defendant-1')
    expect(mockLogAuditEvent.mock.calls.map(([event]) => event.what)).toEqual([
      'EDIT_NDELIUS_RECORD_LINK_ATTEMPT', 'EDIT_NDELIUS_RECORD_LINK_SUCCESS'
    ])
    expect(mockLogAuditEvent.mock.calls[0][0]).toMatchObject({
      who: 'test-user',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-123',
      details: {
        hearingId: 'hearing-1',
        defendantId: 'defendant-1',
        oldValue: undefined,
        newValue: null,
        linkAction: 'UNLINK'
      }
    })
  })

  it('audits a non-200 unlink response as failure', async () => {
    const url = '/B14LO/case/case-1/hearing/hearing-1/match/defendant/defendant-1/nomatch/unlink'
    caseService.deleteOffender.mockResolvedValueOnce({ status: 204 })

    const response = await request(createAuditTestApp()).get(url)

    expect(response.statusCode).toBe(302)
    expect(response.headers.location).toBe('/B14LO/hearing/hearing-1/match/defendant/defendant-1')
    expect(mockLogAuditEvent.mock.calls.map(([event]) => event.what)).toEqual([
      'EDIT_NDELIUS_RECORD_LINK_ATTEMPT', 'EDIT_NDELIUS_RECORD_LINK_FAILURE'
    ])
    expect(mockLogAuditEvent.mock.calls[1][0].details.failureReason).toBe('An error occurred when attempting to unlink NDelius record')
  })

  it('audits a thrown unlink error as failure', async () => {
    const url = '/B14LO/case/case-1/hearing/hearing-1/match/defendant/defendant-1/nomatch/unlink'
    caseService.deleteOffender.mockRejectedValueOnce(new Error('Unlink failed'))

    const response = await request(createAuditTestApp()).get(url)

    expect(response.statusCode).toBe(500)
    expect(mockLogAuditEvent.mock.calls.map(([event]) => event.what)).toEqual([
      'EDIT_NDELIUS_RECORD_LINK_ATTEMPT', 'EDIT_NDELIUS_RECORD_LINK_FAILURE'
    ])
  })

  describe('confirming no NDelius record auditing', () => {
    const url = '/B14LO/case/case-1/hearing/hearing-1/match/defendant/defendant-1/nomatch'
    const event = {
      who: 'test-user',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-123',
      details: {
        hearingId: 'hearing-1',
        defendantId: 'defendant-1',
        oldValue: undefined,
        newValue: null,
        linkAction: 'CONFIRM_NO_MATCH'
      }
    }

    it('audits a successful confirmation', async () => {
      caseService.deleteOffender.mockResolvedValueOnce({ status: 200 })

      const response = await request(createAuditTestApp()).get(url)

      expect(response.statusCode).toBe(302)
      expect(caseService.deleteOffender).toHaveBeenCalledWith('defendant-1')
      expect(mockLogAuditEvent.mock.calls.map(([audit]) => audit)).toEqual([
        { ...event, what: 'EDIT_NDELIUS_RECORD_LINK_ATTEMPT' },
        { ...event, what: 'EDIT_NDELIUS_RECORD_LINK_SUCCESS' }
      ])
    })

    it('audits a thrown error', async () => {
      caseService.deleteOffender.mockRejectedValueOnce(new Error('Update failed'))

      const response = await request(createAuditTestApp()).get(url)

      expect(response.statusCode).toBe(500)
      expect(mockLogAuditEvent.mock.calls.map(([audit]) => audit)).toEqual([
        { ...event, what: 'EDIT_NDELIUS_RECORD_LINK_ATTEMPT' },
        {
          ...event,
          what: 'EDIT_NDELIUS_RECORD_LINK_FAILURE',
          details: { ...event.details, failureReason: 'Unable to complete operation' }
        }
      ])
    })
  })

  describe.each([
    { queryValue: 'true', expectedNotRequired: false },
    { queryValue: 'false', expectedNotRequired: true }
  ])('Hearing outcome requirement auditing', ({ queryValue, expectedNotRequired }) => {
    const url = '/B14LO/outcomes/hearing/hearing-1/defendant/defendant-1/toggle-hearing-outcome-required'
    const submit = () => request(createAuditTestApp()).get(url)
      .query({ hearingOutcomeRequired: queryValue, defendantName: 'Test' })
    const action = 'EDIT_HEARING_OUTCOME_NOT_REQUIRED'

    const event = {
      who: 'test-user',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-123',
      details: { hearingId: 'hearing-1', defendantId: 'defendant-1', oldValue: !expectedNotRequired, newValue: expectedNotRequired }
    }

    it('audits the attempt and success and redirects to Case Summary', async () => {
      caseService.toggleHearingOutcomeRequired.mockResolvedValueOnce()

      const response = await submit()

      expect(response.statusCode).toBe(302)
      expect(response.headers.location).toBe('/B14LO/hearing/hearing-1/defendant/defendant-1/summary')
      expect(caseService.toggleHearingOutcomeRequired).toHaveBeenCalledTimes(1)
      expect(caseService.toggleHearingOutcomeRequired).toHaveBeenCalledWith('hearing-1', 'defendant-1', expectedNotRequired)
      expect(mockLogAuditEvent.mock.calls.map(([audit]) => audit)).toEqual([
        { ...event, what: `${action}_ATTEMPT` },
        { ...event, what: `${action}_SUCCESS` }
      ])
    })

    it('audits the attempt and failure and redirects to Case Summary', async () => {
      caseService.toggleHearingOutcomeRequired.mockRejectedValueOnce(new Error('Update failed'))

      const response = await submit()

      expect(response.statusCode).toBe(302)
      expect(response.headers.location).toBe('/B14LO/hearing/hearing-1/defendant/defendant-1/summary')
      expect(mockLogAuditEvent.mock.calls.map(([audit]) => audit)).toEqual([
        { ...event, what: `${action}_ATTEMPT` },
        {
          ...event,
          what: `${action}_FAILURE`,
          details: { ...event.details, failureReason: 'Unable to complete operation' }
        }
      ])
    })
  })

  describe('Move hearing outcome to resulted auditing', () => {
    const url = '/B14LO/outcomes/hearing/hearing-1/defendant/defendant-1/move-to-resulted?defendantName=Test'
    const event = {
      who: 'test-user',
      subjectType: 'NOT_APPLICABLE',
      correlationId: 'request-123',
      details: { hearingId: 'hearing-1', defendantId: 'defendant-1', oldValue: 'IN_PROGRESS', newValue: 'RESULTED' }
    }

    it('audits a successful move and preserves the redirect', async () => {
      caseService.updateHearingOutcomeToResulted.mockResolvedValueOnce()

      const response = await request(createAuditTestApp()).get(url)

      expect(response.statusCode).toBe(302)
      expect(response.headers.location).toBe('/B14LO/outcomes/in-progress')
      expect(caseService.updateHearingOutcomeToResulted).toHaveBeenCalledWith(
        'B14LO',
        'hearing-1',
        'defendant-1',
        expect.any(String)
      )
      expect(mockLogAuditEvent.mock.calls.map(([audit]) => audit)).toEqual([
        { ...event, what: 'EDIT_HEARING_OUTCOME_STATE_ATTEMPT' },
        { ...event, what: 'EDIT_HEARING_OUTCOME_STATE_SUCCESS' }
      ])
    })

    it('audits a failed move and preserves the redirect', async () => {
      const error = new Error('Update failed')
      error.response = { status: 500 }
      caseService.updateHearingOutcomeToResulted.mockRejectedValueOnce(error)

      const response = await request(createAuditTestApp()).get(url)

      expect(response.statusCode).toBe(302)
      expect(response.headers.location).toBe('/B14LO/outcomes/in-progress')
      expect(mockLogAuditEvent.mock.calls.map(([audit]) => audit)).toEqual([
        { ...event, what: 'EDIT_HEARING_OUTCOME_STATE_ATTEMPT' },
        {
          ...event,
          what: 'EDIT_HEARING_OUTCOME_STATE_FAILURE',
          details: { ...event.details, failureReason: 'Unable to complete operation' }
        }
      ])
    })
  })

  it.each([
    { previousCrn: 'D123456', expectedOldValue: 'D123456' },
    { previousCrn: null, expectedOldValue: null }
  ])('captures the previous CRN when linking', async ({ previousCrn, expectedOldValue }) => {
    const session = {}
    const render = function () { return this.status(200).send('rendered') }
    const testApp = createAuditTestApp(render, session)
    const baseUrl = '/B14LO/case/case-1/hearing/hearing-1/match/defendant/defendant-1'

    caseResponse = { defendantName: 'Test Person', crn: previousCrn }
    communityService.getDetails
      .mockResolvedValueOnce({ otherIds: { crn: 'D541487' } })
      .mockResolvedValueOnce({ otherIds: { crn: 'D541487' } })
    communityService.getProbationStatusDetails
      .mockResolvedValueOnce({ status: 'Current' })
      .mockResolvedValueOnce({ status: 'Current' })
    caseService.updateOffender.mockResolvedValueOnce({
      status: 200,
      data: { probationStatus: 'Current' }
    })

    const confirmation = await request(testApp).get(`${baseUrl}/confirm/D541487`)

    expect(confirmation.statusCode).toBe(200)
    expect(session.previousCrn).toEqual({ defendantId: 'defendant-1', crn: expectedOldValue })

    const response = await request(testApp)
      .post(`${baseUrl}/confirm`)
      .type('form')
      .send({ crn: 'D541487' })

    expect(response.statusCode).toBe(302)
    expect(mockLogAuditEvent.mock.calls[0][0].details).toEqual({
      hearingId: 'hearing-1',
      defendantId: 'defendant-1',
      oldValue: expectedOldValue,
      newValue: 'D541487',
      linkAction: 'LINK'
    })
    expect(session.previousCrn).toBeUndefined()
  })

  it('captures the previous CRN when unlinking', async () => {
    const session = {}
    const render = function () { return this.status(200).send('rendered') }
    const testApp = createAuditTestApp(render, session)
    const baseUrl = '/B14LO/case/case-1/hearing/hearing-1/match/defendant/defendant-1'

    caseResponse = { defendantName: 'Test Person', crn: 'D123456' }
    communityService.getDetails.mockResolvedValueOnce({ otherIds: { crn: 'D123456' } })
    caseService.deleteOffender.mockResolvedValueOnce({ status: 200 })

    const confirmation = await request(testApp).get(`${baseUrl}/unlink/D123456`)

    expect(confirmation.statusCode).toBe(200)
    expect(session.unlinkCrn).toEqual({ defendantId: 'defendant-1', crn: 'D123456' })

    const response = await request(testApp).get(`${baseUrl}/nomatch/unlink`)

    expect(response.statusCode).toBe(302)
    expect(mockLogAuditEvent.mock.calls[0][0].details).toEqual({
      hearingId: 'hearing-1',
      defendantId: 'defendant-1',
      oldValue: 'D123456',
      newValue: null,
      linkAction: 'UNLINK'
    })
    expect(session.unlinkCrn).toBeUndefined()
  })
})
