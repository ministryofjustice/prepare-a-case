const hearingNoteAuditEvent = require('./hearingNoteAuditEvent')

const getCancelHearingNoteDraftHandler =
  ({ deleteHearingNoteDraft, auditOperation }) =>
    async (req, res) => {
      const {
        params: { courtCode, hearingId, defendantId, targetHearingId }
      } = req

      await auditOperation(
        'DELETE_HEARING_NOTE_DRAFT',
        hearingNoteAuditEvent(req, res, targetHearingId),
        () => deleteHearingNoteDraft(targetHearingId, defendantId)
      )

      res.redirect(
        `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#case-progress-hearing-${targetHearingId}`
      )
    }

module.exports = getCancelHearingNoteDraftHandler
