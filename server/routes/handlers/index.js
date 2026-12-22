// A central file where all the handlers are created with necessary dependencies injected

const {
  getPagedCaseList,
  getCase,
  addCaseComment,
  deleteCaseComment,
  addHearingNote,
  deleteHearingNote,
  deleteHearingNoteDraft,
  saveDraftHearingNote,
  updateHearingNote,
  searchCases,
  addHearingOutcome,
  saveDraftCaseComment,
  deleteCaseCommentDraft,
  updateCaseComment,
  updateHearingOutcomeToResulted,
  getMatchDetails
} = require('../../services/case-service')
const { getProbationRecord } = require('../../services/community-service')
const { getPreferences, updatePreferences, getFilters, setFilters } = require('../../services/user-preference-service')
const getCaseSearchType = require('../../utils/getCaseSearchType')
const getOutcomeTypesListFilters = require('../../utils/getOutcomeTypesListFilters')
const nunjucksFilters = require('../../utils/nunjucksFilters')

const getCaseAndTemplateValues = require('./getCaseTemplateValuesHelper')({ getCase })

const createProbationRecordHandler = auditOperation =>
  require('./getProbationRecordRouteHandler')(
    { getProbationRecord },
    getCaseAndTemplateValues,
    auditOperation
  )

const getMatchingRecordHandler = require('./matchRecords/matchingRecordRouteHandler')(getMatchDetails, getCaseAndTemplateValues)

const getCancelMatchRouteHandler = require('./matchRecords/cancelMatchRouteHandler')

const postDefendantMatchRouteHandler = require('./matchRecords/defendantMatchRouteHandler')

const createOutcomesRouter = require('./outcomes')

const createAddCaseCommentRequestHandler = auditOperation =>
  require('./getAddCommentRequestHandler')({ addCaseComment, deleteCaseCommentDraft, auditOperation })

const deleteCaseCommentConfirmationHandler = require('./getDeleteCaseCommentConfirmationHandler')(getCaseAndTemplateValues)

const createDeleteCaseCommentHandler = auditOperation =>
  require('./getDeleteCaseCommentHandler')({ deleteCaseComment, auditOperation })

const createAddHearingNoteRequestHandler = auditOperation =>
  require('./getAddHearingNoteRequestHandler')({ addHearingNote, deleteHearingNoteDraft, auditOperation })

const deleteHearingNoteConfirmationHandler = require('./getDeleteHearingNoteConfirmationHandler')(getCaseAndTemplateValues)

const createDeleteHearingNoteHandler = auditOperation =>
  require('./getDeleteHearingNoteHandler')({ deleteHearingNote, auditOperation })

const createAutoSaveHearingNoteHandler = auditOperation =>
  require('./getAutoSaveHearingNoteHandler')({ saveDraftHearingNote, auditOperation })

const createAutoSaveHearingNoteEditHandler = auditOperation =>
  require('./getAutoSaveHearingNoteEditsHandler')({ updateHearingNote, auditOperation })

const createCaseSearchHandler = auditOperation =>
  require('./getCaseSearchHandler')({ searchCases, auditOperation }, getCaseSearchType)

const createCancelHearingNoteDraftHandler = auditOperation =>
  require('./getCancelHearingNoteDraftHandler')({ deleteHearingNoteDraft, auditOperation })

const createAddHearingOutcomeHandler = auditOperation =>
  require('./getAddHearingOutcomeHandler')({ addHearingOutcome, auditOperation })

const createEditHearingOutcomeHandler = auditOperation =>
  require('./getEditHearingOutcomeHandler')({ addHearingOutcome, auditOperation })

const createAutoSaveCaseCommentHandler = auditOperation =>
  require('./getAutoSaveCaseCommentHandler')({ saveDraftCaseComment, auditOperation })

const createCancelCaseCommentDraftHandler = auditOperation =>
  require('./getCancelCaseCommentDraftHandler')({ deleteCaseCommentDraft, auditOperation })

const createUpdateCaseCommentHandler = auditOperation =>
  require('./getUpdateCommentRequestHandler')({ updateCaseComment, auditOperation })

const pagedCaseListRouteHandler = require('./getPagedCaseListRouteHandler')({ getPagedCaseList }, { getPreferences, updatePreferences, getFilters, setFilters })

const createCaseSummaryHandler = auditOperation => require('./caseSummary')({
  getOutcomeTypesListFilters,
  getCaseAndTemplateValues,
  nunjucksFilters,
  updateHearingOutcomeToResulted,
  auditOperation
})

const setNotificationHandler = require('./notifications/setNotification').get()

const setNotificationPostHandler = require('./notifications/setNotification').post()

const setNotificationPreviewHandler = require('./notifications/setNotificationPreview')()

module.exports = {
  getCaseAndTemplateValues,
  createProbationRecordHandler,
  getMatchingRecordHandler,
  getCancelMatchRouteHandler,
  postDefendantMatchRouteHandler,
  outcomesRouter: createOutcomesRouter,
  createAddCaseCommentRequestHandler,
  deleteCaseCommentConfirmationHandler,
  createDeleteCaseCommentHandler,
  createAddHearingNoteRequestHandler,
  deleteHearingNoteConfirmationHandler,
  createDeleteHearingNoteHandler,
  createCancelHearingNoteDraftHandler,
  createAutoSaveHearingNoteHandler,
  createAutoSaveHearingNoteEditHandler,
  createCaseSearchHandler,
  createAddHearingOutcomeHandler,
  createEditHearingOutcomeHandler,
  createAutoSaveCaseCommentHandler,
  createCancelCaseCommentDraftHandler,
  createUpdateCaseCommentHandler,
  pagedCaseListRouteHandler,
  createCaseSummaryHandler,
  setNotificationHandler,
  setNotificationPostHandler,
  setNotificationPreviewHandler
}
