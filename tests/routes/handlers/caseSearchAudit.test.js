/* global describe, beforeEach, it, expect, jest */

const mockLogAuditEvent = jest.fn()
jest.mock('@ministryofjustice/hmpps-audit-client', () => ({
  AuditServiceFactory: {
    configureFromEnv: () => ({ logAuditEvent: mockLogAuditEvent })
  }
}))
jest.mock('../../../server/utils/analytics', () => jest.fn())

const { auditOperation } = require('../../../server/services/audit-service')
const createHandler = require('../../../server/routes/handlers/getCaseSearchHandler')
const getCaseSearchType = require('../../../server/utils/getCaseSearchType')

describe('case search auditing', () => {
  let req
  let res
  let searchCases
  let handler

  const events = () => mockLogAuditEvent.mock.calls.map(([event]) => event)

  beforeEach(() => {
    mockLogAuditEvent.mockReset().mockResolvedValue()
    searchCases = jest.fn()
    handler = createHandler({ searchCases, auditOperation }, getCaseSearchType)
    req = {
      id: 'request-1',
      query: { term: ' C123456 ' },
      cookies: { currentCourt: 'B14LO' }
    }
    res = {
      locals: { user: { username: 'test-user' } },
      render: jest.fn((view, values, callback) => {
        if (callback) callback(null, 'rendered page')
      }),
      send: jest.fn(),
      redirect: jest.fn()
    }
  })

  it('audits a search and results view, including zero results', async () => {
    searchCases.mockResolvedValue({ data: { items: [], totalElements: 0 } })

    await handler(req, res)

    expect(events().map(event => event.what)).toEqual([
      'SEARCH_CASE_ATTEMPT', 'SEARCH_CASE_SUCCESS',
      'VIEW_CASE_SEARCH_RESULTS_ATTEMPT', 'VIEW_CASE_SEARCH_RESULTS_SUCCESS'
    ])
    expect(events()[1]).toMatchObject({
      who: 'test-user',
      subjectType: 'SEARCH_TERM',
      subjectId: 'C123456',
      correlationId: 'request-1',
      details: { queryParams: { searchType: 'CRN', page: 1, sortOrder: 'DESC' } }
    })
    expect(events()[0].details).toEqual({
      queryParams: { page: 1, pageSize: 20, sortOrder: 'DESC' }
    })
    expect(events()[1].details).toEqual({
      queryParams: { page: 1, pageSize: 20, sortOrder: 'DESC', searchType: 'CRN' }
    })
    expect(events()[2].details.results).toBeUndefined()
    expect(events()[3].details.results).toEqual({
      resultCount: 0,
      returnedSubjectIds: []
    })
    expect(res.send).toHaveBeenCalledWith('rendered page')
  })

  it('audits the displayed defendants rather than the total number of matches', async () => {
    req.query.page = '2'
    req.query.nextHearingDate = 'ASC'
    searchCases.mockResolvedValue({
      data: {
        items: [{ defendantId: 'defendant-1' }, { defendantId: 'defendant-2' }],
        totalElements: 25
      }
    })

    await handler(req, res)

    expect(events().map(event => event.what)).toEqual([
      'SEARCH_CASE_ATTEMPT', 'SEARCH_CASE_SUCCESS',
      'VIEW_CASE_SEARCH_RESULTS_ATTEMPT', 'VIEW_CASE_SEARCH_RESULTS_SUCCESS'
    ])
    expect(events()[3].details.queryParams).toEqual({
      page: 2,
      pageSize: 20,
      sortOrder: 'ASC',
      searchType: 'CRN'
    })
    expect(events()[3].details.results).toEqual({
      resultCount: 2,
      returnedSubjectIds: ['defendant-1', 'defendant-2']
    })
  })

  it.each(['', 'abc!'])('audits invalid input %s as failure without a results view', async term => {
    req.query.term = term

    await handler(req, res)

    expect(events().map(event => event.what)).toEqual([
      'SEARCH_CASE_ATTEMPT', 'SEARCH_CASE_FAILURE'
    ])
    expect(events()[1].details.failureReason).toBe(
      `Search validation failed with error: ${getCaseSearchType(term).error}`
    )

    if (!term) {
      expect(events()[0]).toMatchObject({ subjectType: 'NOT_APPLICABLE' })
      expect(events()[0]).not.toHaveProperty('subjectId')
    } else {
      expect(events()[0]).toMatchObject({ subjectType: 'SEARCH_TERM', subjectId: term })
    }

    expect(searchCases).not.toHaveBeenCalled()
    expect(res.render).toHaveBeenCalledWith(
      'case-search',
      expect.objectContaining({ searchError: expect.any(String) })
    )
  })

  it('audits an API failure without a results view', async () => {
    searchCases.mockRejectedValue(new Error('API unavailable'))

    await expect(handler(req, res)).rejects.toThrow('API unavailable')

    expect(events().map(event => event.what)).toEqual([
      'SEARCH_CASE_ATTEMPT', 'SEARCH_CASE_FAILURE'
    ])
    expect(res.render).not.toHaveBeenCalled()
  })

  it('audits the existing 404 fallback as failure without changing the rendered page', async () => {
    searchCases.mockImplementation(async (term, type, page, size, order, onNotFound) => {
      onNotFound()
      return { data: {} }
    })

    await handler(req, res)

    expect(events().map(event => event.what)).toEqual([
      'SEARCH_CASE_ATTEMPT', 'SEARCH_CASE_FAILURE'
    ])
    expect(events()[1].details.failureReason).toBe('Unable to search cases')
    expect(res.render).toHaveBeenCalledWith('case-search', expect.objectContaining({ data: {} }))
  })

  it('audits a rendering failure after a successful search', async () => {
    searchCases.mockResolvedValue({ data: { items: [], totalElements: 0 } })
    res.render.mockImplementation((view, values, callback) => callback(new Error('Render failed')))

    await expect(handler(req, res)).rejects.toThrow('Render failed')

    expect(events().map(event => event.what)).toEqual([
      'SEARCH_CASE_ATTEMPT', 'SEARCH_CASE_SUCCESS',
      'VIEW_CASE_SEARCH_RESULTS_ATTEMPT', 'VIEW_CASE_SEARCH_RESULTS_FAILURE'
    ])
    expect(events()[3].details.results).toBeUndefined()
    expect(res.send).not.toHaveBeenCalled()
  })
})
