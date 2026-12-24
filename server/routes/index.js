const express = require('express')
const { body } = require('express-validator')
const getBaseDateString = require('../utils/getBaseDateString')
const queryParamBuilder = require('../utils/queryParamBuilder')
const { getMatchedUrl, MATCH_MANUAL_HEADING } = require('./helpers')

const {
  settings,
  session: { cookieOptions },
  features: { sendPncAndCroWithOffenderUpdates }
} = require('../config')
const {
  getCaseList,
  deleteOffender,
  updateOffender,
  files: caseFiles,
  workflow
} = require('../services/case-service')
const {
  getDetails,
  getProbationRecord,
  getConviction,
  getProbationStatusDetails,
  getSentenceDetails,
  getBreachDetails,
  getRiskDetails,
  getCustodyDetails
} = require('../services/community-service')
const { getOrderTitle } = require('./helpers')
const { clearFilters } = require('../services/user-preference-service')

const { health } = require('./middleware/healthcheck')
const { defaults } = require('./middleware/defaults')
const {
  getCaseAndTemplateValues,
  createProbationRecordHandler,
  getMatchingRecordHandler,
  getCancelMatchRouteHandler,
  postDefendantMatchRouteHandler,
  outcomesRouter,
  createAddCaseCommentRequestHandler,
  deleteCaseCommentConfirmationHandler,
  createDeleteCaseCommentHandler,
  createAddHearingNoteRequestHandler,
  createAutoSaveHearingNoteHandler,
  createAutoSaveHearingNoteEditHandler,
  createCaseSearchHandler,
  createCancelHearingNoteDraftHandler,
  createAddHearingOutcomeHandler,
  createEditHearingOutcomeHandler,
  createAutoSaveCaseCommentHandler,
  createCancelCaseCommentDraftHandler,
  createUpdateCaseCommentHandler,
  pagedCaseListRouteHandler,
  createCaseSummaryHandler,
  setNotificationHandler,
  setNotificationPostHandler,
  setNotificationPreviewHandler,
  deleteHearingNoteConfirmationHandler,
  createDeleteHearingNoteHandler
} = require('../routes/handlers')
const catchErrors = require('./handlers/catchAsyncErrors')
const moment = require('moment')
const getToggleHearingOutcomeRequiredHandler = require('./handlers/getToggleHearingOutcomeRequiredHandler')

const { registerManageCourtsRoutes, manageCourtsRoute } = require('./manage-courts/routes')
const caseService = require('../services/case-service')
const trackEvent = require('../utils/analytics')
const { setOriginScreenUrl } = require('../middleware/setOriginScreenUrl')
const { formatName } = require('../utils/nunjucksFilters')

module.exports = function Index ({ authenticationMiddleware, auditOperation }) {
  const router = express.Router()
  const caseSummaryHandler = createCaseSummaryHandler(auditOperation)
  const addCaseCommentRequestHandler = createAddCaseCommentRequestHandler(auditOperation)
  const deleteCaseCommentHandler = createDeleteCaseCommentHandler(auditOperation)
  const autoSaveCaseCommentHandler = createAutoSaveCaseCommentHandler(auditOperation)
  const cancelCaseCommentDraftHandler = createCancelCaseCommentDraftHandler(auditOperation)
  const updateCaseCommentHandler = createUpdateCaseCommentHandler(auditOperation)
  const getProbationRecordHandler = createProbationRecordHandler(auditOperation)
  const addHearingNoteRequestHandler = createAddHearingNoteRequestHandler(auditOperation)
  const autoSaveHearingNoteHandler = createAutoSaveHearingNoteHandler(auditOperation)
  const autoSaveHearingNoteEditHandler = createAutoSaveHearingNoteEditHandler(auditOperation)
  const cancelHearingNoteDraftHandler = createCancelHearingNoteDraftHandler(auditOperation)
  const addHearingOutcomeHandler = createAddHearingOutcomeHandler(auditOperation)
  const editHearingOutcomeHandler = createEditHearingOutcomeHandler(auditOperation)
  const deleteHearingNoteHandler = createDeleteHearingNoteHandler(auditOperation)
  const caseSearchHandler = createCaseSearchHandler(auditOperation)
  router.use(authenticationMiddleware())
  router.use(health)
  router.use(setOriginScreenUrl)

  router.use((req, res, next) => {
    const { path, url, cookies } = req
    res.locals.analyticsCookies = req.cookies && req.cookies.analyticsCookies
    if (cookies && cookies.currentCourt) {
      res.cookie('currentCourt', cookies.currentCourt, cookieOptions)
    }
    if (cookies && cookies.analyticsCookies) {
      res.cookie('analyticsCookies', cookies.analyticsCookies, cookieOptions)
    }
    if (path.substr(-1) === '/' && path.length > 1) {
      const query = url.slice(path.length)
      res.redirect(301, path.slice(0, -1) + query)
    } else {
      next()
    }
  })

  registerManageCourtsRoutes(router)

  router.get('/', (req, res) => {
    const { cookies } = req
    // @FIXME: Cookie check and removal to be removed at a later date
    if (cookies && cookies.court) {
      res.clearCookie('court')
    }
    res.redirect(
      302,
      cookies && cookies.currentCourt
        ? `/${cookies.currentCourt}/cases`
        : `${manageCourtsRoute}`
    )
  })

  // Notifications

  router.get('/set-notification', catchErrors(setNotificationHandler))

  router.get('/set-notification-preview', catchErrors(setNotificationPreviewHandler))

  router.post('/set-notification', body('notification').trim(), catchErrors(setNotificationPostHandler))

  router.post('/cookie-preference/:page?', (req, res) => {
    if (req.body.cookies) {
      if (req.body.cookies === 'reject') {
        for (const [key] of Object.entries(req.cookies)) {
          if (/^_g/.test(key)) {
            res.clearCookie(key)
          }
        }
      }
      res
        .cookie('analyticsCookies', req.body.cookies)
        .redirect(302, '/')
    }
  })

  router.get('/case-search', defaults, catchErrors(caseSearchHandler))

  router.post('/:courtCode/hearing/:hearingId/defendant/:defendantId/summary', defaults, catchErrors(caseSummaryHandler))

  router.get('/:courtCode/hearing/:hearingId/defendant/:defendantId/summary', defaults, catchErrors(caseSummaryHandler))

  router.get(
    '/select-court/:courtCode',
    catchErrors(async (req, res) => {
      const {
        params: { courtCode }
      } = req

      await clearFilters(res.locals.user.username, 'outcomesFilters')
      await clearFilters(res.locals.user.username, 'caseFilters')

      res
        .status(201)
        .cookie('currentCourt', courtCode, cookieOptions)
        .redirect(302, `/${courtCode}/cases`)
    })
  )

  router.get(
    '/:courtCode/cases/:date?/:subsection?',
    defaults,
    catchErrors((req, res) => {
      return pagedCaseListRouteHandler(req, res)
    })
  )

  router.post(
    '/:courtCode/cases/:date?/:subsection?',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, date, subsection },
        session,
        body
      } = req

      const currentDate = date || getBaseDateString()

      session.courtCode = courtCode

      const redirectUrl = `/${courtCode}/cases/${currentDate}${subsection ? '/' + subsection : ''
        }`
      const queryParams = queryParamBuilder(body)

      res.redirect(
        302,
        `${redirectUrl}?${queryParams}`
      )
    })
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/record',
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, hearingId, defendantId },
        session
      } = req
      session.showAllPreviousOrders = hearingId
      res.redirect(
        302,
        `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/record#previousOrders`
      )
    })
  )

  router.put(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/auto-save-new-note',
    defaults,
    catchErrors(autoSaveHearingNoteHandler)
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/publish-edited-note',
    defaults,
    catchErrors(autoSaveHearingNoteEditHandler)
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/files/:fileId/delete',
    defaults,
    catchErrors(async (req, res) => {
      const { hearingId, defendantId, fileId } = req.params

      const auditEvent = {
        who: res.locals.user.username,
        subjectType: 'NOT_APPLICABLE',
        correlationId: req.id,
        details: { hearingId, defendantId, fileId }
      }

      const data = await auditOperation(
        'DELETE_CASE_DOCUMENT',
        auditEvent,
        async () => {
          const { data } = await caseFiles.delete(hearingId, defendantId, fileId)
          return data
        }
      )

      res.json(data)
    })
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/files/:fileId/raw',
    (req, res, next) => {
      const { hearingId, defendantId, fileId } = req.params

      const auditEvent = {
        who: res.locals.user.username,
        subjectType: 'NOT_APPLICABLE',
        correlationId: req.id,
        details: { hearingId, defendantId, fileId }
      }

      auditOperation(
        'DOWNLOAD_CASE_DOCUMENT',
        auditEvent,
        () => new Promise((resolve, reject) => {
          let settled = false

          const cleanup = () => {
            res.removeListener('finish', onFinish)
            res.removeListener('close', onClose)
          }

          const settle = failureReason => {
            if (settled) return
            settled = true
            cleanup()
            resolve({ failureReason })
          }

          const errorMessage = 'An error occurred when attempting to download case document'
          const onFinish = () => {
            settle(res.statusCode >= 200 && res.statusCode < 300
              ? undefined
              : errorMessage)
          }

          const onClose = () => {
            settle('Case document response closed before completion')
          }

          res.once('finish', onFinish)
          res.once('close', onClose)

          if (res.destroyed) {
            onClose()
            return
          }

          try {
            caseFiles.getRaw(
              req,
              res,
              error => {
                settle(errorMessage)
                next(error)
              },
              proxyRes => {
                if (proxyRes.statusCode >= 400) {
                  throw new Error(
                    `${proxyRes.statusCode} - ${errorMessage}.`
                  )
                }
              },
              hearingId,
              defendantId,
              fileId
            )
          } catch (error) {
            cleanup()
            reject(error)
          }
        }),
        result => result.failureReason
      ).catch(next)
    }
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/files',
    (req, res, next) => {
      const { hearingId, defendantId } = req.params

      const auditEvent = {
        who: res.locals.user.username,
        subjectType: 'NOT_APPLICABLE',
        correlationId: req.id,
        details: { hearingId, defendantId }
      }

      const formatter = data => {
        data.datetime = moment(data.datetime).format('D MMMM YYYY')
        return data
      }

      auditOperation(
        'CREATE_CASE_DOCUMENT',
        auditEvent,
        () => new Promise(resolve => {
          let settled = false

          const cleanup = () => {
            res.removeListener('finish', onFinish)
            res.removeListener('close', onClose)
          }

          const settle = failureReason => {
            if (settled) return
            settled = true
            cleanup()
            resolve({ failureReason })
          }

          const onFinish = () => {
            settle(res.statusCode >= 200 && res.statusCode < 300
              ? undefined
              : 'An error occurred when attempting to upload case document')
          }

          const onClose = () => {
            if (!res.writableFinished) {
              settle('Upload response closed before completion')
            }
          }

          res.once('finish', onFinish)
          res.once('close', onClose)

          if (res.destroyed) {
            onClose()
            return
          }

          caseFiles.post(req, res, next, formatter, hearingId, defendantId)
        }),
        result => result.failureReason
      ).catch(next)
    }
  )

  router.post('/:courtCode/hearing/:hearingId/defendant/:defendantId/summary', defaults, caseSummaryHandler)

  router.get('/:courtCode/hearing/:hearingId/defendant/:defendantId/summary', defaults, caseSummaryHandler)

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/comments/showPreviousComments',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, hearingId, defendantId },
        session,
        body: { caseId }
      } = req
      session.showPreviousComments = caseId
      res.redirect(
        302,
        `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#previousComments`
      )
    })
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/comments/hideOlderComments',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, hearingId, defendantId },
        session
      } = req
      session.showPreviousComments = undefined
      res.redirect(
        302,
        `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#previousComments`
      )
    })
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/hearings/showPreviousHearings',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, hearingId, defendantId },
        session,
        body: { caseId }
      } = req
      session.showPreviousHearings = caseId
      res.redirect(
        302,
        `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#caseHearingsHeading`
      )
    })
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/hearings/hideOlderHearings',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, hearingId, defendantId },
        session
      } = req
      session.showPreviousHearings = undefined
      res.redirect(
        302,
        `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary#caseHearingsHeading`
      )
    })
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/comments/:commentId/delete',
    defaults,
    catchErrors(deleteCaseCommentConfirmationHandler)
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/comments/:commentId/delete',
    defaults,
    catchErrors(deleteCaseCommentHandler)
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/comments',
    defaults,
    catchErrors(addCaseCommentRequestHandler)
  )

  router.put(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/comments/auto-save-new-comment',
    defaults,
    catchErrors(autoSaveCaseCommentHandler)
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/comments/:caseId/cancel-draft-comment',
    defaults,
    catchErrors(cancelCaseCommentDraftHandler)
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/comments/publish-edited-comment',
    defaults,
    catchErrors(updateCaseCommentHandler)
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/notes',
    defaults,
    catchErrors(addHearingNoteRequestHandler)
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/add-hearing-outcome',
    defaults,
    catchErrors(addHearingOutcomeHandler)
  )
  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/edit-hearing-outcome',
    defaults,
    catchErrors(editHearingOutcomeHandler)
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/toggle-hearing-outcome-required',
    defaults,
    catchErrors(getToggleHearingOutcomeRequiredHandler(caseService))
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/toggle-hearing-outcome-required',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, hearingId, defendantId },
        body: { outcomeNotRequired },
        session
      } = req

      const outcomeNotRequiredBool = outcomeNotRequired === 'true' || outcomeNotRequired === true || outcomeNotRequired === undefined

      try {
        const response = await caseService.toggleHearingOutcomeRequired(hearingId, defendantId, outcomeNotRequiredBool)

        if (response && response.isError) {
          const action = outcomeNotRequiredBool ? 'not required' : 'required'
          console.error(`Error toggling hearing outcome to ${action}:`, response.error || response.message)
          trackEvent('PiCHearingOutcomeToggleError', {
            hearingId,
            defendantId,
            outcomeNotRequired: outcomeNotRequiredBool,
            error: response.error || response.message
          })

          const errorRedirectUrl = session.currentCaseListViewLink || `/${courtCode}/cases`
          return res.redirect(302, `${errorRedirectUrl}?error=true`)
        }

        trackEvent('PiCHearingOutcomeToggleSuccess', {
          hearingId,
          defendantId,
          outcomeNotRequired: outcomeNotRequiredBool
        })

        const redirectUrl = session.currentCaseListViewLink || `/${courtCode}/cases`
        res.redirect(302, redirectUrl)
      } catch (error) {
        const action = outcomeNotRequiredBool ? 'not required' : 'required'
        console.error(`Exception when toggling hearing outcome to ${action}:`, error)
        trackEvent('PiCHearingOutcomeToggleException', {
          hearingId,
          defendantId,
          outcomeNotRequired: outcomeNotRequiredBool,
          error: error.message
        })

        const errorRedirectUrl = session.currentCaseListViewLink || `/${courtCode}/cases`
        res.redirect(302, `${errorRedirectUrl}?error=true`)
      }
    })
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/notes/delete',
    defaults,
    catchErrors(deleteHearingNoteConfirmationHandler)
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/notes/:targetHearingId/cancel-draft-note',
    defaults,
    catchErrors(cancelHearingNoteDraftHandler)
  )

  router.post(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/summary/notes/delete',
    defaults,
    catchErrors(deleteHearingNoteHandler)
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/record',
    defaults,
    catchErrors(getProbationRecordHandler)
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/record/:convictionId?',
    defaults,
    catchErrors(async (req, res) => {
      const { hearingId, defendantId, convictionId } = req.params

      const auditEvent = {
        who: res.locals.user.username,
        subjectType: 'NOT_APPLICABLE',
        correlationId: req.id,
        details: { hearingId, defendantId, convictionId }
      }

      const html = await auditOperation(
        'VIEW_RECORD',
        auditEvent,
        async () => {
          const templateValues = await getCaseAndTemplateValues(req)

          const {
            data: { crn }
          } = templateValues

          if (crn) {
            auditEvent.subjectType = 'CRN'
            auditEvent.subjectId = crn
          }

          let communityResponse = await getConviction(crn, convictionId)

          if (communityResponse) {
            const { active } = communityResponse
            if (active) {
              const sentenceDetails = await getSentenceDetails(crn, convictionId)
              const custodyDetails = await getCustodyDetails(crn, convictionId)
              communityResponse = {
                ...communityResponse,
                sentenceDetails,
                custodyDetails
              }
            }
          }

          templateValues.data.communityData = communityResponse || {}

          const orderTitle = getOrderTitle(communityResponse)
          const formattedName = formatName(templateValues.data.defendantName)
          templateValues.title = formattedName + ' - ' + orderTitle
          templateValues.heading = orderTitle

          return await new Promise((resolve, reject) => {
            res.render('case-summary/case-summary-record-order', templateValues, (error, html) => {
              if (error) return reject(error)
              resolve(html)
            })
          })
        }
      )

      res.send(html)
    })
  )
  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/record/:convictionId/breach/:breachId',
    defaults,
    catchErrors(async (req, res) => {
      const { hearingId, defendantId, convictionId, breachId } = req.params

      const auditEvent = {
        who: res.locals.user.username,
        subjectType: 'NOT_APPLICABLE',
        correlationId: req.id,
        details: { hearingId, defendantId, convictionId, breachId }
      }

      const html = await auditOperation(
        'VIEW_BREACH_DETAILS',
        auditEvent,
        async () => {
          const templateValues = await getCaseAndTemplateValues(req)

          if (templateValues.isError) {
            const errorMessage = 'An error occurred when attempting to load Breach details'
            const error = new Error(errorMessage)
            error.auditFailureReason = errorMessage
            throw error
          }

          const formattedName = formatName(templateValues.data.defendantName)
          const heading = 'Breach details'
          templateValues.heading = heading
          templateValues.title = formattedName + ' - ' + heading

          const { crn } = templateValues.data

          if (crn) {
            auditEvent.subjectType = 'CRN'
            auditEvent.subjectId = crn
          }

          const communityResponse = await getProbationRecord(crn)

          const breachData = communityResponse.convictions
            .find(
              conviction =>
                conviction.convictionId.toString() === convictionId.toString()
            )
            .breaches.find(
              breach => breach.breachId.toString() === breachId.toString()
            )

          const breachDetails = await getBreachDetails(crn, convictionId, breachId)
          templateValues.data.communityData = {
            ...breachData,
            ...breachDetails
          }

          return await new Promise((resolve, reject) => {
            res.render('case-summary/case-summary-record-order-breach', templateValues, (error, html) => {
              if (error) return reject(error)
              resolve(html)
            })
          })
        }
      )

      res.send(html)
    })
  )

  if (settings.enableWorkflow) {
    router.post('/workflow/tasks/:taskId/state', defaults, catchErrors(async (req, res) => {
      const {
        params: { taskId },
        query: { hearing: hearingId, defendant: defendantId },
        body: { state }
      } = req

      await workflow.tasks.state.set(taskId, state, { hearingId, defendantId })
      res.json({})
    }))
  }

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/record/:convictionId/licence-details',
    defaults,
    catchErrors(async (req, res) => {
      const { hearingId, defendantId, convictionId } = req.params

      const auditEvent = {
        who: res.locals.user.username,
        subjectType: 'NOT_APPLICABLE',
        correlationId: req.id,
        details: { hearingId, defendantId, convictionId }
      }

      const result = await auditOperation(
        'VIEW_LICENCE_CONDITION_DETAILS',
        auditEvent,
        async () => {
          const templateValues = await getCaseAndTemplateValues(req)
          const errorMessage = 'An error occurred when attempting to load Licence conditions details'

          if (templateValues.isError) {
            const error = new Error(errorMessage)
            error.auditFailureReason = errorMessage
            throw error
          }

          const formattedName = formatName(templateValues.data.defendantName)
          const heading = 'Licence conditions details'
          templateValues.heading = heading
          templateValues.title = formattedName + ' - ' + heading

          const { crn } = templateValues.data

          if (crn) {
            auditEvent.subjectType = 'CRN'
            auditEvent.subjectId = crn
          }

          const communityResponse = await getProbationRecord(crn)
          templateValues.data.communityData = communityResponse || {}

          const html = await new Promise((resolve, reject) => {
            res.render('case-summary/case-summary-record-order-licence', templateValues, (error, html) => {
              if (error) return reject(error)
              resolve(html)
            })
          })

          return {
            html,
            failureReason: communityResponse?.status >= 400
              ? errorMessage
              : undefined
          }
        },
        result => result.failureReason
      )

      res.send(result.html)
    })
  )

  router.get(
    '/:courtCode/hearing/:hearingId/defendant/:defendantId/risk',
    defaults,
    catchErrors(async (req, res) => {
      const { hearingId, defendantId } = req.params

      const auditEvent = {
        who: res.locals.user.username,
        subjectType: 'NOT_APPLICABLE',
        correlationId: req.id,
        details: { hearingId, defendantId }
      }

      const result = await auditOperation(
        'VIEW_RISK_REGISTER',
        auditEvent,
        async () => {
          const templateValues = await getCaseAndTemplateValues(req)
          const formattedName = formatName(templateValues.data.defendantName)
          templateValues.title = formattedName + ' - Risk register'

          const { crn } = templateValues.data

          if (crn) {
            auditEvent.subjectType = 'CRN'
            auditEvent.subjectId = crn
          }

          let riskLookupStatus
          const riskData = await getRiskDetails(crn, status => {
            riskLookupStatus = status
          })
          templateValues.data.riskData = riskData

          templateValues.params = {
            ...templateValues.params
          }

          const html = await new Promise((resolve, reject) => {
            res.render('case-summary/case-summary-risk', templateValues, (error, html) => {
              if (error) return reject(error)
              resolve(html)
            })
          })

          return {
            html,
            failureReason: riskLookupStatus === 403 || riskData?.status === 403
              ? 'Access to risk register restricted'
              : riskLookupStatus >= 400
                ? 'Unable to load risk register'
                : undefined
          }
        },
        result => result.failureReason
      )

      res.send(result.html)
    })
  )

  router.get(
    '/:courtCode/match/bulk/:date',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, date },
        session,
        params
      } = req
      const response = await getCaseList(courtCode, date)
      const templateValues = {
        title: 'Defendants with possible NDelius records',
        session: {
          ...session
        },
        params: {
          ...params
        },
        data: response.cases
      }
      session.confirmedMatch = undefined
      session.matchType = 'bulk' // TODO: this design is bug-prone
      session.matchDate = date
      session.courtCode = courtCode
      res.render('match-records', templateValues)
    })
  )

  router.get(
    '/:courtCode/case/:caseId/hearing/:hearingId/match/defendant/:defendantId',
    defaults,
    catchErrors(getMatchingRecordHandler)
  )

  router.get('/:courtCode/match/cancel', defaults, catchErrors(getCancelMatchRouteHandler))

  router.post(
    '/:courtCode/case/:caseId/hearing/:hearingId/match/defendant/:defendantId',
    defaults,
    catchErrors(postDefendantMatchRouteHandler(updateCaseDetails))
  )

  router.get(
    '/:courtCode/case/:caseId/hearing/:hearingId/match/defendant/:defendantId/nomatch/:unlink?',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, defendantId, hearingId, unlink },
        session
      } = req
      const oldValue = unlink && session.unlinkCrn?.defendantId === defendantId
        ? session.unlinkCrn.crn
        : undefined
      session.unlinkCrn = undefined
      let redirectUrl
      const linkAction = unlink ? 'UNLINK' : 'CONFIRM_NO_MATCH'
      const response = await auditOperation(
        'EDIT_NDELIUS_RECORD_LINK',
        {
          who: res.locals.user.username,
          subjectType: 'NOT_APPLICABLE',
          correlationId: req.id,
          details: { hearingId, defendantId, oldValue, newValue: null, linkAction }
        },
        () => unlinkOffender(defendantId),
        result => result.status === 200
          ? undefined
          : unlink
            ? 'An error occurred when attempting to unlink NDelius record'
            : 'An error occurred when attempting to confirm no NDelius record'
      )

      if (response.status === 200) {
        session.confirmedMatch = {
          name: session.matchName,
          matchType: unlink ? 'unlinked' : 'No record'
        }
        redirectUrl = `/${getMatchedUrl(
          session.matchType,
          session.matchDate,
          hearingId,
          defendantId,
          courtCode
        )}`
      } else {
        req.session.serverError = true
        redirectUrl = `/${courtCode}/hearing/${hearingId}/match/defendant/${defendantId}`
      }
      res.redirect(302, redirectUrl)
    })
  )

  router.get(
    '/:courtCode/case/:caseId/hearing/:hearingId/match/defendant/:defendantId/manual',
    defaults,
    catchErrors(async (req, res) => {
      const { session } = req
      const templateValues = await getCaseAndTemplateValues(req)
      if (session.matchType === 'bulk') {
        templateValues.title = MATCH_MANUAL_HEADING
      } else {
        const formattedName = formatName(templateValues.data.defendantName)
        templateValues.title = formattedName + ' - ' + MATCH_MANUAL_HEADING
      }
      templateValues.heading = MATCH_MANUAL_HEADING
      templateValues.session = {
        ...session
      }
      templateValues.data = {
        ...templateValues.data
      }

      templateValues.data.manualMatch = true

      res.render('match-manual', templateValues)
    })
  )

  router.post(
    '/:courtCode/case/:caseId/hearing/:hearingId/match/defendant/:defendantId/manual',
    body('crn').trim().escape(),
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, caseId, defendantId, hearingId },
        body: { crn },
        session
      } = req
      session.serverError = false
      session.formError = false
      session.formInvalid = false
      session.crnInvalid = false
      session.confirmedMatch = undefined
      session.matchName = undefined
      let redirectUrl = `/${courtCode}/case/${caseId}/hearing/${hearingId}/match/defendant/${defendantId}/manual`
      if (!crn) {
        session.formError = true
      } else if (!req.body.crn.match(/^[A-Za-z][0-9]{6}$/)) {
        session.formError = true
        session.formInvalid = true
      } else {
        let detailResponse
        try {
          detailResponse = await getDetails(crn)
        } catch (e) {
          detailResponse = e.response
        }
        if (detailResponse.status >= 400) {
          session.crn = req.body.crn
          session.status = detailResponse.status
          session.formError = true
          session.crnInvalid = true
        } else {
          redirectUrl = `/${courtCode}/case/${caseId}/hearing/${hearingId}/match/defendant/${defendantId}/confirm/${crn}`
        }
      }
      res.redirect(302, redirectUrl)
    })
  )

  router.get(
    '/:courtCode/case/:caseId/hearing/:hearingId/match/defendant/:defendantId/confirm/:crn',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { crn, defendantId },
        session
      } = req
      const templateValues = await getCaseAndTemplateValues(req)
      const detailResponse = await getDetails(crn)
      const probationStatusDetails = await getProbationStatusDetails(crn)
      if (session.matchType === 'bulk') {
        templateValues.title = MATCH_MANUAL_HEADING
      } else {
        const formattedName = formatName(templateValues.data.defendantName)
        templateValues.title = formattedName + ' - ' + MATCH_MANUAL_HEADING
      }
      templateValues.heading = MATCH_MANUAL_HEADING
      templateValues.details = {
        ...detailResponse,
        probationStatus:
          probationStatusDetails.status &&
          probationStatusDetails.status.replace('_', ' ')
      }
      templateValues.session = {
        ...session
      }
      session.matchName = templateValues.data.defendantName
      session.previousCrn = { defendantId, crn: templateValues.data.crn || null }
      res.render('match-manual', templateValues)
    })
  )

  router.post(
    '/:courtCode/case/:caseId/hearing/:hearingId/match/defendant/:defendantId/confirm',
    body('crn').trim().escape(),
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, caseId, defendantId, hearingId },
        body: { crn },
        session
      } = req
      const oldValue = session.previousCrn?.defendantId === defendantId
        ? session.previousCrn.crn
        : undefined
      session.previousCrn = undefined
      session.serverError = false
      let redirectUrl
      const response = await auditOperation(
        'EDIT_NDELIUS_RECORD_LINK',
        {
          who: res.locals.user.username,
          subjectType: 'NOT_APPLICABLE',
          correlationId: req.id,
          details: {
            hearingId,
            defendantId,
            oldValue,
            newValue: crn,
            linkAction: 'LINK'
          }
        },
        () => updateCaseDetails(caseId, hearingId, defendantId, crn),
        result => result.status === 200
          ? undefined
          : 'An error occurred when attempting to link NDelius record'
      )
      if (response.status === 200) {
        session.confirmedMatch = {
          name: session.matchName,
          matchType: 'linked',
          probationStatus: response.data.probationStatus
        }
        redirectUrl = `/${getMatchedUrl(
          session.matchType,
          session.matchDate,
          hearingId,
          defendantId,
          courtCode
        )}`
      } else {
        session.serverError = true
        redirectUrl = `/${courtCode}/case/${caseId}/hearing/${hearingId}/match/defendant/${defendantId}/confirm`
      }
      res.redirect(302, redirectUrl)
    })
  )

  router.get(
    '/:courtCode/case/:caseId/hearing/:hearingId/match/defendant/:defendantId/unlink/:crn',
    defaults,
    catchErrors(async (req, res) => {
      const {
        params: { courtCode, defendantId, crn, hearingId },
        session
      } = req
      const templateValues = await getCaseAndTemplateValues(req)
      const detailResponse = await getDetails(crn)
      const heading = 'Unlink NDelius record from the defendant'
      templateValues.heading = heading
      const formattedName = formatName(templateValues.data.defendantName)
      templateValues.title = formattedName + ' - ' + heading
      templateValues.hideSubnav = true
      templateValues.backText = 'Back'
      templateValues.backLink = `/${courtCode}/hearing/${hearingId}/defendant/${defendantId}/summary`
      templateValues.hideUnlinkButton = true
      templateValues.params = {
        ...templateValues.params
      }
      templateValues.details = {
        ...detailResponse
      }
      session.matchName = templateValues.data.defendantName
      session.unlinkCrn = { defendantId, crn }
      res.render('match-unlink', templateValues)
    })
  )

  router.use('/:courtCode/outcomes', outcomesRouter(auditOperation))

  async function updateCaseDetails (caseId, hearingId, defendantId, crn) {
    const offenderDetail = await getDetails(crn)
    const probationStatusDetails = await getProbationStatusDetails(crn)
    return await updateOffender(defendantId, {
      probationStatus: probationStatusDetails.status,
      crn:
        offenderDetail && offenderDetail.otherIds
          ? offenderDetail.otherIds.crn
          : undefined,
      previouslyKnownTerminationDate:
        probationStatusDetails.previouslyKnownTerminationDate,
      breach: probationStatusDetails.inBreach,
      preSentenceActivity: probationStatusDetails.preSentenceActivity,
      awaitingPsr: probationStatusDetails.awaitingPsr,
      pnc:
        sendPncAndCroWithOffenderUpdates &&
          offenderDetail &&
          offenderDetail.otherIds
          ? offenderDetail.otherIds.pncNumber
          : undefined,
      cro:
        sendPncAndCroWithOffenderUpdates &&
          offenderDetail &&
          offenderDetail.otherIds
          ? offenderDetail.otherIds.croNumber
          : undefined
    })
  }

  async function unlinkOffender (defendantId) {
    return await deleteOffender(defendantId)
  }

  return router
}
