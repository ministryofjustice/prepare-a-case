const trackEvent = require('../../utils/analytics')
const hearingNoteAuditEvent = require('./hearingNoteAuditEvent')

const getAddHearingNoteHandler = caseService => async (req, res) => {
  const {
    params: { courtCode, hearingId, defendantId },
    body: { note, hearingId: targetHearingId }
  } = req

  await caseService.auditOperation(
    'CREATE_HEARING_NOTE',
    hearingNoteAuditEvent(req, res, targetHearingId),
    async () => {
      if (!note) {
        return { failureReason: 'Note was empty' }
      }

      await caseService.addHearingNote(targetHearingId, note, res.locals.user.name, defendantId)
      return {}
    },
    result => result.failureReason
  )

  if (note) {
    // Delete any draft so a late-arriving auto-save doesn't re-populate the textarea
    await caseService.deleteHearingNoteDraft(targetHearingId, defendantId)

    if (!res.locals.user.name) {
      trackEvent('PiCAddHearingNoteNoName')
    }
  }

  res.redirect(
    `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#case-progress-hearing-${targetHearingId}`
  )
}

module.exports = getAddHearingNoteHandler
