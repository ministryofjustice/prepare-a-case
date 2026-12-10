const { getPsrRequestedConvictions, getLastSentencedConvictionPSR } = require('../helpers')
const trackEvent = require('../../utils/analytics')
const { formatName } = require('../../utils/nunjucksFilters')

const render = (res, view, values) => new Promise((resolve, reject) => {
  res.render(view, values, (error, html) => {
    if (error) return reject(error)
    resolve(html)
  })
})

const getProbationRecordRouteHandler = (communityService, getCaseAndTemplateValues, auditOperation) => async (req, res) => {
  const { hearingId, defendantId } = req.params

  const auditEvent = {
    who: res.locals.user.username,
    subjectType: 'NOT_APPLICABLE',
    correlationId: req.id,
    details: { hearingId, defendantId }
  }

  const result = await auditOperation(
    'VIEW_PROBATION_RECORD',
    auditEvent,
    async () => {
      const templateValues = await getCaseAndTemplateValues(req)

      if (templateValues.isError) {
        trackEvent('PiCPrepareACaseErrorTrace', {
          operation: 'getProbationRecordRouteHandler [templateValues]',
          req,
          templateValues
        })

        return {
          html: await render(res, 'error', { status: templateValues.status }),
          failureReason: 'An error occurred when attempting to load Probation Record'
        }
      }

      const crn = templateValues.data.crn
      if (crn) {
        auditEvent.subjectType = 'CRN'
        auditEvent.subjectId = crn
      }

      auditEvent.details.showAllPreviousOrders = req.session.showAllPreviousOrders === hearingId

      const formattedName = formatName(templateValues.data.defendantName)
      templateValues.title = formattedName + ' - Probation record'

      const communityResponse = await communityService.getProbationRecord(crn, true)
      templateValues.params.showAllPreviousOrders = req.session.showAllPreviousOrders
      templateValues.data.communityData = { ...communityResponse }
      templateValues.data.psrRequestedConvictions = getPsrRequestedConvictions(communityResponse)
      templateValues.data.lastPsrWithSentence = getLastSentencedConvictionPSR(communityResponse)

      const html = await render(res, 'case-summary/case-summary-record', templateValues)

      return {
        html,
        failureReason: communityResponse.status === 403
          ? 'Access to probation record restricted'
          : communityResponse.status >= 400
            ? 'Unable to load probation record'
            : undefined
      }
    },
    result => result.failureReason
  )

  res.send(result.html)
}

module.exports = getProbationRecordRouteHandler
