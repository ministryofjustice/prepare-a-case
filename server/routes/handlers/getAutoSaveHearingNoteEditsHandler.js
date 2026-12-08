const logger = require('../../log')
const trackEvent = require('../../utils/analytics')
const hearingNoteAuditEvent = require('./hearingNoteAuditEvent')

const getAutoSaveHearingNoteEditsHandler =
  ({ updateHearingNote, auditOperation }) =>
    async (req, res) => {
      const {
        params: { courtCode, hearingId, defendantId },
        body: { note, hearingId: targetHearingId, noteId }
      } = req

      const isFailedResponse = response => response.status < 200 || response.status > 399
      const response = await auditOperation(
        'EDIT_HEARING_NOTE',
        hearingNoteAuditEvent(req, res, targetHearingId, noteId),
        () => updateHearingNote(targetHearingId, note, noteId, res.locals.user.name, defendantId),
        result => isFailedResponse(result) ? 'An error occurred when attempting to edit hearing note' : undefined
      )

      if (!res.locals.user.name) {
        trackEvent('PiCAutoSaveHearingNoteEdittNoName')
      }

      if (isFailedResponse(response)) {
        logger.warn('Error while saving edits to note', {
          status: response.status,
          response: response.data,
          targetHearingId,
          noteId
        })
        trackEvent('PiCEditNoteFail', {
          court: courtCode,
          status: response.status,
          response: response.data,
          targetHearingId,
          noteId
        })
      } else {
        trackEvent('PiCEditNoteSuccess', {
          court: courtCode,
          targetHearingId,
          noteId
        })
      }

      res.redirect(
        `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#case-progress-hearing-${targetHearingId}`
      )
    }

module.exports = getAutoSaveHearingNoteEditsHandler
