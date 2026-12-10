const logger = require('../../log')
const trackEvent = require('../../utils/analytics')
const hearingNoteAuditEvent = require('./hearingNoteAuditEvent')

const getAutoSaveHearingNoteHandler =
  ({ saveDraftHearingNote, auditOperation }) =>
    async (req, res) => {
      const {
        body: { note, hearingId: targetHearingId },
        params: { defendantId }
      } = req

      const isFailedResponse = response => response.status < 200 || response.status > 399
      // We don't currently know if a draft is being created or edited, so it will be recorded as EDIT
      const response = await auditOperation(
        'EDIT_HEARING_NOTE_DRAFT',
        hearingNoteAuditEvent(req, res, targetHearingId),
        () => saveDraftHearingNote(targetHearingId, note, res.locals.user.name, defendantId),
        result => isFailedResponse(result) ? 'An error occurred when attempting to save hearing note draft' : undefined
      )

      if (!res.locals.user.name) {
        trackEvent('PiCAutoSaveHearingNoteNoName')
      }

      if (isFailedResponse(response)) {
        logger.warn('Error while saving draft note', {
          status: response.status,
          response: response.data,
          targetHearingId
        })
      }
      res.send(response.data, response.status)
    }

module.exports = getAutoSaveHearingNoteHandler
