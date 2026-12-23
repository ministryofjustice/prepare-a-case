const trackEvent = require('../../../utils/analytics')

const getToggleHearingOutcomeRequiredHandler = (caseService, auditOperation) => async (req, res) => {
  const { params: { courtCode, hearingId, defendantId }, query } = req
  const hearingOutcomeNotRequired = query.hearingOutcomeRequired !== 'true'
  const defendantName = query.defendantName

  try {
    await auditOperation(
      'EDIT_HEARING_OUTCOME_NOT_REQUIRED',
      {
        who: res.locals.user.username,
        subjectType: 'NOT_APPLICABLE',
        correlationId: req.id,
        details: {
          hearingId,
          defendantId,
          oldValue: !hearingOutcomeNotRequired,
          newValue: hearingOutcomeNotRequired
        }
      },
      () => caseService.toggleHearingOutcomeRequired(hearingId, defendantId, hearingOutcomeNotRequired)
    )

    if (hearingOutcomeNotRequired === true) {
      req.flash('toggle-outcome-success', `You have moved ${defendantName} to the Hearing outcome not required tab in Cases`)
    } else {
      req.flash('toggle-outcome-success', `You have moved ${defendantName} to the Hearing outcome still to be added tab in Cases`)
    }
  } catch (e) {
    if (e.response?.status === 403 || e.response?.status === 401) {
      req.flash('global-error', 'Request was unsuccessful. Please try again.')
    } else {
      req.flash('global-error', e.message)
    }
  }

  trackEvent(
    'PiCPrepareACaseHearingOutcomes',
    {
      operation: 'toggleHearingOutcomeRequired',
      hearingId,
      courtCode,
      defendantId,
      hearingOutcomeNotRequired,
      userId: res.locals.user.uuid
    }
  )

  res.redirect(`/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary`)
}

module.exports = getToggleHearingOutcomeRequiredHandler
