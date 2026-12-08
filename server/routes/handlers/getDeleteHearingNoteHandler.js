const hearingNoteAuditEvent = require('./hearingNoteAuditEvent')

const getDeleteHearingNoteHandler =
  ({ deleteHearingNote, auditOperation }) =>
    async (req, res) => {
      const {
        params: { courtCode, hearingId, defendantId },
        body: { targetHearingId, noteId },
        session
      } = req

      await auditOperation(
        'DELETE_HEARING_NOTE',
        hearingNoteAuditEvent(req, res, targetHearingId, noteId),
        () => deleteHearingNote(targetHearingId, noteId, defendantId)
      )

      session.deleteHearingNoteSuccess = targetHearingId
      res.redirect(
        302,
        `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary`
      )
    }

module.exports = getDeleteHearingNoteHandler
