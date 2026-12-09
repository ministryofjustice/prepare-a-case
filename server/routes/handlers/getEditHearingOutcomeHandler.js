const hearingOutcomeAuditEvent = require('./hearingOutcomeAuditEvent')

const getEditHearingOutcomeHandler = ({ addHearingOutcome, auditOperation }) => {
  return async (req, res) => {
    const { params: { courtCode, hearingId, defendantId }, session, body: { hearingOutcomeType, targetHearingId, targetDefendantId } } = req

    await addHearingOutcome(
      courtCode, targetHearingId, targetDefendantId, hearingOutcomeType,
      operation => auditOperation('EDIT_HEARING_OUTCOME', hearingOutcomeAuditEvent(req, res), operation)
    )

    session.editHearingOutcomeSuccess = true
    res.redirect(`/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary`)
  }
}

module.exports = getEditHearingOutcomeHandler
