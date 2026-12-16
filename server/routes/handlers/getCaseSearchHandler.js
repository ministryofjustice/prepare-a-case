const log = require('../../log')
const trackEvent = require('../../utils/analytics')
const { settings } = require('../../config')
const { getPagination } = require('../../utils/pagination')
const featuresToggles = require('../../utils/features')

const getCaseSearchHandler = ({ searchCases, auditOperation }, getCaseSearchType) => async (req, res) => {
  const term = typeof req.query.term === 'string' ? req.query.term.trim() : req.query.term
  const { cookies } = req
  const page = req.query.page > 0 ? req.query.page : undefined

  const sortParamMapping = { ASC: 'ascending', DESC: 'descending' }
  const nextHearingDateParam = req.query.nextHearingDate
  const nextHearingDateSort = sortParamMapping[nextHearingDateParam] || 'descending'

  const courtCode = req.cookies.currentCourt
  const context = { court: courtCode, username: res.locals.user.username }
  const hearingOutcomesEnabled = featuresToggles.hearingOutcomes.isEnabled(context)

  const params = {
    ...req.params,
    courtCode,
    hearingOutcomesEnabled,
    nextHearingDateSort
  }

  const pageSize = settings.caseSearchResultPageSize
  const currentPage = parseInt(req.query.page || 1, 10)
  const sortOrder = nextHearingDateParam || 'DESC'
  const hasSearchTerm = typeof term === 'string' && term.length > 0

  const auditEvent = {
    who: res.locals.user.username,
    subjectType: hasSearchTerm ? 'SEARCH_TERM' : 'NOT_APPLICABLE',
    ...(hasSearchTerm ? { subjectId: term } : {}),
    correlationId: req.id,
    details: {
      queryParams: {
        page: currentPage,
        pageSize,
        ...(sortOrder === 'ASC' || sortOrder === 'DESC' ? { sortOrder } : {})
      }
    }
  }

  const result = await auditOperation(
    'SEARCH_CASE',
    auditEvent,
    async () => {
      const { searchType: type, error } = getCaseSearchType(term)

      if (error) {
        return { error, failureReason: `Search validation failed with error: ${error}` }
      }

      if (!term || !type) {
        return { failureReason: 'Invalid search term or type' }
      }

      auditEvent.details = {
        ...auditEvent.details,
        queryParams: { ...auditEvent.details.queryParams, searchType: type }
      }

      let notFound = false
      const data = await searchCases(term, type, page, pageSize, sortOrder, () => {
        notFound = true
      })

      return {
        type,
        data,
        ...(notFound ? { failureReason: 'Unable to search cases' } : {})
      }
    },
    searchResult => searchResult.failureReason
  )

  if (result.error) {
    res.render('case-search', { searchError: result.error, term, params })
    return
  }

  const { type, data } = result
  const trackingEvent = {
    term,
    type,
    page,
    court: cookies && cookies.currentCourt ? cookies.currentCourt : undefined,
    userError: result.error
  }

  if (term && type) {
    const makeTemplateValues = () => {
      const sortQueryPart = nextHearingDateParam ? '&nextHearingDate=' + nextHearingDateParam : ''
      const baseUrl = '/case-search?term=' + term + sortQueryPart + '&'

      trackingEvent.length = data?.data?.items?.length

      return {
        params,
        data: {
          ...data.data
        },
        currentPage,
        pageSize,
        term,
        searchType: type,
        pagination: getPagination(currentPage, data.data.totalElements, pageSize, baseUrl)
      }
    }

    if (result.failureReason) {
      res.render('case-search', makeTemplateValues())
    } else {
      const resultsEvent = { ...auditEvent, details: { ...auditEvent.details } }

      const html = await auditOperation(
        'VIEW_CASE_SEARCH_RESULTS',
        resultsEvent,
        () => new Promise((resolve, reject) => {
          const items = data.data.items || []
          const returnedSubjectIds = items.map(item => item.defendantId)

          res.render('case-search', makeTemplateValues(), (renderError, renderedHtml) => {
            if (renderError) return reject(renderError)

            resultsEvent.details = {
              ...resultsEvent.details,
              results: { resultCount: items.length, returnedSubjectIds }
            }

            resolve(renderedHtml)
          })
        })
      )

      res.send(html)
    }
  } else {
    log.warn('Invalid search term/type: ', term, type)
    res.redirect('/')
  }

  trackEvent('PiCCaseSearchPerformed', trackingEvent)
}

module.exports = getCaseSearchHandler
