const trackEvent = require('../../utils/analytics')
const hearingOutcomeAuditEvent = require('./hearingOutcomeAuditEvent')

const getAddHearingOutcomeHandler = ({ addHearingOutcome, auditOperation }) => {
  return async (req, res) => {
    const { params: { courtCode, hearingId, defendantId }, session, body: { hearingOutcomeType, targetHearingId, targetDefendantId } } = req

    await addHearingOutcome(
      courtCode, targetHearingId, targetDefendantId, hearingOutcomeType,
      operation => auditOperation('CREATE_HEARING_OUTCOME', hearingOutcomeAuditEvent(req, res), operation)
    )

    session.addHearingOutcomeSuccess = true
    trackEvent(
      'PiCPrepareACaseHearingOutcomes',
      {
        operation: 'addHearingOutcome',
        hearingId,
        courtCode,
        defendantId,
        userId: res.locals.user.uuid,
        username: res.locals.user.username
      }
    )
    res.redirect(`/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary`)
  }
}

module.exports = getAddHearingOutcomeHandler
